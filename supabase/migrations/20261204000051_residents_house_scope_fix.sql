-- Auditoria: a conta de uma casa lia dados pessoais (nome, nascimento, PASS ID) de residentes da outra casa.
-- A política house_scope de residents testava "não tem nenhuma estadia" com um NOT EXISTS que roda sob a própria RLS
-- da conta: as estadias da outra casa ficam invisíveis, o residente parecia "sem estadia" e passava.
-- A checagem de existência agora é uma função que enxerga todas as estadias (sem RLS). O resto da regra é o mesmo:
-- sem estadia ainda (admissão em curso) ou com estadia numa casa visível; Admin e Float continuam vendo tudo.

create or replace function public.resident_has_stay(p_resident uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.stays s where s.resident_id = p_resident)
$$;
revoke all on function public.resident_has_stay(uuid) from public, anon;
grant execute on function public.resident_has_stay(uuid) to authenticated;

drop policy if exists house_scope on public.residents;
create policy house_scope on public.residents as restrictive for select to authenticated using (
  (select public.sees_all_lodges())
  or not public.resident_has_stay(residents.id)
  or exists (select 1 from public.stays s where s.resident_id = residents.id and public.can_see_lodge(s.lodge_id)));

-- As consultas por residente (esta política e as demais) passam a ter índice em todas as estadias, não só nas abertas.
create index if not exists stays_resident_idx on public.stays (resident_id);
