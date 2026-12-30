import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { carteiraPara, menusDaRota, menusDoUsuario, podeAcessar, recursosPara } from '../lib/permissoesRotas.mjs'

const u = (username, ...salvos) => ({ username, menus: menusDoUsuario(username, salvos) })
const pode = (quem, rota) => { const [m, c] = rota.split(' '); return podeAcessar(quem, m, c) }

test('toda rota do servidor tem regra', () => {
  const fonte = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8')
  const rotas = [...fonte.matchAll(/\bapp\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)]
  assert.ok(rotas.length > 100)
  for (const [, metodo, caminho] of rotas) {
    const real = caminho.replace(':catalogKey', 'inc-cp').replace(/:\w+/g, '1')
    const menus = menusDaRota(metodo.toUpperCase(), real)
    assert.ok(menus && menus.length, `sem regra: ${metodo} ${caminho}`)
  }
})

test('rota sem regra é bloqueada, e o visitor acessa tudo', () => {
  assert.equal(pode(u('ana', 'customer-hub', 'central-servicos', 'estimativas'), 'GET /api/nova'), false)
  assert.equal(pode(u('visitor'), 'DELETE /api/customer-hub/clients/1'), true)
})

test('um submenu não libera os irmãos', () => {
  const ana = u('ana', 'customer-hub-acessos', 'central-servicos-atendimentos', 'daily-activities')
  for (const r of ['GET /api/customer-hub/accesses', 'PUT /api/customer-hub/accesses/3', 'GET /api/customer-hub/bootstrap', 'GET /api/customer-hub/clients',
    'POST /api/central-servicos/atendimentos', 'GET /api/central-servicos/atendimentos/1/historico', 'GET /api/central-servicos/recursos', 'GET /api/auth/me']) assert.equal(pode(ana, r), true, r)
  for (const r of ['DELETE /api/customer-hub/clients/1', 'GET /api/customer-hub/contacts', 'GET /api/central-servicos/pagamentos', 'POST /api/central-servicos/recursos',
    'GET /api/central-servicos/faturamentos/1/repasses', 'GET /api/users', 'GET /api/propostas', 'GET /api/ticket-hub/tickets']) assert.equal(pode(ana, r), false, r)
})

test('o grupo libera todos os submenus dele', () => {
  const samuel = u('samuel', 'customer-hub')
  assert.equal(pode(samuel, 'DELETE /api/customer-hub/accesses/1'), true)
  assert.equal(pode(samuel, 'GET /api/central-servicos/despesas'), false)
})

test('variações de escrita do endereço não escapam da regra', () => {
  const ana = u('ana', 'estimativas', 'rubrica-inc-cp')
  for (const r of ['GET /API/Propostas/', 'GET /api//propostas', 'GET /api/%70ropostas', 'GET /api/rubricas/catalogs/inc%2Dpis/items', 'GET /api/rubricas/catalogs/inc-pis/items', 'HEAD /api/propostas']) assert.equal(pode(ana, r), false, r)
  assert.equal(pode(ana, 'GET /api/rubricas/catalogs/inc-cp/items'), true)
  assert.equal(pode(ana, 'GET /api/rubricas/catalogs'), true)
  assert.equal(pode(ana, 'GET /api/estimativas-antigas'), false)
})

test('daily-activities só consulta atendimentos', () => {
  const d = u('d', 'daily-activities')
  assert.equal(pode(d, 'GET /api/central-servicos/atendimentos'), true)
  assert.equal(pode(d, 'GET /api/central-servicos/atendimentos/1/historico'), false)
  assert.equal(pode(d, 'POST /api/central-servicos/atendimentos'), false)
})

test('dados pessoais e senhas só vão para quem tem a tela deles', () => {
  const recurso = [{ id: 1, nome: 'Ana', status: 'Ativo', cpf: '1', dadosPagamento: 'pix' }]
  assert.deepEqual(recursosPara(u('a', 'central-servicos-agenda'), recurso), [{ id: 1, nome: 'Ana', status: 'Ativo' }])
  assert.deepEqual(recursosPara(u('a', 'central-servicos'), recurso), recurso)
  const dados = { clientes: [1], contatos: [2], acessos: [{ id: 3, senha: 'x' }], sistemas: [4], processos: [5], atividades: [6] }
  assert.deepEqual(carteiraPara(u('a', 'customer-hub-dashboard'), dados).accesses, [{ id: 3 }])
  assert.deepEqual(carteiraPara(u('a', 'customer-hub-clientes'), dados).acessos, [])
  assert.deepEqual(carteiraPara(u('a', 'customer-hub-acessos'), dados).accesses, dados.acessos)
  assert.deepEqual(carteiraPara(u('a', 'customer-hub'), dados).processos, [5])
})
