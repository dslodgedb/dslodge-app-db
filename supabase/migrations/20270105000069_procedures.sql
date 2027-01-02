-- Procedures: vídeos, apostilas e guias por função. Porters: todas as contas; Manager: a gestão; Owner: Owner e Developer.
create function public.can_view_procedures(p_audience text)
returns boolean language sql stable security definer set search_path = public as $$
  select case p_audience
    when 'porter' then public.is_active_staff()
    when 'manager' then public.is_management()
    when 'owner' then public.is_management() and public.current_staff_role() in ('owner', 'developer')
    else false
  end;
$$;
revoke all on function public.can_view_procedures(text) from public, anon;
grant execute on function public.can_view_procedures(text) to authenticated;

create table public.procedures (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  audience text not null check (audience in ('porter', 'manager', 'owner')),
  language text not null check (language in ('en', 'pt', 'pl')),
  kind text not null check (kind in ('video', 'image', 'gif', 'document')),
  position int not null,
  extra boolean not null default false,
  title text not null,
  moment text not null default '',
  subtitle text not null default '',
  steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array'),
  reminders jsonb not null default '[]'::jsonb check (jsonb_typeof(reminders) = 'array'),
  path text not null unique,
  seconds int,
  bytes int not null,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (audience, code, language),
  check (language <> 'pl' or audience = 'porter')
);
-- Só leitura pela API; o material entra por carga.
alter table public.procedures enable row level security;
revoke all on public.procedures from public, anon, authenticated;
grant select on public.procedures to authenticated;
create policy procedures_read on public.procedures for select to authenticated using (active and public.can_view_procedures(audience));

-- Arquivos em <função>/<idioma>/<código>.<ext>, num bucket privado. O banco de teste não tem Storage.
-- storage:start
do $do$
begin
  if to_regclass('storage.objects') is null then return; end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('procedures', 'procedures', false, 52428800, array['video/mp4', 'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'])
  on conflict (id) do nothing;
  execute $p$create policy procedures_files_read on storage.objects for select to authenticated
    using (bucket_id = 'procedures' and public.can_view_procedures((storage.foldername(name))[1]))$p$;
end $do$;
-- storage:end
