-- Ajustes urgentes (dezembro de 2026).

-- 1) Editar e anular reports: qualquer usuário que escreve na casa pode (não só o autor), dentro da janela de correção;
--    a gestão pode sempre. O Audit já registra quem editou e quem anulou (trigger de auditoria em handover_entries).
create or replace function public.check_entry_correction(p_entry public.handover_entries) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.is_management() then return; end if;
  if not public.can_write_lodge(p_entry.lodge_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_entry.created_at < now() - public.correction_window() then
    raise exception 'correction_window_closed' using errcode = '42501';
  end if;
end $$;

-- 2) Nomes: a lista de presença dos horários fixos (12h, 18h, 22h) é a "Check-In List";
--    "Welfare Check" são os checks de 2 em 2 horas do Handover. Troca o texto que o banco grava.
do $$
declare d text; r oid;
begin
  r := 'public.room_check_done(uuid, date, text)'::regprocedure;
  d := pg_get_functiondef(r);
  if position($a$'Room Check Done'$a$ in d) = 0 then raise exception 'ponto de patch de room_check_done não encontrado'; end if;
  execute replace(d, $a$'Room Check Done'$a$, $a$'Welfare Check Done'$a$);
  r := 'public.launch_room_check(uuid)'::regprocedure;
  d := pg_get_functiondef(r);
  if position($a$'Room Check Done'$a$ in d) = 0 then raise exception 'ponto de patch de launch_room_check não encontrado'; end if;
  execute replace(d, $a$'Room Check Done'$a$, $a$'Check-In List Done'$a$);
end $$;

-- 3) Notice Board: avisos da gestão para todos os usuários das casas. Só o Admin publica; o autor nunca é mostrado
--    (aparece como "Management"); quem publicou fica no Audit. Leitura por coluna (sem created_by).
create table public.notices (
  id uuid primary key default gen_random_uuid(),
  body text not null check (length(trim(body)) between 1 and 1000),
  lodge_id uuid references public.lodges (id),           -- null = as duas casas
  created_by uuid not null references public.staff (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  removed_at timestamptz,
  removed_by uuid references public.staff (id)
);
create index notices_active_idx on public.notices (created_at desc) where removed_at is null;
alter table public.notices enable row level security;
revoke all on public.notices from anon, authenticated;
grant select (id, body, lodge_id, created_at, expires_at, removed_at) on public.notices to authenticated;
create policy notices_read on public.notices for select to authenticated
  using (public.is_active_staff() and removed_at is null and (expires_at is null or expires_at > now())
         and (lodge_id is null or public.can_see_lodge(lodge_id)));
create policy house_scope on public.notices as restrictive for select to authenticated
  using (lodge_id is null or public.can_see_lodge(lodge_id));
create trigger audit_notices after insert or update or delete on public.notices for each row execute function public.audit_row();

create or replace function public.post_notice(p_body text, p_lodge uuid default null, p_expires_at timestamptz default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'body_required' using errcode = '22023'; end if;
  if length(trim(p_body)) > 1000 then raise exception 'body_too_long' using errcode = '22023'; end if;
  if p_lodge is not null and not exists (select 1 from public.lodges where id = p_lodge) then raise exception 'lodge_not_found' using errcode = 'P0002'; end if;
  insert into public.notices (body, lodge_id, expires_at, created_by) values (trim(p_body), p_lodge, p_expires_at, public.current_staff_id()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.edit_notice(p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'body_required' using errcode = '22023'; end if;
  if length(trim(p_body)) > 1000 then raise exception 'body_too_long' using errcode = '22023'; end if;
  update public.notices set body = trim(p_body) where id = p_id and removed_at is null;
  if not found then raise exception 'notice_not_found' using errcode = 'P0002'; end if;
end $$;

create or replace function public.remove_notice(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  update public.notices set removed_at = now(), removed_by = public.current_staff_id() where id = p_id and removed_at is null;
  if not found then raise exception 'notice_not_found' using errcode = 'P0002'; end if;
end $$;

revoke all on function public.post_notice(text, uuid, timestamptz), public.edit_notice(uuid, text), public.remove_notice(uuid) from public, anon;
grant execute on function public.post_notice(text, uuid, timestamptz), public.edit_notice(uuid, text), public.remove_notice(uuid) to authenticated;
