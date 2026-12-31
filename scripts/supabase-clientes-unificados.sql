-- Cadastro único de clientes: Faturamento Visitor (base) e Central de Clientes.
-- O cadastro do Faturamento manda nos dados em comum. A linha da Central continua com o mesmo id, então
-- contatos, acessos, sistemas, processos, histórico e status report não mudam de lugar.
-- Alterar em uma tela atualiza a outra na mesma gravação. Pode ser executado mais de uma vez.
-- Execute ANTES de publicar a API. Requer supabase-faturamento-mensal.sql.
begin;

alter table public.customer_hub_clients
  add column if not exists faturamento_id text unique,
  add column if not exists nome_relatorio text not null default '',
  add column if not exists sigla text not null default '',
  add column if not exists contato text not null default '',
  add column if not exists email_contato text not null default '';

create or replace function public.clientes_slug(texto text) returns text
language sql immutable set search_path to '' as $$
  select left(trim(both '_' from regexp_replace(translate(lower(texto),
    'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+', '_', 'g')), 40)
$$;

create or replace function public.clientes_cnpj(digitos text) returns text
language sql immutable set search_path to '' as $$
  select case when digitos ~ '^\d{14}$'
    then regexp_replace(digitos, '^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$', '\1.\2.\3/\4-\5') else digitos end
$$;

-- O que depende do cliente. Vazio = pode excluir.
create or replace function public.clientes_vinculos(hub_id bigint, fat_id text, nome_cliente text) returns text
language sql stable set search_path to '' as $$
  select coalesce(string_agg(n || ' ' || rotulo, ', '), '') from (
    select count(*) n, 'relatório(s) de faturamento' rotulo from public.faturamento_mensal_documentos
      where colecao = 'relatorios' and (dados ->> 'clienteId' = fat_id or coalesce(dados -> 'notas', '{}') ? fat_id)
    union all select count(*), 'modelo(s) de relatório' from public.faturamento_mensal_documentos
      where colecao = 'modelos' and dados -> 'secoes' @> jsonb_build_array(jsonb_build_object('tomadorId', fat_id))
    union all select count(*), 'contato(s)' from public.customer_hub_contacts where cliente_id = hub_id
    union all select count(*), 'acesso(s)' from public.customer_hub_accesses where cliente_id = hub_id
    union all select count(*), 'sistema(s)' from public.customer_hub_systems where cliente_id = hub_id
    union all select count(*), 'processo(s)' from public.customer_hub_processes where cliente_id = hub_id
    union all select count(*), 'atividade(s)' from public.customer_hub_activities where cliente_id = hub_id
    union all select count(*), 'status report(s)' from public.customer_hub_status_report_history where cliente_id = hub_id
    union all select count(*), 'contrato(s)' from public.central_servicos_contratos_servicos where tipo = 'Cliente' and relaciona = nome_cliente
    union all select count(*), 'faturamento(s)' from public.central_servicos_faturamentos where cliente = nome_cliente
    union all select count(*), 'atendimento(s)' from public.central_servicos_atendimentos where cliente = nome_cliente
    union all select count(*), 'agenda(s)' from public.central_servicos_agendas where cliente = nome_cliente
    union all select count(*), 'controle(s) de horas' from public.central_servicos_controles_horas where cliente = nome_cliente
    union all select count(*), 'despesa(s)' from public.central_servicos_despesas where tipo = 'Cliente' and relaciona = nome_cliente
    union all select count(*), 'pagamento(s)' from public.central_servicos_pagamentos where tipo = 'Cliente' and relaciona = nome_cliente
  ) t where n > 0
$$;

-- Faturamento -> Central
create or replace function public.clientes_do_faturamento() returns trigger
language plpgsql set search_path to '' as $$
declare
  d jsonb := new.dados;
  alvo public.customer_hub_clients%rowtype;
  v_cnpj text := regexp_replace(coalesce(d ->> 'cnpj', ''), '\D', '', 'g');
  v_nome text := coalesce(nullif(trim(d ->> 'razaoSocial'), ''), trim(d ->> 'nome'));
  v_fonte text := lower(coalesce(d ->> 'fonte', ''));
  v_ativo boolean := coalesce((d ->> 'ativo')::boolean, true);
begin
  select * into alvo from public.customer_hub_clients where faturamento_id = new.id;
  if not found then -- primeira ligação: mesmo CNPJ; sem CNPJ, mesmo nome
    select * into alvo from public.customer_hub_clients
      where faturamento_id is null
        and ((v_cnpj <> '' and regexp_replace(cnpj, '\D', '', 'g') = v_cnpj) or ((v_cnpj = '' or regexp_replace(cnpj, '\D', '', 'g') = '') and lower(trim(nome)) = lower(v_nome)))
      order by id limit 1;
  end if;
  if alvo.id is null then
    insert into public.customer_hub_clients (faturamento_id, nome, cnpj, segmento, cidade, status, fonte, nome_relatorio, sigla, contato, email_contato)
    values (new.id, v_nome, v_cnpj, coalesce(d ->> 'segmento', ''), coalesce(d ->> 'cidade', ''),
      case when v_ativo then 'Ativo' else 'Inativo' end,
      case when v_fonte in ('interno', 'totvs', 'outros') then v_fonte else 'interno' end,
      coalesce(d ->> 'nome', ''), coalesce(d ->> 'sigla', ''), coalesce(d ->> 'contato', ''), coalesce(d ->> 'emailContato', ''));
  else
    update public.customer_hub_clients set
      faturamento_id = new.id, nome = v_nome, cnpj = v_cnpj,
      segmento = coalesce(d ->> 'segmento', ''), cidade = coalesce(d ->> 'cidade', ''),
      status = case when not v_ativo then 'Inativo' when status = 'Inativo' then 'Ativo' else status end,
      fonte = case when v_fonte in ('interno', 'totvs', 'outros') then v_fonte else fonte end,
      nome_relatorio = coalesce(d ->> 'nome', ''), sigla = coalesce(d ->> 'sigla', ''),
      contato = coalesce(d ->> 'contato', ''), email_contato = coalesce(d ->> 'emailContato', '')
    where id = alvo.id;
  end if;
  return new;
end;
$$;

-- Central: confere duplicidade antes de gravar
create or replace function public.clientes_conferir() returns trigger
language plpgsql set search_path to '' as $$
begin
  new.nome := trim(new.nome);
  new.cnpj := regexp_replace(coalesce(new.cnpj, ''), '\D', '', 'g');
  if new.cnpj <> '' and exists (select 1 from public.customer_hub_clients c
      where c.id <> new.id and regexp_replace(c.cnpj, '\D', '', 'g') = new.cnpj) then
    raise exception 'Já existe outro cliente com este CNPJ.' using errcode = 'P0001';
  end if;
  -- a Central de Serviços liga os registros ao cliente pela razão social
  if exists (select 1 from public.customer_hub_clients c where c.id <> new.id and lower(trim(c.nome)) = lower(new.nome)) then
    raise exception 'Já existe outro cliente com esta razão social.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Central -> Faturamento, e troca da razão social nos registros da Central de Serviços
create or replace function public.clientes_da_central() returns trigger
language plpgsql set search_path to '' as $$
declare
  comum jsonb;
  novo_id text;
begin
  if tg_op = 'UPDATE' and new.nome <> old.nome then
    perform set_config('visitor.atendimento_usuario', 'Cadastro de clientes', true);
    perform set_config('visitor.atendimento_usuario_nome', 'Razão social alterada no cadastro', true);
    update public.central_servicos_agendas set cliente = new.nome where cliente = old.nome;
    update public.central_servicos_atendimentos set cliente = new.nome where cliente = old.nome;
    update public.central_servicos_controles_horas set cliente = new.nome where cliente = old.nome;
    update public.central_servicos_faturamentos set cliente = new.nome where cliente = old.nome;
    update public.central_servicos_contratos_servicos set relaciona = new.nome where tipo = 'Cliente' and relaciona = old.nome;
    update public.central_servicos_despesas set relaciona = new.nome where tipo = 'Cliente' and relaciona = old.nome;
    update public.central_servicos_pagamentos set relaciona = new.nome where tipo = 'Cliente' and relaciona = old.nome;
  end if;
  if pg_trigger_depth() > 1 then return new; end if; -- veio do Faturamento

  comum := jsonb_build_object(
    'nome', coalesce(nullif(trim(new.nome_relatorio), ''), new.nome), 'razaoSocial', new.nome,
    'cnpj', public.clientes_cnpj(new.cnpj), 'segmento', new.segmento, 'cidade', new.cidade,
    'fonte', initcap(new.fonte), 'ativo', new.status <> 'Inativo',
    'sigla', coalesce(nullif(trim(new.sigla), ''), upper(split_part(coalesce(nullif(trim(new.nome_relatorio), ''), new.nome), ' ', 1))),
    'contato', new.contato, 'emailContato', new.email_contato);

  if new.faturamento_id is not null then
    update public.faturamento_mensal_documentos
      set dados = dados || comum || jsonb_build_object('atualizadoEm', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
        versao = versao + 1, atualizado_em = clock_timestamp(), atualizado_por = 'Central de Clientes'
      where colecao = 'clientes' and id = new.faturamento_id and not dados @> comum;
  else
    novo_id := coalesce(nullif(public.clientes_slug(comum ->> 'nome'), ''), 'cliente');
    if exists (select 1 from public.faturamento_mensal_documentos where colecao = 'clientes' and id = novo_id) then
      novo_id := novo_id || '_' || new.id;
    end if;
    update public.customer_hub_clients set faturamento_id = novo_id where id = new.id;
    insert into public.faturamento_mensal_documentos (colecao, id, dados, atualizado_por)
      values ('clientes', novo_id, comum || '{"modelo": "detalhamento-horas", "vencDia": 10}'::jsonb, 'Central de Clientes');
  end if;
  return new;
end;
$$;

-- Exclusão: nunca apaga registros vinculados
create or replace function public.clientes_excluir_faturamento() returns trigger
language plpgsql set search_path to '' as $$
declare
  c public.customer_hub_clients%rowtype;
  vinculos text;
begin
  select * into c from public.customer_hub_clients where faturamento_id = old.id;
  vinculos := public.clientes_vinculos(c.id, old.id, c.nome);
  if vinculos <> '' then
    raise exception 'Este cliente tem vínculos (%) e não pode ser excluído. Marque como Inativo.', vinculos using errcode = 'P0001';
  end if;
  if pg_trigger_depth() = 1 then
    delete from public.customer_hub_clients where id = c.id;
  end if;
  return old;
end;
$$;

create or replace function public.clientes_excluir_central() returns trigger
language plpgsql set search_path to '' as $$
declare
  vinculos text := public.clientes_vinculos(old.id, old.faturamento_id, old.nome);
begin
  if vinculos <> '' then
    raise exception 'Este cliente tem vínculos (%) e não pode ser excluído. Marque como Inativo.', vinculos using errcode = 'P0001';
  end if;
  if pg_trigger_depth() = 1 then
    delete from public.faturamento_mensal_documentos where colecao = 'clientes' and id = old.faturamento_id;
  end if;
  return old;
end;
$$;

drop trigger if exists clientes_do_faturamento on public.faturamento_mensal_documentos;
create trigger clientes_do_faturamento after insert or update of dados on public.faturamento_mensal_documentos
  for each row when (new.colecao = 'clientes') execute function public.clientes_do_faturamento();
drop trigger if exists clientes_excluir on public.faturamento_mensal_documentos;
create trigger clientes_excluir before delete on public.faturamento_mensal_documentos
  for each row when (old.colecao = 'clientes') execute function public.clientes_excluir_faturamento();
drop trigger if exists clientes_conferir on public.customer_hub_clients;
create trigger clientes_conferir before insert or update on public.customer_hub_clients
  for each row execute function public.clientes_conferir();
drop trigger if exists clientes_da_central on public.customer_hub_clients;
create trigger clientes_da_central after insert or update on public.customer_hub_clients
  for each row execute function public.clientes_da_central();
drop trigger if exists clientes_excluir on public.customer_hub_clients;
create trigger clientes_excluir before delete on public.customer_hub_clients
  for each row execute function public.clientes_excluir_central();

revoke all on function public.clientes_slug(text), public.clientes_cnpj(text), public.clientes_vinculos(bigint, text, text),
  public.clientes_do_faturamento(), public.clientes_conferir(), public.clientes_da_central(),
  public.clientes_excluir_faturamento(), public.clientes_excluir_central() from public, anon, authenticated;
grant execute on function public.clientes_slug(text), public.clientes_cnpj(text), public.clientes_vinculos(bigint, text, text) to service_role;

-- Ligação inicial: os dados do Faturamento passam a valer; quem só existe na Central entra no Faturamento.
update public.faturamento_mensal_documentos d set dados = dados, versao = versao + 1, atualizado_em = clock_timestamp()
  where colecao = 'clientes' and not exists (select 1 from public.customer_hub_clients c where c.faturamento_id = d.id);
update public.customer_hub_clients set nome = nome where faturamento_id is null;

commit;

-- Conferência: todos ligados, sem sobras.
select c.id, c.faturamento_id, c.nome, d.dados ->> 'nome' as nome_no_relatorio
from public.customer_hub_clients c
full join public.faturamento_mensal_documentos d on d.colecao = 'clientes' and d.id = c.faturamento_id
where d.colecao = 'clientes' or d.colecao is null
order by 1;
