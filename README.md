# Visitor Tools

Aplicação React + Vite para utilitários internos da Visitor.

## Rodar localmente

```bash
npm install
npm run dev
```

Esse comando sobe frontend + API juntos.

## Publicar na internet (GitHub Pages)

Este projeto já está configurado para deploy público com `gh-pages`.

### 1) Subir o código para um repositório no GitHub

```bash
git init
git add .
git commit -m "chore: preparar deploy"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/visitor-tools.git
git push -u origin main
```

### 2) Publicar

```bash
npm install
npm run deploy
```

Esse comando cria a branch `gh-pages` com os arquivos de produção.

### 3) Ativar GitHub Pages no repositório

No GitHub: `Settings` → `Pages` → `Build and deployment`:

- `Source`: `Deploy from a branch`
- `Branch`: `gh-pages`
- Pasta: `/ (root)`

Após salvar, o site fica disponível em:

`https://tools.visitorconsultoria.com`

## Publicacao completa (frontend + API em producao)

Para funcionamento completo em producao, e necessario publicar tambem a API (`server.mjs`) em um host Node (Render/Railway/Fly.io etc.).

### 1) Publicar a API

Configure as variaveis no host da API:

```bash
API_PORT=8787
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJ...
SUPABASE_ESTIMATIVAS_TABLE=estimativas
SUPABASE_ESTIMATIVA_ITEMS_TABLE=estimativa_items
SUPABASE_DAILY_ACTIVITIES_TABLE=daily_activities
SUPABASE_USERS_TABLE=app_users
SUPABASE_DATA_DICTIONARY_TABLE=data_dictionary
SUPABASE_CUSTOMER_CLIENTS_TABLE=customer_hub_clients
SUPABASE_CUSTOMER_CONTACTS_TABLE=customer_hub_contacts
SUPABASE_CUSTOMER_SYSTEMS_TABLE=customer_hub_systems
SUPABASE_CUSTOMER_PROCESSES_TABLE=customer_hub_processes
SUPABASE_CUSTOMER_ACTIVITIES_TABLE=customer_hub_activities
SUPABASE_DEV_PROJECTS_TABLE=dev_projects
SUPABASE_DEV_PROJECT_ITEMS_TABLE=dev_project_items
CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,https://visitorconsultoria.github.io,https://tools.visitorconsultoria.com
```

Depois de publicar, voce tera uma URL da API, por exemplo:

`https://visitor-tools-api.onrender.com`

### 2) Publicar o frontend apontando para a API

No seu terminal local, defina a URL da API para o build da Vite e publique:

```bash
$env:VITE_API_BASE_URL="https://visitor-tools-api.onrender.com"
$env:VITE_SUPABASE_URL="https://xxxx.supabase.co"
$env:VITE_SUPABASE_ANON_KEY="eyJ..."
$env:VITE_SUPABASE_DATA_DICTIONARY_TABLE="data_dictionary"
npm run deploy
```

Ou, se as variaveis `VITE_*` ja estiverem no seu `.env`, use o atalho:

```bash
npm run deploy:prod
```

As variaveis `VITE_SUPABASE_*` permitem que a rotina `Excel/CSV para SQL` consulte o dicionario diretamente no Supabase quando a rota da API nao estiver disponivel.

### 3) Resultado

- Frontend: `https://tools.visitorconsultoria.com`
- API: URL do host Node escolhido
- A aplicacao passa a funcionar fora da rede local (login, CRUD, apontamentos, usuarios, ranking)

## Scripts disponíveis

- `npm run dev`: desenvolvimento local (frontend + API)
- `npm run dev:web`: apenas frontend
- `npm run dev:api`: apenas API
- `npm run dev:all`: frontend + API
- `npm run build`: build de produção
- `npm run preview`: pré-visualização do build
- `npm run deploy`: publica versão atual no GitHub Pages
- `npm run deploy:prod`: deploy com variaveis de producao carregadas via `.env`
- `npm run supabase:keepalive`: mantem o Supabase ativo com pings periodicos
- `npm run supabase:keepalive:once`: executa somente um ping de teste

## Keep-alive do Supabase (evitar idle/cold start)

Para reduzir o atraso no primeiro acesso apos inatividade, rode o keep-alive em um processo sempre ativo.

Variaveis usadas:

