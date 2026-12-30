// Quais menus liberam cada rota da API. Rota que não estiver aqui fica bloqueada:
// ao criar uma rota nova, inclua a regra dela (tests/permissoesRotas.test.mjs avisa se faltar).
// Os menus de grupo (customer-hub, central-servicos, rubricas-validacao) não aparecem nas regras,
// porque quem tem um único submenu também recebe o do grupo.
import { getEffectiveMenus, isVisitorUsername, MENU_PARENT_KEYS } from '../src/lib/menuConfig.mjs'

const filhos = (grupo) => Object.keys(MENU_PARENT_KEYS).filter((menu) => MENU_PARENT_KEYS[menu] === grupo)
const clientes = (...paginas) => paginas.map((pagina) => `customer-hub-${pagina}`)
const servicos = (...paginas) => paginas.map((pagina) => `central-servicos-${pagina}`)

const TODOS_CLIENTES = filhos('customer-hub')
const TODOS_SERVICOS = filhos('central-servicos')
const TODAS_RUBRICAS = filhos('rubricas-validacao')

const MENU_DO_CATALOGO = {
  'natureza-rubricas': 'rubrica-natureza',
  'inc-cp': 'rubrica-inc-cp',
  'inc-fgts': 'rubrica-inc-fgts',
  'inc-pis': 'rubrica-inc-pis',
  'inc-rpps': 'rubrica-inc-rpps',
  'inc-irrf': 'rubrica-inc-irrf',
  'dirf-protheus': 'rubrica-dirf',
  'id-calculo-protheus': 'rubrica-id-calculo',
}

const LOGADO = 'logado' // basta ter entrado
const SO_VISITOR = 'visitor'

// [prefixo, quem consulta (GET), quem altera (demais métodos)] — vale a primeira regra que casar
const REGRAS = [
  ['/api/health', LOGADO, SO_VISITOR],
  ['/api/auth', LOGADO, LOGADO],
  ['/api/users', SO_VISITOR, SO_VISITOR],
  ['/api/estimativas', ['estimativas', 'propostas'], ['estimativas']],
  ['/api/propostas', ['propostas'], ['propostas']],
  ['/api/projeto-dev', ['projeto-dev'], ['projeto-dev']],
  ['/api/daily-activities', ['daily-activities'], ['daily-activities']],
  ['/api/digte-demands', ['digte-demands'], ['digte-demands']],
  ['/api/data-dictionary', ['excel-csv-sqlite'], ['excel-csv-sqlite']],
  ['/api/data-comparison', ['data-compare'], ['data-compare']],
  ['/api/resume-ranking', ['resume-ranking'], ['resume-ranking']],
  ['/api/faturamento-mensal', ['faturamento-visitor'], ['faturamento-visitor']],

  ['/api/central-servicos/atendimentos/:id/historico', servicos('atendimentos'), servicos('atendimentos')],
  ['/api/central-servicos/atendimentos', [...servicos('atendimentos'), 'daily-activities'], servicos('atendimentos')],
  ['/api/central-servicos/recursos', servicos('recursos', 'agenda', 'atendimentos', 'contratos-servicos', 'despesas', 'faturamento', 'pagamentos', 'controle-horas'), servicos('recursos')],
  ['/api/central-servicos/contratos-servicos', servicos('contratos-servicos', 'agenda', 'dashboard', 'faturamento', 'pagamentos', 'controle-horas'), servicos('contratos-servicos')],
  ['/api/central-servicos/faturamentos/:id/repasses', servicos('faturamento'), servicos('faturamento')],
  ['/api/central-servicos/faturamentos', servicos('faturamento', 'dashboard'), servicos('faturamento')],
  ['/api/central-servicos/agendas', servicos('agenda'), servicos('agenda')],
  ['/api/central-servicos/despesas', servicos('despesas'), servicos('despesas')],
  ['/api/central-servicos/pagamentos', servicos('pagamentos'), servicos('pagamentos')],
  ['/api/central-servicos/controles-horas', servicos('controle-horas'), servicos('controle-horas')],

  ['/api/customer-hub/bootstrap', TODOS_CLIENTES, []],
  ['/api/customer-hub/organizations', TODOS_CLIENTES, []],
  ['/api/customer-hub/status-report', clientes('status-report'), clientes('status-report')],
  ['/api/customer-hub/clients', [...TODOS_CLIENTES, ...TODOS_SERVICOS], clientes('clientes')],
  ['/api/customer-hub/contacts', clientes('contatos', 'sistemas', 'processos', 'historico'), clientes('contatos')],
  ['/api/customer-hub/accesses', clientes('acessos'), clientes('acessos')],
  ['/api/customer-hub/systems', clientes('sistemas'), clientes('sistemas')],
  ['/api/customer-hub/processes', clientes('processos', 'historico'), clientes('processos')],
  ['/api/customer-hub/activities', clientes('historico'), clientes('historico')],

  ['/api/ticket-hub/app-users', SO_VISITOR, SO_VISITOR],
  ['/api/ticket-hub/users', SO_VISITOR, SO_VISITOR],
  ['/api/ticket-hub', ['ticket-hub'], ['ticket-hub']],

  ['/api/rubricas/regras', ['rubrica-regra', 'rubrica-regra-comparacao'], ['rubrica-regra']],
  ...Object.entries(MENU_DO_CATALOGO).map(([catalogo, menu]) => (
    [`/api/rubricas/catalogs/${catalogo}`, [menu, 'rubrica-regra-comparacao'], [menu]]
  )),
].map(([caminho, consulta, altera]) => ({ partes: caminho.split('/'), consulta, altera }))

