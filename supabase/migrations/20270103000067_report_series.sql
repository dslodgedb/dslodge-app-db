-- Reports com gráficos: série por casa e dia, com os mesmos critérios do resumo.
-- Troca de cama conta uma vez: antes o resumo somava a saída da cama antiga e a entrada na nova.
create function public.report_series(p_lodges uuid[], p_from date, p_to date)
returns table (day date, lodge_id uuid, occupied integer, admissions integer, outs integer, no_shows integer, warnings integer,
               maintenance_opened integer, maintenance_resolved integer, dinners integer)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_from timestamptz;
  v_to timestamptz;
begin
  if exists (select 1 from unnest(coalesce(p_lodges, '{}')) l(id) where not public.can_see_lodge(l.id)) or not public.is_management() then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  perform public.check_period(p_lodges, p_from, p_to);
  v_from := public.operational_day_start(p_from);
  v_to := public.operational_day_start(p_to);
  return query
  with days as (
    select g::date as d, l.id as lodge
    from generate_series(p_from, least(p_to - 1, public.operational_day(now())), interval '1 day') g
      cross join (select distinct x as id from unnest(p_lodges) x) l
  ), ev as (
    select 'admissions' as k, public.operational_day(s.admitted_at) as d, s.lodge_id as lodge from public.stays s
      where s.lodge_id = any (p_lodges) and s.transfer_from_stay_id is null and s.admitted_at >= v_from and s.admitted_at < v_to
    union all select 'outs', public.operational_day(s.ended_at), s.lodge_id from public.stays s
      where s.lodge_id = any (p_lodges) and s.end_reason = 'out' and s.ended_at >= v_from and s.ended_at < v_to
    union all select 'no_shows', n.operational_day, n.lodge_id from public.no_shows n
      where n.lodge_id = any (p_lodges) and n.status = 'confirmed' and n.operational_day >= p_from and n.operational_day < p_to
    union all select 'warnings', public.operational_day(w.issued_at), w.lodge_id from public.warnings w
      where w.lodge_id = any (p_lodges) and w.issued_at >= v_from and w.issued_at < v_to
    union all select 'opened', public.operational_day(t.created_at), t.lodge_id from public.maintenance_tickets t
      where t.lodge_id = any (p_lodges) and t.created_at >= v_from and t.created_at < v_to
    union all select 'resolved', public.operational_day(t.resolved_at), t.lodge_id from public.maintenance_tickets t
      where t.lodge_id = any (p_lodges) and t.resolved_at >= v_from and t.resolved_at < v_to
    union all select 'dinners', ds.operational_day, ds.lodge_id from public.dinner_marks m join public.dinner_services ds on ds.id = m.service_id
      where ds.lodge_id = any (p_lodges) and m.served and ds.operational_day >= p_from and ds.operational_day < p_to
  ), c as (
    select ev.d, ev.lodge, count(*) filter (where k = 'admissions') a, count(*) filter (where k = 'outs') o, count(*) filter (where k = 'no_shows') n,
      count(*) filter (where k = 'warnings') w, count(*) filter (where k = 'opened') mo, count(*) filter (where k = 'resolved') mr, count(*) filter (where k = 'dinners') dn
    from ev group by 1, 2
  )
  select days.d, days.lodge,
    -- Ocupação às 23:00 do dia; hoje, antes disso, é a de agora.
    (select count(*)::int from public.stays s where s.lodge_id = days.lodge and s.admitted_at <= t.at and (s.ended_at is null or s.ended_at > t.at)),
    coalesce(c.a, 0)::int, coalesce(c.o, 0)::int, coalesce(c.n, 0)::int, coalesce(c.w, 0)::int, coalesce(c.mo, 0)::int, coalesce(c.mr, 0)::int, coalesce(c.dn, 0)::int
  from days cross join lateral (select least(public.slot_instant(days.d, '23:00'), now()) as at) t
    left join c on c.d = days.d and c.lodge = days.lodge
  order by days.d, days.lodge;
end $$;
revoke all on function public.report_series(uuid[], date, date) from public, anon;
grant execute on function public.report_series(uuid[], date, date) to authenticated;