```bash
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJ...
# opcional (padrao 5)
SUPABASE_KEEP_ALIVE_MINUTES=5
# opcional: tabela usada para ping
SUPABASE_KEEP_ALIVE_TABLE=estimativas
```

Execucao:

```bash
npm run supabase:keepalive
```

Opcoes por linha de comando:

```bash
npm run supabase:keepalive -- --once
npm run supabase:keepalive -- --interval-minutes=10
npm run supabase:keepalive -- --table=estimativas
```

Observacao: para funcionar continuamente, esse processo precisa ficar rodando em algum host (Render, Railway, VPS, Task Scheduler etc.).

### Deploy no Render (worker dedicado)

O arquivo [render.yaml](render.yaml) ja inclui o worker `visitor-tools-supabase-keepalive` com:

- `startCommand: npm run supabase:keepalive`
- ping a cada `5` minutos (configuravel)

No Render, confirme as variaveis no worker:

```bash
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJ...
SUPABASE_KEEP_ALIVE_MINUTES=5
SUPABASE_KEEP_ALIVE_TABLE=estimativas
```

Se o plano nao aceitar `worker`, alternativa: criar um `Cron Job` no Render executando:

```bash
npm run supabase:keepalive:once
```

## Estimativas via Supabase

O acesso e a manipulacao das estimativas agora ocorre em banco Supabase.

Modelo de dados:
- `estimativas`: cabecalho (`id` sequencial, `partner, client, date, demand, notes, status`)
- `estimativa_items`: itens (`detail, hours`) com relacao 1:N por `estimativa_id`

1. Crie a tabela no Supabase (exemplo em [scripts/supabase-estimativas.sql](scripts/supabase-estimativas.sql)).
2. Configure o `.env`:

```bash
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJ...
SUPABASE_ESTIMATIVAS_TABLE=estimativas
SUPABASE_ESTIMATIVA_ITEMS_TABLE=estimativa_items
```

3. Rode frontend + API:

```bash
npm run dev:all
```

O formulario de inclusao abre em modal com os campos de cabecalho e um grid de itens `detail/hours` (1:N) por id.

## Projeto Dev via Supabase

O modulo `Projeto Dev` utiliza duas tabelas no Supabase para persistencia de projetos e seus itens.

Modelo de dados:
- `dev_projects`: cabecalho (`id`, `client`, `date`, `description`)
- `dev_project_items`: itens do projeto (`module`, `type`, `description`, `complexity`, `notes`) com relacao 1:N por `project_id`

1. Crie as tabelas no Supabase com o script [scripts/supabase-projeto-dev.sql](scripts/supabase-projeto-dev.sql).
2. Configure o `.env`:

```bash
SUPABASE_DEV_PROJECTS_TABLE=dev_projects
SUPABASE_DEV_PROJECT_ITEMS_TABLE=dev_project_items
```

3. Rode frontend + API:

```bash
npm run dev:all
```

## Usuarios e permissoes de menu

A aplicacao agora autentica usuarios no Supabase e permite cadastro de novos usuarios com definicao de acesso por item de menu.

Regras:
- A rotina `Usuarios e Acessos` e exclusiva do usuario `visitor`.
- Cada usuario pode receber acesso aos menus: `Comparar Projeto`, `XML para Excel`, `Excel/CSV para SQL`, `Ranking de Curriculos`, `Estimativas`, `Apontamentos`, `Demandas DIGTE`, `Central de Clientes` e `Central de Chamados`.

1. Crie a tabela de usuarios no Supabase (exemplo em [scripts/supabase-users.sql](scripts/supabase-users.sql)).
2. Configure o `.env`:

```bash
SUPABASE_USERS_TABLE=app_users
```

3. Entre como `visitor`, com a senha definida no script acima, e cadastre os demais usuarios pela nova rotina.

### Login com token

- Toda rota da API exige `Authorization: Bearer <token>`, menos `GET /api/health` e `POST /api/auth/login`, que devolve o token.
- A identidade vem so do token. Os cabecalhos `x-user`, `x-user-display` e `x-admin-user` enviados pelo cliente sao descartados e preenchidos pela API.
- A sessao termina apos 12 horas sem uso ou 7 dias do login. Trocar a senha ou inativar o usuario encerra as sessoes dele.
- Cada rota so atende quem tem o menu dela, conforme [lib/permissoesRotas.mjs](lib/permissoesRotas.mjs). Rota sem regra fica bloqueada (403).
- As senhas sao guardadas com scrypt. Ao iniciar no Render, a API converte as que ainda estiverem em texto.
  Depois disso, a versao anterior da API nao consegue mais validar logins. Antes de publicar, nao troque senhas pela API local.
