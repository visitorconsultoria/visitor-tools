// Acesso da rotina Faturamento Visitor à API. Guarda uma cópia local dos dados, avisa a tela só do que mudou
// e confere de tempos em tempos se outra pessoa alterou algo.
const BASE = '/api/faturamento-mensal'
const INTERVALO = 20_000

export function criarApiFaturamento({ apiUrl, cabecalhos, intervalo = INTERVALO }) {
  const cache = new Map() // colecao -> Map(id -> dados)
  let ouvinte = null
  let versao = null
  let gravacoes = 0 // muda a cada gravação: uma leitura iniciada antes dela é descartada
  let lendo = false
  let ativo = false
  let timer = null

  async function chamar(caminho, metodo = 'GET', corpo) {
    let resposta
    try {
      resposta = await fetch(apiUrl(BASE + caminho), {
        method: metodo,
        headers: { ...cabecalhos(), ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
        ...(corpo ? { body: JSON.stringify(corpo) } : {}),
      })
    } catch {
      throw new Error('sem conexão com a API.')
    }
    const dados = await resposta.json().catch(() => ({}))
    if (!resposta.ok) {
      const erro = new Error(dados.error || `a API respondeu ${resposta.status}.`)
      erro.regra = resposta.status === 409 || resposta.status === 403
      throw erro
    }
    return dados
  }

  const lista = (colecao) => [...(cache.get(colecao) || new Map())].map(([id, dados]) => ({ id, dados }))

  async function atualizar() {
    if (lendo || !ativo) return
    lendo = true
    const inicio = gravacoes
    try {
      const atual = await chamar('/versao')
      if (versao !== null && atual.versao === versao) return
      const { versao: nova, colecoes } = await chamar('')
      if (!ativo || inicio !== gravacoes) return
      const primeira = versao === null
      versao = nova
      const mudancas = {}
      for (const [colecao, itens] of Object.entries(colecoes)) {
        const novo = new Map(itens.map((item) => [item.id, item.dados]))
        const antes = cache.get(colecao)
        const igual = antes && antes.size === novo.size
          && [...novo].every(([id, dados]) => antes.has(id) && JSON.stringify(antes.get(id)) === JSON.stringify(dados))
        if (primeira || !igual) {
          cache.set(colecao, novo)
          mudancas[colecao] = lista(colecao)
        }
      }
      ouvinte.aoReceber(mudancas)
    } catch (erro) {
      if (ativo) ouvinte.aoFalhar(erro.message)
    } finally {
      lendo = false
    }
  }

  async function gravar(caminho, metodo, corpo) {
    const [colecao, id] = caminho.split('/')
    gravacoes += 1
    try {
      const { item } = await chamar(`/${colecao}/${encodeURIComponent(id)}`, metodo, corpo)
      const itens = cache.get(colecao) || new Map()
      if (metodo === 'DELETE') itens.delete(id)
      else itens.set(id, item.dados)
      cache.set(colecao, itens)
      if (ativo) ouvinte.aoReceber({ [colecao]: lista(colecao) })
    } catch (erro) {
      if (erro.regra) { versao = null; setTimeout(atualizar, 0) } // a tela estava desatualizada
      throw erro
    } finally {
      gravacoes += 1
    }
  }

  const aoVoltar = () => { if (document.visibilityState === 'visible') atualizar() }

  return {
    iniciar(novoOuvinte) {
      ouvinte = novoOuvinte
      ativo = true
      atualizar()
      timer = setInterval(aoVoltar, intervalo)
      document.addEventListener('visibilitychange', aoVoltar)
    },
    encerrar() {
      ativo = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', aoVoltar)
    },
    doc: (caminho) => ({
      set: (dados, opcoes = {}) => gravar(caminho, 'PUT', { dados, ...(opcoes.reabrir ? { reabrir: true } : {}) }),
      update: (dados) => gravar(caminho, 'PATCH', { dados }),
      delete: () => gravar(caminho, 'DELETE'),
    }),
  }
}
