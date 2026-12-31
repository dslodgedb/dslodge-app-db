-- Revisão do Seen no fim de cada turno: 18:30 (Day) e 06:30 (Night). O No Show só confirma depois do Seen
-- da noite e dos Check-In Lists do dia; quem consta num Check-In List conta como visto.
create table public.shift_seen_reviews (
  id uuid primary key default gen_random_uuid(),
  lodge_id uuid not null references public.lodges(id),
  operational_day date not null,
  shift text not null check (shift in ('day', 'night')),
  confirmed_by uuid not null references public.staff(id),
  confirmed_at timestamptz not null default now(),
  seen uuid[] not null default '{}',
  not_seen uuid[] not null default '{}',
  unique (lodge_id, operational_day, shift)
);
-- Só as funções leem e gravam.
alter table public.shift_seen_reviews enable row level security;
revoke all on public.shift_seen_reviews from public, anon, authenticated;
create policy house_scope on public.shift_seen_reviews as restrictive for select to authenticated using (public.can_see_lodge(lodge_id));
create trigger audit_shift_seen_reviews after insert or update or delete on public.shift_seen_reviews for each row execute function public.audit_row();

-- As versões *_at recebem o relógio e são internas; o app chama as de baixo, com now().
create function public.pending_seen_reviews_at(p_lodge uuid, p_at timestamptz)
 returns table (operational_day date, shift text, opens_at timestamptz, ends_at timestamptz)
 language plpgsql stable security definer set search_path to 'public'
as $$
#variable_conflict use_column
begin
  if not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return query
  select x.d, x.s, x.ends - interval '30 minutes', x.ends
  from (
    select d.d, s.s, public.shift_end_of(d.d, s.s) as ends,
           case when s.s = 'day' then public.shift_end_of(d.d, 'night') else public.shift_end_of(d.d + 1, 'day') end as next_ends
    from (values (public.operational_day(p_at) - 1), (public.operational_day(p_at))) d(d), (values ('day'), ('night')) s(s)
  ) x
  where p_at >= x.ends - interval '30 minutes' and p_at < x.next_ends - interval '30 minutes'
    and exists (select 1 from public.stays st where st.lodge_id = p_lodge and st.status <> 'ended')
    and not exists (select 1 from public.shift_seen_reviews r where r.lodge_id = p_lodge and r.operational_day = x.d and r.shift = x.s)
  order by x.ends;
end $$;

create function public.pending_seen_reviews(p_lodge uuid)
 returns table (operational_day date, shift text, opens_at timestamptz, ends_at timestamptz)
 language sql stable security definer set search_path to 'public'
as $$ select * from public.pending_seen_reviews_at(p_lodge, now()) $$;

-- Quem estava na casa no fim do turno (ou agora, se ele ainda corre), com o que já conta como visto.
create function public.shift_seen_rows(p_lodge uuid, p_day date, p_shift text, p_at timestamptz)
 returns table (stay_id uuid, resident_id uuid, first_name text, last_name text, bed_label text, room_kind public.room_kind, room_code text,
                seen boolean, sources text[], seen_other_shift boolean, absent boolean)
 language plpgsql stable security definer set search_path to 'public'
as $$
#variable_conflict use_column
declare v_at timestamptz := least(p_at, public.shift_end_of(p_day, p_shift));
begin
  return query
  select st.id, st.resident_id, res.first_name, res.last_name, b.label, rm.kind, rm.code,
         coalesce(p_shift = any (e.shifts), false), coalesce(e.sources, '{}'),
         coalesce((case when p_shift = 'day' then 'night' else 'day' end) = any (e.shifts), false),
         exists (select 1 from public.absences a where a.resident_id = st.resident_id and a.cancelled_at is null
                 and a.starts_at < v_at and public.absence_effective_end(a) >= v_at)
  from public.stays st
  join public.residents res on res.id = st.resident_id
  join public.beds b on b.id = st.bed_id
  join public.rooms rm on rm.id = b.room_id
  left join lateral (
    select array_agg(distinct x.shift) as shifts, array_agg(distinct x.source) filter (where x.shift = p_shift) as sources
    from public.resident_evidence(st.resident_id, p_day) x) e on true
  where st.lodge_id = p_lodge and st.admitted_at < v_at and (st.ended_at is null or st.ended_at >= v_at)
  order by rm.sort_order, rm.code, b.number;
end $$;

create function public.shift_seen_review(p_lodge uuid, p_day date, p_shift text) returns jsonb
 language plpgsql stable security definer set search_path to 'public'
