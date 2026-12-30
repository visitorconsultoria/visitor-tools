import test from 'node:test'
import assert from 'node:assert/strict'
import { gravarDocumento, listarDocumentos, registrarFaturamentoMensal, travaDoRelatorio, validarEndereco, validarTravas } from '../lib/faturamentoMensal.mjs'

const fechado = [{ id: '2027-01', dados: { mes: '2027-01', status: 'fechado', notas: [{ relId: 'r1' }], repSocios: [{ relId: 'r2', i: 0 }], despesas: [{ id: 'd1' }] } }]
const relatorio = {
  status: 'emitido', totalValor: 640, nf: { numero: '123', previsao: '2027-01-10' },
  repasses: [{ consultor: 'DIEGO', valor: 210 }, { consultor: 'ANA', valor: 125 }],
}
const alterar = (id, depois, extra = {}) => () => validarTravas({ colecao: 'relatorios', id, antes: relatorio, depois, fechamentos: fechado, ...extra })

test('identifica a trava da nota e a do repasse', () => {
  assert.deepEqual(travaDoRelatorio('r1', fechado), { nota: '2027-01', rep: '', repMax: -1 })
  assert.deepEqual(travaDoRelatorio('r2', fechado), { nota: '', rep: '2027-01', repMax: 0 })
  assert.equal(travaDoRelatorio('r1', [{ id: 'x', dados: { ...fechado[0].dados, status: 'rascunho' } }]).nota, '')
})

test('nota fechada aceita somente pagamento, situacao e baixa', () => {
  assert.doesNotThrow(alterar('r1', { ...relatorio, status: 'pago', nf: { ...relatorio.nf, previsao: '2027-02-01', pagamento: '2027-01-08' } }))
  assert.doesNotThrow(alterar('r1', { ...relatorio, repasses: relatorio.repasses.map((r) => ({ ...r, pago: true, dataPagamento: '2027-01-15' })) }))
  assert.throws(alterar('r1', { ...relatorio, totalValor: 1 }), /Fechado em JANEIRO\/2027/)
  assert.throws(alterar('r1', { ...relatorio, nf: { ...relatorio.nf, numero: '9' } }), /reabra/)
  assert.throws(alterar('r1', null), /reabra/)
})

test('repasse fechado trava so os repasses apurados e a exclusao', () => {
  const [diego, ana] = relatorio.repasses
  assert.doesNotThrow(alterar('r2', { ...relatorio, totalValor: 700, repasses: [diego, { ...ana, valor: 130 }] }))
  assert.throws(alterar('r2', { ...relatorio, repasses: [{ ...diego, valor: 1 }, ana] }), /reabra/)
  assert.throws(alterar('r2', { ...relatorio, repasses: [ana, diego] }), /reabra/)
  assert.throws(alterar('r2', null), /reabra/)
})

test('fechamento fechado so muda ao reabrir; despesa apurada fica travada', () => {
  const antes = fechado[0].dados
  const muda = (depois, reabrir) => () => validarTravas({ colecao: 'fechamentos', id: '2027-01', antes, depois, fechamentos: [], reabrir })
  assert.doesNotThrow(muda({ ...antes, status: 'rascunho' }, true))
  assert.throws(muda({ ...antes, status: 'rascunho' }, false), /reabra/)
  assert.throws(muda({ ...antes, taxa: 1 }, true), /reabra/)
  assert.throws(muda(null, true), /reabra/)
  const despesa = (depois) => () => validarTravas({ colecao: 'despesas', id: 'd1', antes: { valor: 100, fechamento: '2027-01' }, depois, fechamentos: fechado })
  assert.doesNotThrow(despesa({ valor: 100, fechamento: '' }))
  assert.throws(despesa({ valor: 50, fechamento: '2027-01' }), /reabra/)
  assert.throws(despesa(null), /reabra/)
})

