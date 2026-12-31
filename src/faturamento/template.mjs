// Estrutura das telas da rotina Faturamento Visitor (HTML estático, sem dados).
export const TEMPLATE = `<main>
  <div class="banner" id="db-banner" hidden></div>

  <!-- REPASSES -->
  <section id="view-repasses" hidden>
    <div class="view-head">
      <div><h2 class="view-title">Repasses dos consultores</h2><p>Os repasses lançados em cada faturamento. A baixa é dada aqui, sem abrir o faturamento, e não depende do cliente ter pago.</p></div>
    </div>
    <div class="kpis" id="rp-kpis"></div>
    <div class="filters">
      <div class="field"><label for="rp-cons">Consultor</label><select id="rp-cons"></select></div>
      <div class="field"><label for="rp-mes">Competência</label><select id="rp-mes"></select></div>
      <div class="field"><label for="rp-sit">Situação</label><select id="rp-sit"><option value="abertos">A pagar</option><option value="vencidos">Vencidos</option><option value="pagos">Pagos</option><option value="">Todos</option></select></div>
      <div class="field"><label for="rp-ate">Previsto até</label><input type="date" id="rp-ate"></div>
    </div>
    <div class="rp-bulk" id="rp-bulk" hidden>
      <span id="rp-selinfo"></span>
      <div class="field" style="min-width:150px"><label for="rp-data">Data do pagamento</label><input type="date" id="rp-data"></div>
      <button class="btn primary small" type="button" id="rp-baixar">Dar baixa nos selecionados</button>
      <span style="width:1px;align-self:stretch;background:var(--line)"></span>
      <div class="field" style="min-width:150px"><label for="rp-prev-lote">Data prevista</label><input type="date" id="rp-prev-lote"></div>
      <button class="btn small" type="button" id="rp-prev-aplicar">Definir data prevista</button>
      <button class="btn ghost small" type="button" id="rp-limpar">Limpar seleção</button>
    </div>
    <div class="table-wrap" id="rp-wrap"></div>
    <p class="hint" style="margin-top:10px">A data prevista vem do dia de repasse do consultor (Clientes › Consultores), no mês seguinte à competência, e pode ser mudada aqui em cada linha. Valores e consultores continuam sendo lançados no Faturamento.</p>
  </section>

  <!-- FECHAMENTOS -->
  <section id="view-fechamentos" hidden>
    <div class="view-head">
      <div><h2 class="view-title">Fechamentos mensais</h2><p>Faturamento, impostos e repasses do mês, o lucro e a margem de cada sócio. Contratos entram no próprio mês; serviços avulsos entram no mês seguinte ao da emissão.</p></div>
      <div class="actions" style="align-items:flex-end">
        <div class="field" style="min-width:150px"><label for="fe-novo-mes">Mês do fechamento</label><input type="month" id="fe-novo-mes"></div>
        <button class="btn primary" type="button" id="fe-novo">+ Novo fechamento</button>
      </div>
    </div>
    <div class="table-wrap" id="fe-list"></div>
    <div id="fe-edit" hidden></div>
    <div class="card" id="dp-card" style="margin-top:22px">
      <h3>Despesas reembolsáveis</h3>
      <p class="hint" style="margin:-6px 0 12px">Despesas avulsas que um sócio pagou e a empresa devolve (assistente, assinaturas, viagens…). Elas entram no fechamento em que forem lançadas (independente da data), saem do lucro e voltam para quem pagou. Você também pode lançar direto dentro do fechamento.</p>
      <form class="actions" id="dp-form" style="align-items:flex-end;margin-bottom:12px" autocomplete="off">
        <div class="field" style="min-width:140px"><label for="dp-data">Data</label><input type="date" id="dp-data" required></div>
        <div class="field" style="flex:2;min-width:180px"><label for="dp-desc">Descrição</label><input id="dp-desc" required placeholder="Ex.: Claude AI – Diego"></div>
        <div class="field" style="min-width:150px"><label for="dp-socio">Quem pagou</label><select id="dp-socio"></select></div>
        <div class="field" style="min-width:110px"><label for="dp-valor">Valor (R$)</label><input id="dp-valor" inputmode="decimal" required placeholder="0,00"></div>
        <div class="field" style="min-width:140px"><label for="dp-fech">Entra no fechamento de</label><input type="month" id="dp-fech" required></div>
        <button class="btn" type="submit" id="dp-salvar">Adicionar</button>
        <button class="btn ghost" type="button" id="dp-cancelar" hidden>Cancelar edição</button>
      </form>
      <div class="filters" style="margin-bottom:8px"><div class="field"><label for="dp-filtro">Mostrar</label><select id="dp-filtro"><option value="pend">A reembolsar</option><option value="">Todas</option></select></div></div>
      <div class="table-wrap" id="dp-list"></div>
    </div>
  </section>

  <!-- HISTÓRICO -->
  <section id="view-historico" hidden>
    <div class="view-head">
      <div><h2 class="view-title">Histórico de faturamento</h2><p>Todos os relatórios emitidos, agrupados por competência.</p></div>
      <button class="btn primary" type="button" id="btn-novo-hist">+ Novo relatório</button>
    </div>
    <div class="kpis" id="kpis"></div>
    <div class="filters">
      <div class="field"><label for="f-mes">Competência</label><select id="f-mes"></select></div>
      <div class="field"><label for="f-cli">Cliente</label><select id="f-cli"></select></div>
      <div class="field"><label for="f-status">Situação</label>
        <select id="f-status"><option value="">Todas</option><option value="rascunho">Rascunho</option><option value="emitido">Emitido (a receber)</option><option value="pago">Pago</option></select></div>
    </div>
    <div class="table-wrap" id="hist-wrap"></div>
  </section>

  <!-- EDITOR -->
  <section id="view-editor" hidden>
    <div class="view-head">
      <div><h2 class="view-title" id="ed-title">Novo relatório</h2><p id="ed-sub">Escolha o cliente: o modelo, a taxa e as observações vêm do cadastro dele.</p></div>
    </div>
    <div class="editor">
      <form class="form" id="form" autocomplete="off">
        <div class="lock-note" id="ed-lock" hidden></div>
        <div class="card">
          <h3>Cliente</h3>
          <div class="grid">
            <div class="field wide"><label for="r-cliente">Cliente cadastrado</label>
              <select id="r-cliente"></select>
              <span class="hint" id="r-modelo-hint"></span></div>
            <div class="field wide"><label for="r-modelo">Modelo deste relatório</label><select id="r-modelo"></select>
              <span class="hint">Vem do cadastro do cliente. Troque quando o cliente tiver mais de um contrato (ex.: BEMOBI Sustentação e BEMOBI CTREC).</span></div>
            <div class="field"><label for="r-nome">Nome no relatório</label><input id="r-nome" placeholder="Ex.: CARDIOS SISTEMAS"></div>
            <div class="field"><label for="r-contato">Contato</label><input id="r-contato" placeholder="Nome do responsável"></div>
            <div class="field"><label for="r-servico">Serviço</label><input id="r-servico" placeholder="Ex.: Suporte Continuado"></div>
            <div class="field only-horas" id="f-taxa"><label for="r-taxa">Taxa hora (R$)</label><input id="r-taxa" inputmode="decimal" placeholder="130,00"></div>
          </div>
        </div>

        <div class="card">
          <h3>Período</h3>
          <div class="grid">
            <div class="field"><label for="r-ini">Início</label><input type="date" id="r-ini"></div>
            <div class="field"><label for="r-fim">Fim</label><input type="date" id="r-fim"></div>
            <div class="field"><label for="r-comp">Competência</label><input type="month" id="r-comp"></div>
            <div class="field"><label for="r-emissao">Data de emissão</label><input type="date" id="r-emissao"></div>
            <div class="field"><label for="r-pedido">Nº do pedido de compras</label><input id="r-pedido" placeholder="Se o cliente enviar"><span class="hint">Muda a cada mês. Entra onde o texto tiver {pedido}.</span></div>
          </div>
        </div>

        <div class="card only-sust" id="card-sust" hidden>
          <h3>Agenda do mês</h3>
          <p class="hint" style="margin:-6px 0 6px">Marque no calendário os dias atendidos em cada item do contrato. Os dias da agenda contratada aparecem destacados; clique em qualquer dia para remanejar (pode haver dois itens no mesmo dia).</p>
          <div class="actions">
            <button class="btn small primary" type="button" id="sust-fill">Marcar dias da agenda</button>
            <button class="btn small ghost" type="button" id="sust-clear">Desmarcar todos</button>
          </div>
          <div class="cal" id="sust-cal"></div>
          <h3 style="margin-top:20px">Atividades de cada dia</h3>
          <p class="hint" style="margin:-6px 0 0">Uma atividade por linha: cada linha vira um tópico no relatório.</p>
          <div id="sust-list"></div>
          <h3 style="margin-top:20px">Saldo de dias</h3>
          <div style="overflow-x:auto"><table class="saldo-ed"><thead><tr><th>Item</th><th class="n">Previstos</th><th class="n">Realizado</th><th class="n">Saldo</th></tr></thead><tbody id="sust-saldo"></tbody></table></div>
          <div class="grid" style="margin-top:10px">
            <div class="field"><label for="sust-ant">Saldo anterior (dias)</label><input id="sust-ant" type="number" step="1" value="0"></div>
            <div class="field"><label for="sust-valor">Valor mensal do contrato (R$)</label><input id="sust-valor" inputmode="decimal" placeholder="0,00"><span class="hint">Uso interno para a nota. Não aparece no relatório.</span></div>
          </div>
        </div>

        <div class="card only-sem" id="card-sem" hidden>
          <h3>Semanas do mês</h3>
          <p class="hint" id="sem-hint" style="margin:-6px 0 6px"></p>
          <div id="sem-list"></div>
          <div class="actions" style="margin-top:10px">
            <button class="btn small" type="button" id="sem-add">+ Semana</button>
            <button class="btn small ghost" type="button" id="sem-recalc">Recalcular semanas pelo período</button>
          </div>
          <div class="field" id="sem-texto-box" style="margin-top:18px" hidden><label for="sem-texto" id="sem-texto-lbl">Relato das atividades</label><textarea id="sem-texto" rows="16" style="min-height:260px"></textarea>
            <span class="hint">Cole o texto. “1. Título” vira item numerado em negrito, linhas com • ou - viram tópicos, linhas curtas sem ponto final viram subtítulos e o rótulo antes de “:” sai em negrito. **texto** também fica em negrito.</span></div>
          <div id="bk-box"><h3 style="margin-top:22px" id="bk-title">Backlog · outras solicitações</h3>
          <p class="hint" style="margin:-6px 0 6px">Vem do relatório do mês anterior. Atualize o status, inclua ou remova o que foi encerrado, ou importe a planilha de chamados abertos.</p>
          <div id="bk-list"></div>
          <div class="actions" style="margin-top:10px">
            <button class="btn small" type="button" id="bk-add">+ Solicitação</button>
            <button class="btn small primary" type="button" id="bk-imp">Importar planilha do backlog</button>
            <input type="file" id="bk-file" accept=".xlsx,.xls,.csv" hidden>
          </div></div>
          <div class="field" style="margin-top:14px;max-width:280px"><label for="sem-valor">Valor mensal do contrato (R$)</label><input id="sem-valor" inputmode="decimal" placeholder="0,00"><span class="hint" id="sem-valor-hint">Uso interno para a nota. Não aparece no relatório.</span></div>
        </div>

        <div class="card only-horas" id="card-itens">
          <h3>Detalhamento dos serviços</h3>
          <div class="items" id="items"></div>
          <div class="actions" style="margin-top:12px">
            <button class="btn small" type="button" id="btn-add">+ Adicionar atividade</button>
            <button class="btn small ghost" type="button" id="btn-sort">Ordenar por data</button>
            <button class="btn small ghost" type="button" id="btn-taxas" title="Usa as taxas por consultor do cadastro do cliente em todas as atividades">Aplicar taxas por consultor</button>
            <button class="btn small primary" type="button" id="btn-imp">Importar planilha de O.S.</button>
            <input type="file" id="imp-file" accept=".xlsx,.xls,.csv" hidden>
          </div>
          <div class="import" id="imp" hidden></div>
          <div class="totals">
            <div><span class="lbl">Total de horas</span><strong id="t-horas">00:00</strong></div>
            <div><span class="lbl">Total geral</span><strong id="t-valor">R$ 0,00</strong></div>
          </div>
          <div class="totals" id="t-notas" style="border-top:0;padding-top:0;margin-top:6px"></div>
        </div>

        <div class="card">
          <h3>Observações</h3>
          <div class="field">
            <label for="r-obs">Texto do rodapé do relatório</label>
            <textarea id="r-obs" rows="10"></textarea>
            <span class="hint">Linhas que terminam com “:” e rótulos antes de um link saem em negrito. Use **texto** para destacar outro trecho. {taxa} vira a taxa hora.</span>
          </div>
        </div>

        <div class="card">
          <h3>Situação</h3>
          <div class="grid">
            <div class="field"><label for="r-status">Situação do faturamento</label>
              <select id="r-status"><option value="rascunho">Rascunho</option><option value="emitido">Emitido (a receber)</option><option value="pago">Pago</option></select></div>
            <div class="field"><label for="r-venc">Vencimento</label><input type="date" id="r-venc"></div>
          </div>
        </div>

        <div class="sticky-actions actions">
          <button class="btn primary" type="submit" id="btn-save">Salvar no histórico</button>
          <button class="btn" type="button" id="btn-pdf">Baixar PDF</button>
          <button class="btn ghost" type="button" id="btn-html">Baixar HTML</button>
          <button class="btn" type="button" id="btn-go-fat" title="Salve o relatório para faturar">Faturamento →</button>
          <span class="status-msg" id="save-state"></span>
        </div>
      </form>

      <aside class="preview" aria-label="Pré-visualização">
        <span class="lbl">Pré-visualização · A4</span>
        <div class="sheet-frame" id="sheet-frame"><div class="sheet" id="sheet"></div></div>
      </aside>
    </div>
  </section>

  <!-- FATURAMENTO -->
  <section id="view-faturar" hidden>
    <div class="view-head">
      <div><h2 class="view-title">Faturamento</h2><p>Os dados da nota prontos para copiar e colar, o controle do pagamento e os repasses.</p></div>
      <div class="field" style="min-width:min(100%,320px)"><label for="fat-rel">Relatório</label><select id="fat-rel"></select></div>
    </div>
    <div id="fat-body"></div>
  </section>

  <!-- MODELOS -->
  <section id="view-modelos" hidden>
    <div class="view-head">
      <div><h2 class="view-title">Modelos de relatório</h2><p>O modelo define o título, as horas mínimas, as observações e, quando há rateio, como as atividades se dividem entre empresas e notas.</p></div>
      <button class="btn primary" type="button" id="btn-novo-mod">+ Novo modelo</button>
    </div>
    <div class="clients">
      <div class="client-list" id="mod-list"></div>
      <form class="card" id="mod-form" autocomplete="off">
        <h3 id="mod-title">Novo modelo</h3>
        <div class="grid">
          <div class="field wide"><label for="m-nome">Nome do modelo</label><input id="m-nome" required placeholder="Ex.: Rateio RAFT / AZOTEK"></div>
          <div class="field wide"><label for="m-titulo">Título no relatório</label><input id="m-titulo" placeholder="DETALHAMENTO DE SERVIÇOS PRESTADOS"></div>
          <div class="field wide"><label for="m-tipo">Tipo de relatório</label><select id="m-tipo"><option value="horas">Detalhamento por hora (O.S. com horas e valores)</option><option value="sustentacao">Contrato de sustentação (dias fixos, valor mensal, sem valores no relatório)</option><option value="semanal">Contrato mensal por O.S. (semanal ou mensal), com backlog e/ou texto longo, sem valores</option></select></div>
          <div class="field wide only-sem" id="m-sem-box" hidden>
            <div class="grid">
              <div class="field"><label for="m-sem-tipo">Tipo (coluna Tipo)</label><input id="m-sem-tipo" placeholder="SUSTENTAÇÃO"></div>
              <div class="field"><label for="m-sem-bk">Título do backlog</label><input id="m-sem-bk" placeholder="OUTRAS SOLICITAÇÕES"></div>
              <div class="field wide"><label for="m-sem-desc">Descrição de cada semana</label><input id="m-sem-desc" placeholder="SUSTENTAÇÃO CONTINUADA – CLIENTE"><span class="hint">Sai depois do número da O.S.: #946 - SUSTENTAÇÃO CONTINUADA – BEMOBI</span></div>
              <div class="field"><label for="m-sem-per">Organização das O.S.</label><select id="m-sem-per"><option value="semana">Uma O.S. por semana</option><option value="mes">O.S. avulsa (uma ou mais, cada uma com data De e Até)</option></select></div>
              <div class="field"><label class="check" style="margin-top:22px"><input type="checkbox" id="m-sem-bkon" checked> Lista de backlog</label></div>
              <div class="field"><label class="check"><input type="checkbox" id="m-sem-txt"> Campo de texto longo (relato das atividades)</label></div>
              <div class="field"><label for="m-sem-txtt">Título do texto longo (opcional)</label><input id="m-sem-txtt" placeholder="Deixe vazio para sair sem título"></div>
              <div class="field wide"><label for="m-sem-sub">Texto abaixo da descrição</label><input id="m-sem-sub" placeholder="O Detalhamento e evolução das atividades podem ser acompanhadas pelo Chamado"></div>
            </div>
          </div>
          <div class="field wide only-fixo" hidden><div class="grid">
            <div class="field wide"><label for="m-servico">Serviço no relatório (se diferente do cadastro do cliente)</label><input id="m-servico" placeholder="Ex.: CONTRATO DE PRESTAÇÃO DE SERVIÇOS – SUSTENTAÇÃO CTREC"></div>
            <div class="field"><label for="m-valor">Valor mensal (se diferente do cadastro)</label><input id="m-valor" inputmode="decimal" placeholder="0,00"></div>
            <div class="field wide"><label class="check"><input type="checkbox" id="m-naorec"> Valor não recorrente (pedido de projeto): cada relatório começa sem valor e você informa o valor do pedido</label></div>
            <div class="field"><label for="m-arq">Complemento do nome do arquivo</label><input id="m-arq" placeholder="Ex.: CTREC"></div>
            <div class="field wide"><label for="m-emailitem">Item no e-mail ({item} / {item_maiusc}), se diferente da 1ª linha do corpo da nota</label><input id="m-emailitem" placeholder="Ex.: PRESTAÇÃO DE SERVIÇOS DE CONSULTORIA (SUSTENTAÇÃO - CTREC)"></div>
          </div></div>
          <div class="field wide only-sust" id="m-sust-box" hidden>
            <label for="m-objeto">Objeto do contrato</label><textarea id="m-objeto" rows="3" style="min-height:70px" placeholder="GRUPO SUSTENTAÇÃO&#10;> ITEM 1 - SUPORTE ESPECIALIZADO RH;"></textarea>
            <label for="m-intro" style="margin-top:10px">Texto de abertura do detalhamento</label><textarea id="m-intro" rows="4" style="min-height:80px"></textarea>
            <span class="sub-h" style="margin-top:14px">Itens do contrato e agenda semanal</span>
            <div id="m-itens"></div>
            <button class="btn small" type="button" id="m-item-add" style="margin-top:8px;align-self:flex-start">+ Item do contrato</button>
            <span class="hint">Nome: como sai no saldo de dias. Rótulo: como sai na coluna Item de cada dia. Sigla: o que aparece no calendário. Marque os dias da semana da agenda contratada.</span>
          </div>
          <div class="field only-horas"><label for="m-minrem">Mínimo remoto (horas)</label><input id="m-minrem" placeholder="02:00"></div>
          <div class="field only-horas"><label for="m-minpre">Mínimo presencial (horas)</label><input id="m-minpre" placeholder="08:00"></div>
          <div class="field"><label for="m-venc">Dia de vencimento sugerido</label><input id="m-venc" type="number" min="1" max="31" placeholder="10"></div>
          <div class="field wide only-horas"><label class="check"><input type="checkbox" id="m-rateio"> Rateio entre empresas</label>
            <span class="hint">O relatório sai com um quadro por seção. Seções com a mesma empresa tomadora viram uma única nota fiscal; empresas diferentes viram notas separadas no Faturamento.</span></div>
          <div class="field wide" id="m-secoes-box" hidden>
            <span class="sub-h">Seções do rateio</span>
            <div id="m-secoes"></div>
            <button class="btn small" type="button" id="m-sec-add" style="margin-top:8px;align-self:flex-start">+ Seção</button>
            <span class="hint">Prefixo: o começo do Assunto da O.S. que identifica a seção na importação (ex.: [RAFT - RH]). Sem prefixo reconhecido, a O.S. vai para a primeira seção e você troca na lista.</span>
          </div>
          <div class="field wide"><label for="m-obs">Observações padrão</label><textarea id="m-obs" rows="9"></textarea>
            <span class="hint">Usadas em clientes novos com este modelo. {taxa} é trocado pela taxa hora.</span></div>
        </div>
        <div class="actions" style="margin-top:14px">
          <button class="btn primary" type="submit">Salvar modelo</button>
          <button class="btn ghost danger" type="button" id="btn-mod-del">Excluir</button>
        </div>
      </form>
    </div>
  </section>

  <!-- CLIENTES -->
  <section id="view-clientes" hidden>
    <div class="view-head">
      <div><h2 class="view-title">Clientes</h2><p>Cada cliente tem o seu modelo de relatório, taxa hora e observações padrão.</p></div>
      <button class="btn primary" type="button" id="btn-novo-cli">+ Novo cliente</button>
    </div>
    <div class="clients">
      <div><div class="client-filter"><input id="cli-busca" type="search" placeholder="Buscar por nome, CNPJ ou cidade" aria-label="Buscar cliente"></div><div class="client-list" id="client-list"></div>
        <div class="card" style="margin-top:16px" id="cons-card">
          <h3>Consultores</h3>
          <p class="hint" style="margin:-6px 0 10px">Repasse por hora de cada consultor. É usado para calcular os repasses no Faturamento.</p>
          <div id="cons-list"></div>
          <form class="actions" id="cons-form" style="margin-top:10px;align-items:flex-end" autocomplete="off">
            <div class="field" style="flex:2;min-width:140px"><label for="cons-nome">Consultor</label><input id="cons-nome" required placeholder="Nome como aparece nas O.S."></div>
            <div class="field" style="flex:1;min-width:110px"><label for="cons-taxa">Repasse (R$/h)</label><input id="cons-taxa" inputmode="decimal" placeholder="70,00"></div>
            <div class="field" style="flex:1;min-width:90px"><label for="cons-dia">Dia do repasse</label><input id="cons-dia" inputmode="numeric" placeholder="Ex.: 15"></div>
            <button class="btn" type="submit">Salvar</button>
          </form>
        </div></div>
      <form class="card" id="cli-form" autocomplete="off">
        <h3 id="cli-title">Novo cliente</h3>
        <div class="grid">
          <div class="field wide"><label for="c-razao">Razão social</label><input id="c-razao" placeholder="Ex.: CARDIOS SISTEMAS COMERCIAL E INDUSTRIAL LTDA"></div>
          <div class="field"><label for="c-nome">Nome no relatório</label><input id="c-nome" required placeholder="Ex.: CARDIOS SISTEMAS"></div>
          <div class="field"><label for="c-sigla">Sigla (nome do arquivo)</label><input id="c-sigla" placeholder="CARDIOS"></div>
          <div class="field"><label for="c-cnpj">CNPJ</label><input id="c-cnpj" inputmode="numeric" placeholder="00.000.000/0000-00"></div>
          <div class="field"><label for="c-segmento">Segmento</label><input id="c-segmento" list="segmentos" placeholder="Tecnologia"></div>
          <div class="field"><label for="c-cidade">Cidade / UF</label><input id="c-cidade" placeholder="São Paulo - SP"></div>
          <div class="field"><label for="c-fonte">Fonte</label><select id="c-fonte"><option>Interno</option><option>Totvs</option><option>Outros</option></select></div>
          <div class="field"><label for="c-ativo">Status</label><select id="c-ativo"><option value="1">Ativo</option><option value="0">Inativo</option></select></div>
          <div class="field"><label for="c-contato">Contato</label><input id="c-contato"></div>
          <div class="field"><label for="c-emailcontato">E-mail do contato</label><input id="c-emailcontato" type="email" placeholder="nome@cliente.com.br"></div>
          <div class="field"><label for="c-servico">Serviço</label><input id="c-servico" placeholder="Suporte Continuado"></div>
          <div class="field"><label for="c-taxa">Taxa hora (R$)</label><input id="c-taxa" inputmode="decimal" placeholder="130,00"></div>
          <div class="field"><label for="c-modelo">Modelo de relatório</label><select id="c-modelo"></select></div>
          <div class="field wide"><label for="c-taxascons">Taxa e repasse por consultor (opcional)</label><textarea id="c-taxascons" style="min-height:70px" placeholder="Uma linha por consultor: NOME; taxa cobrada; repasse&#10;ANA SOUZA; 100,00; 80,00&#10;JOÃO LIMA; 90,00; 70,00"></textarea>
            <span class="hint">Quem não estiver na lista usa a taxa hora acima e o repasse de Clientes › Consultores. A taxa entra na atividade ao escolher o consultor ou importar a planilha, e pode ser mudada em cada atividade.</span></div>
          <div class="field wide"><span class="sub-h">Dados para faturamento</span></div>
          <div class="field"><label for="c-contrato">Contrato</label><input id="c-contrato" placeholder="Ex.: DELIVERY v1"></div>
          <div class="field"><label for="c-codtrib">Cód. Tributação Nacional (padrão)</label><input id="c-codtrib" placeholder="Ex.: 08.02.01"></div>
          <div class="field"><label for="c-codnbs">Código NBS (padrão)</label><input id="c-codnbs" placeholder="Ex.: 122051900"></div>
          <div class="field"><label for="c-prazo">Prazo de emissão</label><input id="c-prazo" placeholder="Ex.: até o 5º dia útil"></div>
          <div class="field"><label for="c-valormensal">Valor mensal do contrato (R$)</label><input id="c-valormensal" inputmode="decimal" placeholder="Só para contratos de valor fixo"><span class="hint">Interno: usado na nota, não aparece no relatório.</span></div>
          <div class="field"><label for="c-ctini">Contrato: competência da 1ª parcela</label><input id="c-ctini" type="month"><span class="hint">Para contratos parcelados. Gera {parcela} no corpo da nota.</span></div>
          <div class="field"><label for="c-ctparc">Contrato: total de parcelas</label><input id="c-ctparc" type="number" min="1" placeholder="12"><span class="hint">Gera {parcelas_total}.</span></div>
          <div class="field"><label for="c-vencdia">Dia de vencimento</label><input id="c-vencdia" type="number" min="1" max="31" placeholder="10"></div>
          <div class="field"><label for="c-parcelas">Vencimento em parcelas</label><input id="c-parcelas" placeholder="Ex.: 5:50; 20:50"><span class="hint">dia:percentual no mês seguinte à competência. Vazio = vencimento único.</span></div>
          <div class="field"><label for="c-corte">Período de apontamento começa no dia</label><input id="c-corte" type="number" min="2" max="28" placeholder="Ex.: 21"><span class="hint">Ex.: 21 = de 21 do mês anterior até 20 do mês da competência. Vazio = período livre.</span></div>
          <div class="field wide"><label for="c-corpo">Corpo da nota</label><textarea id="c-corpo" rows="6"></textarea>
            <span class="hint">Escreva uma vez. Estes campos são trocados a cada mês: {competencia} {periodo} {inicio} {fim} {vencimento} {vencimentos} {horas} {valor} {servico} {cliente} {mes_ref} {parcela} {parcelas_total} {pedido}. {vencimentos} lista as parcelas de vencimento, uma por linha; {mes_ref} sai como 11/2026; {parcela} e {parcelas_total} vêm do contrato parcelado. Os dados de pagamento (Banco Inter, PIX e aviso do Simples) entram sempre no final, a não ser que o texto já tenha a sua própria “Forma de Pagamento”.</span></div>
          <div class="field wide"><label for="c-docs">Documentos para anexar</label><textarea id="c-docs" rows="3" style="min-height:70px"></textarea></div>
          <div class="field wide"><label for="c-email">Texto do e-mail ao cliente</label><textarea id="c-email" rows="10"></textarea>
            <span class="hint">Campos trocados a cada mês: {contato} {competencia} {item} {item_maiusc} {periodo_ate} {vencimento} {documentos} {mes_ref} {pedido} {valor} {data_nf} {os}. {item} é a primeira linha do corpo da nota; {os} é a O.S. do relatório quando há uma só (a linha some se houver várias); {data_nf} é a data de emissão da nota. **texto** sai em negrito, *texto* em itálico sublinhado e [texto](https://endereço) vira link.</span></div>
          <div class="field wide"><span class="sub-h">Relatório</span></div>
          <div class="field wide"><label for="c-obs">Observações padrão</label><textarea id="c-obs" rows="9"></textarea>
            <span class="hint">{taxa} é trocado pela taxa hora do relatório.</span></div>
        </div>
        <div class="actions" style="margin-top:14px">
          <button class="btn primary" type="submit">Salvar cliente</button>
          <button class="btn" type="button" id="btn-cli-rel">Novo relatório deste cliente</button>
          <button class="btn ghost danger" type="button" id="btn-cli-del">Excluir</button>
        </div>
      </form>
    </div>
    <datalist id="segmentos"><option>Indústria</option><option>Tecnologia</option><option>Setor Público</option><option>Consultoria</option><option>Fábrica</option></datalist>
  </section>
</main>`
