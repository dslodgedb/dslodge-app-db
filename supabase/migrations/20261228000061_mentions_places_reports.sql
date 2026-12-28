-- Menções no Handover: além de residente e colega (@), quarto ou cama da casa (#) e outro report (!).
-- O vínculo guarda o id e o rótulo do momento em que foi escrito. Renomear a cama depois não muda a nota.
-- As chamadas da versão anterior (só resident_id e staff_id) continuam iguais.
alter table public.handover_mentions
  add column room_id uuid references public.rooms(id),
  add column bed_id uuid references public.beds(id),
  add column ref_entry_id uuid references public.handover_entries(id),
  add column label text;
alter table public.handover_mentions drop constraint handover_mentions_check;
alter table public.handover_mentions add constraint handover_mentions_one_target
  check (num_nonnulls(resident_id, staff_id, room_id, bed_id, ref_entry_id) = 1);
create index handover_mentions_bed_idx on public.handover_mentions(bed_id) where bed_id is not null;
create index handover_mentions_room_idx on public.handover_mentions(room_id) where room_id is not null;
create index handover_mentions_ref_idx on public.handover_mentions(ref_entry_id) where ref_entry_id is not null;

-- Confere o destino no servidor e escreve o rótulo; o que o navegador mandar como rótulo não vale.
create function public.handover_mentions_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_lodge uuid;
begin
  new.label := null;
  if num_nonnulls(new.resident_id, new.staff_id, new.room_id, new.bed_id, new.ref_entry_id) <> 1 then return new; end if; -- a restrição da tabela recusa
  if new.resident_id is not null or new.staff_id is not null then return new; end if;
  select lodge_id into v_lodge from public.handover_entries where id = new.entry_id;
  if new.room_id is not null then
    select case when r.kind = 'apartment' then 'Apt ' else 'Room ' end || r.code into new.label
      from public.rooms r where r.id = new.room_id and r.lodge_id = v_lodge;
  elsif new.bed_id is not null then
    select b.label into new.label
      from public.beds b join public.rooms r on r.id = b.room_id where b.id = new.bed_id and r.lodge_id = v_lodge;
  else
    select e.report_code into new.label
      from public.handover_entries e where e.id = new.ref_entry_id and e.id <> new.entry_id and public.can_see_lodge(e.lodge_id);
  end if;
  if new.label is null then raise exception 'invalid_mention' using errcode = '22023'; end if;
  return new;
end $$;
revoke all on function public.handover_mentions_guard() from public, anon, authenticated;
create trigger handover_mentions_guard before insert on public.handover_mentions
  for each row execute function public.handover_mentions_guard();

create or replace function public.insert_handover_entry(p_lodge uuid, p_kind text, p_body text, p_occurred_at timestamptz, p_mentions jsonb,
  p_late_reason text default null, p_round_day date default null, p_round_slot text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_m jsonb;
  v_code text;
begin
  if not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  v_code := case when p_kind in ('note', 'maintenance', 'warning', 'bed_cancel', 'bed_blacklist', 'bed_out', 'out_withdrawn', 'fw_deactivated', 'fridge_alert')
                 then public.next_report_code(p_lodge) end;
  insert into public.handover_entries (lodge_id, kind, body, occurred_at, operational_day, round_slot, author_id, late_reason, report_code)
  values (p_lodge, p_kind, trim(p_body), p_occurred_at, coalesce(p_round_day, public.operational_day(p_occurred_at)),
          p_round_slot, public.current_staff_id(), p_late_reason, v_code)
  returning id into v_id;
  for v_m in select * from jsonb_array_elements(coalesce(p_mentions, '[]'::jsonb)) loop
    insert into public.handover_mentions (entry_id, resident_id, staff_id, room_id, bed_id, ref_entry_id)
    values (v_id, nullif(v_m ->> 'resident_id', '')::uuid, nullif(v_m ->> 'staff_id', '')::uuid,
            nullif(v_m ->> 'room_id', '')::uuid, nullif(v_m ->> 'bed_id', '')::uuid, nullif(v_m ->> 'ref_entry_id', '')::uuid);
  end loop;
  return v_id;
end $$;

-- Editar tira só o que saiu e inclui só o que entrou: a menção que fica mantém a linha e o rótulo antigos.
create or replace function public.correct_handover_note(p_id uuid, p_body text, p_mentions jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_e public.handover_entries;
  v_m jsonb;
begin
  select * into v_e from public.handover_entries where id = p_id for update;
  if not found then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
  perform public.check_entry_correction(v_e);
  if v_e.kind = 'round' then raise exception 'round_not_editable' using errcode = '22023'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'body_required' using errcode = '22023'; end if;
  update public.handover_entries set body = trim(p_body) where id = p_id;
  if p_mentions is not null then
    delete from public.handover_mentions m where m.entry_id = p_id and not exists (
      select 1 from jsonb_array_elements(p_mentions) j
      where (nullif(j ->> 'resident_id', '')::uuid, nullif(j ->> 'staff_id', '')::uuid, nullif(j ->> 'room_id', '')::uuid,
             nullif(j ->> 'bed_id', '')::uuid, nullif(j ->> 'ref_entry_id', '')::uuid)
            is not distinct from (m.resident_id, m.staff_id, m.room_id, m.bed_id, m.ref_entry_id));
    for v_m in select * from jsonb_array_elements(p_mentions) loop
      insert into public.handover_mentions (entry_id, resident_id, staff_id, room_id, bed_id, ref_entry_id)
      select p_id, n.r, n.s, n.rm, n.b, n.e
      from (select nullif(v_m ->> 'resident_id', '')::uuid r, nullif(v_m ->> 'staff_id', '')::uuid s, nullif(v_m ->> 'room_id', '')::uuid rm,
                   nullif(v_m ->> 'bed_id', '')::uuid b, nullif(v_m ->> 'ref_entry_id', '')::uuid e) n
      where not exists (select 1 from public.handover_mentions m where m.entry_id = p_id
        and (m.resident_id, m.staff_id, m.room_id, m.bed_id, m.ref_entry_id) is not distinct from (n.r, n.s, n.rm, n.b, n.e));
    end loop;
  end if;
end
$$;