test('valida colecao e identificador', () => {
  assert.doesNotThrow(() => validarEndereco('modelos', 'detalhamento-horas'))
  assert.throws(() => validarEndereco('app_users', 'x'), { status: 404 })
  assert.throws(() => validarEndereco('config', 'fechamento'), { status: 403 })
  assert.throws(() => validarEndereco('clientes', '../x'), { status: 400 })
  assert.throws(() => validarEndereco('fechamentos', '2027-13'), { status: 400 })
})

function bancoFalso(inicial = [], antesDeGravar = () => {}) {
  const linhas = inicial.map((linha) => ({ versao: 1, ...linha }))
  const client = {
    from() {
      const filtros = []; let acao = 'ler'; let valor; let faixa = [0, Infinity]
      const casa = (linha) => filtros.every(([campo, v]) => linha[campo] === v)
      const executar = () => {
        if (acao === 'ler') return { data: structuredClone(linhas.filter(casa).slice(faixa[0], faixa[1] + 1)), error: null, count: linhas.length }
        antesDeGravar(linhas)
        if (acao === 'insert') {
          if (linhas.some((l) => l.colecao === valor.colecao && l.id === valor.id)) return { data: null, error: { code: '23505', message: 'duplicado' } }
          linhas.push({ versao: 1, ...valor }); return { data: [{ id: valor.id }], error: null }
        }
        const alvo = linhas.filter(casa)
        for (const linha of alvo) { if (acao === 'delete') linhas.splice(linhas.indexOf(linha), 1); else Object.assign(linha, valor) }
        return { data: alvo.map(({ id }) => ({ id })), error: null }
      }
      const q = {
        select: () => q, order: () => q, limit: () => q,
        range: (a, b) => { faixa = [a, b]; return q },
        eq: (campo, v) => { filtros.push([campo, v]); return q },
        insert: (v) => { acao = 'insert'; valor = v; return q },
        update: (v) => { acao = 'update'; valor = v; return q },
        delete: () => { acao = 'delete'; return q },
        maybeSingle: async () => { const r = executar(); return { ...r, data: r.data[0] ?? null } },
        then: (ok, erro) => Promise.resolve(executar()).then(ok, erro),
      }
      return q
    },
  }
  return { client, linhas }
}

test('mescla campos sem perder a gravacao simultanea de outra pessoa', async () => {
  let interferir = true
  const { client, linhas } = bancoFalso([{ colecao: 'relatorios', id: 'r9', dados: { a: 1 } }], (todas) => {
    if (!interferir) return
    interferir = false
    todas[0].dados = { a: 1, outra: true }; todas[0].versao += 1
  })
  const salvo = await gravarDocumento(client, { colecao: 'relatorios', id: 'r9', acao: 'mesclar', dados: { b: 2 } })
  assert.deepEqual(salvo.dados, { a: 1, outra: true, b: 2 })
  assert.deepEqual(linhas[0].dados, salvo.dados)
})

test('lista mais registros do que uma pagina do Supabase', async () => {
  const { client } = bancoFalso(Array.from({ length: 1203 }, (_, i) => ({ colecao: 'relatorios', id: `r${i}`, dados: { i } })))
  assert.equal((await listarDocumentos(client)).colecoes.relatorios.length, 1203)
})

test('todas as rotas passam pela autorizacao', async () => {
  const rotas = []
  const app = Object.fromEntries(['get', 'put', 'patch', 'delete'].map((m) => [m, (caminho, fn) => rotas.push([m, caminho, fn])]))
  registrarFaturamentoMensal(app, {
    getClient: () => assert.fail('acessou o banco sem autorizacao'),
    autorizar: async () => { throw Object.assign(new Error('negado')) },
  })
  assert.equal(rotas.length, 5)
  for (const [, , fn] of rotas) {
    const res = { status(codigo) { this.codigo = codigo; return this }, json(corpo) { this.corpo = corpo; return this }, set() {} }
    await fn({ params: {}, body: {} }, res)
    assert.equal(res.corpo.error, 'negado')
  }
})
