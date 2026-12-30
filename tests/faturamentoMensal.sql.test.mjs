import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const pgliteModule = process.env.REPASSE_PGLITE_MODULE

test('migracao do Faturamento Visitor: repetivel, valida e fechada para anon', { skip: !pgliteModule && 'defina REPASSE_PGLITE_MODULE' }, async () => {
  const { PGlite } = await import(pgliteModule)
  const db = new PGlite()
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;')
  const sql = await readFile(new URL('../scripts/supabase-faturamento-mensal.sql', import.meta.url), 'utf8')
  await db.exec(sql)
  const inserir = "insert into public.faturamento_mensal_documentos (colecao, id, dados) values ('clientes', 'cardios', '{\"nome\":\"CARDIOS\"}')"
  await db.exec(`set role service_role; ${inserir}; reset role;`)
  await db.exec(sql)
  assert.equal((await db.query('select versao from public.faturamento_mensal_documentos')).rows.length, 1)
  await assert.rejects(db.exec(inserir), /duplicate key/)
  await assert.rejects(db.exec(inserir.replace("'clientes'", "'outra'")), /check constraint/)
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`)
    await assert.rejects(db.query('select * from public.faturamento_mensal_documentos'), /permission denied/)
    await db.exec('reset role')
  }
  await db.close()
})
