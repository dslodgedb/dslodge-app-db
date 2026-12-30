-- O Manager corrige ou apaga horas extras lançadas à mão. O histórico fica no audit_log (gatilho da tabela).
create or replace function public.update_work_interval(p_id uuid, p_lodge uuid, p_start timestamptz, p_end timestamptz, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end) or p_end <= p_start then
    raise exception 'invalid_period' using errcode = '22023';
  end if;
  if p_end - p_start > interval '24 hours' then raise exception 'interval_too_long' using errcode = '22023'; end if;
  if p_end > now() + interval '5 minutes' then raise exception 'in_future' using errcode = '22023'; end if;
  update public.work_intervals
     set lodge_id = p_lodge, starts_at = p_start, ends_at = p_end, note = nullif(trim(p_note), '')
   where id = p_id;
  if not found then raise exception 'interval_not_found' using errcode = 'P0002'; end if;
end
$$;

create or replace function public.delete_work_interval(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  delete from public.work_intervals where id = p_id;
  if not found then raise exception 'interval_not_found' using errcode = 'P0002'; end if;
end
$$;

revoke all on function public.update_work_interval(uuid, uuid, timestamptz, timestamptz, text), public.delete_work_interval(uuid) from public, anon;
grant execute on function public.update_work_interval(uuid, uuid, timestamptz, timestamptz, text), public.delete_work_interval(uuid) to authenticated;