- Dez senhas erradas seguidas bloqueiam novas tentativas daquele usuario por 5 minutos.
- `AUTH_TOKEN_SECRET` (32+ caracteres) e opcional; sem ela, a chave e derivada de `SUPABASE_SERVICE_ROLE_KEY`.
- **Publicacao:** atualize a API e o site juntos. O site antigo nao funciona com a API nova, e todos precisam entrar de novo uma vez.

O token protege a API, nao o banco. Execute [scripts/supabase-fechar-acesso-publico.sql](scripts/supabase-fechar-acesso-publico.sql)
no SQL Editor para que a chave publica (anon) deixe de ler e gravar direto nas tabelas.

Testes: `node --test tests/authToken.test.mjs tests/senhas.test.mjs tests/permissoesRotas.test.mjs`.

## Central de Chamados (TomTicket)

Integração com a API do TomTicket para gerenciamento de chamados e tickets.

### Funcionalidades

- **Administração**: Gestão de usuários e seus acessos às organizações do TomTicket
- **Integração com TomTicket**: Sincroniza automaticamente as organizações via API

### Configuração

1. Configure as variáveis no `.env`:

```bash
TOMTICKET_API_TOKEN=seu_token_aqui
TOMTICKET_API_BASE_URL=https://api.tomticket.com/v2.0
SUPABASE_TICKET_HUB_ACCESSES_TABLE=ticket_hub_accesses
VITE_TOMTICKET_TOKEN=seu_token_aqui
VITE_TOMTICKET_API_BASE=https://api.tomticket.com/v2.0
```

O token não expira e permite consultar as organizações disponíveis.

2. Crie a tabela de persistência das organizações por usuário (mesmo padrão dos demais módulos):
- Script: [scripts/supabase-ticket-hub-accesses.sql](scripts/supabase-ticket-hub-accesses.sql)

3. Endpoints principais:
- `GET /api/ticket-hub/users` - Listar usuários com acesso a tickets
- `POST /api/ticket-hub/users` - Criar novo usuário com permissões
- `PUT /api/ticket-hub/users/:id` - Atualizar usuário e suas organizações
- `DELETE /api/ticket-hub/users/:id` - Deletar usuário

4. Libere o menu `Central de Chamados` no cadastro de usuários para quem deve acessar a rotina.

### API TomTicket

Para mais informações sobre a API do TomTicket, consulte:
- Documentação: https://tomticket.tomticket.com/kb/chamados-api
- Endpoint de organizações: `https://api.tomticket.com/v2.0/organization/list`

## Cadastros Basicos - Rubricas (Supabase)

A rotina de `Cadastros Basicos - Rubricas` foi redesenhada para CRUD de tabelas de referencia (eSocial/Protheus) no Supabase.

### Estrutura de dados

Execute o script:

- [scripts/supabase-rubrica-validation-rules.sql](scripts/supabase-rubrica-validation-rules.sql)

Ele cria:

- `rubrica_reference_catalogs`: cabecalho dos catalogos (8 tabelas de rubricas)
- `rubrica_reference_items`: itens vinculados por `catalog_id` (relacao 1:N), com `codigo`, `descricao abreviada`, `descricao completa`, `inicio/fim de vigencia` e `reference_links`

No catalogo `Tabela ID CALCULO - Protheus`, o campo `reference_links` aceita multiplos links.

### Variaveis de ambiente

```bash
SUPABASE_RUBRICA_CATALOGS_TABLE=rubrica_reference_catalogs
SUPABASE_RUBRICA_ITEMS_TABLE=rubrica_reference_items
```

### Endpoints da API

- `GET /api/rubricas/catalogs`
- `GET /api/rubricas/catalogs/:catalogKey/items`
- `POST /api/rubricas/catalogs/:catalogKey/items`
- `PUT /api/rubricas/catalogs/:catalogKey/items/:id`
- `DELETE /api/rubricas/catalogs/:catalogKey/items/:id`

