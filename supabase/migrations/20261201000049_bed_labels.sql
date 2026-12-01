-- Etiqueta da cama: 1A, 1B, 1C… (apartamentos: Apt1A). Gerada ao criar a cama, renomeável só pelo Admin,
-- única dentro da casa. As telas passam a mostrar a etiqueta no lugar de "quarto · número".

alter table public.beds add column label text;

-- Padrão: código do quarto (apartamento ganha o prefixo "Apt") + letra do número da cama (1 = A).
create function public.default_bed_label(p_room uuid, p_number integer) returns text
language sql stable security definer set search_path = public as $$
  select (case when r.kind = 'apartment' then 'Apt' else '' end) || r.code || chr(64 + p_number)
  from public.rooms r where r.id = p_room
$$;

update public.beds b set label = public.default_bed_label(b.room_id, b.number);
alter table public.beds alter column label set not null;
alter table public.beds add constraint beds_label_length check (char_length(trim(label)) between 1 and 12);

create function public.beds_label_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_lodge uuid;
begin
  if new.label is null then new.label := public.default_bed_label(new.room_id, new.number); end if;
  select lodge_id into v_lodge from public.rooms where id = new.room_id;
  if exists (
    select 1 from public.beds b join public.rooms r on r.id = b.room_id
    where r.lodge_id = v_lodge and lower(b.label) = lower(new.label) and b.id <> new.id
  ) then
    raise exception 'bed_label_exists' using errcode = '23505';
  end if;
  return new;
end $$;
create trigger beds_label_guard before insert or update of label on public.beds
  for each row execute function public.beds_label_guard();

-- Leitura por coluna (como o resto de beds): a etiqueta é pública para quem já lê as camas.
do $$
begin
  if exists (select 1 from information_schema.column_privileges
             where table_schema = 'public' and table_name = 'beds' and grantee = 'authenticated' and privilege_type = 'SELECT' and column_name = 'number') then
    grant select (label) on public.beds to authenticated;
  end if;
end $$;

create function public.rename_bed(p_bed uuid, p_label text) returns void
language plpgsql security definer set search_path = public as $$
declare v_label text := trim(coalesce(p_label, ''));
begin
  perform public.structure_guard();
  if v_label = '' then raise exception 'name_required' using errcode = '22023'; end if;
  if char_length(v_label) > 12 then raise exception 'invalid_name' using errcode = '22023'; end if;
  if not exists (select 1 from public.beds where id = p_bed) then raise exception 'bed_not_found' using errcode = 'P0002'; end if;
  update public.beds set label = v_label where id = p_bed;
end $$;

