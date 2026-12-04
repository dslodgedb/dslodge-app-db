-- Cancel Bed passa a ser definitivo: a estadia termina na hora e a cama fica livre. Saem o "Out" (effect_out) e a retirada (withdraw_out).
-- Blacklist = cancelamento de cama em que o residente não pode voltar por 6 meses (regra do PASS System). Não depende de validação
-- do Admin: o report sai vermelho (kind bed_blacklist), a admissão mostra o alerta e a gestão recebe notificação + pop-up com o link do report.

-- 1) Estadias que ficaram "Out pendente" no fluxo antigo passam a encerradas (a cama já contava como livre).
update public.stays set status = 'ended', ended_at = coalesce(out_decided_at, now()), ended_by = out_decided_by, end_reason = 'out'
 where status = 'out_pending';

-- 2) Novo tipo de report (vermelho) e seu código.
alter table public.handover_entries drop constraint handover_entries_kind_check;
alter table public.handover_entries add constraint handover_entries_kind_check
  check (kind in ('note', 'round', 'maintenance', 'warning', 'laundry', 'shift', 'bed_cancel', 'bed_blacklist', 'bed_out', 'out_withdrawn', 'fw_deactivated', 'fridge_alert'));

do $$
declare d text;
begin
  d := pg_get_functiondef('public.insert_handover_entry(uuid, text, text, timestamptz, jsonb, text, date, text)'::regprocedure);
  if position('''bed_cancel'', ''bed_out''' in d) = 0 then raise exception 'ponto de patch de insert_handover_entry não encontrado'; end if;
  execute replace(d, '''bed_cancel'', ''bed_out''', '''bed_cancel'', ''bed_blacklist'', ''bed_out''');
end $$;

-- 3) Blacklist: sem acesso direto; leitura só pela função active_blacklist.
create table public.resident_blacklist (
  id uuid primary key default gen_random_uuid(),
  resident_id uuid not null references public.residents (id),
  stay_id uuid references public.stays (id),
  lodge_id uuid not null references public.lodges (id),
  entry_id uuid not null references public.handover_entries (id),
  reason text not null,
  starts_at timestamptz not null default now(),
  valid_until timestamptz not null,
  created_by uuid not null references public.staff (id)
);
create index resident_blacklist_resident_idx on public.resident_blacklist (resident_id, valid_until);
alter table public.resident_blacklist enable row level security;
revoke all on public.resident_blacklist from anon, authenticated;
-- Sem leitura direta (só pela função); a política restritiva de casa fica como segunda trava, como nas demais tabelas.
create policy house_scope on public.resident_blacklist as restrictive for select to authenticated using (public.can_see_lodge(lodge_id));
create trigger audit_resident_blacklist after insert or update or delete on public.resident_blacklist for each row execute function public.audit_row();

-- Bloqueios ativos: dentro dos 6 meses e com o report ainda válido (anular o report desfaz um engano).
-- Vale para todas as casas (a pessoa pode tentar entrar na outra); qualquer conta ativa consulta, pois a recepção precisa do alerta.
create function public.active_blacklist(p_resident uuid default null)
returns table (id uuid, resident_id uuid, lodge_id uuid, entry_id uuid, report_code text, reason text, starts_at timestamptz, valid_until timestamptz)
language sql stable security definer set search_path = public as $$
  select b.id, b.resident_id, b.lodge_id, b.entry_id, e.report_code, b.reason, b.starts_at, b.valid_until
  from public.resident_blacklist b
  join public.handover_entries e on e.id = b.entry_id
  where public.is_active_staff() and b.valid_until > now() and e.status = 'active'
    and (p_resident is null or b.resident_id = p_resident)
  order by b.valid_until desc
$$;
revoke all on function public.active_blacklist(uuid) from public, anon;
grant execute on function public.active_blacklist(uuid) to authenticated;