as $$
declare v_r public.shift_seen_reviews;
begin
  if not public.can_see_lodge(p_lodge) or not public.is_active_staff() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_day is null or p_shift is null or p_shift not in ('day', 'night') then raise exception 'invalid_shift' using errcode = '22023'; end if;
  select * into v_r from public.shift_seen_reviews r where r.lodge_id = p_lodge and r.operational_day = p_day and r.shift = p_shift;
  return jsonb_build_object(
    'confirmed_at', v_r.confirmed_at,
    'confirmed_by', (select coalesce(nullif(trim(s.display_name), ''), s.full_name) from public.staff s where s.id = v_r.confirmed_by),
    'residents', coalesce((select jsonb_agg(to_jsonb(x) - 'n' order by x.n)
                           from (select row_number() over () as n, r.* from public.shift_seen_rows(p_lodge, p_day, p_shift, now()) r) x), '[]'::jsonb));
end $$;

create function public.confirm_shift_seen_at(p_lodge uuid, p_day date, p_shift text, p_seen uuid[], p_by uuid, p_at timestamptz) returns jsonb
 language plpgsql security definer set search_path to 'public'
as $$
declare
  v_me uuid := public.current_staff_id();
  v_by uuid := coalesce(p_by, case when public.current_staff_role() <> 'station' then v_me end);
  v_end timestamptz;
  v_marked uuid[];
  v_seen uuid[];
  v_not uuid[];
begin
  if not public.can_see_lodge(p_lodge) or v_me is null or not public.can_write_lodge(p_lodge) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  if p_day is null or p_shift is null or p_shift not in ('day', 'night') then raise exception 'invalid_shift' using errcode = '22023'; end if;
  if v_by is null or not exists (select 1 from public.staff where id = v_by and active and role in ('porter', 'manager', 'owner', 'developer')) then
    raise exception 'invalid_filled_by' using errcode = '22023';
  end if;
  v_end := public.shift_end_of(p_day, p_shift);
  if p_at < v_end - interval '30 minutes' then raise exception 'review_not_open' using errcode = '22023'; end if;
  -- Dois computadores com a mesma janela: o segundo espera e recebe o aviso.
  perform pg_advisory_xact_lock(hashtextextended('seen' || p_lodge::text || p_day::text || p_shift, 0));
  if exists (select 1 from public.shift_seen_reviews r where r.lodge_id = p_lodge and r.operational_day = p_day and r.shift = p_shift) then
    raise exception 'review_already_confirmed' using errcode = '22023';
  end if;
  -- Pelo residente, não pela estadia: quem trocou de cama com a janela aberta continua marcado.
  select coalesce(array_agg(distinct st.resident_id), '{}') into v_marked
  from public.stays st where st.id = any (coalesce(p_seen, '{}')) and st.lodge_id = p_lodge;
  -- As duas listas saem antes da gravação, para a marca nova não mudar a própria conta.
  select coalesce(array_agg(r.stay_id) filter (where r.seen or r.resident_id = any (v_marked)), '{}'),
         coalesce(array_agg(r.stay_id) filter (where not r.seen and not r.resident_id = any (v_marked) and not r.absent), '{}')
    into v_seen, v_not
  from public.shift_seen_rows(p_lodge, p_day, p_shift, p_at) r;
  insert into public.sightings (resident_id, lodge_id, seen_at, place, recorded_by)
  select r.resident_id, p_lodge, least(p_at, v_end - interval '1 minute'), 'Shift review', v_by
  from public.shift_seen_rows(p_lodge, p_day, p_shift, p_at) r
  where not r.seen and r.resident_id = any (v_marked);
  insert into public.shift_seen_reviews (lodge_id, operational_day, shift, confirmed_by, seen, not_seen)
  values (p_lodge, p_day, p_shift, v_by, v_seen, v_not);
  return jsonb_build_object('seen', cardinality(v_seen), 'not_seen', cardinality(v_not),
    'no_show_candidates', (select count(*) from public.residents_without_evidence(p_lodge, p_day, v_end)));
end $$;

create function public.confirm_shift_seen(p_lodge uuid, p_day date, p_shift text, p_seen uuid[], p_by uuid) returns jsonb
 language sql security definer set search_path to 'public'
as $$ select public.confirm_shift_seen_at(p_lodge, p_day, p_shift, p_seen, p_by, now()) $$;

create function public.night_seen_confirmed(p_lodge uuid, p_day date) returns boolean
 language sql stable security definer set search_path to 'public'
as $$ select exists (select 1 from public.shift_seen_reviews r where r.lodge_id = p_lodge and r.operational_day = p_day and r.shift = 'night') $$;

