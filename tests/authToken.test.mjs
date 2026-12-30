import assert from 'node:assert/strict'
import test from 'node:test'
import { criarAutenticacao, LIMITE_SESSAO, RENOVAR_APOS, segredoDoToken, VALIDADE } from '../lib/authToken.mjs'

const MIN = 60_000
function montar() {
  const estado = { t: 1_800_000_000_000, falha: false, usuarios: {
    ana: { username: 'ana', displayName: 'Ana João', password: 'segredo1', isActive: true },
    visitor: { username: 'visitor', displayName: 'Visitor Admin', password: 'segredo2', isActive: true },
  } }
  const auth = criarAutenticacao({
    obterSegredo: () => 'chave-de-teste-com-mais-de-32-caracteres',
    agora: () => estado.t,
    buscarUsuario: async (u) => { if (estado.falha) throw new Error('fora'); return estado.usuarios[u] ?? null },
  })
  const chamar = async (headers = {}, method = 'GET', path = '/api/estimativas') => {
    const req = { method, path, headers: { ...headers } }
    const res = { status: 200, headers: {}, set(k, v) { this.headers[k] = v; return this } }
    const saida = { req, headers: res.headers, passou: false, status: 200 }
    res.status = (s) => { saida.status = s; return res }
    res.json = (b) => { saida.corpo = b; return res }
    await auth.exigirLogin(req, res, () => { saida.passou = true })
    return saida
  }
  const com = (token) => ({ authorization: `Bearer ${token}` })
  return { estado, auth, chamar, com }
}

test('sem token nada passa, mesmo dizendo ser visitor', async () => {
  const { chamar } = montar()
  const r = await chamar({ 'x-user': 'visitor', 'x-admin-user': 'visitor' })
  assert.equal(r.passou, false)
  assert.equal(r.status, 401)
  assert.equal(r.headers['x-auth-expired'], '1')
})

test('health e login são livres, mas sem identidade; outros métodos e caminhos não', async () => {
  const { chamar } = montar()
  const r = await chamar({ 'x-user': 'visitor' }, 'POST', '/api/auth/login')
  assert.equal(r.passou, true)
  assert.equal(r.req.headers['x-user'], undefined)
  assert.equal((await chamar({}, 'GET', '/api/health')).passou, true)
  assert.equal((await chamar({}, 'DELETE', '/api/health')).passou, false)
  assert.equal((await chamar({}, 'POST', '/api/auth/login/x')).passou, false)
})

test('a identidade vem do token e substitui os cabeçalhos enviados', async () => {
  const { auth, chamar, com } = montar()
  const r = await chamar({ ...com(auth.emitir('ana', 'segredo1')), 'x-user': 'visitor', 'x-user-display': 'Outro', 'x-admin-user': 'visitor' })
  assert.equal(r.passou, true)
  assert.deepEqual([r.req.headers['x-user'], r.req.headers['x-user-display'], r.req.headers['x-admin-user']], ['ana', 'Ana João', 'ana'])
})

test('token alterado, de outra chave ou malformado é recusado', async () => {
  const { auth, chamar, com } = montar()
  const [corpo, assinatura] = auth.emitir('ana', 'segredo1').split('.')
  const dados = JSON.parse(Buffer.from(corpo, 'base64url'))
  const falso = Buffer.from(JSON.stringify({ ...dados, u: 'visitor' })).toString('base64url')
  const outra = criarAutenticacao({ obterSegredo: () => 'outra-chave-tambem-com-mais-de-32-letras', buscarUsuario: async () => null, agora: () => 1_800_000_000_000 })
  for (const t of [`${falso}.${assinatura}`, corpo, `${corpo}.`, 'a.b.c', outra.emitir('ana', 'segredo1')]) assert.equal((await chamar(com(t))).status, 401, t)
})

test('expira sem uso, renova em uso e respeita o limite semanal', async () => {
  const { estado, auth, chamar, com } = montar()
  let token = auth.emitir('ana', 'segredo1')
  const inicio = estado.t
  estado.t += RENOVAR_APOS - MIN
  assert.equal((await chamar(com(token))).headers['x-auth-token'], undefined)
  estado.t = inicio + VALIDADE + MIN
  assert.equal((await chamar(com(token))).status, 401)
  estado.t = inicio
  for (;;) {
    estado.t += 10 * 60 * MIN
    const r = await chamar(com(token))
    if (r.status === 401) break
    token = r.headers['x-auth-token']
    assert.ok(token)
  }
  assert.ok(estado.t - inicio >= LIMITE_SESSAO && estado.t - inicio < LIMITE_SESSAO + VALIDADE)
})

test('trocar a senha, inativar ou excluir encerra a sessão', async () => {
  const { estado, auth, chamar, com } = montar()
  const token = auth.emitir('ana', 'segredo1')
  const original = estado.usuarios.ana
  for (const novo of [{ ...original, password: 'nova' }, { ...original, isActive: false }, undefined]) {
    estado.usuarios.ana = original; auth.esquecer()
    assert.equal((await chamar(com(token))).passou, true)
    estado.usuarios.ana = novo; auth.esquecer()
    assert.equal((await chamar(com(token))).status, 401)
  }
})

test('banco fora do ar não derruba a sessão', async () => {
  const { estado, auth, chamar, com } = montar()
  estado.falha = true
  const r = await chamar(com(auth.emitir('ana', 'segredo1')))
  assert.equal(r.status, 503)
  assert.equal(r.headers['x-auth-expired'], undefined)
})

test('dez senhas erradas exigem pausa de cinco minutos', () => {
  const { estado, auth: { limite } } = montar()
  for (let i = 0; i < 10; i += 1) { limite.conferir('ana'); limite.falhou('ana') }
  assert.throws(() => limite.conferir('ana'), (e) => e.status === 429)
  limite.conferir('visitor')
  estado.t += 5 * MIN + 1
  limite.conferir('ana')
})

test('chave de assinatura: própria, derivada ou recusada', () => {
  assert.throws(() => segredoDoToken({}))
  assert.throws(() => segredoDoToken({ AUTH_TOKEN_SECRET: 'curta' }))
  const derivada = segredoDoToken({ SUPABASE_SERVICE_ROLE_KEY: 'abc' })
  assert.equal(derivada.length, 64)
  assert.ok(!derivada.includes('abc'))
})
