-- Admissão pelo print do PASS.
-- Ex-residentes da carga do histórico não têm PASS ID: sem a busca pelo nome seriam cadastrados em dobro e o aviso de Blacklist não apareceria.

-- 1) Nome sem acento, caixa, espaço, apóstrofo, hífen nem ponto: "Seán O'Brien" = "sean obrien".
create function public.name_key(p_name text) returns text language sql immutable set search_path = public as $$
  select lower(regexp_replace(normalize(coalesce(p_name, ''), NFD), '[\u0300-\u036f\s''’`.-]', '', 'g'))
$$;
revoke all on function public.name_key(text) from public, anon, authenticated;

-- 2) Possíveis ex-residentes. Só sugere: quem decide se é a mesma pessoa é o Staff.
--    Vale para todas as casas, como active_blacklist: a pessoa pode voltar pela outra.
create function public.find_possible_former(p_first_name text, p_last_name text, p_date_of_birth date default null)
returns table (resident_id uuid, first_name text, last_name text, date_of_birth date, last_ended_at timestamptz, last_house text, blacklisted boolean)
language sql stable security definer set search_path = public as $$
  select r.id, r.first_name, r.last_name, r.date_of_birth, s.ended_at, l.name,
         exists (select 1 from public.active_blacklist(r.id))
  from public.residents r
  join lateral (select x.ended_at, x.lodge_id from public.stays x where x.resident_id = r.id order by x.ended_at desc limit 1) s on true
  join public.lodges l on l.id = s.lodge_id
  where public.is_active_staff()
    and public.name_key(p_first_name) <> '' and public.name_key(p_last_name) <> ''
    and public.name_key(r.first_name) = public.name_key(p_first_name)
    and public.name_key(r.last_name) = public.name_key(p_last_name)
    and coalesce(trim(r.pass_id), '') = ''
    and (r.date_of_birth is null or p_date_of_birth is null or r.date_of_birth = p_date_of_birth)
    and not exists (select 1 from public.stays o where o.resident_id = r.id and o.status <> 'ended')
  order by s.ended_at desc
$$;
revoke all on function public.find_possible_former(text, text, date) from public, anon;
grant execute on function public.find_possible_former(text, text, date) to authenticated;

-- 3) Volta no cadastro antigo: PASS ID e nascimento completam só o que está vazio, na mesma transação da estadia.
create or replace function public.admit_resident(p_lodge uuid, p_bed uuid, p_resident_id uuid default null, p_first_name text default null,
                                                 p_last_name text default null, p_date_of_birth date default null, p_pass_id text default null,
                                                 p_admitted_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := public.current_staff_id();
  v_resident uuid := p_resident_id;
  v_stay uuid;
  v_pass text := nullif(trim(coalesce(p_pass_id, '')), '');
begin
  if not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if v_me is null or not public.can_write_lodge(p_lodge) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  if p_admitted_at is not null and p_admitted_at > now() + interval '5 minutes' then
    raise exception 'admitted_in_future' using errcode = '22023';
  end if;

  if v_resident is null then
    if coalesce(trim(p_first_name), '') = '' then raise exception 'name_required' using errcode = '22023'; end if;
    if v_pass is null then raise exception 'pass_id_required' using errcode = '22023'; end if;
    if exists (select 1 from public.residents where lower(pass_id) = lower(v_pass)) then
      raise exception 'pass_id_exists' using errcode = '23505';
    end if;
    insert into public.residents (first_name, last_name, date_of_birth, pass_id, created_by)
    values (trim(p_first_name), coalesce(trim(p_last_name), ''), p_date_of_birth, v_pass, v_me)
    returning id into v_resident;
  else
    if not exists (select 1 from public.residents where id = v_resident) then raise exception 'resident_not_found' using errcode = 'P0002'; end if;
    if exists (select 1 from public.stays where resident_id = v_resident and status <> 'ended') then
      raise exception 'already_resident' using errcode = '23505';
    end if;
    if v_pass is not null and exists (select 1 from public.residents where id = v_resident and coalesce(trim(pass_id), '') = '')
       and exists (select 1 from public.residents where id <> v_resident and lower(pass_id) = lower(v_pass)) then
      raise exception 'pass_id_exists' using errcode = '23505';
    end if;
    update public.residents
       set pass_id = coalesce(nullif(trim(pass_id), ''), v_pass), date_of_birth = coalesce(date_of_birth, p_date_of_birth)
     where id = v_resident
       and ((coalesce(trim(pass_id), '') = '' and v_pass is not null) or (date_of_birth is null and p_date_of_birth is not null));
  end if;

  perform public.release_cancelled_bed(p_bed, p_admitted_at);
  insert into public.stays (resident_id, lodge_id, bed_id, admitted_at, created_by)
  values (v_resident, p_lodge, p_bed, coalesce(p_admitted_at, now()), v_me)
  returning id into v_stay;
  return v_stay;
end $$;