CREATE OR REPLACE FUNCTION public.no_show_review(p_lodge uuid, p_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_end timestamptz := public.operational_day_end(p_day);
begin
    if not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if not public.is_active_staff() then raise exception 'not_authorised' using errcode = '42501'; end if;
  return jsonb_build_object(
    'operational_day', p_day,
    'day_finished', now() >= v_end - interval '30 minutes',
    'pending_slots', to_jsonb(public.pending_slots(p_lodge, p_day)),
    'reviews', (select jsonb_build_object('day', jsonb_agg(x.r) filter (where x.shift = 'day') -> 0, 'night', jsonb_agg(x.r) filter (where x.shift = 'night') -> 0)
                from (select v.shift, jsonb_build_object('confirmed_at', v.confirmed_at,
                             'confirmed_by', coalesce(nullif(trim(s.display_name), ''), s.full_name)) as r
                      from public.shift_seen_reviews v join public.staff s on s.id = v.confirmed_by
                      where v.lodge_id = p_lodge and v.operational_day = p_day) x),
    'complete', public.night_seen_confirmed(p_lodge, p_day) and cardinality(public.pending_slots(p_lodge, p_day)) = 0,
    'candidates', coalesce((
      select jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'month_count', public.no_show_month_count(c.resident_id, c.stay_id, p_day)))
      from public.residents_without_evidence(p_lodge, p_day, v_end) c
    ), '[]'::jsonb),
    'confirmed', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'stay_id', n.stay_id, 'resident_id', n.resident_id,
        'first_name', r.first_name, 'last_name', r.last_name,
        'status', n.status, 'confirmed_at', n.confirmed_at, 'undo_reason', n.undo_reason,
        'month_count', public.no_show_month_count(n.resident_id, n.stay_id, p_day)) order by r.first_name)
      from public.no_shows n join public.residents r on r.id = n.resident_id
      where n.lodge_id = p_lodge and n.operational_day = p_day
    ), '[]'::jsonb)
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.confirm_no_shows(p_lodge uuid, p_day date, p_stays uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me uuid := public.current_staff_id();
  v_stay uuid;
  v_cand record;
  v_id uuid;
  v_count integer;
  v_limit integer := coalesce((public.param_value('presence.no_show_monthly_alert') #>> '{}')::int, 3);
  v_out jsonb := '[]'::jsonb;
begin
    if not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if v_me is null or not public.can_write_lodge(p_lodge) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  if now() < public.operational_day_end(p_day) - interval '30 minutes' then
    raise exception 'day_not_finished' using errcode = '22023';
  end if;
  if not public.night_seen_confirmed(p_lodge, p_day) then
    raise exception 'seen_not_confirmed' using errcode = '22023';
  end if;
  if cardinality(public.pending_slots(p_lodge, p_day)) > 0 then
    raise exception 'checks_pending' using errcode = '22023';
  end if;

  foreach v_stay in array coalesce(p_stays, '{}') loop
    select * into v_cand from public.residents_without_evidence(p_lodge, p_day, public.operational_day_end(p_day)) c
    where c.stay_id = v_stay;
    if not found then
      raise exception 'not_a_candidate' using errcode = '22023';
    end if;
    insert into public.no_shows (resident_id, stay_id, lodge_id, operational_day, confirmed_by)
    values (v_cand.resident_id, v_stay, p_lodge, p_day, v_me)
    returning id into v_id;
    v_count := public.no_show_month_count(v_cand.resident_id, v_stay, p_day);
    if v_count >= v_limit then
      insert into public.notifications (kind, audience, lodge_id, resident_id, payload)
      values ('no_show_monthly_limit', 'management', p_lodge, v_cand.resident_id, jsonb_build_object(
        'no_show_id', v_id, 'month_count', v_count, 'operational_day', p_day,
        'first_name', v_cand.first_name, 'last_name', v_cand.last_name));
    end if;
    v_out := v_out || jsonb_build_object('stay_id', v_stay, 'resident_id', v_cand.resident_id, 'no_show_id', v_id, 'month_count', v_count);
  end loop;
  return v_out;
end
$function$;

CREATE OR REPLACE FUNCTION public.pending_counts(p_lodge uuid)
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
    'no_shows', (select count(*) from (values (public.operational_day(now()) - 1), (public.operational_day(now()))) d(d)
                 cross join lateral public.residents_without_evidence(p_lodge, d.d, public.operational_day_end(d.d)) c
                 where public.night_seen_confirmed(p_lodge, d.d))
  ) end);
end
$function$;

do $$
declare f text;
begin
  foreach f in array array['pending_seen_reviews(uuid)', 'shift_seen_review(uuid, date, text)', 'confirm_shift_seen(uuid, date, text, uuid[], uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['pending_seen_reviews_at(uuid, timestamptz)', 'shift_seen_rows(uuid, date, text, timestamptz)',
    'confirm_shift_seen_at(uuid, date, text, uuid[], uuid, timestamptz)', 'night_seen_confirmed(uuid, date)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