function regraDe(caminho) {
  const partes = String(caminho).toLowerCase().replace(/\/+$/, '').split('/')
  // a lista de catálogos (sem as linhas) serve a todas as telas de rubricas
  if (partes.join('/') === '/api/rubricas/catalogs') return { consulta: TODAS_RUBRICAS, altera: [] }
  return REGRAS.find((regra) => regra.partes.length <= partes.length
    && regra.partes.every((parte, i) => parte === partes[i] || (parte === ':id' && partes[i])))
}

/** null = não há regra para a rota */
export function menusDaRota(metodo, caminho) {
  const regra = regraDe(caminho)
  if (!regra) return null
  return metodo === 'GET' || metodo === 'HEAD' ? regra.consulta : regra.altera
}

export function podeAcessar({ username, menus }, metodo, caminho) {
  if (isVisitorUsername(username)) return true
  const exigidos = menusDaRota(metodo, caminho)
  if (exigidos === LOGADO) return true
  return Array.isArray(exigidos) && exigidos.some((menu) => menus.includes(menu))
}

export const menusDoUsuario = (username, salvos) => getEffectiveMenus(username, salvos)

/** Depois do login: libera a rota só para quem tem o menu dela. */
export function exigirMenu(req, res, next) {
  if (!req.usuario || podeAcessar(req.usuario, req.method, req.path)) return next()
  return res.status(403).json({ error: 'Acesso negado: seu usuário não tem permissão para esta rotina.' })
}

/** Só o cadastro de Recursos recebe CPF, nascimento e dados de pagamento; as outras telas usam o nome. */
export function recursosPara(usuario, itens) {
  if (usuario?.menus.includes('central-servicos-recursos')) return itens
  return itens.map(({ id, nome, status }) => ({ id, nome, status }))
}

/** A Central de Clientes carrega tudo de uma vez; cada usuário recebe só o que as telas dele mostram. */
export function carteiraPara(usuario, dados) {
  const tem = (...paginas) => clientes(...paginas).some((menu) => usuario?.menus.includes(menu))
  const contatos = tem('dashboard', 'contatos', 'sistemas', 'processos', 'historico') ? dados.contatos : []
  // o painel mostra só a quantidade de acessos: vai sem endereço, usuário e senha
  const acessos = tem('acessos') ? dados.acessos : tem('dashboard') ? dados.acessos.map(({ id }) => ({ id })) : []
  const sistemas = tem('dashboard', 'sistemas') ? dados.sistemas : []
  const processos = tem('processos', 'historico') ? dados.processos : []
  const atividades = tem('dashboard', 'historico') ? dados.atividades : []
  return {
    clients: dados.clientes, contacts: contatos, accesses: acessos, systems: sistemas, processes: processos, activities: atividades,
    clientes: dados.clientes, contatos, acessos, sistemas, processos, atividades,
  }
}
