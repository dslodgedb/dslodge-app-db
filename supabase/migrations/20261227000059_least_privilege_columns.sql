-- Menor privilégio: a API só grava as colunas que as telas usam. Identificador, vínculo de login,
-- marca de demonstração, autoria e datas de criação deixam de ser alteráveis (nem pela gestão, nem por uma sessão roubada).
revoke update, insert on public.residents from authenticated;
grant update (first_name, last_name, date_of_birth, pass_id, notes, version) on public.residents to authenticated;

revoke update on public.staff from authenticated;
grant update (full_name, display_name, email, role, locale, home_lodge_id, must_change_password, active, version) on public.staff to authenticated;
revoke insert on public.staff from authenticated;
grant insert (user_id, full_name, display_name, email, role, locale, home_lodge_id, must_change_password) on public.staff to authenticated;
