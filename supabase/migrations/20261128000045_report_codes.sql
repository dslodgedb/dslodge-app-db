-- Código de report: AMS/CNL + AAMMDD (calendário de Dublin, data do REGISTRO) + 3 dígitos na ordem do dia, por casa.
-- Recebem código: notas, manutenção, Warning, cancelar cama, Out, retirar Out, desativar Final Warning e leitura de geladeira fora da faixa.
-- Não recebem: Welfare Check (round), abrir/encerrar turno (shift) e lavanderia (laundry).

-- ---------------------------------------------------------------------------
-- 1) Prefixo da casa (3 letras maiúsculas, único)
-- ---------------------------------------------------------------------------
alter table public.lodges add column report_prefix text;
update public.lodges set report_prefix = case code
  when 'AMIENS' then 'AMS' when 'CONNOLLY' then 'CNL'
  else upper(rpad(left(regexp_replace(code, '[^A-Za-z]', '', 'g'), 3), 3, 'X')) end;
alter table public.lodges alter column report_prefix set not null;
alter table public.lodges add constraint lodges_report_prefix_format check (report_prefix ~ '^[A-Z]{3}$');
create unique index lodges_report_prefix_key on public.lodges (report_prefix);

-- Casa nova: sugere as 3 primeiras letras do código (o Admin pode trocar depois).
create or replace function public.lodge_report_prefix_default() returns trigger language plpgsql as $$
begin
  if new.report_prefix is null then
    new.report_prefix := upper(rpad(left(regexp_replace(new.code, '[^A-Za-z]', '', 'g'), 3), 3, 'X'));
  end if;
  return new;
end $$;
create trigger lodges_report_prefix_default before insert on public.lodges for each row execute function public.lodge_report_prefix_default();

create or replace function public.set_lodge_report_prefix(p_lodge uuid, p_prefix text) returns void
language plpgsql security definer set search_path = public as $$
declare v text := upper(trim(coalesce(p_prefix, '')));
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if v !~ '^[A-Z]{3}$' then raise exception 'invalid_prefix' using errcode = '22023'; end if;
  begin
    update public.lodges set report_prefix = v where id = p_lodge;
  exception when unique_violation then
    raise exception 'prefix_taken' using errcode = '23505';
  end;
  if not found then raise exception 'lodge_not_found' using errcode = 'P0002'; end if;
