-- Linen Control: folha semanal de troca de enxoval por casa (Connolly quarta, Amiens sexta — configurável).
-- Cada cama tem quatro itens, sempre nesta ordem: Towel, Sheet, Pillowcase, Blanket. Item marcado = entregue; em branco = não entregue.
-- Lançamento pelo Porter ou Float, a partir da folha impressa; fechamento só pelo Admin. Tudo passa por funções (nada de escrita direta).

alter table public.lodges add column linen_weekday smallint not null default 3 check (linen_weekday between 1 and 7);  -- 1 = segunda … 7 = domingo
update public.lodges set linen_weekday = 5 where code = 'AMIENS';
update public.lodges set linen_weekday = 3 where code = 'CONNOLLY';
grant select (linen_weekday) on public.lodges to authenticated;

create function public.linen_items() returns text[] language sql immutable as $$ select array['towel', 'sheet', 'pillowcase', 'blanket'] $$;

create table public.linen_weeks (
  id uuid primary key default gen_random_uuid(),
  lodge_id uuid not null references public.lodges (id),
  week_start date not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  opening jsonb not null default '{"towel":0,"sheet":0,"pillowcase":0,"blanket":0}',   -- saldo que a casa tinha ao abrir a semana
  received jsonb not null default '{"towel":0,"sheet":0,"pillowcase":0,"blanket":0}',  -- peças limpas recebidas da lavanderia
  sent jsonb not null default '{"towel":0,"sheet":0,"pillowcase":0,"blanket":0}',      -- peças sujas enviadas à lavanderia
  created_by uuid not null references public.staff (id),
  created_at timestamptz not null default now(),
  closed_by uuid references public.staff (id),
  closed_at timestamptz,
  unique (lodge_id, week_start)
);

create table public.linen_beds (
  id uuid primary key default gen_random_uuid(),
  week_id uuid not null references public.linen_weeks (id) on delete cascade,
  bed_id uuid not null references public.beds (id),
  stay_id uuid references public.stays (id),          -- quem ocupava a cama quando a folha foi gerada (nulo = cama vazia)
  resident_id uuid references public.residents (id),
  unique (week_id, bed_id)
);
create index linen_beds_resident_idx on public.linen_beds (resident_id) where resident_id is not null;

create table public.linen_marks (
  id uuid primary key default gen_random_uuid(),
  linen_bed_id uuid not null references public.linen_beds (id) on delete cascade,
  item text not null check (item in ('towel', 'sheet', 'pillowcase', 'blanket')),
  marked_by uuid not null references public.staff (id),
  marked_at timestamptz not null default now(),
  unique (linen_bed_id, item)
);

alter table public.linen_weeks enable row level security;
alter table public.linen_beds enable row level security;
alter table public.linen_marks enable row level security;
revoke all on public.linen_weeks, public.linen_beds, public.linen_marks from anon, authenticated;
-- Sem leitura direta (tudo passa por funções); a política restritiva de casa fica como segunda trava, como nas demais tabelas.
create policy house_scope on public.linen_weeks as restrictive for select to authenticated using (public.can_see_lodge(lodge_id));
create trigger audit_linen_weeks after insert or update or delete on public.linen_weeks for each row execute function public.audit_row();
create trigger audit_linen_beds after insert or update or delete on public.linen_beds for each row execute function public.audit_row();
create trigger audit_linen_marks after insert or update or delete on public.linen_marks for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- Auxiliares
create function public.linen_norm(p_counts jsonb) returns jsonb
language plpgsql immutable as $$
declare v_out jsonb := '{"towel":0,"sheet":0,"pillowcase":0,"blanket":0}'; k text; v numeric;
begin
  if p_counts is null then return v_out; end if;
  if jsonb_typeof(p_counts) <> 'object' then raise exception 'invalid_count' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_counts) loop
    if not (k = any (public.linen_items())) then raise exception 'invalid_item' using errcode = '22023'; end if;
    if jsonb_typeof(p_counts -> k) <> 'number' then raise exception 'invalid_count' using errcode = '22023'; end if;
    v := (p_counts ->> k)::numeric;
    if v <> trunc(v) or v < 0 or v > 99999 then raise exception 'invalid_count' using errcode = '22023'; end if;
    v_out := jsonb_set(v_out, array[k], to_jsonb(v::int));
  end loop;
  return v_out;
end $$;

-- estoque = saldo anterior + Received − Sent
create function public.linen_stock(p_opening jsonb, p_received jsonb, p_sent jsonb) returns jsonb
language sql immutable as $$
  select jsonb_object_agg(i, coalesce((p_opening ->> i)::int, 0) + coalesce((p_received ->> i)::int, 0) - coalesce((p_sent ->> i)::int, 0))
  from unnest(public.linen_items()) i
$$;

create function public.linen_week_start(p_lodge uuid, p_day date) returns date
language sql stable security definer set search_path = public as $$
  select p_day - ((extract(isodow from p_day)::int - l.linen_weekday + 7) % 7)
  from public.lodges l where l.id = p_lodge
$$;