### Carga default automatica via planilhas anexas

Nao e necessario processo manual de importacao para os 8 cadastros basicos de rubricas.

Comportamento atual:

1. O backend procura automaticamente planilhas `.xlsx` em `scripts/rubricas-defaults` (ou `scripts` como fallback).
2. No primeiro acesso aos endpoints de rubricas, se a tabela `rubrica_reference_items` estiver vazia, a carga inicial e executada automaticamente.
3. Os dados sao deduplicados por codigo e gravados por catalogo.

Importacao manual continua disponivel apenas para manutencao/recarga excepcional:

```bash
npm run import:rubricas -- --dir=scripts/rubricas-defaults
```

### Histórico de Status Report (Central de Clientes)

Persistência dos reports enviados com os números de tickets e comparação com o envio anterior.

1. Crie a tabela de histórico no Supabase:
- Script: [scripts/supabase-customer-status-report-history.sql](scripts/supabase-customer-status-report-history.sql)

2. Configure o `.env` da API:

```bash
SUPABASE_CUSTOMER_STATUS_REPORT_HISTORY_TABLE=customer_hub_status_report_history
```

3. Endpoints:
- `GET /api/customer-hub/status-report/history?clientId=<id>` - retorna histórico de envios do cliente
- `POST /api/customer-hub/status-report/history` - grava um novo envio com os tickets marcados como enviados

## Excel/CSV para SQL (.sql)

Nova rotina para converter arquivos `.csv`, `.xlsx` e `.xls` em script SQL com instrucoes de `INSERT`.

Como usar:
1. Abra o menu `Excel/CSV para SQL`.
2. Selecione um ou mais arquivos de origem.
3. Informe a tabela de destino (ex.: `SR4020`) e o ultimo valor de `R_E_C_N_O_` existente.
4. Clique em `Gerar arquivo .sql`.

Observacoes:
- Cada arquivo selecionado gera um `.sql` separado.
- O campo `R_E_C_N_O_` e preenchido automaticamente e incrementado a partir do ultimo valor informado.
- Em arquivos Excel com multiplas abas, todas as linhas sao consolidadas no script gerado.
- Ao selecionar manualmente um dicionario (`X3_CAMPO`/`X3_TIPO`), o sistema sincroniza os campos no Supabase.

### Dicionario de dados no Supabase

1. Crie a tabela no Supabase (exemplo em [scripts/supabase-data-dictionary.sql](scripts/supabase-data-dictionary.sql)).
2. Configure o `.env` da API:

```bash
SUPABASE_DATA_DICTIONARY_TABLE=data_dictionary
```

3. Sempre que um dicionario for selecionado na rotina `Excel/CSV para SQL`, os dados sao atualizados nessa tabela.
4. Para fallback direto no frontend (sem depender da rota da API), configure tambem no build:

```bash
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...
VITE_SUPABASE_DATA_DICTIONARY_TABLE=data_dictionary
```

## Apontamento diario de atividades

Nova rotina para registrar as atividades executadas por recurso no dia, com horas e observacoes.

Modelo de dados:
- `daily_activities`: (`id, date, resource, activity, hours, notes`)

1. Crie a tabela no Supabase (exemplo em [scripts/supabase-daily-activities.sql](scripts/supabase-daily-activities.sql)).
2. Configure o `.env`:

```bash
SUPABASE_DAILY_ACTIVITIES_TABLE=daily_activities
```

3. Libere o menu `Apontamento Diario` no cadastro de usuarios para quem deve acessar a rotina.

## Confirmacoes da interface

As confirmacoes de exclusao, descarte de alteracoes e geracao de repasses utilizam
um modal com o layout da aplicacao, sem as caixas nativas do navegador.
`Confirmar` executa a acao; `Cancelar` ou a tecla Escape mantem os dados inalterados.
O foco inicial fica em `Cancelar`, permanece dentro da confirmacao e retorna ao
elemento de origem ao fechar. A confirmacao tambem funciona sobre outros modais.
As mensagens e regras de cada rotina foram preservadas.

Teste: `node --test tests/confirmDialog.test.mjs`.

## Planejamentos de agenda