end $$;
revoke all on function public.set_lodge_report_prefix(uuid, text) from public, anon;
grant execute on function public.set_lodge_report_prefix(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Contador por casa e por dia (a linha trava durante a transação: dois pedidos simultâneos nunca recebem o mesmo número)
-- ---------------------------------------------------------------------------
create table public.report_counters (
  lodge_id uuid not null references public.lodges (id),
  day date not null,
  last_seq integer not null check (last_seq >= 1),
  primary key (lodge_id, day)
);
alter table public.report_counters enable row level security;
revoke all on public.report_counters from anon, authenticated;
create policy house_scope on public.report_counters as restrictive for select to authenticated using (lodge_id is null or public.can_see_lodge(lodge_id));

create or replace function public.next_report_code(p_lodge uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_day date := (now() at time zone 'Europe/Dublin')::date;
  v_prefix text;
  v_seq integer;
begin
  select report_prefix into v_prefix from public.lodges where id = p_lodge;
  if v_prefix is null then raise exception 'lodge_not_found' using errcode = 'P0002'; end if;
  insert into public.report_counters (lodge_id, day, last_seq) values (p_lodge, v_day, 1)
  on conflict (lodge_id, day) do update set last_seq = public.report_counters.last_seq + 1
  returning last_seq into v_seq;
  if v_seq > 999 then raise exception 'report_limit_reached' using errcode = '54000'; end if;
  return v_prefix || to_char(v_day, 'YYMMDD') || lpad(v_seq::text, 3, '0');
end $$;
revoke all on function public.next_report_code(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3) Código na entrada do Handover (imutável, único) e novos tipos de entrada
-- ---------------------------------------------------------------------------
alter table public.handover_entries add column report_code text;
create unique index handover_entries_report_code_key on public.handover_entries (report_code) where report_code is not null;

do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'public.handover_entries'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%laundry%';
  if c is null then raise exception 'constraint de kind não encontrada'; end if;
  execute format('alter table public.handover_entries drop constraint %I', c);
end $$;
alter table public.handover_entries add constraint handover_entries_kind_check check (kind = any (array[
  'note', 'round', 'maintenance', 'warning', 'laundry', 'shift', 'bed_cancel', 'bed_out', 'out_withdrawn', 'fw_deactivated', 'fridge_alert']));

create or replace function public.report_code_immutable() returns trigger language plpgsql as $$
begin
  if old.report_code is not null and new.report_code is distinct from old.report_code then
    raise exception 'report_code_immutable' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger handover_report_code_immutable before update on public.handover_entries for each row execute function public.report_code_immutable();

create or replace function public.insert_handover_entry(p_lodge uuid, p_kind text, p_body text, p_occurred_at timestamptz, p_mentions jsonb,
  p_late_reason text default null, p_round_day date default null, p_round_slot text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_m jsonb;
  v_code text;
begin
  if not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  v_code := case when p_kind in ('note', 'maintenance', 'warning', 'bed_cancel', 'bed_out', 'out_withdrawn', 'fw_deactivated', 'fridge_alert')
                 then public.next_report_code(p_lodge) end;
  insert into public.handover_entries (lodge_id, kind, body, occurred_at, operational_day, round_slot, author_id, late_reason, report_code)
  values (p_lodge, p_kind, trim(p_body), p_occurred_at, coalesce(p_round_day, public.operational_day(p_occurred_at)),
          p_round_slot, public.current_staff_id(), p_late_reason, v_code)
  returning id into v_id;
  for v_m in select * from jsonb_array_elements(coalesce(p_mentions, '[]'::jsonb)) loop
    insert into public.handover_mentions (entry_id, resident_id, staff_id)
    values (v_id, nullif(v_m ->> 'resident_id', '')::uuid, nullif(v_m ->> 'staff_id', '')::uuid);
  end loop;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 4) Parâmetros novos (Settings): janela do "usar report existente" e redigitar o código do Warning
-- ---------------------------------------------------------------------------
insert into public.parameters (key, value) values ('reports.reuse_window_days', '7'), ('warnings.require_code_retype', 'true');
do $$
declare d text; r oid;
begin
  r := 'public.set_system_parameter(text, jsonb)'::regprocedure;
  d := pg_get_functiondef(r);
  if position(E'  else\n    raise exception ''unknown_parameter''' in d) = 0 then raise exception 'ponto de patch de set_system_parameter não encontrado'; end if;
  d := replace(d, E'  else\n    raise exception ''unknown_parameter''', E'  elsif p_key = ''reports.reuse_window_days'' then
    if jsonb_typeof(p_value) <> ''number'' then raise exception ''invalid_parameter'' using errcode = ''22023''; end if;
    v_n := (p_value #>> ''{}'')::numeric;
    if v_n <> trunc(v_n) or v_n < 1 or v_n > 60 then raise exception ''invalid_parameter'' using errcode = ''22023''; end if;
    v_value := to_jsonb(v_n::int);
  elsif p_key = ''warnings.require_code_retype'' then
    if jsonb_typeof(p_value) <> ''boolean'' then raise exception ''invalid_parameter'' using errcode = ''22023''; end if;
  else
    raise exception ''unknown_parameter''');
  execute d;
end $$;

-- ---------------------------------------------------------------------------
-- 5) Warning: código, redigitar para confirmar, "usar um report que já existe"
-- ---------------------------------------------------------------------------
alter table public.warnings
  add column code_confirmed_at timestamptz,
  add column code_confirmed_by uuid references public.staff (id),
  add column deactivation_entry_id uuid references public.handover_entries (id);

drop function public.record_warning(uuid, text, text);
create or replace function public.record_warning(p_stay uuid, p_type text, p_note text, p_report uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_stay public.stays;
  v_entry uuid;
  v_rep public.handover_entries;
  v_id uuid;
  v_label text := case p_type when 'warning' then 'Warning' when 'final_warning' then 'Final Warning' end;
  v_window integer := coalesce((public.param_value('reports.reuse_window_days') #>> '{}')::int, 7);
  v_retype boolean := coalesce((public.param_value('warnings.require_code_retype') #>> '{}')::boolean, true);
begin
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or v_stay.status = 'ended' then raise exception 'stay_not_open' using errcode = '22023'; end if;
  if public.current_staff_id() is null or not public.can_write_lodge(v_stay.lodge_id) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  if v_label is null then raise exception 'invalid_warning_type' using errcode = '22023'; end if;
  if p_type = 'final_warning' and exists (select 1 from public.warnings where stay_id = p_stay and type = 'final_warning' and active) then
    raise exception 'final_warning_active' using errcode = '23505';
  end if;
  if p_report is not null then
    select * into v_rep from public.handover_entries where id = p_report;
    if not found or v_rep.lodge_id <> v_stay.lodge_id or v_rep.status <> 'active' or v_rep.report_code is null
       or v_rep.created_at < now() - make_interval(days => v_window) then
      raise exception 'invalid_report' using errcode = '22023';
    end if;
    v_entry := p_report;
    insert into public.handover_mentions (entry_id, resident_id)
    select v_entry, v_stay.resident_id
    where not exists (select 1 from public.handover_mentions m where m.entry_id = v_entry and m.resident_id = v_stay.resident_id);
  else
    v_entry := public.insert_handover_entry(v_stay.lodge_id, 'warning',
      v_label || coalesce(': ' || nullif(trim(p_note), ''), ''), now(), jsonb_build_array(jsonb_build_object('resident_id', v_stay.resident_id)));
  end if;
  insert into public.warnings (resident_id, stay_id, lodge_id, type, note, handover_entry_id, issued_by, code_confirmed_at, code_confirmed_by)
  values (v_stay.resident_id, p_stay, v_stay.lodge_id, p_type, nullif(trim(p_note), ''), v_entry, public.current_staff_id(),
          case when v_retype then null else now() end, case when v_retype then null else public.current_staff_id() end)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.record_warning(uuid, text, text, uuid) from public, anon;
grant execute on function public.record_warning(uuid, text, text, uuid) to authenticated;

create or replace function public.warning_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (kind, audience, lodge_id, resident_id, payload)
  values ('warning_recorded', 'management', new.lodge_id, new.resident_id,
          jsonb_build_object('warning_id', new.id, 'type', new.type,
                             'name', (select first_name || ' ' || last_name from public.residents where id = new.resident_id),
                             'entry_id', new.handover_entry_id,
                             'report_code', (select report_code from public.handover_entries where id = new.handover_entry_id)));
  return new;
end $$;

create or replace function public.warning_report(p_warning uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare w public.warnings; v_code text;
begin
  select * into w from public.warnings where id = p_warning;
  if not found then raise exception 'warning_not_found' using errcode = 'P0002'; end if;
  if not public.is_active_staff() or not public.can_see_lodge(w.lodge_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  select report_code into v_code from public.handover_entries where id = w.handover_entry_id;
  return jsonb_build_object('warning_id', w.id, 'entry_id', w.handover_entry_id, 'report_code', v_code, 'resident_id', w.resident_id,
                            'confirmed', w.code_confirmed_at is not null, 'needs_confirmation', w.code_confirmed_at is null);
end $$;
revoke all on function public.warning_report(uuid) from public, anon;
grant execute on function public.warning_report(uuid) to authenticated;

create or replace function public.confirm_warning_code(p_warning uuid, p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare w public.warnings; v_code text;
begin
  select * into w from public.warnings where id = p_warning for update;
  if not found then raise exception 'warning_not_found' using errcode = 'P0002'; end if;
  if public.current_staff_id() is null or not public.can_write_lodge(w.lodge_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if w.code_confirmed_at is not null then return; end if;
  select report_code into v_code from public.handover_entries where id = w.handover_entry_id;
  if upper(trim(coalesce(p_code, ''))) <> v_code then raise exception 'code_mismatch' using errcode = '22023'; end if;
  update public.warnings set code_confirmed_at = now(), code_confirmed_by = public.current_staff_id() where id = p_warning;
end $$;
revoke all on function public.confirm_warning_code(uuid, text) from public, anon;
grant execute on function public.confirm_warning_code(uuid, text) to authenticated;

drop function public.deactivate_final_warning(uuid, text);
create or replace function public.deactivate_final_warning(p_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  w public.warnings;
  v_name text;
  v_orig text;
  v_entry uuid;
begin
  if not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason_required' using errcode = '22023'; end if;
  select * into w from public.warnings where id = p_id and type = 'final_warning' and active for update;
  if not found then raise exception 'warning_not_active' using errcode = '22023'; end if;
  select first_name || ' ' || last_name into v_name from public.residents where id = w.resident_id;
  select report_code into v_orig from public.handover_entries where id = w.handover_entry_id;
  update public.warnings
     set active = false, deactivated_by = public.current_staff_id(), deactivated_at = now(), deactivation_reason = trim(p_reason)
   where id = p_id;
  v_entry := public.insert_handover_entry(w.lodge_id, 'fw_deactivated',
    'Final Warning deactivated: ' || v_name || ' — ' || trim(p_reason) || ' (ref ' || coalesce(v_orig, '?') || ')', now(),
    jsonb_build_array(jsonb_build_object('resident_id', w.resident_id)));
  update public.warnings set deactivation_entry_id = v_entry where id = p_id;
  return jsonb_build_object('entry_id', v_entry, 'report_code', (select report_code from public.handover_entries where id = v_entry), 'original_code', v_orig);
end $$;
revoke all on function public.deactivate_final_warning(uuid, text) from public, anon;
grant execute on function public.deactivate_final_warning(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6) Cancelar cama, efetivar saída e retirar saída: cada um gera a própria entrada com código
-- ---------------------------------------------------------------------------
drop function public.decide_out(uuid, text);
create or replace function public.decide_out(p_stay uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_stay public.stays; v_name text; v_entry uuid;
begin
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or v_stay.status <> 'active' then raise exception 'stay_not_active' using errcode = '22023'; end if;
  if not public.can_write_lodge(v_stay.lodge_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason_required' using errcode = '22023'; end if;
  select first_name || ' ' || last_name into v_name from public.residents where id = v_stay.resident_id;
  update public.stays set status = 'out_pending', out_decided_at = now(), out_decided_by = public.current_staff_id(), out_reason = trim(p_reason)
   where id = p_stay;
  v_entry := public.insert_handover_entry(v_stay.lodge_id, 'bed_cancel', 'Bed cancelled: ' || v_name || ' — ' || trim(p_reason), now(),
    jsonb_build_array(jsonb_build_object('resident_id', v_stay.resident_id)));
  return jsonb_build_object('entry_id', v_entry, 'report_code', (select report_code from public.handover_entries where id = v_entry));
end $$;
revoke all on function public.decide_out(uuid, text) from public, anon;
grant execute on function public.decide_out(uuid, text) to authenticated;

drop function public.effect_out(uuid, timestamptz);
create or replace function public.effect_out(p_stay uuid, p_ended_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_stay public.stays; v_at timestamptz := coalesce(p_ended_at, now()); v_name text; v_entry uuid;
begin
  if not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or v_stay.status = 'ended' then raise exception 'stay_not_open' using errcode = '22023'; end if;
  if v_at < v_stay.admitted_at or v_at > now() + interval '5 minutes' then raise exception 'invalid_out_time' using errcode = '22023'; end if;
  select first_name || ' ' || last_name into v_name from public.residents where id = v_stay.resident_id;
  update public.stays
     set status = 'ended', ended_at = v_at, ended_by = public.current_staff_id(), end_reason = 'out',
         out_decided_at = coalesce(out_decided_at, now()), out_decided_by = coalesce(out_decided_by, public.current_staff_id()),
         out_reason = coalesce(out_reason, 'Out')
   where id = p_stay;
  v_entry := public.insert_handover_entry(v_stay.lodge_id, 'bed_out', 'Out: ' || v_name, now(),
    jsonb_build_array(jsonb_build_object('resident_id', v_stay.resident_id)));
  return jsonb_build_object('entry_id', v_entry, 'report_code', (select report_code from public.handover_entries where id = v_entry));
end $$;
revoke all on function public.effect_out(uuid, timestamptz) from public, anon;
grant execute on function public.effect_out(uuid, timestamptz) to authenticated;

drop function public.withdraw_out(uuid);
create or replace function public.withdraw_out(p_stay uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_stay public.stays; v_name text; v_entry uuid;
begin
  select * into v_stay from public.stays where id = p_stay for update;
  if not found or v_stay.status <> 'out_pending' then raise exception 'stay_not_out_pending' using errcode = '22023'; end if;
  if not (public.is_management() or v_stay.out_decided_by = public.current_staff_id()) then raise exception 'not_authorised' using errcode = '42501'; end if;
  select first_name || ' ' || last_name into v_name from public.residents where id = v_stay.resident_id;
  update public.stays set status = 'active', out_decided_at = null, out_decided_by = null, out_reason = null where id = p_stay;
  v_entry := public.insert_handover_entry(v_stay.lodge_id, 'out_withdrawn', 'Out withdrawn: ' || v_name, now(),
    jsonb_build_array(jsonb_build_object('resident_id', v_stay.resident_id)));
  return jsonb_build_object('entry_id', v_entry, 'report_code', (select report_code from public.handover_entries where id = v_entry));
end $$;
revoke all on function public.withdraw_out(uuid) from public, anon;
grant execute on function public.withdraw_out(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7) Geladeira fora da faixa: uma entrada com código por leitura + ponto de atenção até voltar à faixa (ou "Tratado")
-- ---------------------------------------------------------------------------
alter table public.fridge_readings
  add column handover_entry_id uuid references public.handover_entries (id),
  add column alert_status text check (alert_status in ('open', 'handled')),
  add column alert_handled_at timestamptz,
  add column alert_handled_by uuid references public.staff (id),
  add column alert_handled_note text;
create index fridge_readings_open_alert_idx on public.fridge_readings (lodge_id) where alert_status = 'open';

create or replace function public.record_fridge_reading(p_fridge uuid, p_temperature numeric, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_f public.fridges; v_range jsonb; v_min numeric; v_max numeric; v_out boolean; v_id uuid; v_entry uuid; v_code text;
begin
  select * into v_f from public.fridges where id = p_fridge and active;
  if not found then raise exception 'fridge_not_found' using errcode = 'P0002'; end if;
  if public.current_staff_id() is null or not public.can_write_lodge(v_f.lodge_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_temperature is null then raise exception 'temperature_required' using errcode = '22023'; end if;
  if p_temperature < -40 or p_temperature > 40 then raise exception 'invalid_temperature' using errcode = '22023'; end if;
  v_range := public.param_value('fridge.range_celsius', v_f.lodge_id);
  v_min := coalesce((v_range ->> 'min')::numeric, 0);
  v_max := coalesce((v_range ->> 'max')::numeric, 5);
  v_out := p_temperature < v_min or p_temperature > v_max;
  insert into public.fridge_readings (lodge_id, fridge_id, temperature, range_min, range_max, out_of_range, note, recorded_by)
  values (v_f.lodge_id, v_f.id, round(p_temperature, 1), v_min, v_max, v_out, nullif(trim(p_note), ''), public.current_staff_id())
  returning id into v_id;
  if v_out then
    v_entry := public.insert_handover_entry(v_f.lodge_id, 'fridge_alert',
      'Fridge out of range: ' || v_f.name || ' at ' || round(p_temperature, 1)::text || ' °C (range ' || v_min::text || '–' || v_max::text || ' °C)', now(), '[]'::jsonb);
    update public.fridge_readings set handover_entry_id = v_entry, alert_status = 'open' where id = v_id;
    select report_code into v_code from public.handover_entries where id = v_entry;
    insert into public.notifications (kind, audience, lodge_id, payload)
    values ('fridge_out_of_range', 'management', v_f.lodge_id,
            jsonb_build_object('reading_id', v_id, 'temperature', round(p_temperature, 1), 'min', v_min, 'max', v_max,
                               'fridge_id', v_f.id, 'fridge_name', v_f.name, 'entry_id', v_entry, 'report_code', v_code));
  else
    update public.fridge_readings
       set alert_status = 'handled', alert_handled_at = now(), alert_handled_note = 'Back in range'
     where fridge_id = v_f.id and alert_status = 'open';
  end if;
  perform public.auto_sign_task(v_f.lodge_id, 'fridge_temperature');
  return v_id;
end $$;

-- Corrigir a leitura para dentro da faixa também encerra o ponto de atenção.
create or replace function public.correct_fridge_reading(p_id uuid, p_temperature numeric, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_r public.fridge_readings;
begin
  select * into v_r from public.fridge_readings where id = p_id for update;
  if not found then raise exception 'reading_not_found' using errcode = 'P0002'; end if;
  if public.current_staff_id() is null or not public.can_write_lodge(v_r.lodge_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if not public.is_management() and (v_r.recorded_by <> public.current_staff_id() or v_r.recorded_at < now() - public.correction_window()) then
    raise exception 'correction_window_closed' using errcode = '42501';
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason_required' using errcode = '22023'; end if;
  if p_temperature is null then raise exception 'temperature_required' using errcode = '22023'; end if;
  if p_temperature < -40 or p_temperature > 40 then raise exception 'invalid_temperature' using errcode = '22023'; end if;
  update public.fridge_readings
     set temperature = round(p_temperature, 1),
         out_of_range = p_temperature < range_min or p_temperature > range_max,
         corrected_at = now(), corrected_by = public.current_staff_id(), correction_reason = trim(p_reason),
         alert_status = case when alert_status = 'open' and not (p_temperature < range_min or p_temperature > range_max) then 'handled' else alert_status end,
         alert_handled_at = case when alert_status = 'open' and not (p_temperature < range_min or p_temperature > range_max) then now() else alert_handled_at end,
         alert_handled_note = case when alert_status = 'open' and not (p_temperature < range_min or p_temperature > range_max) then 'Corrected: ' || trim(p_reason) else alert_handled_note end
   where id = p_id;
end $$;

create or replace function public.handle_fridge_alert(p_reading uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v_r public.fridge_readings;
begin
  select * into v_r from public.fridge_readings where id = p_reading for update;
  if not found then raise exception 'reading_not_found' using errcode = 'P0002'; end if;
  if public.current_staff_id() is null or not public.can_write_lodge(v_r.lodge_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'note_required' using errcode = '22023'; end if;
  if v_r.alert_status is distinct from 'open' then raise exception 'alert_not_open' using errcode = '22023'; end if;
  update public.fridge_readings
     set alert_status = 'handled', alert_handled_at = now(), alert_handled_by = public.current_staff_id(), alert_handled_note = trim(p_note)
   where id = p_reading;
end $$;
revoke all on function public.handle_fridge_alert(uuid, text) from public, anon;
grant execute on function public.handle_fridge_alert(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8) Manutenção e nota com tag: o código vai na resposta e na notificação (sem entrada duplicada)
-- ---------------------------------------------------------------------------
do $$
declare d text; r oid; a text; b text;
begin
  r := 'public.create_maintenance(uuid, text, text, text, uuid)'::regprocedure;
  d := pg_get_functiondef(r);
  for a, b in select * from (values
    ('''duplicate'', true)', '''duplicate'', true, ''report_code'', (select report_code from public.handover_entries where id = v_existing.handover_entry_id))'),
    ('''priority'', p_priority)', '''priority'', p_priority, ''report_code'', (select report_code from public.handover_entries where id = v_entry))'),
    ('''duplicate'', false)', '''duplicate'', false, ''report_code'', (select report_code from public.handover_entries where id = v_entry))')
  ) as t(x, y) loop
    if position(a in d) = 0 then raise exception 'ponto de patch de create_maintenance não encontrado: %', a; end if;
    d := replace(d, a, b);
  end loop;
  execute d;

  r := 'public.add_handover_note(uuid, text, timestamp with time zone, jsonb, text, uuid, uuid[], uuid[])'::regprocedure;
  d := pg_get_functiondef(r);
  a := '''excerpt'', left(trim(p_body), 140))';
  if position(a in d) = 0 then raise exception 'ponto de patch de add_handover_note não encontrado'; end if;
  d := replace(d, a, '''excerpt'', left(trim(p_body), 140), ''report_code'', (select report_code from public.handover_entries where id = v_id))');
  execute d;
