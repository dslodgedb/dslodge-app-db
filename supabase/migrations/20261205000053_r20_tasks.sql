-- R20 · Daily Tasks como controle real: editar modelo recorrente, editar e cancelar tarefa extra.
-- Cancelar não apaga: marca a tarefa (cancelled_at) e o Audit guarda quem e quando.
alter table public.task_extras
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references public.staff(id),
  add column if not exists cancel_reason text;

create or replace function public.update_task_template(p_id uuid, p_shift text, p_weekdays integer[], p_title jsonb, p_suggested_time text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_shift not in ('day', 'night') then raise exception 'invalid_shift' using errcode = '22023'; end if;
  if p_title is null or coalesce(nullif(trim(coalesce(p_title ->> 'en-IE', p_title ->> 'pt-PT', p_title ->> 'pl-PL', '')), ''), '') = '' then
    raise exception 'invalid_title' using errcode = '22023';
  end if;
  update public.task_templates
     set shift = p_shift, weekdays = nullif(p_weekdays, '{}'), title = p_title,
         suggested_time = nullif(trim(coalesce(p_suggested_time, '')), '')
   where id = p_id;
  if not found then raise exception 'task_not_found' using errcode = 'P0002'; end if;
end
$$;
revoke all on function public.update_task_template(uuid, text, integer[], jsonb, text) from public, anon;
grant execute on function public.update_task_template(uuid, text, integer[], jsonb, text) to authenticated;

create or replace function public.update_extra_task(p_id uuid, p_staff uuid, p_title text, p_due_at timestamptz)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_title is null or length(trim(p_title)) = 0 then raise exception 'invalid_title' using errcode = '22023'; end if;
  update public.task_extras
     set staff_id = p_staff, title = trim(p_title), due_at = p_due_at
   where id = p_id and cancelled_at is null;
  if not found then raise exception 'task_not_found' using errcode = 'P0002'; end if;
end
$$;
revoke all on function public.update_extra_task(uuid, uuid, text, timestamptz) from public, anon;
grant execute on function public.update_extra_task(uuid, uuid, text, timestamptz) to authenticated;

create or replace function public.cancel_extra_task(p_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  update public.task_extras
     set cancelled_at = now(), cancelled_by = public.current_staff_id(), cancel_reason = nullif(trim(coalesce(p_reason, '')), '')
   where id = p_id and cancelled_at is null;
  if not found then raise exception 'task_not_found' using errcode = 'P0002'; end if;
end
$$;
revoke all on function public.cancel_extra_task(uuid, text) from public, anon;
grant execute on function public.cancel_extra_task(uuid, text) to authenticated;

-- Tarefas canceladas saem do turno, dos pendentes (pending_tasks usa shift_tasks) e do alerta pessoal.
create or replace function public.shift_tasks(p_lodge uuid, p_day date, p_shift text)
returns table (kind text, task_id uuid, title jsonb, suggested_time text, staff_id uuid, due_at timestamptz, sort_order integer, signatures jsonb)
language plpgsql
stable
security definer
set search_path = public
as $$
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
  union all
  select 'extra', x.id, jsonb_build_object('pt-PT', x.title, 'en-IE', x.title, 'pl-PL', x.title), null, x.staff_id, x.due_at, 1000,
         coalesce((select jsonb_agg(jsonb_build_object('staff_id', s.staff_id, 'duty_function', s.duty_function, 'signed_at', s.signed_at) order by s.signed_at)
                   from public.task_signatures s where s.extra_id = x.id), '[]'::jsonb)
  from public.task_extras x
  where public.is_active_staff() and x.lodge_id = p_lodge and x.operational_day = p_day and x.shift = p_shift
    and x.cancelled_at is null
  order by 7, 4 nulls last;
end
$$;

create or replace function public.my_task_alerts()
returns table (kind text, task_id uuid, title jsonb, lodge_id uuid, operational_day date, shift text, staff_id uuid, due_at timestamptz, overdue boolean)
language sql stable
security definer
set search_path = public
as $$
  select 'extra', x.id, jsonb_build_object('pt-PT', x.title, 'en-IE', x.title, 'pl-PL', x.title), x.lodge_id, x.operational_day, x.shift, x.staff_id, x.due_at,
         coalesce(x.due_at, public.shift_end_of(x.operational_day, x.shift)) < now()
  from public.task_extras x
  where x.staff_id = public.current_staff_id() and x.cancelled_at is null
    and not exists (select 1 from public.task_signatures s where s.extra_id = x.id)
  union all
  select p.kind, p.task_id, p.title, (public.my_open_post()).lodge_id, p.operational_day, p.shift, p.staff_id, p.due_at, p.overdue
  from public.pending_tasks((public.my_open_post()).lodge_id) p
  where (public.my_open_post()).lodge_id is not null and (p.staff_id is null)
$$;