-- Renomear o quarto leva junto as etiquetas que ainda são as padrão; as renomeadas à mão ficam como estão.
create or replace function public.rename_room(p_room uuid, p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare v_code text := trim(coalesce(p_code, '')); v_r public.rooms;
begin
  perform public.structure_guard();
  if v_code = '' then raise exception 'name_required' using errcode = '22023'; end if;
  if char_length(v_code) > 20 then raise exception 'invalid_name' using errcode = '22023'; end if;
  select * into v_r from public.rooms where id = p_room;
  if not found then raise exception 'room_not_found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.rooms where lodge_id = v_r.lodge_id and kind = v_r.kind and lower(code) = lower(v_code) and id <> p_room) then
    raise exception 'room_exists' using errcode = '23505';
  end if;
  update public.rooms set code = v_code where id = p_room;
  update public.beds b set label = (case when v_r.kind = 'apartment' then 'Apt' else '' end) || v_code || chr(64 + b.number)
    where b.room_id = p_room and b.label = (case when v_r.kind = 'apartment' then 'Apt' else '' end) || v_r.code || chr(64 + b.number);
end $$;

-- ---------------------------------------------------------------------------
-- As telas leem a etiqueta junto com o resto (coluna acrescentada ao fim).
create or replace view public.bed_occupancy with (security_invoker = true) as
 SELECT l.id AS lodge_id, l.code AS lodge_code, r.id AS room_id, r.kind AS room_kind, r.code AS room_code, r.sort_order AS room_sort,
    b.id AS bed_id, b.number AS bed_number, b.status AS bed_status, s.id AS stay_id, s.status AS stay_status, s.admitted_at,
    res.id AS resident_id, res.first_name, res.last_name, res.date_of_birth, res.pass_id,
    COALESCE(has_final_warning(res.id), false) AS final_warning,
    b.label AS bed_label
   FROM beds b
     JOIN rooms r ON r.id = b.room_id
     JOIN lodges l ON l.id = r.lodge_id
     LEFT JOIN stays s ON s.bed_id = b.id AND s.status <> 'ended'::stay_status
     LEFT JOIN residents res ON res.id = s.resident_id
  WHERE b.active AND r.active AND l.active;

drop function public.dinner_sheet(uuid, date);
create function public.dinner_sheet(p_lodge uuid, p_day date)
 returns table(stay_id uuid, resident_id uuid, first_name text, last_name text, room_kind room_kind, room_code text, room_sort integer, bed_number integer, served boolean, marked_by uuid, final_warning boolean, bed_label text)
 language plpgsql stable security definer set search_path to 'public' as $function$
#variable_conflict use_column
begin
  if not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return query select st.id, st.resident_id, r.first_name, r.last_name, rm.kind, rm.code, rm.sort_order, b.number, m.served, m.marked_by,
         public.has_final_warning(st.resident_id), b.label
  from public.dinner_stays(p_lodge, p_day) st
  join public.residents r on r.id = st.resident_id
  join public.beds b on b.id = st.bed_id
  join public.rooms rm on rm.id = b.room_id
  left join public.dinner_services s on s.lodge_id = p_lodge and s.operational_day = p_day
  left join public.dinner_marks m on m.service_id = s.id and m.stay_id = st.id
  where public.is_active_staff()
  order by rm.sort_order, rm.code, b.number;
end
$function$;
revoke all on function public.dinner_sheet(uuid, date) from public, anon;
grant execute on function public.dinner_sheet(uuid, date) to authenticated, service_role;

drop function public.residents_without_evidence(uuid, date, timestamptz);
create function public.residents_without_evidence(p_lodge uuid, p_day date, p_at timestamp with time zone)
 returns table(stay_id uuid, resident_id uuid, first_name text, last_name text, room_kind room_kind, room_code text, bed_number integer, bed_label text)
 language plpgsql stable security definer set search_path to 'public' as $function$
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
      where a.resident_id = st.resident_id
        and a.starts_at < least(p_at, public.operational_day_end(p_day))
        and public.absence_effective_end(a) > public.operational_day_start(p_day))
    and not exists (
      select 1 from public.no_shows n
      where n.resident_id = st.resident_id and n.operational_day = p_day and n.status = 'confirmed')
  order by rm.sort_order, rm.code, b.number;
end
$function$;
revoke all on function public.residents_without_evidence(uuid, date, timestamptz) from public, anon, authenticated;
grant execute on function public.residents_without_evidence(uuid, date, timestamptz) to service_role;

drop function public.room_check_sheet(uuid);
create function public.room_check_sheet(p_run uuid)
 returns table(room_id uuid, room_kind room_kind, room_code text, room_sort integer, bed_id uuid, bed_number integer, bed_status bed_status, stay_id uuid, resident_id uuid, first_name text, last_name text, date_of_birth date, absence_id uuid, result check_result, marked_by uuid, final_warning boolean, bed_label text)
 language plpgsql stable security definer set search_path to 'public' as $function$
declare
  v_run public.room_check_runs;
