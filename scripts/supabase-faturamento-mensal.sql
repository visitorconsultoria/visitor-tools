-- Faturamento Visitor: relatórios, faturamento, repasses, fechamentos, clientes e modelos.
-- Execute no Supabase SQL Editor antes de atualizar a API. Pode ser executado novamente sem apagar dados.
create table if not exists public.faturamento_mensal_documentos (
  colecao text not null check (colecao in ('clientes', 'modelos', 'consultores', 'config', 'despesas', 'fechamentos', 'relatorios')),
  id text not null,
  dados jsonb not null check (jsonb_typeof(dados) = 'object'),
  versao bigint not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por text not null default '',
  primary key (colecao, id)
);

create index if not exists idx_faturamento_mensal_atualizado
  on public.faturamento_mensal_documentos (atualizado_em desc);

-- Dados financeiros: somente a API (service_role) acessa. A chave anon do frontend não lê esta tabela.
alter table public.faturamento_mensal_documentos enable row level security;
revoke all on public.faturamento_mensal_documentos from public, anon, authenticated;
grant select, insert, update, delete on public.faturamento_mensal_documentos to service_role;