A Central de Servicos permite varios planejamentos para o mesmo recurso e cliente,
inclusive para contratos ou vigencias diferentes. Cada planejamento tem seu proprio
ID; cadastrar um novo nao substitui nem altera os anteriores. A sinalizacao de
conflitos de dias e vigencias continua funcionando na agenda.

Em instalacoes existentes, execute
[scripts/supabase-agendas-multiplos-planejamentos.sql](scripts/supabase-agendas-multiplos-planejamentos.sql)
no SQL Editor do Supabase. Isso corrige o erro
`duplicate key value violates unique constraint "central_servicos_agendas_recurso_cliente_key"`
sem apagar registros. O script pode ser executado novamente com seguranca.
Novas instalacoes ja incluem a correcao em
[scripts/supabase-central-servicos.sql](scripts/supabase-central-servicos.sql).
Nao e necessario atualizar a API ou a tela para aplicar esta correcao.

Teste SQL: `node --test tests/agendas.sql.test.mjs`, com `REPASSE_PGLITE_MODULE`
apontando para a URL de um modulo PGlite instalado, como nos testes SQL de repasses.

## Datas e historico dos atendimentos

Em `Central de Servicos > Atendimentos`, o modal possui as abas `Dados do atendimento`
e `Historico`. Data Prevista e Data Conclusao sao opcionais e aparecem tambem na
listagem, na busca e na planilha Excel. Ao salvar a mudanca para `Concluido` sem
Data Conclusao, o banco preenche a data atual no fuso `America/Sao_Paulo`.
Essa orientacao aparece como tooltip ao passar o mouse sobre o campo Data Conclusao.
Uma data informada manualmente e preservada. Cadastrar um atendimento ja concluido
segue a mesma regra. Reabrir nao apaga a data; limpe-a antes de concluir novamente
se quiser registrar uma nova data de conclusao. Editar outros campos de um
atendimento que ja estava concluido nao recalcula sua data.

O campo Tipo oferece: Desenvolvimento, Sustentacao / Suporte, Analise / Diagnostico,
Reuniao, Testes / Homologacao, Documentacao, Proposta / Estimativa, Implantacao / Deploy,
Treinamento e Outros. Valores antigos ficam disponiveis como `legado` no proprio
registro, sem conversao automatica; novas selecoes usam as opcoes da lista.

O historico registra inclusao e alteracoes efetivas com data/hora, usuario e valores
anteriores/novos de cada campo, incluindo as datas automaticas. Salvar sem mudar
campos nao gera uma alteracao ficticia. O historico e somente leitura e carregado
ao abrir sua aba; no novo atendimento, salve e reabra para consulta-lo.
Atendimentos antigos mantem seus dados e comecam a ter historico na proxima
alteracao, sem reconstruir eventos passados. Excluir um atendimento exclui tambem
seu historico. Registros modificados diretamente no banco sao identificados como
`Banco de dados`, sem atribuir a alteracao ao ultimo usuario da API.

Antes de atualizar a API e o frontend, execute
[scripts/supabase-atendimentos-historico.sql](scripts/supabase-atendimentos-historico.sql)
no SQL Editor do Supabase. Em novas instalacoes, execute-o apos
[scripts/supabase-central-servicos.sql](scripts/supabase-central-servicos.sql).
A migracao pode ser repetida e exige o nome padrao `central_servicos_atendimentos`;
a API utiliza `SUPABASE_SERVICE_ROLE_KEY` no backend. Inclusao/alteracao e historico
sao gravados na mesma transacao: falhar o historico cancela a alteracao inteira.
O usuario vem do token de login, nao de campos do atendimento; integracoes que salvam
atendimentos devem fazer login e enviar `Authorization: Bearer <token>`. A listagem principal inclui todos os status; a selecao de atendimentos
por recurso nos apontamentos continua mostrando apenas abertos/em andamento.

Testes: `node --test tests/atendimentos.test.mjs tests/atendimentoModal.test.mjs tests/atendimentoHistoryTab.test.mjs tests/atendimentos.sql.test.mjs`.
Para executar tambem o teste SQL, defina `REPASSE_PGLITE_MODULE` com a URL de um modulo
PGlite instalado.

## Detalhes para Faturamento

