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
