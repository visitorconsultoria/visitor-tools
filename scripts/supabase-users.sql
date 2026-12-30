create table if not exists public.app_users (
  id bigint generated always as identity primary key,
  username text not null unique,
  password text not null,
  display_name text not null default '',
  is_active boolean not null default true,
  allowed_menus text[] not null default array[]::text[],
  central_servicos_resource_scope text not null default 'all' check (central_servicos_resource_scope in ('all', 'self')),
  created_at timestamptz not null default now()
);

alter table public.app_users
  add column if not exists central_servicos_resource_scope text not null default 'all';

alter table public.app_users
  drop constraint if exists app_users_central_servicos_resource_scope_check;

alter table public.app_users
  add constraint app_users_central_servicos_resource_scope_check
  check (central_servicos_resource_scope in ('all', 'self'));

create index if not exists idx_app_users_username on public.app_users (username);
create index if not exists idx_app_users_active on public.app_users (is_active);

-- Primeira instalação: troque DEFINA-UMA-SENHA antes de executar. A API protege a senha ao iniciar.
-- Se o visitor já existe, nada muda.
insert into public.app_users (username, password, display_name, is_active, allowed_menus)
values ('visitor', 'DEFINA-UMA-SENHA', 'Visitor Admin', true, array['process', 'xml-excel', 'resume-ranking', 'estimativas', 'daily-activities'])
on conflict (username) do nothing;