Na Central de Servicos, a aba `Detalhes para Faturamento` copia do contrato selecionado
o Corpo da Nota, Documentos para Anexar, Prazo de Emissao, Data de Vencimento e Codigo
de Servico. Os campos podem ser editados e sao salvos no faturamento, sem alterar o
contrato. Visualizar, editar e duplicar usam a copia salva, nao os valores atuais do
contrato. Trocar o contrato substitui os detalhes pelos do novo contrato; trocar o
cliente ou remover o contrato limpa os detalhes.

Ao cadastrar ou editar um faturamento, a listagem utiliza o registro retornado pela
API, incluindo os detalhes salvos. Se o filtro de periodo ocultar esse registro,
o mes e ajustado para sua emissao ou competencia, conforme o criterio selecionado.
Quando essa data esta vazia, a visualizacao muda para `Todos os registros`.
A busca textual so e limpa se ocultar o registro salvo; a mensagem de sucesso
informa quando os filtros foram ajustados. Sem essas mudancas, os filtros continuam
como estavam. Ao voltar a rotina, o filtro inicial continua sendo o mes atual;
use `Todos os registros` para consultar faturamentos sem data ou de outros meses.

Antes de atualizar a API de uma instalacao existente, execute
[scripts/supabase-faturamento-detalhes.sql](scripts/supabase-faturamento-detalhes.sql)
no SQL Editor do Supabase. Novas instalacoes ja incluem as colunas em
[scripts/supabase-central-servicos.sql](scripts/supabase-central-servicos.sql).
Faturamentos existentes ficam com os novos campos vazios; selecionar novamente o
contrato copia os detalhes para eles.

### Repasses do faturamento

Execute [scripts/supabase-faturamento-repasses.sql](scripts/supabase-faturamento-repasses.sql)
no SQL Editor do Supabase antes de atualizar a API. Em novas instalacoes, execute-o
apos [scripts/supabase-central-servicos.sql](scripts/supabase-central-servicos.sql).
As funcoes transacionais utilizam os nomes padrao das tabelas e a chave
`SUPABASE_SERVICE_ROLE_KEY` apenas no backend.

Se a API retornar `permission denied for function central_servicos_listar_repasses`,
execute novamente essa migração no Supabase e confira se `SUPABASE_SERVICE_ROLE_KEY`
na API corresponde à chave `service_role`.

1. Abra `Novo Faturamento` ou `Editar` > `Repasses`.
2. Clique em `Adicionar repasse` e informe recurso e valor (um repasse por recurso,
   ate 100 por faturamento). No novo faturamento, clique em `Cadastrar faturamento`;
   a janela permanece aberta e os repasses digitados sao mantidos.
3. Clique em `Salvar repasses`; isso salva os vinculos sem gerar novos pagamentos.
4. Clique em `Confirmar repasses` para gerar um pagamento `Pendente` por recurso.
   Os pagamentos recebem nota, emissao, competencia, previsao de pagamento e
   contrato dos dados ja salvos do faturamento.

A confirmacao e transacional e pode ser repetida sem duplicar pagamentos.
Alterar recurso ou valor de um repasse confirmado sincroniza seu pagamento
`Pendente` ao salvar os repasses. Remover um repasse exclui o pagamento Pendente
vinculado na mesma transacao. Repasses cujo pagamento esta `Pago` nao podem ser
alterados ou removidos. Excluir um faturamento remove automaticamente seus repasses
e os pagamentos Pendentes vinculados. Se qualquer pagamento vinculado estiver
`Pago`, toda a exclusao e bloqueada e nenhum registro e removido.
A exclusao e transacional, incluindo a devolucao de horas e valor ao saldo do
contrato de Banco de Horas. Pagamentos sem vinculo com esses repasses sao preservados.
Reexecute [scripts/supabase-faturamento-repasses.sql](scripts/supabase-faturamento-repasses.sql)
nas instalacoes existentes para disponibilizar a funcao de exclusao transacional
antes de atualizar a API. O script pode ser executado novamente sem apagar dados.
Duplicar um faturamento nao copia repasses nem pagamentos.

Na rotina `Pagamentos`, a baixa e as datas continuam editaveis. Recurso e valor de
pagamentos gerados por repasses devem ser alterados na aba `Repasses`; a exclusao
tambem deve ser realizada nessa aba. Alteracoes posteriores nos dados gerais do
faturamento nao substituem as datas ja gravadas nos pagamentos.

