-- Admin (manager, owner, developer) pode assumir turnos Day/Night (função office), além do Porter.
-- Cleaner continua só na limpeza; Float continua Porter ou Manager.
do $$
declare d text; r oid;
begin
  r := 'public.save_rota_shift(uuid, uuid, uuid, text, timestamptz, timestamptz)'::regprocedure;
  d := pg_get_functiondef(r);
  if position($a$(p_function = 'office' and v_role <> 'porter')$a$ in d) = 0 then
    raise exception 'ponto de patch de save_rota_shift não encontrado';
  end if;
  d := replace(d, $a$(p_function = 'office' and v_role <> 'porter')$a$,
                  $a$(p_function = 'office' and v_role not in ('porter', 'manager', 'owner', 'developer'))$a$);
  execute d;
end $$;
