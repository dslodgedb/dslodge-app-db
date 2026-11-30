-- handover_entries usa permissão de leitura por coluna: report_code (migração 45) ficou de fora,
-- então o app (Handover, perfil do morador, Warnings) não conseguia lê-lo.
grant select (report_code) on public.handover_entries to authenticated;
