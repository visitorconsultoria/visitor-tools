import { apiUrl } from './api'

// Token de login: guardado aqui e enviado em toda chamada à API, sem que cada tela precise cuidar disso.
const TOKEN_KEY = 'vt_token'
export const SESSAO_EXPIRADA = 'vt:sessao-expirada'

export function getAuthToken(): string {
  return localStorage.getItem(TOKEN_KEY) ?? ''
}

export function setAuthToken(token: string) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

function isApiRequest(url: string): boolean {
  const alvo = new URL(url, window.location.href)
  const api = new URL(apiUrl('/api/'), window.location.href)
  return alvo.origin === api.origin && alvo.pathname.startsWith(api.pathname)
}

let instalado = false

/** Só as chamadas à API do Visitor Tools recebem o token; qualquer outro endereço segue intocado. */
export function installAuthFetch() {
  if (instalado) return
  instalado = true
  const fetchOriginal = window.fetch.bind(window)

  window.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (!isApiRequest(url)) return fetchOriginal(input, init)

    const token = getAuthToken()
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    // a API identifica o usuário pelo token; o nome nos cabeçalhos antigos não é mais usado
    headers.delete('x-user')
    headers.delete('x-user-display')
    headers.delete('x-admin-user')
    if (token) headers.set('Authorization', `Bearer ${token}`)

    const response = await fetchOriginal(input, { ...init, headers })
    // só vale se ninguém entrou ou saiu enquanto a chamada estava em andamento
    if (getAuthToken() === token) {
      const novo = response.headers.get('x-auth-token')
      if (novo) setAuthToken(novo)
      else if (token && response.status === 401 && response.headers.get('x-auth-expired')) {
        setAuthToken('')
        window.dispatchEvent(new Event(SESSAO_EXPIRADA))
      }
    }
    return response
  }
}
