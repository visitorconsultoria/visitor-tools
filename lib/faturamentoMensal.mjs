// Regras e gravação da rotina Faturamento Visitor (relatórios, repasses, fechamentos, clientes e modelos).
// Cada registro é um documento JSON em public.faturamento_mensal_documentos.
export const COLECOES = Object.freeze(['clientes', 'modelos', 'consultores', 'config', 'despesas', 'fechamentos', 'relatorios'])
export const TABELA = 'faturamento_mensal_documentos'
const SOMENTE_LEITURA = new Set(['config'])
const MESES = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO']

export class ErroFaturamento extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const objeto = (valor) => Boolean(valor) && typeof valor === 'object' && !Array.isArray(valor)
const mesLabel = (mes) => {
  const [ano, m] = String(mes).split('-')
  return `${MESES[Number(m) - 1] ?? m}/${ano}`
}
const travado = (mes) => new ErroFaturamento(409, `Fechado em ${mesLabel(mes)}. Para alterar, reabra o fechamento.`)

function ordenar(valor) {
  if (Array.isArray(valor)) return valor.map(ordenar)
  if (!objeto(valor)) return valor
  return Object.fromEntries(Object.keys(valor).sort().map((chave) => [chave, ordenar(valor[chave])]))
}
const iguais = (a, b) => JSON.stringify(ordenar(a)) === JSON.stringify(ordenar(b))

export function travaDoRelatorio(id, fechamentos) {
  const trava = { nota: '', rep: '', repMax: -1 }
  for (const { id: fechamentoId, dados } of fechamentos) {
    if (dados.status !== 'fechado') continue
    const mes = dados.mes || fechamentoId
    if ((dados.notas || []).some((nota) => nota.relId === id)) trava.nota = mes
    for (const repasse of dados.repSocios || []) {
      if (repasse.relId !== id) continue
      trava.rep = mes
      trava.repMax = Math.max(trava.repMax, Number(repasse.i))
    }
  }
  return trava
}

const PAGAMENTO_REPASSE = ['pago', 'dataPagamento', 'dataPrevista']
const semCampos = (origem, campos) => Object.fromEntries(Object.entries(origem || {}).filter(([chave]) => !campos.includes(chave)))
const repassesFixos = (repasses) => (Array.isArray(repasses) ? repasses : []).map((repasse) => semCampos(repasse, PAGAMENTO_REPASSE))

// O que não pode mudar num relatório de mês fechado: tudo, menos previsão, pagamento, situação e baixa dos repasses.
function parteFixa(relatorio) {
  const fixa = semCampos(relatorio, ['status', 'atualizadoEm', 'nf', 'notas', 'repasses'])
  const nf = semCampos(relatorio.nf, ['previsao', 'pagamento'])
  if (Object.keys(nf).length) fixa.nf = nf
  const notas = Object.entries(relatorio.notas || {}).map(([tomador, nota]) => {
    const resto = semCampos(nota, ['nf'])
    const nfNota = semCampos(nota?.nf, ['previsao', 'pagamento'])
    if (Object.keys(nfNota).length) resto.nf = nfNota
    return [tomador, resto]
  }).filter(([, nota]) => Object.keys(nota).length)
  if (notas.length) fixa.notas = Object.fromEntries(notas)
  const repasses = repassesFixos(relatorio.repasses)
  if (repasses.length) fixa.repasses = repasses
  return fixa
}

/** Recusa a gravação que alteraria um mês fechado. depois = null significa exclusão. */
export function validarTravas({ colecao, id, antes, depois, fechamentos, reabrir = false }) {
  if (!antes) return
  if (colecao === 'relatorios') {
    const trava = travaDoRelatorio(id, fechamentos)
    if (!depois) {
      if (trava.nota || trava.rep) throw travado(trava.nota || trava.rep)
      return
    }
    if (trava.nota && !iguais(parteFixa(antes), parteFixa(depois))) throw travado(trava.nota)
    if (trava.rep) {
      const ate = trava.repMax + 1
      if (!iguais(repassesFixos(antes.repasses).slice(0, ate), repassesFixos(depois.repasses).slice(0, ate))) throw travado(trava.rep)
    }
  }
  if (colecao === 'despesas') {
    const fechado = fechamentos.find(({ dados }) => dados.status === 'fechado' && (dados.despesas || []).some((despesa) => despesa.id === id))
    if (!fechado) return
    const livres = ['fechamento', 'atualizadoEm']
    if (!depois || !iguais(semCampos(antes, livres), semCampos(depois, livres))) throw travado(fechado.dados.mes || fechado.id)
  }
  if (colecao === 'fechamentos' && antes.status === 'fechado') {
    if (!(depois && reabrir && depois.status === 'rascunho')) throw travado(antes.mes || id)
  }
}

export function validarEndereco(colecao, id) {
  if (!COLECOES.includes(colecao)) throw new ErroFaturamento(404, 'Cadastro inexistente.')
  if (SOMENTE_LEITURA.has(colecao)) throw new ErroFaturamento(403, 'Este cadastro é somente leitura.')
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new ErroFaturamento(400, 'Identificador inválido.')
  if (colecao === 'fechamentos' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(id)) throw new ErroFaturamento(400, 'Mês do fechamento inválido.')
}

