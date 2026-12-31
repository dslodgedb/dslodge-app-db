-- Controle dos registros (31/12): editar, cancelar e excluir ausências, Daily Tasks, Warnings e manutenção;
-- as duas casas ficam separadas e dividem só a lista de ex-residentes.

-- Comum: motivo da exclusão no Audit e entrada do Handover anulada junto -------------------------------
create or replace function public.audit_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_reason text := nullif(current_setting('app.delete_reason', true), '');
begin
  if tg_op = 'UPDATE' and (v_old - 'version') = (v_new - 'version') then
    return new;
  end if;
  if tg_op = 'DELETE' and v_reason is not null then v_new := jsonb_build_object('delete_reason', v_reason); end if;
  insert into public.audit_log (actor_user_id, actor_staff_id, action, table_name, record_id, old_data, new_data)
  values (
    auth.uid(),
    public.current_staff_id(),
    tg_op,
    tg_table_name,
    coalesce(v_new ->> 'id', v_old ->> 'id'),
    v_old,
    v_new
  );
  return coalesce(new, old);
end
$function$;

create function public.start_delete(p_reason text)
returns void
language plpgsql
set search_path = public
as $$
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason_required' using errcode = '22023'; end if;
  perform set_config('app.delete_reason', trim(p_reason), true);
end $$;
revoke all on function public.start_delete(text) from public, anon, authenticated;

create function public.void_entry_with(p_entry uuid, p_kind text, p_reason text)
returns void
language sql
set search_path = public
as $$
  -- Só a entrada criada pelo próprio registro: um report reaproveitado (outro tipo) fica como está.
  update public.handover_entries
     set status = 'voided', void_reason = p_reason, voided_by = public.current_staff_id(), voided_at = now()
   where id = p_entry and kind = p_kind and status = 'active'
$$;
revoke all on function public.void_entry_with(uuid, text, text) from public, anon, authenticated;

create function public.delete_notifications_of(p_key text, p_id uuid)
returns void
language sql
set search_path = public
as $$
  delete from public.notification_reads where notification_id in (select id from public.notifications where payload ->> p_key = p_id::text);
  delete from public.notifications where payload ->> p_key = p_id::text;
$$;
revoke all on function public.delete_notifications_of(text, uuid) from public, anon, authenticated;

-- 1) Ausências ----------------------------------------------------------------------------------------
alter table public.absences
  add column cancelled_at timestamptz,
  add column cancelled_by uuid references public.staff(id),
  add column cancel_reason text;

