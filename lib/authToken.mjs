// Login com token: a API assina a identidade no login e só aceita chamadas com esse token.
// O token não guarda a senha; leva uma impressão dela, para deixar de valer quando a senha muda.
import { createHmac, timingSafeEqual } from 'node:crypto'

const HORA = 60 * 60 * 1000
export const VALIDADE = 12 * HORA // sem uso por esse tempo, pede login de novo
export const RENOVAR_APOS = 1 * HORA // em uso, o token é renovado sozinho
export const LIMITE_SESSAO = 7 * 24 * HORA // mesmo em uso, pede a senha uma vez por semana
const CACHE_USUARIO = 15_000 // prazo máximo para uma alteração feita fora da API valer
const TENTATIVAS = 10
const ESPERA_LOGIN = 5 * 60 * 1000

const LIVRES = new Set(['GET /api/health', 'POST /api/auth/login'])

export class ErroLogin extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

/** Usa AUTH_TOKEN_SECRET; sem ela, deriva uma chave própria da service role, que já é secreta e só existe no backend. */
export function segredoDoToken(env) {
  const proprio = String(env.AUTH_TOKEN_SECRET || '').trim()
  if (proprio) {
    if (proprio.length < 32) throw new Error('AUTH_TOKEN_SECRET precisa ter pelo menos 32 caracteres.')
    return proprio
  }
  const base = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  if (!base) throw new Error('Configure SUPABASE_SERVICE_ROLE_KEY ou AUTH_TOKEN_SECRET.')
  return createHmac('sha256', base).update('visitor-tools/token/v1').digest('hex')
}

/**
 * buscarUsuario(username) devolve { username, displayName, password, isActive, menus } ou null.
 * obterSegredo() devolve a chave de assinatura.
 */
export function criarAutenticacao({ buscarUsuario, obterSegredo, agora = Date.now }) {
  const cache = new Map()
  const falhas = new Map()

  const assinar = (texto) => createHmac('sha256', obterSegredo()).update(texto).digest('base64url')
  const impressao = (username, senha) => assinar(`senha|${username}|${senha}`).slice(0, 22)

  function iguais(a, b) {
    const x = Buffer.from(String(a))
    const y = Buffer.from(String(b))
    return x.length === y.length && timingSafeEqual(x, y)
  }

  function emitirPara(username, marca, inicio) {
    const instante = agora()
    const corpo = Buffer.from(JSON.stringify({
      u: username, s: marca, i: inicio, r: instante, e: Math.min(instante + VALIDADE, inicio + LIMITE_SESSAO),
    })).toString('base64url')
    return `${corpo}.${assinar(`token|${corpo}`)}`
  }

  const emitir = (username, senha) => emitirPara(username, impressao(username, senha), agora())

  function ler(token) {
    const partes = String(token || '').split('.')
    if (partes.length !== 2 || !iguais(partes[1], assinar(`token|${partes[0]}`))) return null
    try {
      const dados = JSON.parse(Buffer.from(partes[0], 'base64url').toString('utf8'))
      return dados.u && dados.e > agora() ? dados : null
    } catch {
      return null
    }
  }

  async function usuario(username) {
    const guardado = cache.get(username)
    if (guardado && guardado.ate > agora()) return guardado.valor
    const linha = await buscarUsuario(username)
    const valor = linha
      ? { username: linha.username, displayName: linha.displayName, ativo: linha.isActive, menus: linha.menus || [], marca: impressao(username, linha.password) }
      : null
    cache.set(username, { valor, ate: agora() + CACHE_USUARIO })
    return valor
  }

  /** Chame ao criar ou alterar usuários: a mudança passa a valer na próxima chamada. */
  const esquecer = () => cache.clear()

  const negar = (res, mensagem) => {
    res.set('x-auth-expired', '1')
    res.set('Cache-Control', 'no-store')
    return res.status(401).json({ error: mensagem })
  }

  /** Barreira única da API: nada passa sem token, e a identidade das rotas vem só dele. */
  async function exigirLogin(req, res, next) {
    // o que o navegador disser sobre quem é o usuário não vale
    delete req.headers['x-user']
    delete req.headers['x-user-display']
    delete req.headers['x-admin-user']
    if (LIVRES.has(`${req.method} ${req.path}`)) return next()

    let dados
    let atual
    try {
      const [, token] = /^Bearer (\S+)$/i.exec(String(req.headers.authorization || '')) || []
      if (!token) return negar(res, 'Faça login para continuar.')
      dados = ler(token)
      if (!dados) return negar(res, 'Sua sessão expirou. Entre novamente.')
      atual = await usuario(dados.u)
    } catch (error) {
      console.error('[login] falha ao conferir a sessao:', error instanceof Error ? error.message : error)
      return res.status(503).json({ error: 'Não foi possível conferir o login agora. Tente de novo em instantes.' })
    }
    if (!atual?.ativo || !iguais(atual.marca, dados.s)) return negar(res, 'Seu acesso mudou. Entre novamente.')

    req.usuario = { username: atual.username, menus: atual.menus }
    req.headers['x-user'] = atual.username
    req.headers['x-user-display'] = atual.displayName
    req.headers['x-admin-user'] = atual.username
    if (agora() - dados.r > RENOVAR_APOS) res.set('x-auth-token', emitirPara(dados.u, dados.s, dados.i))
    return next()
  }

  /** Freia a adivinhação de senha: várias falhas seguidas no mesmo usuário exigem uma pausa. */
  const limite = {
    conferir(username) {
      const f = falhas.get(username)
      if (f && f.ate <= agora()) falhas.delete(username)
      else if (f && f.total >= TENTATIVAS) throw new ErroLogin(429, 'Muitas tentativas de login. Aguarde 5 minutos e tente de novo.')
    },
    falhou(username) {
      if (falhas.size > 5000) falhas.clear()
      falhas.set(username, { total: (falhas.get(username)?.total || 0) + 1, ate: agora() + ESPERA_LOGIN })
    },
    acertou: (username) => { falhas.delete(username) },
  }

  return { emitir, exigirLogin, esquecer, limite }
}