end $$;

-- ---------------------------------------------------------------------------
-- 9) Consultas: buscar por código, reports recentes (para "usar um report que já existe") e pontos de atenção
-- ---------------------------------------------------------------------------
create or replace function public.report_by_code(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v text := upper(trim(coalesce(p_code, ''))); e public.handover_entries;
begin
  if not public.is_active_staff() or v !~ '^[A-Z]{3}[0-9]{9}$' then return null; end if;
  select * into e from public.handover_entries where report_code = v;
  if not found or not public.can_see_lodge(e.lodge_id) then return null; end if;
  return jsonb_build_object('entry_id', e.id, 'lodge_id', e.lodge_id, 'operational_day', e.operational_day, 'kind', e.kind,
    'status', e.status, 'report_code', e.report_code, 'body', e.body,
    'resident_ids', coalesce((select jsonb_agg(distinct m.resident_id) from public.handover_mentions m where m.entry_id = e.id and m.resident_id is not null), '[]'::jsonb));
end $$;
revoke all on function public.report_by_code(text) from public, anon;
grant execute on function public.report_by_code(text) to authenticated;

create or replace function public.recent_reports(p_lodge uuid)
returns table (id uuid, report_code text, kind text, body text, occurred_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select e.id, e.report_code, e.kind, e.body, e.occurred_at, e.created_at
  from public.handover_entries e
  where public.is_active_staff() and public.can_see_lodge(p_lodge)
    and e.lodge_id = p_lodge and e.report_code is not null and e.status = 'active'
    and e.created_at >= now() - make_interval(days => coalesce((public.param_value('reports.reuse_window_days') #>> '{}')::int, 7))
  order by e.created_at desc
  limit 100
$$;
revoke all on function public.recent_reports(uuid) from public, anon;
grant execute on function public.recent_reports(uuid) to authenticated;

create or replace function public.attention_items(p_lodge uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_active_staff() or not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return jsonb_build_object(
    'unconfirmed_warnings', coalesce((select jsonb_agg(jsonb_build_object('warning_id', w.id, 'resident_id', w.resident_id,
        'resident_name', r.first_name || ' ' || r.last_name, 'report_code', e.report_code, 'entry_id', e.id, 'type', w.type,
        'issued_at', w.issued_at) order by w.issued_at)
      from public.warnings w join public.residents r on r.id = w.resident_id join public.handover_entries e on e.id = w.handover_entry_id
      where w.lodge_id = p_lodge and w.code_confirmed_at is null), '[]'::jsonb),
    'fridge_alerts', coalesce((select jsonb_agg(jsonb_build_object('reading_id', fr.id, 'fridge_name', f.name, 'temperature', fr.temperature,
        'report_code', e.report_code, 'entry_id', e.id, 'recorded_at', fr.recorded_at) order by fr.recorded_at)
      from public.fridge_readings fr join public.fridges f on f.id = fr.fridge_id join public.handover_entries e on e.id = fr.handover_entry_id
      where fr.lodge_id = p_lodge and fr.alert_status = 'open'), '[]'::jsonb));
end $$;
revoke all on function public.attention_items(uuid) from public, anon;
grant execute on function public.attention_items(uuid) to authenticated;
