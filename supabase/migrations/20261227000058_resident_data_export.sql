-- Direito de acesso (GDPR, art. 15): junta tudo o que o sistema guarda sobre UM morador.
-- Só a gestão (com a segunda etapa) exporta, e cada exportação fica no registro de leituras.
-- Não devolve quem da equipe escreveu. Textos livres podem citar outras pessoas: a gestão revisa antes de entregar.
create or replace function public.export_resident_data(p_resident uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v jsonb;
begin
  if not public.is_management() then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'resident', jsonb_build_array(jsonb_build_object('first_name', r.first_name, 'last_name', r.last_name, 'date_of_birth', r.date_of_birth, 'pass_id', r.pass_id, 'notes', r.notes, 'created_at', r.created_at)),
    'stays', (select jsonb_agg(jsonb_build_object('house', l.name, 'bed', b.label, 'admitted_at', s.admitted_at, 'ended_at', s.ended_at, 'status', s.status, 'end_reason', s.end_reason, 'out_reason', s.out_reason) order by s.admitted_at)
      from stays s join lodges l on l.id = s.lodge_id join beds b on b.id = s.bed_id where s.resident_id = r.id),
    'warnings', (select jsonb_agg(jsonb_build_object('type', w.type, 'note', w.note, 'issued_at', w.issued_at, 'active', w.active, 'deactivated_at', w.deactivated_at, 'deactivation_reason', w.deactivation_reason) order by w.issued_at) from warnings w where w.resident_id = r.id),
    'restrictions', (select jsonb_agg(jsonb_build_object('reason', x.reason, 'starts_at', x.starts_at, 'valid_until', x.valid_until) order by x.starts_at) from resident_blacklist x where x.resident_id = r.id),
    'reports', (select jsonb_agg(jsonb_build_object('report_code', e.report_code, 'occurred_at', e.occurred_at, 'kind', e.kind, 'status', e.status, 'body', e.body) order by e.occurred_at)
      from handover_entries e where exists (select 1 from handover_mentions m where m.entry_id = e.id and m.resident_id = r.id)),
    'absences', (select jsonb_agg(jsonb_build_object('starts_at', a.starts_at, 'expected_return_at', a.expected_return_at, 'ended_at', a.ended_at, 'notes', a.notes) order by a.starts_at) from absences a where a.resident_id = r.id),
    'no_shows', (select jsonb_agg(jsonb_build_object('day', n.operational_day, 'status', n.status) order by n.operational_day) from no_shows n where n.resident_id = r.id),
    'presence', (select jsonb_agg(jsonb_build_object('seen_at', q.seen_at, 'place', q.place) order by q.seen_at) from sightings q where q.resident_id = r.id),
    'room_checks', (select jsonb_agg(jsonb_build_object('day', c.operational_day, 'slot', c.slot, 'result', q.result) order by q.marked_at) from room_check_marks q join room_check_runs c on c.id = q.run_id where q.resident_id = r.id),
    'dinners', (select jsonb_agg(jsonb_build_object('day', d.operational_day, 'served', q.served) order by d.operational_day) from dinner_marks q join dinner_services d on d.id = q.service_id where q.resident_id = r.id),
    'laundry', (select jsonb_agg(jsonb_build_object('started_at', q.started_at, 'finished_at', q.finished_at) order by q.started_at) from laundry_uses q where q.resident_id = r.id),
    'linen', (select jsonb_agg(jsonb_build_object('week', w.week_start, 'bed', b.label, 'items', (select string_agg(m.item, ', ' order by m.item) from linen_marks m where m.linen_bed_id = q.id)) order by w.week_start)
      from linen_beds q join linen_weeks w on w.id = q.week_id join beds b on b.id = q.bed_id where q.resident_id = r.id)
  ) into v from residents r where r.id = p_resident;
  if v is null then
    raise exception 'resident_not_found' using errcode = 'P0002';
  end if;
  insert into access_log (actor_user_id, actor_staff_id, resident_id, context)
  values (auth.uid(), public.current_staff_id(), p_resident, 'export');
  return jsonb_strip_nulls(v);
end $$;
revoke all on function public.export_resident_data(uuid) from public, anon;
grant execute on function public.export_resident_data(uuid) to authenticated;