-- 4) Cancel Bed (definitivo) com Blacklist opcional.
drop function public.decide_out(uuid, text);
create function public.decide_out(p_stay uuid, p_reason text, p_blacklist boolean default false, p_ended_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_stay public.stays; v_name text; v_entry uuid; v_at timestamptz := coalesce(p_ended_at, now());
  v_reason text := trim(coalesce(p_reason, '')); v_bl boolean := coalesce(p_blacklist, false); v_until timestamptz;
begin
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or v_stay.status = 'ended' then raise exception 'stay_not_active' using errcode = '22023'; end if;
  if not public.can_write_lodge(v_stay.lodge_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if v_reason = '' then raise exception 'reason_required' using errcode = '22023'; end if;
  if p_ended_at is not null then
    if not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
    if v_at < v_stay.admitted_at or v_at > now() + interval '5 minutes' then raise exception 'invalid_out_time' using errcode = '22023'; end if;
  end if;
  select trim(first_name || ' ' || last_name) into v_name from public.residents where id = v_stay.resident_id;
  update public.stays
     set status = 'ended', ended_at = v_at, ended_by = public.current_staff_id(), end_reason = 'out',
         out_decided_at = now(), out_decided_by = public.current_staff_id(), out_reason = v_reason
   where id = p_stay;
  v_entry := public.insert_handover_entry(v_stay.lodge_id, case when v_bl then 'bed_blacklist' else 'bed_cancel' end,
    case when v_bl then 'Blacklisted: ' else 'Bed cancelled: ' end || v_name || ' — ' || v_reason, now(),
    jsonb_build_array(jsonb_build_object('resident_id', v_stay.resident_id)));
  if v_bl then
    v_until := now() + interval '6 months';
    insert into public.resident_blacklist (resident_id, stay_id, lodge_id, entry_id, reason, valid_until, created_by)
    values (v_stay.resident_id, p_stay, v_stay.lodge_id, v_entry, v_reason, v_until, public.current_staff_id());
    insert into public.notifications (kind, audience, lodge_id, resident_id, payload)
    values ('blacklist_recorded', 'management', v_stay.lodge_id, v_stay.resident_id,
            jsonb_build_object('entry_id', v_entry, 'report_code', (select report_code from public.handover_entries where id = v_entry),
                               'resident_id', v_stay.resident_id, 'name', v_name, 'valid_until', v_until, 'reason', v_reason));
  end if;
  return jsonb_build_object('entry_id', v_entry, 'report_code', (select report_code from public.handover_entries where id = v_entry), 'blacklisted', v_bl);
end $$;
revoke all on function public.decide_out(uuid, text, boolean, timestamptz) from public, anon;
grant execute on function public.decide_out(uuid, text, boolean, timestamptz) to authenticated;

-- 5) Sai o "Out": efetivar e retirar não existem mais.
drop function public.effect_out(uuid, timestamptz);
drop function public.withdraw_out(uuid);

-- 6) Aviso à gestão (também no celular, ligado por padrão).
create or replace function public.push_keys(p_kind text, p_payload jsonb)
returns text[] language sql immutable as $$
  select case p_kind
    when 'handover_tag' then array(select 'tag:' || jsonb_array_elements_text(p_payload -> 'tags'))
    when 'maintenance_opened' then array['maintenance:' || coalesce(p_payload ->> 'priority', 'normal')]
    when 'warning_recorded' then array['warning']
    when 'shift_hours_review' then array['shift_hours_review']
    when 'fridge_out_of_range' then array['fridge_out_of_range']
    when 'delivery_received' then array['delivery_received']
    when 'delivery_expiring' then array['delivery_expiring']
    when 'no_show_monthly_limit' then array['no_show_monthly_limit']
    when 'coverage_below_minimum' then array['coverage_below_minimum']
    when 'vacation_conflict' then array['vacation_conflict']
    when 'blacklist_recorded' then array['blacklist']
    else '{}'::text[] end
$$;

create or replace function public.push_default(p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_key like 'tag:%' then coalesce((select notify_default from public.handover_tags where code = substr(p_key, 5)), false)
    when p_key in ('maintenance:urgent', 'warning', 'shift_hours_review', 'fridge_out_of_range',
                   'delivery_received', 'delivery_expiring', 'no_show_monthly_limit', 'coverage_below_minimum', 'vacation_conflict', 'blacklist') then true
    else false end
$$;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.my_push_prefs()'::regprocedure);
  if position(E'''vacation_conflict'', ''Holiday conflict'', ''other'', 306) k' in d) = 0 then raise exception 'ponto de patch de my_push_prefs não encontrado'; end if;
  execute replace(d, E'''vacation_conflict'', ''Holiday conflict'', ''other'', 306) k',
                     E'''vacation_conflict'', ''Holiday conflict'', ''other'', 306\n          union all select ''blacklist'', ''Blacklist'', ''other'', 307) k');
end $$;

notify pgrst, 'reload schema';
