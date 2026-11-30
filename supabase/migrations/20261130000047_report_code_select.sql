-- handover_entries usa permissão de leitura por coluna: report_code (migração 45) ficou de fora,
-- então o app (Handover, perfil do morador, Warnings) não conseguia lê-lo.
grant select (report_code) on public.handover_entries to authenticated;

-- Warning anterior ao recurso tem entrada sem código: não é "código não confirmado".
do $$
declare d text; r oid;
begin
  r := 'public.attention_items(uuid)'::regprocedure;
  d := pg_get_functiondef(r);
  if position('where w.lodge_id = p_lodge and w.code_confirmed_at is null' in d) = 0 then
    raise exception 'ponto de patch de attention_items não encontrado';
  end if;
  d := replace(d, 'where w.lodge_id = p_lodge and w.code_confirmed_at is null',
                  'where w.lodge_id = p_lodge and w.code_confirmed_at is null and e.report_code is not null');
  execute d;
end $$;
