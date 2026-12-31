-- A gestão muda a prioridade de um pedido já aberto. Sem prazo escolhido, vale a regra da nova prioridade, contada de agora.
-- Status e prazo entram na mesma chamada: ou grava tudo, ou nada.
alter table public.maintenance_events drop constraint maintenance_events_kind_check;
alter table public.maintenance_events add constraint maintenance_events_kind_check check (kind in ('created', 'status', 'deadline', 'note', 'priority'));

create or replace function public.maintenance_set_priority(p_ticket uuid, p_priority text, p_status text, p_deadline timestamptz, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_t public.maintenance_tickets;
begin
  if not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_priority is null or p_priority not in ('urgent', 'normal', 'low') then
    raise exception 'invalid_priority' using errcode = '22023';
  end if;
  select * into v_t from public.maintenance_tickets where id = p_ticket for update;
  if not found then raise exception 'ticket_not_found' using errcode = 'P0002'; end if;
  if p_priority <> v_t.priority then
    update public.maintenance_tickets set priority = p_priority where id = p_ticket;
    insert into public.maintenance_events (ticket_id, kind, from_value, to_value, note, staff_id)
    values (p_ticket, 'priority', v_t.priority, p_priority, nullif(trim(p_note), ''), public.current_staff_id());
    p_note := null;
    if p_deadline is null and coalesce(p_status, v_t.status) <> 'resolved' then
      p_deadline := now() + make_interval(hours => coalesce((public.param_value('maintenance.default_deadline_hours') ->> p_priority)::int, 168));
    end if;
  end if;
  perform public.maintenance_set_status(p_ticket, p_status, p_deadline, p_note);
end
$$;

revoke all on function public.maintenance_set_priority(uuid, text, text, timestamptz, text) from public, anon;
grant execute on function public.maintenance_set_priority(uuid, text, text, timestamptz, text) to authenticated;
