-- Fecha o acesso direto às tabelas do Visitor Tools pela chave pública (anon), que vai junto com o site.
-- A API usa a service_role, que não é afetada. Pode ser executado mais de uma vez. Não altera nenhum dado.
-- Antes: confirme que nenhum outro sistema lê este banco com a chave anon ou authenticated.
begin;

do $$
declare
  tabela text;
begin
  foreach tabela in array array[
    'app_users', 'central_servicos_agendas', 'central_servicos_atendimento_historico', 'central_servicos_atendimentos',
    'central_servicos_contratos_servicos', 'central_servicos_controles_horas', 'central_servicos_despesas',
    'central_servicos_faturamento_repasses', 'central_servicos_faturamentos', 'central_servicos_pagamentos',
    'central_servicos_recursos', 'customer_hub_accesses', 'customer_hub_activities', 'customer_hub_clients',
    'customer_hub_contacts', 'customer_hub_processes', 'customer_hub_status_report_history', 'customer_hub_systems',
    'daily_activities', 'data_dictionary', 'dev_project_items', 'dev_projects', 'digte_demands', 'estimativa_items',
    'estimativas', 'faturamento_mensal_documentos', 'propostas_comerciais', 'rubrica_reference_catalogs',
    'rubrica_reference_items', 'rubrica_rule_items', 'rubrica_rule_sets', 'rubrica_validation_rules', 'ticket_hub_accesses'
  ] loop
    if to_regclass('public.' || tabela) is not null then
      execute format('alter table public.%I enable row level security', tabela);
      execute format('revoke all on public.%I from public, anon, authenticated', tabela);
    end if;
  end loop;

  -- Excel/CSV para SQL lê o dicionário de campos direto do Supabase quando a API falha: continua só leitura.
  if to_regclass('public.data_dictionary') is not null then
    grant select on public.data_dictionary to anon;
    drop policy if exists data_dictionary_leitura_publica on public.data_dictionary;
    create policy data_dictionary_leitura_publica on public.data_dictionary for select to anon using (true);
  end if;
end $$;

-- Tabelas criadas daqui em diante (por este usuário) também nascem fechadas.
alter default privileges in schema public revoke all on tables from anon, authenticated;

commit;

-- Conferência: só data_dictionary deve aparecer, com leitura = true e gravacao = false.
select c.relname as tabela,
  has_table_privilege('anon', c.oid, 'select') as leitura,
  has_table_privilege('anon', c.oid, 'insert') or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete') as gravacao
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p')
  and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert')
    or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete'))
order by 1;