CREATE OR REPLACE FUNCTION public.report_details_period(p_lodges uuid[], p_from date, p_to date, p_metric text)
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
    select s.id::text, r.first_name || ' ' || r.last_name, s.admitted_at, ob.label || ' → ' || nb.label, 'occupancy.bed_changes', s.lodge_id
    from public.stays s join public.residents r on r.id = s.resident_id
      join public.beds nb on nb.id = s.bed_id join public.stays o on o.id = s.transfer_from_stay_id join public.beds ob on ob.id = o.bed_id
    where p_metric = 'occupancy.bed_changes' and s.lodge_id = any (p_lodges) and s.admitted_at >= v_from and s.admitted_at < v_to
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

CREATE OR REPLACE FUNCTION public.report_period(p_lodges uuid[], p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_d1 date := p_from;
  v_d2 date := p_to;
  v_from timestamptz;
  v_to timestamptz;
  v_until timestamptz;
  v_beds integer;
  v_has_dinner boolean;
  v_has_laundry boolean;
  n integer;
  r jsonb := '{}'::jsonb;
  cnt text;
begin
    if exists (select 1 from unnest(coalesce(p_lodges, '{}')) l(id) where not public.can_see_lodge(l.id)) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  perform public.check_period(p_lodges, p_from, p_to);
  v_from := public.operational_day_start(v_d1);
  v_to := public.operational_day_start(v_d2);
  v_until := least(v_to, now());
  select count(*) into v_beds from public.beds b join public.rooms rm on rm.id = b.room_id where rm.lodge_id = any (p_lodges) and b.active and rm.active;
  select bool_or(has_dinner), bool_or(has_laundry) into v_has_dinner, v_has_laundry from public.lodges where id = any (p_lodges);

  -- Contagem pelo mesmo critério da lista de origem (report_details).
  r := jsonb_build_object(
    -- Ordem dos blocos definida pela gestão em 20/11 (JSON não guarda ordem de chaves).
    'order', jsonb_build_array('occupancy', 'maintenance', 'no_shows', 'warnings', 'dinner', 'laundry', 'hours',
                               'rounds_checks', 'temperature', 'movements', 'late_entries', 'coverage'),
    'occupancy', jsonb_build_object(
      'beds_total', v_beds,
      'occupied', (select count(*) from public.stays_present_at_any(p_lodges, v_until - interval '1 second')),
      'protected_by_absence', (select count(*) from public.stays_present_at_any(p_lodges, v_until - interval '1 second') s
                               where (public.active_absence(s.id, v_until - interval '1 second')).id is not null),
      'average_occupancy', coalesce((
        select round(avg((select count(*) from public.stays_present_at_any(p_lodges, least(public.slot_instant(d::date, '23:00'), now())))), 1)
        from generate_series(v_d1, v_d2 - 1, interval '1 day') d
        where d::date <= public.operational_day(now())), 0),
      'admissions', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'occupancy.admissions')),
      'outs', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'occupancy.outs')),
      'bed_changes', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'occupancy.bed_changes'))
    ),
    'maintenance', jsonb_build_object(
      'opened', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'maintenance.opened')),
      'resolved', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'maintenance.resolved')),
      'overdue', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'maintenance.overdue')),
      'on_hold', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'maintenance.on_hold')),
      'in_progress', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'maintenance.in_progress')),
      'reopened', (select count(*) from public.maintenance_events e join public.maintenance_tickets t on t.id = e.ticket_id
                   where t.lodge_id = any (p_lodges) and e.kind = 'status' and e.to_value = 'reopened' and e.at >= v_from and e.at < v_to),
      'average_hours_to_resolve', coalesce((select round(avg(extract(epoch from t.resolved_at - t.created_at) / 3600)::numeric, 1)
                   from public.maintenance_tickets t where t.lodge_id = any (p_lodges) and t.resolved_at >= v_from and t.resolved_at < v_to), 0),
      'by_priority', coalesce((select jsonb_object_agg(priority, c) from (
                   select t.priority, count(*) c from public.maintenance_tickets t
                   where t.lodge_id = any (p_lodges) and t.created_at >= v_from and t.created_at < v_to group by 1) x), '{}'::jsonb),
      'by_location', coalesce((select jsonb_agg(jsonb_build_object('location', location, 'count', c)) from (
                   select t.location, count(*) c from public.maintenance_tickets t
                   where t.lodge_id = any (p_lodges) and t.created_at >= v_from and t.created_at < v_to group by 1 order by 2 desc limit 5) x), '[]'::jsonb)
    ),
    'no_shows', jsonb_build_object(
      'total', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'no_shows.total')),
      'residents_1', (select count(*) from (select resident_id from public.no_shows where lodge_id = any (p_lodges) and status = 'confirmed' and operational_day >= v_d1 and operational_day < v_d2 group by 1 having count(*) = 1) x),
      'residents_2', (select count(*) from (select resident_id from public.no_shows where lodge_id = any (p_lodges) and status = 'confirmed' and operational_day >= v_d1 and operational_day < v_d2 group by 1 having count(*) = 2) x),
      'residents_3_plus', (select count(*) from (select resident_id from public.no_shows where lodge_id = any (p_lodges) and status = 'confirmed' and operational_day >= v_d1 and operational_day < v_d2 group by 1 having count(*) >= 3) x),
      'beds_cancelled', (select count(*) from public.stays s where s.lodge_id = any (p_lodges) and s.end_reason = 'out' and s.ended_at >= v_from and s.ended_at < v_to
                         and exists (select 1 from public.no_shows n where n.stay_id = s.id and n.status = 'confirmed')),
      'undone', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'no_shows.undone'))
    ),
    'warnings', jsonb_build_object(
      'warning', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'warnings.warning')),
      'final_warning', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'warnings.final_warning'))
    ),
    'dinner', case when v_has_dinner then jsonb_build_object(
      'served', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'dinner.served')),
      'services', (select count(*) from public.dinner_services where lodge_id = any (p_lodges) and operational_day >= v_d1 and operational_day < v_d2)
    ) end,
    'laundry', case when v_has_laundry then jsonb_build_object(
      'uses', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'laundry.uses'))
    ) end,
    'hours', jsonb_build_object(
      -- Beta: horas do Roster (previsto = publicado; trabalhado = como aconteceu, até agora).
      'planned_minutes', coalesce((select sum(public.overlap_minutes(rs.planned_starts_at, rs.planned_ends_at, v_from, v_to)) from public.rota_shifts rs
                                   where rs.planned_starts_at is not null and (rs.lodge_id = any (p_lodges) or (rs.lodge_id is null and cardinality(p_lodges) > 1))), 0),
      'effective_minutes', coalesce((select sum(public.overlap_minutes(rs.starts_at, rs.ends_at, v_from, v_until)) from public.rota_shifts rs
                                     where rs.status = 'published' and v_until > v_from and (rs.lodge_id = any (p_lodges) or (rs.lodge_id is null and cardinality(p_lodges) > 1))), 0)
                           + coalesce((select sum(public.overlap_minutes(w.starts_at, w.ends_at, v_from, v_to)) from public.work_intervals w
                                       where w.lodge_id = any (p_lodges)), 0)
    ),
    'rounds_checks', jsonb_build_object(
      'checks_launched', (select count(*) from public.room_check_runs where lodge_id = any (p_lodges) and status = 'launched' and operational_day >= v_d1 and operational_day < v_d2),
      'checks_pending', (select coalesce(sum(cardinality(public.pending_slots(l.id, d::date, now()))), 0)
                         from generate_series(v_d1, v_d2 - 1, interval '1 day') d cross join unnest(p_lodges) l(id) where public.operational_day_start(d::date) <= now()),
      'rounds_recorded', (select count(*) from public.handover_entries where lodge_id = any (p_lodges) and kind = 'round' and operational_day >= v_d1 and operational_day < v_d2)
    ),
    'temperature', jsonb_build_object('alerts', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'temperature.alerts'))),
    'movements', jsonb_build_object(
      'admissions', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'occupancy.admissions')),
      'outs', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'occupancy.outs')),
      'bed_changes', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'occupancy.bed_changes'))
    ),
    'late_entries', jsonb_build_object(
      'total', (select count(*) from public.report_details_period(p_lodges, p_from, p_to, 'late_entries.total')),
      'by_reason', coalesce((select jsonb_object_agg(late_reason, c) from (
                   select e.late_reason, count(*) c from public.handover_entries e
                   where e.lodge_id = any (p_lodges) and e.late_reason is not null and e.occurred_at >= v_from and e.occurred_at < v_to group by 1) x), '{}'::jsonb)
    ),
    'coverage', jsonb_build_object(
      'shifts_below_minimum', case when v_until > v_from then (select count(*) from public.coverage_gaps(v_from, v_until) g where g.lodge_id = any (p_lodges) or g.lodge_id is null) else 0 end
    )
  );
  return r;
end
$function$;
