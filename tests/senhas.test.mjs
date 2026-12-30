import assert from 'node:assert/strict'
import test from 'node:test'
import { conferirSenha, estaProtegida, protegerSenha, protegerSenhasEmTexto } from '../lib/senhas.mjs'

test('protege e confere, com sal diferente a cada vez', async () => {
  const a = await protegerSenha('Ação#1')
  assert.ok(estaProtegida(a) && !a.includes('Ação'))
  assert.notEqual(a, await protegerSenha('Ação#1'))
  assert.equal(await conferirSenha('Ação#1', a), true)
  assert.equal(await conferirSenha('ação#1', a), false)
  assert.equal(await conferirSenha(a, a), false, 'o valor guardado não serve como senha')
})

test('aceita senha antiga em texto e recusa vazia', async () => {
  assert.equal(await conferirSenha('abc', 'abc'), true)
  assert.equal(await conferirSenha('abd', 'abc'), false)
  assert.equal(await conferirSenha('', ''), false)
  assert.equal(await conferirSenha('', null), false)
})

test('converte só o que está em texto, uma única vez', async () => {
  const linhas = [{ id: 1, password: 'um' }, { id: 2, password: await protegerSenha('dois') }]
  const client = { from: () => ({
    select: async () => ({ data: linhas.map((l) => ({ ...l })) }),
    update: (v) => ({ eq: async (_c, id) => { Object.assign(linhas.find((l) => l.id === id), v); return {} } }),
  }) }
  assert.equal(await protegerSenhasEmTexto(client, 't'), 1)
  assert.equal(await conferirSenha('um', linhas[0].password), true)
  assert.equal(await conferirSenha('dois', linhas[1].password), true)
  assert.equal(await protegerSenhasEmTexto(client, 't'), 0)
})
