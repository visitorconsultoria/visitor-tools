// Senhas guardadas como scrypt (com sal próprio): dá para conferir, não dá para ler de volta.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const derivar = promisify(scrypt)
const FORMATO = /^scrypt\$([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{43})$/

export const estaProtegida = (guardada) => FORMATO.test(String(guardada ?? ''))

export async function protegerSenha(senha) {
  const sal = randomBytes(16)
  const chave = await derivar(String(senha), sal, 32)
  return `scrypt$${sal.toString('base64url')}$${chave.toString('base64url')}`
}

/** Aceita também a senha em texto, de antes da conversão ou incluída direto no banco. */
export async function conferirSenha(senha, guardada) {
  const texto = String(guardada ?? '')
  if (!texto) return false
  const partes = FORMATO.exec(texto)
  if (!partes) {
    const a = Buffer.from(String(senha))
    const b = Buffer.from(texto)
    return a.length === b.length && timingSafeEqual(a, b)
  }
  const chave = await derivar(String(senha), Buffer.from(partes[1], 'base64url'), 32)
  return timingSafeEqual(chave, Buffer.from(partes[2], 'base64url'))
}

/** Converte as senhas que ainda estão em texto. Devolve quantas converteu. */
export async function protegerSenhasEmTexto(client, tabela) {
  const { data, error } = await client.from(tabela).select('id, password')
  if (error) throw new Error(error.message)
  let total = 0
  for (const linha of data || []) {
    if (!linha.password || estaProtegida(linha.password)) continue
    const { error: falha } = await client.from(tabela).update({ password: await protegerSenha(linha.password) }).eq('id', linha.id)
    if (falha) throw new Error(falha.message)
    total += 1
  }
  return total
}