create or replace function public.residents_without_evidence(p_lodge uuid, p_day date, p_at timestamp with time zone)
 RETURNS TABLE(stay_id uuid, resident_id uuid, first_name text, last_name text, room_kind room_kind, room_code text, bed_number integer, bed_label text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
begin
  if not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return query select st.id, st.resident_id, res.first_name, res.last_name, rm.kind, rm.code, b.number, b.label
  from public.stays st
  join public.residents res on res.id = st.resident_id
  join public.beds b on b.id = st.bed_id
  join public.rooms rm on rm.id = b.room_id
  where st.lodge_id = p_lodge
    and st.admitted_at < p_at and (st.ended_at is null or st.ended_at >= p_at)
    and not exists (select 1 from public.resident_evidence(st.resident_id, p_day))
    and not exists (
      select 1 from public.absences a
      where a.resident_id = st.resident_id and a.cancelled_at is null
        and a.starts_at < least(p_at, public.operational_day_end(p_day))
        and public.absence_effective_end(a) > public.operational_day_start(p_day))
    and not exists (
      select 1 from public.no_shows n
      where n.resident_id = st.resident_id and n.operational_day = p_day and n.status = 'confirmed')
  order by rm.sort_order, rm.code, b.number;
end
$function$;

create function public.absence_to_change(p_id uuid)
returns public.absences
language plpgsql
set search_path = public
as $$
declare v_a public.absences;
begin
  select * into v_a from public.absences where id = p_id for update;
  if not found then raise exception 'absence_not_found' using errcode = 'P0002'; end if;
  if public.current_staff_id() is null or not public.can_write_lodge((select lodge_id from public.stays where id = v_a.stay_id)) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  return v_a;
end $$;
revoke all on function public.absence_to_change(uuid) from public, anon, authenticated;

create function public.update_absence(p_id uuid, p_starts_at timestamptz, p_expected_return_at timestamptz, p_returned_at timestamptz, p_notes text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_a public.absences := public.absence_to_change(p_id);
begin
  if v_a.cancelled_at is not null then raise exception 'absence_cancelled' using errcode = '22023'; end if;
  if p_starts_at is null or p_expected_return_at is null or p_expected_return_at <= p_starts_at or p_returned_at < p_starts_at then
    raise exception 'invalid_absence_period' using errcode = '22023';
  end if;
  if p_returned_at > now() + interval '5 minutes' then raise exception 'invalid_return_time' using errcode = '22023'; end if;
  if p_returned_at is null and v_a.ended_at is not null and exists (select 1 from public.stays where id = v_a.stay_id and status = 'ended') then
    raise exception 'stay_not_open' using errcode = '22023';
  end if;
  if exists (select 1 from public.absences a where a.stay_id = v_a.stay_id and a.id <> p_id and a.ended_at is null
               and tstzrange(a.starts_at, a.expected_return_at) && tstzrange(p_starts_at, coalesce(p_returned_at, p_expected_return_at))) then
    raise exception 'absence_overlaps' using errcode = '23P01';
  end if;
  update public.absences
     set starts_at = p_starts_at, expected_return_at = p_expected_return_at, notes = nullif(trim(p_notes), ''),
         ended_at = p_returned_at,
         ended_by = case when p_returned_at is null then null when p_returned_at = v_a.ended_at then v_a.ended_by else public.current_staff_id() end
   where id = p_id;
end $$;

create function public.cancel_absence(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_a public.absences := public.absence_to_change(p_id);
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason_required' using errcode = '22023'; end if;
  if v_a.cancelled_at is not null then raise exception 'absence_cancelled' using errcode = '22023'; end if;
  if v_a.ended_at is not null then raise exception 'absence_already_ended' using errcode = '22023'; end if;
  -- Encerrada no próprio início: deixa de proteger a cama em qualquer consulta.
  update public.absences
     set ended_at = starts_at, ended_by = public.current_staff_id(),
         cancelled_at = now(), cancelled_by = public.current_staff_id(), cancel_reason = trim(p_reason)
   where id = p_id;
end $$;

create function public.delete_absence(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.start_delete(p_reason);
  delete from public.absences where id = p_id;
  if not found then raise exception 'absence_not_found' using errcode = 'P0002'; end if;
  perform set_config('app.delete_reason', '', true);
end $$;

-- 2) Daily Tasks --------------------------------------------------------------------------------------
alter table public.task_templates
  add column deleted_at timestamptz,
  add column deleted_by uuid references public.staff(id),
  add column delete_reason text;

create table public.task_dismissals (
  lodge_id uuid not null references public.lodges(id),
  operational_day date not null,
  shift text not null check (shift in ('day', 'night')),
  template_id uuid not null references public.task_templates(id),
  dismissed_by uuid not null references public.staff(id),
  dismissed_at timestamptz not null default now(),
  reason text not null,
  primary key (lodge_id, operational_day, shift, template_id)
);
create index task_dismissals_template_idx on public.task_dismissals (template_id, operational_day);
-- Só as funções leem e gravam.
alter table public.task_dismissals enable row level security;
revoke all on public.task_dismissals from public, anon, authenticated;
create policy house_scope on public.task_dismissals as restrictive for select to authenticated using (public.can_see_lodge(lodge_id));
create trigger audit_task_dismissals after insert or update or delete on public.task_dismissals for each row execute function public.audit_row();

create or replace function public.shift_tasks(p_lodge uuid, p_day date, p_shift text)
 RETURNS TABLE(kind text, task_id uuid, title jsonb, suggested_time text, staff_id uuid, due_at timestamp with time zone, sort_order integer, signatures jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
begin
  if not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return query select 'template', t.id, t.title, t.suggested_time, null::uuid, null::timestamptz, t.sort_order,
         coalesce((select jsonb_agg(jsonb_build_object('staff_id', s.staff_id, 'duty_function', s.duty_function, 'signed_at', s.signed_at) order by s.signed_at)
                   from public.task_signatures s
                   where s.template_id = t.id and s.lodge_id = p_lodge and s.operational_day = p_day and s.shift = p_shift), '[]'::jsonb)
  from public.task_templates t
  where public.is_active_staff() and t.lodge_id = p_lodge and t.shift = p_shift and t.active
    and (t.weekdays is null or public.iso_weekday(p_day) = any (t.weekdays))
    and t.created_at <= public.shift_end_of(p_day, p_shift)
    -- Excluída: só continua onde já foi assinada.
    and (t.deleted_at is null or exists (select 1 from public.task_signatures g
           where g.template_id = t.id and g.lodge_id = p_lodge and g.operational_day = p_day and g.shift = p_shift))
    and not exists (select 1 from public.task_dismissals z
           where z.template_id = t.id and z.lodge_id = p_lodge and z.operational_day = p_day and z.shift = p_shift)
  union all
  select 'extra', x.id, jsonb_build_object('pt-PT', x.title, 'en-IE', x.title, 'pl-PL', x.title), null, x.staff_id, x.due_at, 1000,
         coalesce((select jsonb_agg(jsonb_build_object('staff_id', s.staff_id, 'duty_function', s.duty_function, 'signed_at', s.signed_at) order by s.signed_at)
                   from public.task_signatures s where s.extra_id = x.id), '[]'::jsonb)
  from public.task_extras x
  where public.is_active_staff() and x.lodge_id = p_lodge and x.operational_day = p_day and x.shift = p_shift
    and x.cancelled_at is null
  order by 7, 4 nulls last;
end
$function$;

create or replace function public.set_task_template_active(p_id uuid, p_active boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  update public.task_templates set active = coalesce(p_active, false) where id = p_id and deleted_at is null;
  if not found then raise exception 'task_not_found' using errcode = 'P0002'; end if;
end
$function$;

create or replace function public.update_task_template(p_id uuid, p_shift text, p_weekdays integer[], p_title jsonb, p_suggested_time text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_shift not in ('day', 'night') then raise exception 'invalid_shift' using errcode = '22023'; end if;
  if p_title is null or coalesce(nullif(trim(coalesce(p_title ->> 'en-IE', p_title ->> 'pt-PT', p_title ->> 'pl-PL', '')), ''), '') = '' then
    raise exception 'invalid_title' using errcode = '22023';
  end if;
  update public.task_templates
     set shift = p_shift, weekdays = nullif(p_weekdays, '{}'), title = p_title,
         suggested_time = nullif(trim(coalesce(p_suggested_time, '')), '')
   where id = p_id and deleted_at is null;
  if not found then raise exception 'task_not_found' using errcode = 'P0002'; end if;
end
$function$;

create function public.dismiss_tasks(p_lodge uuid, p_items jsonb, p_reason text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_task uuid;
  v_day date;
  v_shift text;
  v_kind text;
  v_rows integer;
  v_count integer := 0;
begin
  if public.current_staff_id() is null or not public.is_management() or not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason_required' using errcode = '22023'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'task_not_found' using errcode = 'P0002'; end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    begin
      v_kind := v_item ->> 'kind'; v_shift := v_item ->> 'shift';
      v_task := (v_item ->> 'task_id')::uuid; v_day := (v_item ->> 'day')::date;
    exception when data_exception then raise exception 'task_not_found' using errcode = 'P0002';
    end;
    if v_kind = 'template' then
      if v_day is null or not isfinite(v_day) or v_shift is null or v_shift not in ('day', 'night')
         or not exists (select 1 from public.task_templates where id = v_task and lodge_id = p_lodge and deleted_at is null) then
        raise exception 'task_not_found' using errcode = 'P0002';
      end if;
      -- Mesma trava de sign_task: assinar e dispensar ao mesmo tempo não se cruzam.
      perform pg_advisory_xact_lock(hashtextextended(v_task::text || v_day::text || v_shift, 0));
      if exists (select 1 from public.task_signatures where template_id = v_task and lodge_id = p_lodge and operational_day = v_day and shift = v_shift) then
        raise exception 'task_already_signed' using errcode = '22023';
      end if;
      insert into public.task_dismissals (lodge_id, operational_day, shift, template_id, dismissed_by, reason)
      values (p_lodge, v_day, v_shift, v_task, public.current_staff_id(), trim(p_reason)) on conflict do nothing;
    elsif v_kind = 'extra' then
      if not exists (select 1 from public.task_extras where id = v_task and lodge_id = p_lodge) then raise exception 'task_not_found' using errcode = 'P0002'; end if;
      if exists (select 1 from public.task_signatures where extra_id = v_task) then raise exception 'task_already_signed' using errcode = '22023'; end if;
      update public.task_extras set cancelled_at = now(), cancelled_by = public.current_staff_id(), cancel_reason = trim(p_reason)
       where id = v_task and cancelled_at is null;
    else
      raise exception 'task_not_found' using errcode = 'P0002';
    end if;
    get diagnostics v_rows = row_count;
    v_count := v_count + v_rows;
  end loop;
  return v_count;
end $$;

create function public.delete_task_template(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason_required' using errcode = '22023'; end if;
  -- Marca em vez de apagar: as assinaturas antigas apontam para o modelo.
  update public.task_templates set deleted_at = now(), deleted_by = public.current_staff_id(), delete_reason = trim(p_reason)
   where id = p_id and deleted_at is null;
  if not found then raise exception 'task_not_found' using errcode = 'P0002'; end if;
end $$;

-- 3) Warnings -----------------------------------------------------------------------------------------
-- Warning cancelado sai da contagem e não pede mais o código. (Final Warning desativado já contava e continua.)
create or replace function public.current_stay_warnings(p_lodge uuid DEFAULT NULL::uuid)
 RETURNS TABLE(stay_id uuid, total integer, final_active boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
begin
  if not public.is_active_staff() or (p_lodge is not null and not public.can_see_lodge(p_lodge)) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  return query
    select s.id, count(*)::integer, bool_or(w.type = 'final_warning' and w.active)
    from public.stays s
    cross join lateral public.stay_chain_ids(s.id) as c(id)
    join public.warnings w on w.stay_id = c.id
    where (w.active or w.type = 'final_warning') and s.status <> 'ended' and (p_lodge is null or s.lodge_id = p_lodge) and public.can_see_lodge(s.lodge_id) and public.can_see_lodge(w.lodge_id)
    group by s.id;
end $function$;

create or replace function public.attention_items(p_lodge uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_active_staff() or not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return jsonb_build_object(
    'unconfirmed_warnings', coalesce((select jsonb_agg(jsonb_build_object('warning_id', w.id, 'resident_id', w.resident_id,
        'resident_name', r.first_name || ' ' || r.last_name, 'report_code', e.report_code, 'entry_id', e.id, 'type', w.type,
        'issued_at', w.issued_at) order by w.issued_at)
      from public.warnings w join public.residents r on r.id = w.resident_id join public.handover_entries e on e.id = w.handover_entry_id
      where w.lodge_id = p_lodge and w.active and w.code_confirmed_at is null and e.report_code is not null), '[]'::jsonb),
    'fridge_alerts', coalesce((select jsonb_agg(jsonb_build_object('reading_id', fr.id, 'fridge_name', f.name, 'temperature', fr.temperature,
        'report_code', e.report_code, 'entry_id', e.id, 'recorded_at', fr.recorded_at) order by fr.recorded_at)
      from public.fridge_readings fr join public.fridges f on f.id = fr.fridge_id join public.handover_entries e on e.id = fr.handover_entry_id
      where fr.lodge_id = p_lodge and fr.alert_status = 'open'), '[]'::jsonb));
end $function$;

create function public.warning_to_change(p_id uuid)
returns public.warnings
language plpgsql
set search_path = public
as $$
declare w public.warnings;
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into w from public.warnings where id = p_id for update;
  if not found then raise exception 'warning_not_found' using errcode = 'P0002'; end if;
  -- Mesma trava de record_warning: dois Final Warnings não ficam ativos juntos.
  perform 1 from public.stays where id = w.stay_id for update;
  return w;
end $$;
revoke all on function public.warning_to_change(uuid) from public, anon, authenticated;

create function public.other_final_warning(w public.warnings)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (select 1 from public.warnings o
    where o.id <> w.id and o.type = 'final_warning' and o.active
      and (o.stay_id in (select public.stay_chain_ids(w.stay_id)) or w.stay_id in (select public.stay_chain_ids(o.stay_id))))
$$;
revoke all on function public.other_final_warning(public.warnings) from public, anon, authenticated;

create function public.update_warning(p_id uuid, p_type text, p_note text, p_issued_at timestamptz)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w public.warnings := public.warning_to_change(p_id);
  v_note text := nullif(trim(p_note), '');
  v_label text := case p_type when 'warning' then 'Warning' when 'final_warning' then 'Final Warning' end;
begin
  if v_label is null then raise exception 'invalid_warning_type' using errcode = '22023'; end if;
  if p_issued_at is not null and (p_issued_at < '2020-01-01' or p_issued_at > now() + interval '5 minutes') then raise exception 'invalid_date' using errcode = '22023'; end if;
  if p_type = 'final_warning' and w.active and public.other_final_warning(w) then raise exception 'final_warning_active' using errcode = '23505'; end if;
  update public.warnings set type = p_type, note = v_note, issued_at = coalesce(p_issued_at, issued_at) where id = p_id;
  update public.handover_entries set body = v_label || coalesce(': ' || v_note, '')
   where id = w.handover_entry_id and kind = 'warning' and not exists (select 1 from public.warnings o where o.handover_entry_id = w.handover_entry_id and o.id <> p_id);
end $$;

create function public.cancel_warning(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare w public.warnings := public.warning_to_change(p_id);
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason_required' using errcode = '22023'; end if;
  if not w.active then raise exception 'warning_not_active' using errcode = '22023'; end if;
  if w.type = 'final_warning' then return public.deactivate_final_warning(p_id, p_reason); end if;
  update public.warnings set active = false, deactivated_by = public.current_staff_id(), deactivated_at = now(), deactivation_reason = trim(p_reason) where id = p_id;
  return '{}'::jsonb;
end $$;

create function public.reactivate_warning(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare w public.warnings := public.warning_to_change(p_id);
begin
  if w.active then raise exception 'warning_active' using errcode = '22023'; end if;
  if w.type = 'final_warning' and public.other_final_warning(w) then raise exception 'final_warning_active' using errcode = '23505'; end if;
  update public.warnings set active = true, deactivated_by = null, deactivated_at = null, deactivation_reason = null, deactivation_entry_id = null where id = p_id;
  -- O aviso "Final Warning deactivated" deixou de valer.
  perform public.void_entry_with(w.deactivation_entry_id, 'fw_deactivated', 'Final Warning reactivated');
end $$;

create function public.delete_warning(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare w public.warnings := public.warning_to_change(p_id);
begin
  perform public.start_delete(p_reason);
  delete from public.warnings where id = p_id;
  if not exists (select 1 from public.warnings where handover_entry_id = w.handover_entry_id) then
    perform public.void_entry_with(w.handover_entry_id, 'warning', 'Warning deleted: ' || trim(p_reason));
  end if;
  perform public.void_entry_with(w.deactivation_entry_id, 'fw_deactivated', 'Warning deleted: ' || trim(p_reason));
  perform public.delete_notifications_of('warning_id', p_id);
  perform set_config('app.delete_reason', '', true);
end $$;

-- 4) Manutenção ---------------------------------------------------------------------------------------
alter table public.maintenance_tickets drop constraint maintenance_tickets_status_check;
alter table public.maintenance_tickets add constraint maintenance_tickets_status_check
  check (status in ('open', 'in_progress', 'on_hold', 'resolved', 'reopened', 'cancelled'));
alter table public.maintenance_events drop constraint maintenance_events_kind_check;
alter table public.maintenance_events add constraint maintenance_events_kind_check
  check (kind in ('created', 'status', 'deadline', 'note', 'priority', 'edited', 'cancelled'));

create or replace function public.maintenance_set_status(p_ticket uuid, p_status text, p_deadline timestamp with time zone, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_t public.maintenance_tickets;
  v_post public.duty_posts := public.my_open_post();
  v_me uuid := public.current_staff_id();
  v_mgmt boolean := public.is_management();
begin
  select * into v_t from public.maintenance_tickets where id = p_ticket for update;
  if not found then raise exception 'ticket_not_found' using errcode = 'P0002'; end if;
  if p_status is not null and p_status not in ('open', 'in_progress', 'on_hold', 'resolved', 'reopened') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  -- Cancelado só volta por Reopen.
  if v_t.status = 'cancelled' and p_status is distinct from 'reopened' then raise exception 'ticket_cancelled' using errcode = '22023'; end if;
  if not v_mgmt then
    if not (coalesce(v_post.function = 'office' and v_post.lodge_id = v_t.lodge_id, false) or (public.current_staff_role() = 'station' and v_t.lodge_id is not distinct from public.house_scope())) then
      raise exception 'not_authorised' using errcode = '42501';
    end if;
    if p_deadline is not null or (p_status is not null and p_status <> 'resolved') then
      raise exception 'not_authorised' using errcode = '42501';
    end if;
  end if;

  if p_status is not null and p_status <> v_t.status then
    update public.maintenance_tickets
       set status = p_status,
           resolved_at = case when p_status = 'resolved' then now() end,
           resolved_by = case when p_status = 'resolved' then v_me end
     where id = p_ticket;
    insert into public.maintenance_events (ticket_id, kind, from_value, to_value, note, staff_id)
    values (p_ticket, 'status', v_t.status, p_status, nullif(trim(p_note), ''), v_me);
    p_note := null;
  end if;
  if p_deadline is not null and p_deadline is distinct from v_t.deadline_at then
    update public.maintenance_tickets set deadline_at = p_deadline where id = p_ticket;
    insert into public.maintenance_events (ticket_id, kind, from_value, to_value, note, staff_id)
    values (p_ticket, 'deadline', v_t.deadline_at::text, p_deadline::text, nullif(trim(p_note), ''), v_me);
    p_note := null;
  end if;
  if nullif(trim(p_note), '') is not null then
    insert into public.maintenance_events (ticket_id, kind, note, staff_id) values (p_ticket, 'note', trim(p_note), v_me);
  end if;
end
$function$;

create or replace function public.maintenance_list(p_lodge uuid)
 RETURNS TABLE(id uuid, lodge_id uuid, location text, description text, priority text, status text, deadline_at timestamp with time zone, created_at timestamp with time zone, created_by uuid, resolved_at timestamp with time zone, overdue boolean, last_event_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
begin
    if not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return query select t.id, t.lodge_id, t.location, t.description, t.priority, t.status, t.deadline_at, t.created_at, t.created_by, t.resolved_at,
         t.status not in ('resolved', 'cancelled') and t.deadline_at < now(),
         (select max(e.at) from public.maintenance_events e where e.ticket_id = t.id)
  from public.maintenance_tickets t
  where public.is_active_staff() and (p_lodge is null or t.lodge_id = p_lodge)
  order by (t.status in ('resolved', 'cancelled')), t.deadline_at;
end
$function$;

create or replace function public.maintenance_reminders()
 RETURNS TABLE(id uuid, lodge_id uuid, location text, description text, priority text, status text, deadline_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with p as (select make_interval(hours => coalesce((public.param_value('maintenance.reminder_hours') #>> '{}')::integer, 24)) as h)
  select t.id, t.lodge_id, t.location, t.description, t.priority, t.status, t.deadline_at
  from public.maintenance_tickets t, p
  where public.is_management()
    and t.status not in ('resolved', 'cancelled') and t.deadline_at < now()
    and coalesce((select max(e.at) from public.maintenance_events e where e.ticket_id = t.id), t.created_at)
        < greatest(t.deadline_at, now() - p.h)
    and not exists (
      select 1 from public.maintenance_reminder_snoozes z
      where z.ticket_id = t.id and z.staff_id = public.current_staff_id() and z.snoozed_at > now() - p.h)
  order by t.deadline_at
$function$;

create or replace function public.pending_counts(p_lodge uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
begin
    if not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return (select case when not public.is_active_staff() then null else jsonb_build_object(
    'tasks', (select count(*) from public.pending_tasks(p_lodge)),
    'maintenance', (select count(*) from public.maintenance_tickets t where t.lodge_id = p_lodge and t.status not in ('resolved', 'cancelled')),
    'absences', (select count(*) from public.overdue_absences(p_lodge)),
    'checks', cardinality(public.pending_slots(p_lodge, public.operational_day(now()), now())),
    'rounds', cardinality(public.pending_rounds(p_lodge)),
    'no_shows', (select count(*) from public.residents_without_evidence(p_lodge, public.operational_day(now()) - 1,
                                                                     public.operational_day_end(public.operational_day(now()) - 1)))
  ) end);
end
$function$;

create or replace function public.home_dashboard(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_today date := public.operational_day(now());
  v_to date := coalesce(p_to, v_today);
  v_from date := coalesce(p_from, coalesce(p_to, v_today) - 13);
  v_series jsonb;
  v_vis uuid[];
begin
  if not public.is_active_staff() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if not isfinite(v_from) or not isfinite(v_to) or v_to < v_from or v_to - v_from > 365 or v_from < date '2020-01-01' or v_to > v_today + 31 then
    raise exception 'invalid_period' using errcode = '22023';
  end if;
  select coalesce(array_agg(l.id), '{}'::uuid[]) into v_vis from public.lodges l where public.can_see_lodge(l.id);
  select jsonb_agg(jsonb_build_object(
        'day', d::date,
        'admissions', (select count(*) from public.stays s where s.lodge_id = any (v_vis) and s.transfer_from_stay_id is null and s.admitted_at >= public.operational_day_start(d::date) and s.admitted_at < public.operational_day_end(d::date)),
        'outs', (select count(*) from public.stays s where s.lodge_id = any (v_vis) and s.end_reason = 'out' and s.ended_at >= public.operational_day_start(d::date) and s.ended_at < public.operational_day_end(d::date)),
        'no_shows', (select count(*) from public.no_shows n where n.lodge_id = any (v_vis) and n.status = 'confirmed' and n.operational_day = d::date),
        'maintenance', (select count(*) from public.maintenance_tickets t where t.lodge_id = any (v_vis) and t.created_at >= public.operational_day_start(d::date) and t.created_at < public.operational_day_end(d::date)),
        'occupied', (select count(*) from public.stays s where s.lodge_id = any (v_vis) and s.admitted_at <= least(public.slot_instant(d::date, '23:00'), now()) and (s.ended_at is null or s.ended_at > least(public.slot_instant(d::date, '23:00'), now())))
      ) order by d) into v_series
  from generate_series(v_from, v_to, interval '1 day') d;
  return jsonb_build_object(
    'period', jsonb_build_object('from', v_from, 'to', v_to),
    'lodges', (select jsonb_agg(jsonb_build_object(
        'lodge_id', l.id,
        'beds_total', (select count(*) from public.beds b join public.rooms r on r.id = b.room_id where r.lodge_id = l.id and b.active and r.active),
        'out_of_use', (select count(*) from public.beds b join public.rooms r on r.id = b.room_id where r.lodge_id = l.id and b.active and r.active and b.status <> 'in_use'),
        -- cama com cancelamento decidido já conta como livre; o residente aparece em out_pending
        'present', (select count(*) from public.stays_present_at(l.id, now())),
        'occupied', (select count(*) from public.stays_present_at(l.id, now()) p join public.stays s on s.id = p.id where s.status <> 'out_pending'),
        'out_pending', (select count(*) from public.stays s where s.lodge_id = l.id and s.status = 'out_pending'),
        'seen_today', (select count(*) from public.stays_present_at(l.id, now()) s
                       where exists (select 1 from public.resident_evidence(s.resident_id, v_today))),
        'checks_done', (select count(*) from public.room_check_runs where lodge_id = l.id and operational_day = v_today and status = 'launched'),
        'checks_total', cardinality(public.check_slots(l.id, v_today)),
        'rounds_done', (select count(*) from public.handover_entries where lodge_id = l.id and kind = 'round' and operational_day = v_today),
        'absences_now', (select count(*) from public.absences a join public.stays s on s.id = a.stay_id where s.lodge_id = l.id and a.ended_at is null and a.starts_at <= now())
      ) order by l.code) from public.lodges l where l.active and public.can_see_lodge(l.id)),
    'series', v_series,
    'totals', jsonb_build_object(
        'admissions', (select coalesce(sum((p ->> 'admissions')::int), 0) from jsonb_array_elements(v_series) p),
        'outs', (select coalesce(sum((p ->> 'outs')::int), 0) from jsonb_array_elements(v_series) p),
        'no_shows', (select coalesce(sum((p ->> 'no_shows')::int), 0) from jsonb_array_elements(v_series) p),
        'maintenance', (select coalesce(sum((p ->> 'maintenance')::int), 0) from jsonb_array_elements(v_series) p),
        'avg_occupancy', (select coalesce(round(avg((p ->> 'occupied')::numeric), 1), 0) from jsonb_array_elements(v_series) p)),
    'maintenance_open', (select jsonb_build_object(
        'urgent', count(*) filter (where priority = 'urgent'), 'normal', count(*) filter (where priority = 'normal'), 'low', count(*) filter (where priority = 'low'),
        'overdue', count(*) filter (where deadline_at < now()))
      from public.maintenance_tickets where status not in ('resolved', 'cancelled') and public.can_see_lodge(lodge_id))
  );
end $function$;

create or replace function public.report_details_period(p_lodges uuid[], p_from date, p_to date, p_metric text)
 RETURNS TABLE(ref_id text, label text, at timestamp with time zone, extra text, lodge_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_from timestamptz;
  v_to timestamptz;
  v_d1 date := p_from;
  v_d2 date := p_to;
begin
    if exists (select 1 from unnest(coalesce(p_lodges, '{}')) l(id) where not public.can_see_lodge(l.id)) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  perform public.check_period(p_lodges, p_from, p_to);
  v_from := public.operational_day_start(p_from);
  v_to := public.operational_day_start(p_to);
  return query
  select x.ref_id, x.label, x.at, x.extra, x.lodge_id from (
    -- Ocupação e movimentação
    select s.id::text as ref_id, r.first_name || ' ' || r.last_name as label, s.admitted_at as at, null::text as extra, 'occupancy.admissions' as metric, s.lodge_id as lodge_id
    from public.stays s join public.residents r on r.id = s.resident_id
    where p_metric = 'occupancy.admissions' and s.lodge_id = any (p_lodges) and s.transfer_from_stay_id is null and s.admitted_at >= v_from and s.admitted_at < v_to
    union all
    select s.id::text, r.first_name || ' ' || r.last_name, s.ended_at, s.out_reason, 'occupancy.outs', s.lodge_id
    from public.stays s join public.residents r on r.id = s.resident_id
    where p_metric = 'occupancy.outs' and s.lodge_id = any (p_lodges) and s.end_reason = 'out' and s.ended_at >= v_from and s.ended_at < v_to
    union all
    select s.id::text, r.first_name || ' ' || r.last_name, s.admitted_at, null, 'occupancy.transfers_in', s.lodge_id
    from public.stays s join public.residents r on r.id = s.resident_id
    where p_metric = 'occupancy.transfers_in' and s.lodge_id = any (p_lodges) and s.transfer_from_stay_id is not null and s.admitted_at >= v_from and s.admitted_at < v_to
    union all
    select s.id::text, r.first_name || ' ' || r.last_name, s.ended_at, null, 'occupancy.transfers_out', s.lodge_id
    from public.stays s join public.residents r on r.id = s.resident_id
    where p_metric = 'occupancy.transfers_out' and s.lodge_id = any (p_lodges) and s.end_reason = 'transfer' and s.ended_at >= v_from and s.ended_at < v_to
    -- Manutenção
    union all
    select t.id::text, t.location || ' — ' || t.description, t.created_at, t.priority, 'maintenance.opened', t.lodge_id
    from public.maintenance_tickets t where p_metric = 'maintenance.opened' and t.lodge_id = any (p_lodges) and t.created_at >= v_from and t.created_at < v_to
    union all
    select t.id::text, t.location || ' — ' || t.description, t.resolved_at, t.priority, 'maintenance.resolved', t.lodge_id
    from public.maintenance_tickets t where p_metric = 'maintenance.resolved' and t.lodge_id = any (p_lodges) and t.resolved_at >= v_from and t.resolved_at < v_to
    union all
    select t.id::text, t.location || ' — ' || t.description, t.deadline_at, t.priority, 'maintenance.overdue', t.lodge_id
    from public.maintenance_tickets t where p_metric = 'maintenance.overdue' and t.lodge_id = any (p_lodges) and t.status not in ('resolved', 'cancelled') and t.deadline_at < least(now(), v_to)
    union all
    select t.id::text, t.location || ' — ' || t.description, t.created_at, t.status, 'maintenance.on_hold', t.lodge_id
    from public.maintenance_tickets t where p_metric = 'maintenance.on_hold' and t.lodge_id = any (p_lodges) and t.status = 'on_hold'
    union all
    select t.id::text, t.location || ' — ' || t.description, t.created_at, t.status, 'maintenance.in_progress', t.lodge_id
    from public.maintenance_tickets t where p_metric = 'maintenance.in_progress' and t.lodge_id = any (p_lodges) and t.status = 'in_progress'
    -- No Shows
    union all
    select n.id::text, r.first_name || ' ' || r.last_name, n.confirmed_at, n.operational_day::text, 'no_shows.total', n.lodge_id
    from public.no_shows n join public.residents r on r.id = n.resident_id
    where p_metric = 'no_shows.total' and n.lodge_id = any (p_lodges) and n.status = 'confirmed' and n.operational_day >= v_d1 and n.operational_day < v_d2
    union all
    select n.id::text, r.first_name || ' ' || r.last_name, n.undone_at, n.undo_reason, 'no_shows.undone', n.lodge_id
    from public.no_shows n join public.residents r on r.id = n.resident_id
    where p_metric = 'no_shows.undone' and n.lodge_id = any (p_lodges) and n.status = 'undone' and n.operational_day >= v_d1 and n.operational_day < v_d2
    -- Warnings
    union all
    select w.id::text, r.first_name || ' ' || r.last_name, w.issued_at, w.note, 'warnings.' || w.type, w.lodge_id
    from public.warnings w join public.residents r on r.id = w.resident_id
    where p_metric = 'warnings.' || w.type and w.lodge_id = any (p_lodges) and w.issued_at >= v_from and w.issued_at < v_to
    -- Temperatura
    union all
    select f.id::text, f.temperature::text || ' °C', f.recorded_at, f.note, 'temperature.alerts', f.lodge_id
    from public.fridge_readings f where p_metric = 'temperature.alerts' and f.lodge_id = any (p_lodges) and f.out_of_range and f.recorded_at >= v_from and f.recorded_at < v_to
    -- Dinner e lavanderia
    union all
    select m.id::text, r.first_name || ' ' || r.last_name, m.marked_at, ds.operational_day::text, 'dinner.served', ds.lodge_id
    from public.dinner_marks m join public.dinner_services ds on ds.id = m.service_id join public.residents r on r.id = m.resident_id
    where p_metric = 'dinner.served' and ds.lodge_id = any (p_lodges) and m.served and ds.operational_day >= v_d1 and ds.operational_day < v_d2
    union all
    select u.id::text, coalesce(r.first_name || ' ' || r.last_name, '—'), u.started_at, null, 'laundry.uses', u.lodge_id
    from public.laundry_uses u left join public.residents r on r.id = u.resident_id
    where p_metric = 'laundry.uses' and u.lodge_id = any (p_lodges) and u.started_at >= v_from and u.started_at < v_to
    -- Lançamentos fora do turno no Handover
    union all
    select e.id::text, e.body, e.occurred_at, e.late_reason, 'late_entries.total', e.lodge_id
    from public.handover_entries e where p_metric = 'late_entries.total' and e.lodge_id = any (p_lodges) and e.late_reason is not null and e.occurred_at >= v_from and e.occurred_at < v_to
  ) x
  order by x.at nulls last;
end
$function$;

create function public.ticket_to_change(p_ticket uuid)
returns public.maintenance_tickets
language plpgsql
set search_path = public
as $$
declare v_t public.maintenance_tickets;
begin
  select * into v_t from public.maintenance_tickets where id = p_ticket for update;
  if not found then raise exception 'ticket_not_found' using errcode = 'P0002'; end if;
  if public.current_staff_id() is null or not public.can_write_lodge(v_t.lodge_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return v_t;
end $$;
revoke all on function public.ticket_to_change(uuid) from public, anon, authenticated;

create function public.update_maintenance(p_ticket uuid, p_location text, p_description text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_t public.maintenance_tickets := public.ticket_to_change(p_ticket);
  v_loc text := trim(coalesce(p_location, ''));
  v_desc text := trim(coalesce(p_description, ''));
begin
  if v_loc = '' or v_desc = '' then raise exception 'fields_required' using errcode = '22023'; end if;
  if (v_loc, v_desc) = (v_t.location, v_t.description) then return; end if;
  update public.maintenance_tickets set location = v_loc, description = v_desc where id = p_ticket;
  update public.handover_entries set body = v_loc || ' — ' || v_desc where id = v_t.handover_entry_id and kind = 'maintenance';
  insert into public.maintenance_events (ticket_id, kind, from_value, to_value, staff_id)
  values (p_ticket, 'edited', v_t.location || ' — ' || v_t.description, v_loc || ' — ' || v_desc, public.current_staff_id());
end $$;

create function public.cancel_maintenance(p_ticket uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_t public.maintenance_tickets := public.ticket_to_change(p_ticket);
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason_required' using errcode = '22023'; end if;
  if v_t.status = 'cancelled' then raise exception 'ticket_cancelled' using errcode = '22023'; end if;
  if v_t.status = 'resolved' then raise exception 'ticket_resolved' using errcode = '22023'; end if;
  update public.maintenance_tickets set status = 'cancelled' where id = p_ticket;
  insert into public.maintenance_events (ticket_id, kind, from_value, to_value, note, staff_id)
  values (p_ticket, 'cancelled', v_t.status, 'cancelled', trim(p_reason), public.current_staff_id());
end $$;

create function public.delete_maintenance(p_ticket uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_t public.maintenance_tickets := public.ticket_to_change(p_ticket);
begin
  perform public.start_delete(p_reason);
  delete from public.maintenance_reminder_snoozes where ticket_id = p_ticket;
  delete from public.maintenance_events where ticket_id = p_ticket;
  delete from public.maintenance_tickets where id = p_ticket;
  perform public.void_entry_with(v_t.handover_entry_id, 'maintenance', 'Maintenance request deleted: ' || trim(p_reason));
  perform public.delete_notifications_of('ticket_id', p_ticket);
  perform set_config('app.delete_reason', '', true);
end $$;

-- 5) Casas separadas ----------------------------------------------------------------------------------
create or replace function public.transfer_resident(p_stay uuid, p_new_bed uuid, p_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := public.current_staff_id();
  v_old public.stays;
  v_new_lodge uuid := public.bed_lodge(p_new_bed);
  v_at timestamptz := coalesce(p_at, now());
  v_new uuid;
begin
  select * into v_old from public.stays where id = p_stay for update;
  if not found or v_old.status <> 'active' then
    raise exception 'stay_not_active' using errcode = '22023';
  end if;
  if v_me is null or not public.can_write_lodge(v_old.lodge_id) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  if v_new_lodge is distinct from v_old.lodge_id then raise exception 'other_house_bed' using errcode = '22023'; end if;
  if v_at < v_old.admitted_at or v_at > now() + interval '5 minutes' then
    raise exception 'invalid_transfer_time' using errcode = '22023';
  end if;

  update public.stays
     set status = 'ended', ended_at = v_at, ended_by = v_me, end_reason = 'transfer'
   where id = p_stay;
  perform public.release_cancelled_bed(p_new_bed, v_at);
  insert into public.stays (resident_id, lodge_id, bed_id, admitted_at, transfer_from_stay_id, created_by)
  values (v_old.resident_id, v_new_lodge, p_new_bed, v_at, p_stay, v_me)
  returning id into v_new;
  return v_new;
end $function$;

create function public.stays_same_house()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.transfer_from_stay_id is not null and exists (select 1 from public.stays where id = new.transfer_from_stay_id and lodge_id <> new.lodge_id) then
    raise exception 'other_house_bed' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.stays_same_house() from public, anon, authenticated;
create trigger stays_same_house before insert or update of transfer_from_stay_id, lodge_id on public.stays for each row execute function public.stays_same_house();

-- Quem não mora em nenhuma casa pode ser readmitido em qualquer uma: as duas contas abrem o cadastro.
-- O Handover e o motivo da saída continuam só na casa onde aconteceram.
create or replace function public.can_see_resident(p_resident uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select auth.uid() is null
      or (public.is_active_staff() and (
            not exists (select 1 from public.stays s where s.resident_id = p_resident and s.status <> 'ended')
            or exists (select 1 from public.stays s where s.resident_id = p_resident and public.can_see_lodge(s.lodge_id))))
$function$;

create function public.former_residents()
returns table (id uuid, first_name text, last_name text, date_of_birth date, pass_id text, last_bed text, last_lodge_id uuid, last_lodge text, last_exit timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if not public.is_active_staff() then raise exception 'not_authorised' using errcode = '42501'; end if;
  return query
  select r.id, r.first_name, r.last_name, r.date_of_birth, r.pass_id, b.label, s.lodge_id, l.short_name, s.ended_at
  from public.residents r
  cross join lateral (select x.lodge_id, x.bed_id, x.ended_at from public.stays x where x.resident_id = r.id order by x.ended_at desc nulls first, x.admitted_at desc limit 1) s
  join public.beds b on b.id = s.bed_id
  join public.lodges l on l.id = s.lodge_id
  where s.ended_at is not null
  order by r.last_name, r.id;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'update_absence(uuid, timestamptz, timestamptz, timestamptz, text)', 'cancel_absence(uuid, text)', 'delete_absence(uuid, text)',
    'dismiss_tasks(uuid, jsonb, text)', 'delete_task_template(uuid, text)',
    'update_warning(uuid, text, text, timestamptz)', 'cancel_warning(uuid, text)', 'reactivate_warning(uuid)', 'delete_warning(uuid, text)',
    'update_maintenance(uuid, text, text)', 'cancel_maintenance(uuid, text)', 'delete_maintenance(uuid, text)', 'former_residents()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