create function public.linen_guard_write(p_lodge uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.current_staff_id() is null or not public.is_active_staff() or not public.can_write_lodge(p_lodge) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
end $$;

create function public.linen_guard_management() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
end $$;

create function public.set_linen_weekday(p_lodge uuid, p_weekday integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.linen_guard_management();
  if p_weekday is null or p_weekday < 1 or p_weekday > 7 then raise exception 'invalid_parameter' using errcode = '22023'; end if;
  update public.lodges set linen_weekday = p_weekday where id = p_lodge;
  if not found then raise exception 'lodge_not_found' using errcode = 'P0002'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Abrir a semana (idempotente): uma linha por cama ativa da casa, com o residente do momento.
create function public.open_linen_week(p_lodge uuid, p_week_start date default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_start date; v_week public.linen_weeks; v_prev public.linen_weeks; v_open jsonb := '{"towel":0,"sheet":0,"pillowcase":0,"blanket":0}';
begin
  perform public.linen_guard_write(p_lodge);
  if not exists (select 1 from public.lodges where id = p_lodge) then raise exception 'lodge_not_found' using errcode = 'P0002'; end if;
  v_start := coalesce(p_week_start, public.linen_week_start(p_lodge, public.operational_day(now())));
  if v_start <> public.linen_week_start(p_lodge, v_start) then raise exception 'invalid_week' using errcode = '22023'; end if;

  select * into v_week from public.linen_weeks where lodge_id = p_lodge and week_start = v_start;
  if not found then
    select * into v_prev from public.linen_weeks where lodge_id = p_lodge and week_start < v_start order by week_start desc limit 1;
    if found then v_open := public.linen_stock(v_prev.opening, v_prev.received, v_prev.sent); end if;
    insert into public.linen_weeks (lodge_id, week_start, opening, created_by)
      values (p_lodge, v_start, v_open, public.current_staff_id()) returning * into v_week;
  end if;
  if v_week.status = 'closed' then return v_week.id; end if;

  insert into public.linen_beds (week_id, bed_id, stay_id, resident_id)
  select v_week.id, b.id, s.id, s.resident_id
  from public.beds b
  join public.rooms r on r.id = b.room_id
  left join lateral (select st.id, st.resident_id from public.stays st where st.bed_id = b.id and st.status <> 'ended' order by st.admitted_at desc limit 1) s on true
  where r.lodge_id = p_lodge and b.active and r.active
  on conflict (week_id, bed_id) do update set stay_id = excluded.stay_id, resident_id = excluded.resident_id
    where not exists (select 1 from public.linen_marks m where m.linen_bed_id = public.linen_beds.id);
  return v_week.id;
end $$;

-- A folha: ordem estrita por quarto e cama; marks = { item: { by, at } } só dos itens entregues.
create function public.linen_sheet(p_week uuid)
returns table (linen_bed_id uuid, bed_id uuid, bed_label text, room_kind public.room_kind, room_code text, room_sort integer, bed_number integer,
               resident_id uuid, first_name text, last_name text, marks jsonb)
language plpgsql stable security definer set search_path = public as $$
declare v_lodge uuid;
begin
  select lodge_id into v_lodge from public.linen_weeks where id = p_week;
  if v_lodge is null then raise exception 'week_not_found' using errcode = 'P0002'; end if;
  if not public.is_active_staff() or not public.can_see_lodge(v_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return query
  select lb.id, b.id, b.label, r.kind, r.code, r.sort_order, b.number, lb.resident_id, res.first_name, res.last_name,
         coalesce((select jsonb_object_agg(m.item, jsonb_build_object('by', coalesce(st.display_name, st.full_name), 'at', m.marked_at))
                   from public.linen_marks m join public.staff st on st.id = m.marked_by where m.linen_bed_id = lb.id), '{}'::jsonb)
  from public.linen_beds lb
  join public.beds b on b.id = lb.bed_id
  join public.rooms r on r.id = b.room_id
  left join public.residents res on res.id = lb.resident_id
  where lb.week_id = p_week
  order by r.sort_order, r.code, b.number;
end $$;

create function public.mark_linen(p_linen_bed uuid, p_item text, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_week public.linen_weeks;
begin
  select w.* into v_week from public.linen_beds lb join public.linen_weeks w on w.id = lb.week_id where lb.id = p_linen_bed;
  if not found then raise exception 'linen_bed_not_found' using errcode = 'P0002'; end if;
  perform public.linen_guard_write(v_week.lodge_id);
  if p_item is null or not (p_item = any (public.linen_items())) then raise exception 'invalid_item' using errcode = '22023'; end if;
  if v_week.status = 'closed' then raise exception 'week_closed' using errcode = '23514'; end if;
  if coalesce(p_done, true) then
    insert into public.linen_marks (linen_bed_id, item, marked_by) values (p_linen_bed, p_item, public.current_staff_id())
    on conflict (linen_bed_id, item) do nothing;
  else
    delete from public.linen_marks where linen_bed_id = p_linen_bed and item = p_item;
  end if;
end $$;

create function public.save_linen_totals(p_week uuid, p_received jsonb, p_sent jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_week public.linen_weeks;
begin
  select * into v_week from public.linen_weeks where id = p_week;
  if not found then raise exception 'week_not_found' using errcode = 'P0002'; end if;
  perform public.linen_guard_write(v_week.lodge_id);
  if v_week.status = 'closed' then raise exception 'week_closed' using errcode = '23514'; end if;
  update public.linen_weeks set received = public.linen_norm(p_received), sent = public.linen_norm(p_sent) where id = p_week;
end $$;

create function public.set_linen_opening(p_week uuid, p_opening jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_week public.linen_weeks;
begin
  perform public.linen_guard_management();
  select * into v_week from public.linen_weeks where id = p_week;
  if not found then raise exception 'week_not_found' using errcode = 'P0002'; end if;
  if v_week.status = 'closed' then raise exception 'week_closed' using errcode = '23514'; end if;
  update public.linen_weeks set opening = public.linen_norm(p_opening) where id = p_week;
end $$;

create function public.close_linen_week(p_week uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.linen_guard_management();
  update public.linen_weeks set status = 'closed', closed_by = public.current_staff_id(), closed_at = now() where id = p_week and status = 'open';
  if not found then raise exception 'week_not_found' using errcode = 'P0002'; end if;
end $$;

create function public.reopen_linen_week(p_week uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.linen_guard_management();
  update public.linen_weeks set status = 'open', closed_by = null, closed_at = null where id = p_week and status = 'closed';
  if not found then raise exception 'week_not_found' using errcode = 'P0002'; end if;
end $$;

-- Totais: distribuído = soma dos checks; variação = Sent − Distributed; estoque = saldo anterior + Received − Sent.
create function public.linen_summary(p_week uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_week public.linen_weeks; v_dist jsonb; v_var jsonb;
begin
  select * into v_week from public.linen_weeks where id = p_week;
  if not found then raise exception 'week_not_found' using errcode = 'P0002'; end if;
  if not public.is_active_staff() or not public.can_see_lodge(v_week.lodge_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  select jsonb_object_agg(i, (select count(*) from public.linen_marks m join public.linen_beds lb on lb.id = m.linen_bed_id where lb.week_id = p_week and m.item = i))
    into v_dist from unnest(public.linen_items()) i;
  select jsonb_object_agg(i, (v_week.sent ->> i)::int - (v_dist ->> i)::int) into v_var from unnest(public.linen_items()) i;
  return jsonb_build_object('status', v_week.status, 'opening', v_week.opening, 'distributed', v_dist, 'received', v_week.received,
                            'sent', v_week.sent, 'variance', v_var, 'stock', public.linen_stock(v_week.opening, v_week.received, v_week.sent));
end $$;

create function public.linen_weeks_list(p_lodge uuid)
returns table (id uuid, week_start date, status text, closed_by_name text, closed_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_active_staff() or not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return query
  select w.id, w.week_start, w.status, coalesce(st.display_name, st.full_name), w.closed_at
  from public.linen_weeks w left join public.staff st on st.id = w.closed_by
  where w.lodge_id = p_lodge order by w.week_start desc limit 52;
end $$;

-- Perfil do residente (só leitura): o que recebeu em cada semana.
create function public.linen_for_resident(p_resident uuid)
returns table (week_start date, lodge_id uuid, bed_label text, items text[])
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_active_staff() or not public.can_see_resident(p_resident) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return query
  select w.week_start, w.lodge_id, b.label,
         coalesce((select array_agg(i order by array_position(public.linen_items(), i))
                   from unnest(public.linen_items()) i
                   where exists (select 1 from public.linen_marks m where m.linen_bed_id = lb.id and m.item = i)), '{}'::text[])
  from public.linen_beds lb
  join public.linen_weeks w on w.id = lb.week_id
  join public.beds b on b.id = lb.bed_id
  where lb.resident_id = p_resident
  order by w.week_start desc limit 26;
end $$;

revoke all on function
  public.linen_items(), public.linen_norm(jsonb), public.linen_stock(jsonb, jsonb, jsonb), public.linen_week_start(uuid, date),
  public.linen_guard_write(uuid), public.linen_guard_management(), public.set_linen_weekday(uuid, integer),
  public.open_linen_week(uuid, date), public.linen_sheet(uuid), public.mark_linen(uuid, text, boolean),
  public.save_linen_totals(uuid, jsonb, jsonb), public.set_linen_opening(uuid, jsonb), public.close_linen_week(uuid),
  public.reopen_linen_week(uuid), public.linen_summary(uuid), public.linen_weeks_list(uuid), public.linen_for_resident(uuid)
from public, anon;
grant execute on function
  public.linen_items(), public.linen_week_start(uuid, date), public.set_linen_weekday(uuid, integer),
  public.open_linen_week(uuid, date), public.linen_sheet(uuid), public.mark_linen(uuid, text, boolean),
  public.save_linen_totals(uuid, jsonb, jsonb), public.set_linen_opening(uuid, jsonb), public.close_linen_week(uuid),
  public.reopen_linen_week(uuid), public.linen_summary(uuid), public.linen_weeks_list(uuid), public.linen_for_resident(uuid)
to authenticated, service_role;
