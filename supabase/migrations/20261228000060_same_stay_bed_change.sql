-- Troca de cama não é estadia nova. Cada cama continua sendo uma linha de `stays` ligada à anterior por
-- transfer_from_stay_id; aqui o banco passa a ler a cadeia inteira para "Resident since", Warnings e a trava do Final Warning.

-- A estadia e todas as camas anteriores ligadas a ela. Uso interno (sem grant).
create or replace function public.stay_chain_ids(p_stay uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  with recursive chain as (
    select id, transfer_from_stay_id from public.stays where id = p_stay
    union
    select s.id, s.transfer_from_stay_id from public.stays s join chain c on s.id = c.transfer_from_stay_id
  )
  select id from chain
$$;
revoke all on function public.stay_chain_ids(uuid) from public, anon, authenticated;

-- Entrada da pessoa na estadia atual, qualquer que seja a cama. Só para casas que quem pergunta pode ver.
create or replace function public.stay_resident_since(p_stay uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select public.stay_chain_start(s.id) from public.stays s
  where s.id = p_stay and public.is_active_staff() and public.can_see_lodge(s.lodge_id)
$$;
revoke all on function public.stay_resident_since(uuid) from public, anon;
grant execute on function public.stay_resident_since(uuid) to authenticated;

-- admitted_at continua sendo "nesta cama desde"; resident_since é acrescentada ao fim.
create or replace view public.bed_occupancy with (security_invoker = true) as
 SELECT l.id AS lodge_id, l.code AS lodge_code, r.id AS room_id, r.kind AS room_kind, r.code AS room_code, r.sort_order AS room_sort,
    b.id AS bed_id, b.number AS bed_number, b.status AS bed_status, s.id AS stay_id, s.status AS stay_status, s.admitted_at,
    res.id AS resident_id, res.first_name, res.last_name, res.date_of_birth, res.pass_id,
    COALESCE(has_final_warning(res.id), false) AS final_warning,
    b.label AS bed_label,
    case when s.id is not null then coalesce(public.stay_resident_since(s.id), s.admitted_at) end AS resident_since
   FROM beds b
     JOIN rooms r ON r.id = b.room_id
     JOIN lodges l ON l.id = r.lodge_id
     LEFT JOIN stays s ON s.bed_id = b.id AND s.status <> 'ended'::stay_status
     LEFT JOIN residents res ON res.id = s.resident_id
  WHERE b.active AND r.active AND l.active;

-- Warnings da estadia atual (com as camas anteriores). Só devolve estadias com pelo menos um, e só conta os dados nas casas visíveis.
create or replace function public.current_stay_warnings(p_lodge uuid default null)
returns table (stay_id uuid, total integer, final_active boolean)
language plpgsql stable security definer set search_path = public as $$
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
    where s.status <> 'ended' and (p_lodge is null or s.lodge_id = p_lodge) and public.can_see_lodge(s.lodge_id) and public.can_see_lodge(w.lodge_id)
    group by s.id;
end $$;
revoke all on function public.current_stay_warnings(uuid) from public, anon;
grant execute on function public.current_stay_warnings(uuid) to authenticated;

-- Handover do residente: os mais recentes primeiro, em páginas por data e id (nada se repete nem some na divisa).
create or replace function public.resident_handover(p_resident uuid, p_lodge uuid default null, p_before timestamptz default null,
                                                    p_before_id uuid default null, p_limit integer default 50)
returns table (id uuid, kind text, body text, occurred_at timestamptz, status text, lodge_id uuid, report_code text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_active_staff() or not public.can_see_resident(p_resident) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  return query
    select e.id, e.kind::text, e.body, e.occurred_at, e.status::text, e.lodge_id, e.report_code
    from public.handover_entries e
    where exists (select 1 from public.handover_mentions m where m.entry_id = e.id and m.resident_id = p_resident)
      and public.can_see_lodge(e.lodge_id)
      and (p_lodge is null or e.lodge_id = p_lodge)
      and (p_before is null or (e.occurred_at, e.id) < (p_before, coalesce(p_before_id, '00000000-0000-0000-0000-000000000000'::uuid)))
    order by e.occurred_at desc, e.id desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100);
end $$;
revoke all on function public.resident_handover(uuid, uuid, timestamptz, uuid, integer) from public, anon;
grant execute on function public.resident_handover(uuid, uuid, timestamptz, uuid, integer) to authenticated;

-- Warning: a trava "já existe um Final Warning ativo" vale para a estadia inteira, não só para a cama atual.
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
  if p_type = 'final_warning' and exists (select 1 from public.warnings where stay_id in (select public.stay_chain_ids(p_stay)) and type = 'final_warning' and active) then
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

-- Ex-residentes desta casa que hoje moram numa casa que a conta não vê: a tela não oferece Readmit. Só o id, sem casa nem cama.
create or replace function public.residents_living_elsewhere() returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct s.resident_id from public.stays s
  where s.status <> 'ended' and public.is_active_staff() and not public.can_see_lodge(s.lodge_id) and public.can_see_resident(s.resident_id)
$$;
revoke all on function public.residents_living_elsewhere() from public, anon;
grant execute on function public.residents_living_elsewhere() to authenticated;

-- Perfil: cada cama diz de qual veio, para a tela juntar as camas numa estadia só. O motivo da saída e quem decidiu
-- só vão para quem vê a casa onde aconteceu.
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
        'end_reason', s.end_reason, 'out_reason', case when public.can_see_lodge(s.lodge_id) then s.out_reason end,
        'out_decided_at', s.out_decided_at,
        'out_decided_by_name', (select coalesce(st.display_name, st.full_name) from public.staff st where st.id = s.out_decided_by and public.can_see_lodge(s.lodge_id)),
        'version', s.version, 'transfer_from_stay_id', s.transfer_from_stay_id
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