begin
  if not public.is_active_staff() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_run from public.room_check_runs where id = p_run;
  if not found then raise exception 'run_not_found' using errcode = 'P0002'; end if;

  return query
  select r.id, r.kind, r.code, r.sort_order,
         b.id, b.number, b.status,
         s.id, res.id, res.first_name, res.last_name, res.date_of_birth,
         (public.active_absence(s.id, v_run.checked_at)).id,
         m.result, m.marked_by,
         coalesce(public.has_final_warning(res.id), false),
         b.label
  from public.beds b
  join public.rooms r on r.id = b.room_id
  left join public.stays_present_at(v_run.lodge_id, v_run.checked_at) s on s.bed_id = b.id
  left join public.residents res on res.id = s.resident_id
  left join public.room_check_marks m on m.run_id = v_run.id and m.stay_id = s.id
  where r.lodge_id = v_run.lodge_id and b.active and r.active
  order by r.sort_order, r.code, b.number;
end
$function$;
revoke all on function public.room_check_sheet(uuid) from public, anon;
grant execute on function public.room_check_sheet(uuid) to authenticated, service_role;

drop function public.seen_for_day(uuid, date);
create function public.seen_for_day(p_lodge uuid, p_day date)
 returns table(resident_id uuid, stay_id uuid, first_name text, last_name text, room_kind room_kind, room_code text, bed_number integer, seen_day boolean, seen_night boolean, day_sources text[], night_sources text[], bed_label text)
 language plpgsql stable security definer set search_path to 'public' as $function$
#variable_conflict use_column
begin
  if not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return query select st.resident_id, st.id, res.first_name, res.last_name, rm.kind, rm.code, b.number,
         exists (select 1 from public.resident_evidence(st.resident_id, p_day) e where e.shift = 'day'),
         exists (select 1 from public.resident_evidence(st.resident_id, p_day) e where e.shift = 'night'),
         array(select distinct e.source from public.resident_evidence(st.resident_id, p_day) e where e.shift = 'day' order by 1),
         array(select distinct e.source from public.resident_evidence(st.resident_id, p_day) e where e.shift = 'night' order by 1),
         b.label
  from public.stays st
  join public.residents res on res.id = st.resident_id
  join public.beds b on b.id = st.bed_id
  join public.rooms rm on rm.id = b.room_id
  where public.is_active_staff()
    and st.lodge_id = p_lodge
    and st.admitted_at < public.operational_day_end(p_day)
    and (st.ended_at is null or st.ended_at > public.operational_day_start(p_day))
  order by rm.sort_order, rm.code, b.number;
end
$function$;
revoke all on function public.seen_for_day(uuid, date) from public, anon;
grant execute on function public.seen_for_day(uuid, date) to authenticated, service_role;

revoke all on function public.rename_bed(uuid, text) from public, anon;
grant execute on function public.rename_bed(uuid, text) to authenticated, service_role;

-- Perfil do residente: cada estadia traz a etiqueta da cama.
create or replace function public.open_resident_profile(p_resident uuid) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_profile jsonb;
begin
  if not public.can_see_resident(p_resident) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  if not public.is_active_staff() then
    raise exception 'not_authorised' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'resident', to_jsonb(r),
    'stays', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'lodge_id', s.lodge_id, 'lodge_code', l.code,
        'room_code', rm.code, 'room_kind', rm.kind, 'bed_number', b.number, 'bed_label', b.label,
        'status', s.status, 'admitted_at', s.admitted_at, 'ended_at', s.ended_at,
        'end_reason', s.end_reason, 'out_reason', s.out_reason,
        'out_decided_at', s.out_decided_at,
        'out_decided_by_name', (select coalesce(st.display_name, st.full_name) from public.staff st where st.id = s.out_decided_by),
        'version', s.version
      ) order by s.admitted_at desc)
      from public.stays s
      join public.lodges l on l.id = s.lodge_id
      join public.beds b on b.id = s.bed_id
      join public.rooms rm on rm.id = b.room_id
      where s.resident_id = r.id
    ), '[]'::jsonb)
  )
  into v_profile
  from public.residents r
  where r.id = p_resident;

  if v_profile is null then
    raise exception 'resident_not_found' using errcode = 'P0002';
  end if;

  insert into public.access_log (actor_user_id, actor_staff_id, resident_id)
  values (auth.uid(), public.current_staff_id(), p_resident);

  return v_profile;
end
$function$;