Testes de validacao/API: `node --test tests/faturamentoRepasses.test.mjs tests/invoiceDelete.test.mjs`.
O teste transacional em [tests/faturamentoRepasses.sql.test.mjs](tests/faturamentoRepasses.sql.test.mjs)
usa PostgreSQL isolado via PGlite e requer `REPASSE_PGLITE_MODULE` com a URL do
modulo PGlite instalado em um ambiente de testes.

## Faturamento Visitor

Rotina completa de faturamento mensal no menu `Faturamento Visitor`, com as telas Historico,
Novo relatorio, Faturamento, Repasses, Fechamentos, Clientes e Modelos. E independente da
`Central de Servicos > Faturamento`: os dados das duas rotinas nao se misturam.

1. Execute [scripts/supabase-faturamento-mensal.sql](scripts/supabase-faturamento-mensal.sql)
   no SQL Editor do Supabase **antes** de atualizar a API. Pode ser repetido sem apagar dados.
2. Rode `npm install` (a rotina usa `html2canvas` para gerar os PDFs).
3. Atualize a API e o frontend.
   Execute tambem [scripts/supabase-clientes-unificados.sql](scripts/supabase-clientes-unificados.sql), antes da API:
   ele une o cadastro de clientes do Faturamento e o da Central de Clientes. O do Faturamento e a base; o banco
   mantem os dois iguais, troca a razao social nos registros da Central de Servicos e impede excluir cliente com vinculos.
4. Cadastre em `faturamento_mensal_documentos`, colecao `config`, os documentos `empresa` (`rodapeNota`: dados de
   pagamento da nota) e `fechamento` (`taxa` e `socios` com `nome` e `pct`). Ficam no banco porque o codigo e publico.
5. Libere o menu `Faturamento Visitor` em `Usuarios e Acessos`. Ele mostra margem e repasses
   dos socios: libere apenas para quem deve ver esses valores.

Regras principais:
- Relatorio por hora (com rateio entre empresas), contrato de sustentacao (agenda e saldo de dias)
  ou contrato mensal por O.S. (backlog e texto longo), conforme o modelo do cliente.
- Fechamento do mes M: contratos emitidos em M, avulsos emitidos em M-1 e repasses dos socios
  da competencia M-1. Impostos e percentuais sao editaveis.
- Mes fechado fica so para consulta; continuam liberados previsao, pagamento, situacao e baixa
  de repasses. A API aplica a mesma trava. Reabrir o fechamento libera as alteracoes.
- Alteracoes de outra pessoa aparecem em ate 20 segundos.

Arquivos: `src/faturamento/` (telas, estilos, folha A4 e acesso a API),
`src/components/FaturamentoVisitorTool.tsx` e `lib/faturamentoMensal.mjs` (regras e rotas).
Os estilos ficam em um Shadow DOM e nao afetam as demais rotinas.

Testes: `node --test tests/faturamentoMensal.test.mjs tests/faturamentoMensal.sql.test.mjs`.
O teste SQL requer `REPASSE_PGLITE_MODULE`, como os demais.

## Central de Clientes

Backend implementado com CRUD completo para as rotinas:
- `Clientes`
- `Contatos`
- `Sistemas`
- `Processos`
- `Historico`

Endpoints principais:
- `GET /api/customer-hub/bootstrap`
- `GET/POST/PUT/DELETE /api/customer-hub/clients`
- `GET/POST/PUT/DELETE /api/customer-hub/contacts`
- `GET/POST/PUT/DELETE /api/customer-hub/systems`
- `GET/POST/PUT/DELETE /api/customer-hub/processes`
- `GET/POST/PUT/DELETE /api/customer-hub/activities`

1. Crie as tabelas no Supabase com [scripts/supabase-customer-hub.sql](scripts/supabase-customer-hub.sql).
2. Configure as variaveis no `.env` da API:

```bash
SUPABASE_CUSTOMER_CLIENTS_TABLE=customer_hub_clients
SUPABASE_CUSTOMER_CONTACTS_TABLE=customer_hub_contacts
SUPABASE_CUSTOMER_SYSTEMS_TABLE=customer_hub_systems
SUPABASE_CUSTOMER_PROCESSES_TABLE=customer_hub_processes
SUPABASE_CUSTOMER_ACTIVITIES_TABLE=customer_hub_activities
```