function erroBanco(error) {
  if (error.code === 'P0001') return new ErroFaturamento(409, error.message) // regra do cadastro único de clientes
  const semTabela = ['42P01', 'PGRST205', '42501'].includes(error.code)
  return new ErroFaturamento(500, semTabela
    ? 'a tabela da rotina não está disponível. Execute scripts/supabase-faturamento-mensal.sql no Supabase.'
    : `falha no banco (${error.message}).`)
}

export async function versaoDocumentos(client) {
  const { data, error, count } = await client.from(TABELA).select('atualizado_em', { count: 'exact' })
    .order('atualizado_em', { ascending: false }).limit(1)
  if (error) throw erroBanco(error)
  return `${count ?? 0}|${data?.[0]?.atualizado_em ?? ''}`
}

async function listar(client, colecao) {
  const pagina = 500 // o Supabase limita cada resposta
  const linhas = []
  for (let inicio = 0; ; inicio += pagina) {
    let consulta = client.from(TABELA).select('colecao, id, dados')
    if (colecao) consulta = consulta.eq('colecao', colecao)
    const { data, error } = await consulta.order('colecao').order('id').range(inicio, inicio + pagina - 1)
    if (error) throw erroBanco(error)
    linhas.push(...data)
    if (data.length < pagina) return linhas
  }
}

export async function listarDocumentos(client) {
  const versao = await versaoDocumentos(client) // lida antes: se algo mudar no meio, a próxima conferência recarrega
  const colecoes = Object.fromEntries(COLECOES.map((colecao) => [colecao, []]))
  for (const { colecao, id, dados } of await listar(client)) colecoes[colecao]?.push({ id, dados })
  return { versao, colecoes }
}

/** acao: 'substituir' (documento inteiro), 'mesclar' (só os campos enviados) ou 'excluir'. */
export async function gravarDocumento(client, { colecao, id, acao, dados, reabrir = false, usuario = '' }) {
  validarEndereco(colecao, id)
  if (acao !== 'excluir' && !objeto(dados)) throw new ErroFaturamento(400, 'Dados inválidos.')
  for (let tentativa = 0; tentativa < 5; tentativa += 1) {
    const { data: atual, error } = await client.from(TABELA).select('dados, versao').eq('colecao', colecao).eq('id', id).maybeSingle()
    if (error) throw erroBanco(error)
    const antes = atual?.dados ?? null
    if (!antes && acao === 'mesclar') throw new ErroFaturamento(409, 'Este registro foi excluído por outra pessoa.')
    if (!antes && acao === 'excluir') return { id, dados: null }
    const depois = acao === 'excluir' ? null : acao === 'mesclar' ? { ...antes, ...dados } : dados
    if (antes) {
      const fechamentos = ['relatorios', 'despesas'].includes(colecao) ? await listar(client, 'fechamentos') : []
      validarTravas({ colecao, id, antes, depois, fechamentos, reabrir })
    }
    const registro = { dados: depois, atualizado_em: new Date().toISOString(), atualizado_por: usuario }
    // a coluna versao garante que ninguém gravou entre a leitura e esta gravação
    const alvo = (consulta) => consulta.eq('colecao', colecao).eq('id', id).eq('versao', atual.versao)
    const resultado = !antes
      ? await client.from(TABELA).insert({ colecao, id, ...registro }).select('id')
      : acao === 'excluir'
        ? await alvo(client.from(TABELA).delete()).select('id')
        : await alvo(client.from(TABELA).update({ ...registro, versao: atual.versao + 1 })).select('id')
    if (resultado.error && resultado.error.code !== '23505') throw erroBanco(resultado.error)
    if (resultado.data?.length) return { id, dados: depois }
  }
  throw new ErroFaturamento(409, 'Outra pessoa está alterando este registro. Tente de novo.')
}

/** Registra as rotas. autorizar(req) devolve o usuário ou lança ErroFaturamento. */
export function registrarFaturamentoMensal(app, { getClient, autorizar }) {
  const base = '/api/faturamento-mensal'
  const rota = (acao) => async (req, res) => {
    try {
      const usuario = await autorizar(req)
      res.set('Cache-Control', 'no-store')
      return res.json({ ok: true, ...(await acao(getClient(), req, usuario)) })
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'erro inesperado'
      return res.status(error instanceof ErroFaturamento ? error.status : 500).json({ error: detail })
    }
  }
  const gravar = (acao) => rota(async (client, req, usuario) => ({
    item: await gravarDocumento(client, {
      colecao: req.params.colecao, id: req.params.id, acao, usuario,
      dados: req.body?.dados, reabrir: req.body?.reabrir === true,
    }),
  }))
  app.get(`${base}/versao`, rota(async (client) => ({ versao: await versaoDocumentos(client) })))
  app.get(base, rota((client) => listarDocumentos(client)))
  app.put(`${base}/:colecao/:id`, gravar('substituir'))
  app.patch(`${base}/:colecao/:id`, gravar('mesclar'))
  app.delete(`${base}/:colecao/:id`, gravar('excluir'))
}
