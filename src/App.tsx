import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import './App.css'
import visitorLogo from './assets/visitor-logo-escura.png'
import topbarLogo from './assets/visitor-logo-topo.png'
import mascoteInicio from './assets/mascote-inicio.png'
import { apiUrl } from './lib/api'
import { getAuthToken, SESSAO_EXPIRADA, setAuthToken } from './lib/authSession'
import type { CustomerHubPage } from './components/CustomerHubTool'
import type { CentralServicosPage } from './components/CentralServicosTool'
import type { FaturamentoPage } from './faturamento/faturamentoApp.mjs'
import { ALL_MENU_KEYS, getEffectiveMenus, isVisitorUsername, normalizeMenuPermissions } from './lib/menuConfig'
import type { AllowedMenu } from './types'

const XmlToExcelTool = lazy(() => import('./components/XmlToExcelTool'))
const ExcelCsvToSqliteTool = lazy(() => import('./components/ExcelCsvToSqliteTool'))
const ResumeRankingTool = lazy(() => import('./components/ResumeRankingTool'))
const EstimativasTool = lazy(() => import('./components/EstimativasTool'))
const ProjetoDevTool = lazy(() => import('./components/ProjetoDevTool'))
const UserAccessTool = lazy(() => import('./components/UserAccessTool'))
const DailyActivityTool = lazy(() => import('./components/DailyActivityTool'))
const DigteDemandsTool = lazy(() => import('./components/DigteDemandsTool'))
const ChangePasswordTool = lazy(() => import('./components/ChangePasswordTool'))
const CustomerHubTool = lazy(() => import('./components/CustomerHubTool'))
const CentralServicosTool = lazy(() => import('./components/CentralServicosTool'))
const FaturamentoVisitorTool = lazy(() => import('./components/FaturamentoVisitorTool'))
const TicketHubTool = lazy(() => import('./components/TicketHubTool'))
const PropostaComercialTool = lazy(() => import('./components/PropostaComercialTool'))
const RubricasValidationTool = lazy(() => import('./components/RubricasValidationTool'))
const RubricaRuleTool = lazy(() => import('./components/RubricaRuleTool'))
const RubricaRuleComparisonTool = lazy(() => import('./components/RubricaRuleComparisonTool'))
const DataComparisonTool = lazy(() => import('./components/DataComparisonTool'))

type CsvData = {
  headers: string[]
  rows: string[][]
}

type MatchItem = {
  path: string
  name: string
  ext: '.prw' | '.tlpp'
  foundInCsv?: boolean
}

type XmlExcelRoutine = 's-5002' | 's-5011' | 's-5501'

type XmlExcelRoutineOption = {
  id: XmlExcelRoutine
  label: string
  available: boolean
}

type RubricaCatalogPageKey =
  | 'rubrica-natureza'
  | 'rubrica-inc-cp'
  | 'rubrica-inc-fgts'
  | 'rubrica-inc-pis'
  | 'rubrica-inc-rpps'
  | 'rubrica-inc-irrf'
  | 'rubrica-dirf'
  | 'rubrica-id-calculo'
  | 'rubrica-regra'
  | 'rubrica-regra-comparacao'

type MenuPage = 'home' | AllowedMenu

type SidebarSubmenuSection = 'xml-excel' | 'rubricas-validacao' | 'rubricas-cadastros'

type UserSession = {
  username: string
  displayName: string
  allowedMenus: AllowedMenu[]
  centralServicosResourceScope: 'all' | 'self'
}

const MAX_PREVIEW_ROWS = 8
const AUTH_STORAGE_KEY = 'vt_authenticated'
const CUSTOMER_HUB_PAGES: Array<{ id: CustomerHubPage; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'clientes', label: 'Clientes' },
  { id: 'status-report', label: 'Status Report' },
  { id: 'contatos', label: 'Contatos' },
  { id: 'acessos', label: 'Acessos' },
  { id: 'sistemas', label: 'Sistemas' },
  { id: 'processos', label: 'Processos' },
  { id: 'historico', label: 'Histórico' },
]

const CENTRAL_SERVICOS_PAGES: Array<{ id: CentralServicosPage; label: string }> = [
  { id: 'dashboard', label: 'Dashboards' },
  { id: 'agenda', label: 'Agenda e Produtividade' },
  { id: 'atendimentos', label: 'Atendimentos' },
  { id: 'recursos', label: 'Recursos' },
  { id: 'contratos-servicos', label: 'Contratos e Serviços' },
  { id: 'despesas', label: 'Despesas' },
  { id: 'faturamento', label: 'Faturamento' },
  { id: 'pagamentos', label: 'Pagamentos' },
  { id: 'controle-horas', label: 'Controle de Banco de Horas' },
]

const FATURAMENTO_PAGES: Array<{ id: FaturamentoPage; label: string }> = [
  { id: 'historico', label: 'Histórico' },
  { id: 'editor', label: 'Novo relatório' },
  { id: 'faturar', label: 'Faturamento' },
  { id: 'repasses', label: 'Repasses' },
  { id: 'fechamentos', label: 'Fechamentos' },
  { id: 'clientes', label: 'Clientes' },
  { id: 'modelos', label: 'Modelos' },
]

const TICKET_HUB_PAGES: Array<{ id: 'todos' | 'abertos' | 'admin'; label: string }> = [
  { id: 'todos', label: 'Todos' },
  { id: 'abertos', label: 'Abertos' },
  { id: 'admin', label: 'Administração' },
]

const CUSTOMER_HUB_PERMISSION_PREFIX = 'customer-hub-'
const CENTRAL_SERVICOS_PERMISSION_PREFIX = 'central-servicos-'

const XML_EXCEL_ROUTINES: XmlExcelRoutineOption[] = [
  { id: 's-5002', label: 'Item S-5002', available: true },
  { id: 's-5011', label: 'Item S-5011', available: false },
  { id: 's-5501', label: 'Item S-5501', available: false },
]

const RUBRICA_SUBMENU_KEYS: RubricaCatalogPageKey[] = [
  'rubrica-natureza',
  'rubrica-inc-cp',
  'rubrica-inc-fgts',
  'rubrica-inc-pis',
  'rubrica-inc-rpps',
  'rubrica-inc-irrf',
  'rubrica-dirf',
  'rubrica-id-calculo',
  'rubrica-regra',
  'rubrica-regra-comparacao',
]

function getSubmenuPermission(prefix: string, pageId: string): MenuPage {
  return `${prefix}${pageId}` as MenuPage
}

type SidebarIconName =
  | 'home'
  | 'process'
  | 'data-compare'
  | 'xml-excel'
  | 'excel-csv-sqlite'
  | 'resume-ranking'
  | 'estimativas'
  | 'projeto-dev'
  | 'daily-activities'
  | 'digte-demands'
  | 'customer-hub'
  | 'central-servicos'
  | 'faturamento-visitor'
  | 'ticket-hub'
  | 'propostas'
  | 'rubricas-validacao'
  | 'user-admin'
  | 'change-password'

function SidebarIcon({ name }: { name: SidebarIconName }) {
  switch (name) {
    case 'home':
      return <path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1v-9.5z" />
    case 'process':
      return <path d="M4 6h7v5H4V6zm9 0h7v3h-7V6zM4 13h7v5H4v-5zm9-2h7v7h-7v-7z" />
    case 'data-compare':
      return <path d="M4 6h7v5H4V6zm9 0h7v5h-7V6zM4 13h7v5H4v-5zm9 0h7v5h-7v-5M11 8.5h2m-1-1v2M11 15.5h2m-1-1v2" />
    case 'xml-excel':
      return <path d="M7 3h7l5 5v13H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm6 1.5V9h4.5M9 13h8M9 16h8" />
    case 'excel-csv-sqlite':
      return <path d="M12 4c4.97 0 9 1.57 9 3.5S16.97 11 12 11 3 9.43 3 7.5 7.03 4 12 4zm-9 7v5.5C3 18.43 7.03 20 12 20s9-1.57 9-3.5V11" />
    case 'resume-ranking':
      return <path d="M5 20V10m7 10V6m7 14v-8M4 4h16" />
    case 'estimativas':
      return <path d="M8 4h8l3 3v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h2zm2 6h6M10 14h6M10 18h4" />
    case 'projeto-dev':
      return <path d="M4 6h7v5H4V6zm9 0h7v5h-7V6zM4 13h7v5H4v-5zm9 2h7m-3-3v6" />
    case 'daily-activities':
      return <path d="M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />
    case 'digte-demands':
      return <path d="M4 9h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9zm5-4h6a2 2 0 0 1 2 2v2H7V7a2 2 0 0 1 2-2z" />
    case 'user-admin':
      return <path d="M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm8 2c-2.67 0-8 1.34-8 4v2h12v-2c0-2.66-1.79-4-4-4zM8 14c-2.67 0-6 1.34-6 4v2h4" />
    case 'customer-hub':
      return <path d="M17 20h5v-2a3 3 0 0 0-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857m0 0a5.002 5.002 0 0 1 9.288 0M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm6 3a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM7 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0z" />
    case 'central-servicos':
      return <path d="M4 7h16v10H4V7zm2 2v6h12V9H6zm3 9h6v2H9v-2zM8 4h8v2H8V4z" />
    case 'faturamento-visitor':
      return <path d="M6 2.5h12v19l-3-2-3 2-3-2-3 2v-19zM9 7.5h6M9 11.5h6M9 15.5h3" />
    case 'ticket-hub':
      return <path d="M7 9h10m-10 5h10m2-12H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm0 0V3a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v2h14z" />
    case 'propostas':
      return <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm-1 1v5h5M9 13h6M9 17h4" />
    case 'rubricas-validacao':
      return <path d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm3 4h8M8 12h8M8 16h5m4-5l2 2m0-2l-2 2" />
    case 'change-password':
      return <path d="M7 11V8a5 5 0 1 1 10 0v3m-8 0h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z" />
    default:
      return <path d="M4 12h16" />
  }
}

function extractCsvNames(csvData: CsvData | null): Set<string> {
  if (!csvData) return new Set()
  const names = new Set<string>()
  csvData.rows.forEach((row) => {
    row.forEach((cell) => {
      const trimmed = cell.trim().toLowerCase()
      if (!trimmed) return

      const normalized = trimmed.replace(/\\/g, '/')
      const baseName = normalized.split('/').pop() || normalized
      if (!/\.(prw|tlpp)$/i.test(baseName)) return

      const nameWithoutExt = baseName.replace(/\.(prw|tlpp)$/i, '')
      names.add(nameWithoutExt)
    })
  })
  return names
}

const EXCLUDED_FILES = new Set(['_binary_class', '_binary_functions'])

function isExcludedFile(item: MatchItem): boolean {
  const nameWithoutExt = item.name.replace(/\.(prw|tlpp)$/i, '').toLowerCase()
  return EXCLUDED_FILES.has(nameWithoutExt)
}

function getUserAllowedMenus(username: string, input: unknown): AllowedMenu[] {
  return getEffectiveMenus(username, input, ALL_MENU_KEYS) as AllowedMenu[]
}

function parseStoredSession(raw: string | null): UserSession | null {
  // sessões abertas antes do login com token precisam entrar de novo
  if (!raw || !getAuthToken()) return null

  try {
    const parsed = JSON.parse(raw) as Partial<UserSession>
    const username = String(parsed.username ?? '').trim().toLowerCase()
    if (!username) return null

    // já foi completado no login; completar de novo daria todos os submenus do grupo
    const allowedMenus = isVisitorUsername(username)
      ? getUserAllowedMenus(username, parsed.allowedMenus)
      : normalizeMenuPermissions(parsed.allowedMenus, ALL_MENU_KEYS) as AllowedMenu[]

    return {
      username,
      displayName: String(parsed.displayName ?? ''),
      allowedMenus,
      centralServicosResourceScope: parsed.centralServicosResourceScope === 'self' ? 'self' : 'all',
    }
  } catch {
    return null
  }
}

function canAccessPage(page: MenuPage, session: UserSession | null): boolean {
  if (page === 'home') return true
  if (!session) return false
  if (page === 'change-password') return true
  if (session.username === 'visitor') return true
  return session.allowedMenus.includes(page)
}

function parseCsv(text: string): CsvData {
  const rows: string[][] = []
  let current: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    const next = text[i + 1]

    if (char === '"') {
      if (inQuotes && next === '"') {
        field += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
      continue
    }

    if (!inQuotes && (char === ';' || char === '\n' || char === '\r')) {
      if (char === '\r' && next === '\n') {
        i += 1
      }
      current.push(field)
      field = ''
      if (char === '\n' || char === '\r') {
        rows.push(current)
        current = []
      }
      continue
    }

    field += char
  }

  if (field.length > 0 || current.length > 0) {
    current.push(field)
    rows.push(current)
  }

  const headers = rows[0] ?? []
  const dataRows = rows.slice(1).filter((row) => row.some((cell) => cell.trim().length > 0))

  return { headers, rows: dataRows }
}

function toCsv(rows: string[][], headers: string[], separator = ','): string {
  const escape = (value: string) => {
    const needsQuotes = /[",\n\r]/.test(value)
    const escaped = value.replace(/"/g, '""')
    return needsQuotes ? `"${escaped}"` : escaped
  }

  const lines = [headers, ...rows].map((row) => row.map((cell) => escape(cell ?? '')).join(separator))
  return `${lines.join('\n')}\n`
}

function downloadCsv(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

async function scanDirectory(
  dirHandle: FileSystemDirectoryHandle,
  includeSubfolders: boolean,
  pathPrefix: string,
  results: MatchItem[],
): Promise<void> {
  const iterableHandle = dirHandle as FileSystemDirectoryHandle & {
    values: () => AsyncIterableIterator<FileSystemHandle>
  }

  for await (const entry of iterableHandle.values()) {
    if (entry.kind === 'file') {
      const lower = entry.name.toLowerCase()
      if (lower.endsWith('.prw') || lower.endsWith('.tlpp')) {
        const ext = lower.endsWith('.prw') ? '.prw' : '.tlpp'
        results.push({
          name: entry.name,
          ext,
          path: pathPrefix ? `${pathPrefix}/${entry.name}` : entry.name,
        })
      }
    } else if (entry.kind === 'directory' && includeSubfolders) {
      await scanDirectory(
        entry as FileSystemDirectoryHandle,
        includeSubfolders,
        pathPrefix ? `${pathPrefix}/${entry.name}` : entry.name,
        results,
      )
    }
  }
}

async function scanCompressedFiles(
  files: FileList,
  results: MatchItem[],
): Promise<void> {
  const { default: JSZip } = await import('jszip')

  for (const file of Array.from(files)) {
    try {
      const zip = new JSZip()
      const contents = await zip.loadAsync(file)
      
      Object.keys(contents.files).forEach((path) => {
        const lower = path.toLowerCase()
        if (lower.endsWith('.prw') || lower.endsWith('.tlpp')) {
          const ext = lower.endsWith('.prw') ? '.prw' : '.tlpp'
          const fileName = path.split('/').pop() || path
          results.push({
            name: fileName,
            ext,
            path: `${file.name}/${path}`,
          })
        }
      })
    } catch (error) {
      console.error(`Erro ao processar arquivo ${file.name}:`, error)
    }
  }
}

function App() {
  const [currentUser, setCurrentUser] = useState<UserSession | null>(() => parseStoredSession(localStorage.getItem(AUTH_STORAGE_KEY)))
  const [isAuthenticated, setIsAuthenticated] = useState(() => Boolean(parseStoredSession(localStorage.getItem(AUTH_STORAGE_KEY))))
  const [loginUser, setLoginUser] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginError, setLoginError] = useState<string | null>(null)

  const [csvFileName, setCsvFileName] = useState<string | null>(null)
  const [csvData, setCsvData] = useState<CsvData | null>(null)
  const [csvError, setCsvError] = useState<string | null>(null)

  const [directoryName, setDirectoryName] = useState<string | null>(null)
  const [matches, setMatches] = useState<MatchItem[]>([])
  const [scanError, setScanError] = useState<string | null>(null)
  const [isScanning, setIsScanning] = useState(false)
  const [includeSubfolders, setIncludeSubfolders] = useState(true)
  const [filterText, setFilterText] = useState('')
  const [showOnlyNotFound, setShowOnlyNotFound] = useState(false)
  const [showSourceMenu, setShowSourceMenu] = useState(false)
  const [currentPage, setCurrentPage] = useState<MenuPage>('home')
  const [selectedRubricaCatalogKey, setSelectedRubricaCatalogKey] = useState<RubricaCatalogPageKey>('rubrica-natureza')
  const [xmlExcelRoutine, setXmlExcelRoutine] = useState<XmlExcelRoutine>('s-5002')
  const [customerHubPage, setCustomerHubPage] = useState<CustomerHubPage>('dashboard')
  const [centralServicosPage, setCentralServicosPage] = useState<CentralServicosPage>('dashboard')
  const [ticketHubPage, setTicketHubPage] = useState<'todos' | 'abertos' | 'admin'>('todos')
  const [faturamentoPage, setFaturamentoPage] = useState<FaturamentoPage>('historico')
  const [faturamentoNavegacao, setFaturamentoNavegacao] = useState(0)
  const [faturamentoAberto, setFaturamentoAberto] = useState(false)
  const [openSidebarSubmenu, setOpenSidebarSubmenu] = useState<SidebarSubmenuSection | null>(null)
  const sourceMenuRef = useRef<HTMLDivElement | null>(null)

  const csvNames = useMemo(() => extractCsvNames(csvData), [csvData])

  useEffect(() => {
    if (!showSourceMenu) return

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null
      if (target && sourceMenuRef.current && !sourceMenuRef.current.contains(target)) {
        setShowSourceMenu(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
    }
  }, [showSourceMenu])

  const filteredMatches = useMemo(() => {
    let result = matches
    
    if (showOnlyNotFound) {
      result = result.filter((item) => !item.foundInCsv)
    }
    
    const term = filterText.trim().toLowerCase()
    if (!term) return result
    return result.filter((item) => item.path.toLowerCase().includes(term))
  }, [filterText, matches, showOnlyNotFound])

  const selectedXmlRoutine = useMemo(
    () => XML_EXCEL_ROUTINES.find((item) => item.id === xmlExcelRoutine) ?? XML_EXCEL_ROUTINES[0],
    [xmlExcelRoutine],
  )

  const toolFallback = (
    <section className="card">
      <p className="muted">Carregando ferramenta...</p>
    </section>
  )

  const currentUserName = useMemo(() => {
    if (!currentUser) return ''
    const displayName = currentUser.displayName.trim()
    return displayName || currentUser.username
  }, [currentUser])

  useEffect(() => {
    if (canAccessPage(currentPage, currentUser)) return
    setCurrentPage('home')
  }, [currentPage, currentUser])

  useEffect(() => {
    if (currentPage !== 'rubricas-validacao' || !currentUser) return
    if (canAccessPage(selectedRubricaCatalogKey, currentUser)) return

    const firstAllowedRoutine = RUBRICA_SUBMENU_KEYS.find((key) => canAccessPage(key, currentUser))
    if (firstAllowedRoutine) {
      setSelectedRubricaCatalogKey(firstAllowedRoutine)
      return
    }

    setCurrentPage('home')
  }, [currentPage, currentUser, selectedRubricaCatalogKey])

  useEffect(() => {
    if (!currentUser || currentPage !== 'customer-hub') return
    if (canAccessPage(getSubmenuPermission(CUSTOMER_HUB_PERMISSION_PREFIX, customerHubPage), currentUser)) return

    const firstAllowedPage = CUSTOMER_HUB_PAGES.find((page) => canAccessPage(getSubmenuPermission(CUSTOMER_HUB_PERMISSION_PREFIX, page.id), currentUser))
    if (firstAllowedPage) {
      setCustomerHubPage(firstAllowedPage.id)
      return
    }

    setCurrentPage('home')
  }, [currentPage, currentUser, customerHubPage])

  useEffect(() => {
    if (!currentUser || currentPage !== 'central-servicos') return
    if (canAccessPage(getSubmenuPermission(CENTRAL_SERVICOS_PERMISSION_PREFIX, centralServicosPage), currentUser)) return

    const firstAllowedPage = CENTRAL_SERVICOS_PAGES.find((page) => canAccessPage(getSubmenuPermission(CENTRAL_SERVICOS_PERMISSION_PREFIX, page.id), currentUser))
    if (firstAllowedPage) {
      setCentralServicosPage(firstAllowedPage.id)
      return
    }

    setCurrentPage('home')
  }, [centralServicosPage, currentPage, currentUser])

  useEffect(() => {
    if (!currentUser) return

    const refresh = async () => {
      try {
        const response = await fetch(apiUrl('/api/auth/me'), {
          headers: { 'x-user': currentUser.username },
        })
        if (!response.ok) return
        const data = await response.json() as { allowedMenus?: unknown[]; centralServicosResourceScope?: unknown }
        const freshMenus = getUserAllowedMenus(currentUser.username, data.allowedMenus)
        const freshCentralServicosResourceScope = data.centralServicosResourceScope === 'self' ? 'self' : 'all'
        setCurrentUser((prev) => {
          if (!prev) return prev
          const same =
            prev.allowedMenus.length === freshMenus.length &&
            freshMenus.every((m) => prev.allowedMenus.includes(m))
          if (same && prev.centralServicosResourceScope === freshCentralServicosResourceScope) return prev
          const updated: UserSession = { ...prev, allowedMenus: freshMenus, centralServicosResourceScope: freshCentralServicosResourceScope }
          localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(updated))
          return updated
        })
      } catch {
        // silently ignore: keep existing session
      }
    }

    void refresh()
  }, [currentUser?.username])

  const handleExportReport = () => {
    const reportMatches = matches.filter((item) => item.ext === '.prw' || item.ext === '.tlpp')
    if (!reportMatches.length) return
    const total = reportMatches.length
    const found = reportMatches.filter((item) => item.foundInCsv).length
    const notFound = total - found
    const foundPct = total ? ((found / total) * 100).toFixed(2).replace('.', ',') : '0,00'
    const notFoundPct = total ? ((notFound / total) * 100).toFixed(2).replace('.', ',') : '0,00'

    const summaryHeaders = ['Metrica', 'Valor']
    const summaryRows = [
      ['Total de arquivos na pasta/zip', String(total)],
      ['Encontrados no CSV', String(found)],
      ['Nao encontrados no CSV', String(notFound)],
      ['Percentual encontrados', `${foundPct}%`],
      ['Percentual nao encontrados', `${notFoundPct}%`],
    ]

    const detailHeaders = ['Status', 'Extensao', 'Nome', 'Caminho']
    const detailRows = reportMatches.map((item) => [
      item.foundInCsv ? 'Encontrado' : 'Nao encontrado',
      item.ext,
      item.name,
      item.path,
    ])

    const separator = ';'
    const summaryCsv = toCsv(summaryRows, summaryHeaders, separator)
    const detailCsv = toCsv(detailRows, detailHeaders, separator)
    const csv = `${summaryCsv}\n${detailCsv}`
    const fileName = `relatorio-comparacao-${new Date().toISOString().slice(0, 10)}.csv`
    downloadCsv(fileName, csv)
  }

  const handleCsvChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    setCsvError(null)
    setCsvFileName(file.name)

    try {
      const text = await file.text()
      const parsed = parseCsv(text)
      setCsvData(parsed)
    } catch (error) {
      setCsvError('Não foi possível ler o arquivo CSV.')
      setCsvData(null)
    }
  }

  const handlePickDirectory = async () => {
    setScanError(null)
    setMatches([])
    if (!window.showDirectoryPicker) {
      setScanError('Seu navegador não suporta seleção de pasta.')
      return
    }

    try {
      setIsScanning(true)
      const handle = await window.showDirectoryPicker()
      setDirectoryName(handle.name)
      const results: MatchItem[] = []
      await scanDirectory(handle, includeSubfolders, '', results)
      results.forEach((item) => {
        const nameWithoutExt = item.name.replace(/\.(prw|tlpp)$/i, '').toLowerCase()
        item.foundInCsv = csvNames.has(nameWithoutExt)
      })
      const filtered = results.filter((item) => !isExcludedFile(item))
      filtered.sort((a, b) => a.path.localeCompare(b.path))
      setMatches(filtered)
    } catch (error) {
      if ((error as DOMException).name !== 'AbortError') {
        setScanError('Não foi possível acessar a pasta selecionada.')
      }
    } finally {
      setIsScanning(false)
    }
  }

  const handleCompressedFilesChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files
    if (!files || files.length === 0) return
    
    setScanError(null)
    setMatches([])
    setDirectoryName(null)
    
    try {
      setIsScanning(true)
      const results: MatchItem[] = []
      await scanCompressedFiles(files, results)
      results.forEach((item) => {
        const nameWithoutExt = item.name.replace(/\.(prw|tlpp)$/i, '').toLowerCase()
        item.foundInCsv = csvNames.has(nameWithoutExt)
      })
      const filtered = results.filter((item) => !isExcludedFile(item))
      filtered.sort((a, b) => a.path.localeCompare(b.path))
      setMatches(filtered)
    } catch (error) {
      setScanError('Erro ao processar arquivos compactados.')
    } finally {
      setIsScanning(false)
    }
  }

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    try {
      setLoginError(null)
      const response = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: loginUser.trim(),
          password: loginPassword,
        }),
      })

      if (!response.ok) {
        if (response.status === 405) {
          throw new Error('Login indisponivel no host atual (HTTP 405). O frontend publicado precisa de VITE_API_BASE_URL apontando para a API Node.')
        }
        let detail = 'Usuario ou senha invalidos.'
        try {
          const err = await response.json()
          detail = (err as { error?: string })?.error ?? detail
        } catch {
          detail = response.statusText || detail
        }
        throw new Error(detail)
      }

      const data = await response.json() as { user?: Partial<UserSession>; token?: string }
      const user = data.user
      const username = String(user?.username ?? '').trim().toLowerCase()
      if (!username) {
        throw new Error('Resposta de autenticacao invalida.')
      }
      if (!data.token) {
        throw new Error('A API publicada ainda nao tem o login com token. Atualize a API e tente de novo.')
      }

      const allowedMenus = getUserAllowedMenus(username, user?.allowedMenus)

      const session: UserSession = {
        username,
        displayName: String(user?.displayName ?? ''),
        allowedMenus,
        centralServicosResourceScope: user?.centralServicosResourceScope === 'self' ? 'self' : 'all',
      }

      setAuthToken(data.token)
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session))
      setCurrentUser(session)
      setIsAuthenticated(true)
      setLoginError(null)
      setLoginPassword('')
      setCurrentPage('home')
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Falha ao autenticar.'
      setLoginError(detail)
    }
  }

  const encerrarSessao = () => {
    setAuthToken('')
    localStorage.removeItem(AUTH_STORAGE_KEY)
    setCurrentUser(null)
    setIsAuthenticated(false)
    setLoginUser('')
    setLoginPassword('')
    setLoginError(null)
    setCurrentPage('home')
    setFaturamentoAberto(false)
    setFaturamentoPage('historico')
  }

  const handleLogout = () => encerrarSessao()

  useEffect(() => {
    const aoExpirar = () => {
      encerrarSessao()
      setLoginError('Sua sessão terminou. Entre novamente para continuar.')
    }
    // outra aba saiu ou entrou com outro usuário: esta não pode seguir com a identidade antiga
    const aoMudarOutraAba = (event: StorageEvent) => {
      if (event.key !== AUTH_STORAGE_KEY && event.key !== null) return
      const outro = parseStoredSession(localStorage.getItem(AUTH_STORAGE_KEY))
      if (outro?.username !== currentUser?.username) window.location.reload()
    }
    window.addEventListener(SESSAO_EXPIRADA, aoExpirar)
    window.addEventListener('storage', aoMudarOutraAba)
    return () => {
      window.removeEventListener(SESSAO_EXPIRADA, aoExpirar)
      window.removeEventListener('storage', aoMudarOutraAba)
    }
  }, [currentUser?.username])

  const abrirFaturamento = (page?: FaturamentoPage) => {
    setFaturamentoAberto(true)
    if (page) {
      setFaturamentoPage(page)
      setFaturamentoNavegacao((value) => value + 1)
    }
    setCurrentPage('faturamento-visitor')
    setShowSourceMenu(false)
  }

  // Telas do módulo aberto: aparecem na barra do topo.
  const moduleTabs: Array<{ id: string; label: string; active: boolean; open: () => void }> =
    currentPage === 'customer-hub'
      ? CUSTOMER_HUB_PAGES
          .filter((page) => canAccessPage(getSubmenuPermission(CUSTOMER_HUB_PERMISSION_PREFIX, page.id), currentUser))
          .map((page) => ({ ...page, active: page.id === customerHubPage, open: () => setCustomerHubPage(page.id) }))
      : currentPage === 'central-servicos'
        ? CENTRAL_SERVICOS_PAGES
            .filter((page) => canAccessPage(getSubmenuPermission(CENTRAL_SERVICOS_PERMISSION_PREFIX, page.id), currentUser))
            .map((page) => ({ ...page, active: page.id === centralServicosPage, open: () => setCentralServicosPage(page.id) }))
        : currentPage === 'ticket-hub'
          ? TICKET_HUB_PAGES
              .filter((page) => page.id !== 'admin' || currentUser?.username === 'visitor')
              .map((page) => ({ ...page, active: page.id === ticketHubPage, open: () => setTicketHubPage(page.id) }))
          : currentPage === 'faturamento-visitor'
            ? FATURAMENTO_PAGES.map((page) => ({ ...page, active: page.id === faturamentoPage, open: () => abrirFaturamento(page.id) }))
            : []

  if (!isAuthenticated) {
    return (
      <main className="login-screen">
        <section className="login-card" aria-label="Tela de login">
          <img src={visitorLogo} alt="Visitor Tools" className="login-card__logo" />
          <h1>Acesso ao Visitor Tools</h1>
          <p className="muted">
            Faça login para acessar a aplicação.
          </p>

          <form onSubmit={handleLogin} className="login-form">
            <label>
              Usuário
              <input
                type="text"
                value={loginUser}
                onChange={(event) => setLoginUser(event.target.value)}
                placeholder="Digite seu usuário"
                autoComplete="username"
                required
              />
            </label>
            <label>
              Senha
              <input
                type="password"
                value={loginPassword}
                onChange={(event) => setLoginPassword(event.target.value)}
                placeholder="Digite sua senha"
                autoComplete="current-password"
                required
              />
            </label>

            {loginError && <p className="error">{loginError}</p>}

            <button type="submit" className="button-primary">
              Entrar
            </button>
          </form>
        </section>
      </main>
    )
  }

  return (
    <div className={`layout${moduleTabs.length ? ' layout--tabs' : ''}`}>
      <header className="topbar">
        <div className="topbar__row">
          <button type="button" className="topbar__brand" onClick={() => setCurrentPage('home')} aria-label="Visitor Tools, início">
            <img src={topbarLogo} alt="Visitor Consultoria" />
            <span>Visitor Tools</span>
          </button>
          <div className="topbar__user">
            <span className="topbar__hello">Olá, {currentUserName}</span>
            <button type="button" className="topbar__logout" onClick={handleLogout}>Sair</button>
          </div>
        </div>
        {moduleTabs.length > 0 && (
          <nav className="topbar__tabs" aria-label="Telas do módulo">
            {moduleTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className="topbar__tab"
                aria-current={tab.active ? 'page' : undefined}
                onClick={tab.open}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        )}
      </header>
      <aside className="sidebar">
        <nav className="sidebar__nav" aria-label="Módulos">
          <button
            type="button"
            className={`sidebar__link ${currentPage === 'home' ? 'sidebar__link--active' : ''}`}
            onClick={() => {
              setCurrentPage('home')
              setShowSourceMenu(false)
            }}
            aria-current={currentPage === 'home' ? 'page' : undefined}
          >
            <span className="sidebar__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <SidebarIcon name="home" />
              </svg>
            </span>
            <span>Visitor Tools</span>
          </button>
          {canAccessPage('process', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'process' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                setCurrentPage('process')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'process' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="process" />
                </svg>
              </span>
              <span>Comparar Projeto</span>
            </button>
          )}
          {canAccessPage('data-compare', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'data-compare' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                setCurrentPage('data-compare')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'data-compare' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="data-compare" />
                </svg>
              </span>
              <span>Comparar Arquivos</span>
            </button>
          )}
          {canAccessPage('xml-excel', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'xml-excel' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                const isSamePage = currentPage === 'xml-excel'
                const shouldCollapse = isSamePage && openSidebarSubmenu === 'xml-excel'
                setCurrentPage('xml-excel')
                if (!isSamePage) {
                  setXmlExcelRoutine('s-5002')
                }
                setOpenSidebarSubmenu(shouldCollapse ? null : 'xml-excel')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'xml-excel' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="xml-excel" />
                </svg>
              </span>
              <span>XML para Excel</span>
            </button>
          )}
          {canAccessPage('xml-excel', currentUser) && currentPage === 'xml-excel' && openSidebarSubmenu === 'xml-excel' && (
            <div className="sidebar__subnav" aria-label="Rotinas XML para Excel">
              {XML_EXCEL_ROUTINES.map((routine) => (
                <button
                  key={routine.id}
                  type="button"
                  className={`sidebar__sublink ${xmlExcelRoutine === routine.id ? 'sidebar__sublink--active' : ''}`}
                  onClick={() => {
                    setCurrentPage('xml-excel')
                    setXmlExcelRoutine(routine.id)
                    setOpenSidebarSubmenu('xml-excel')
                    setShowSourceMenu(false)
                  }}
                  aria-current={xmlExcelRoutine === routine.id ? 'page' : undefined}
                >
                  {routine.label}
                  {!routine.available ? ' (em breve)' : ''}
                </button>
              ))}
            </div>
          )}
          {canAccessPage('excel-csv-sqlite', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'excel-csv-sqlite' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                setCurrentPage('excel-csv-sqlite')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'excel-csv-sqlite' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="excel-csv-sqlite" />
                </svg>
              </span>
              <span>Excel/CSV para SQL</span>
            </button>
          )}
          {canAccessPage('resume-ranking', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'resume-ranking' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                setCurrentPage('resume-ranking')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'resume-ranking' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="resume-ranking" />
                </svg>
              </span>
              <span>Ranking de Currículos</span>
            </button>
          )}
          {canAccessPage('estimativas', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'estimativas' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                setCurrentPage('estimativas')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'estimativas' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="estimativas" />
                </svg>
              </span>
              <span>Estimativas</span>
            </button>
          )}
          {canAccessPage('projeto-dev', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'projeto-dev' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                setCurrentPage('projeto-dev')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'projeto-dev' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="projeto-dev" />
                </svg>
              </span>
              <span>Projeto Dev</span>
            </button>
          )}
          {canAccessPage('daily-activities', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'daily-activities' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                setCurrentPage('daily-activities')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'daily-activities' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="daily-activities" />
                </svg>
              </span>
              <span>Apontamentos</span>
            </button>
          )}
          {canAccessPage('digte-demands', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'digte-demands' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                setCurrentPage('digte-demands')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'digte-demands' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="digte-demands" />
                </svg>
              </span>
              <span>Demandas DIGTE</span>
            </button>
          )}
          {canAccessPage('customer-hub', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'customer-hub' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                if (currentPage !== 'customer-hub') {
                  const firstAllowedPage = CUSTOMER_HUB_PAGES.find((page) => canAccessPage(getSubmenuPermission(CUSTOMER_HUB_PERMISSION_PREFIX, page.id), currentUser))
                  if (firstAllowedPage) setCustomerHubPage(firstAllowedPage.id)
                }
                setCurrentPage('customer-hub')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'customer-hub' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="customer-hub" />
                </svg>
              </span>
              <span>Central de Clientes</span>
            </button>
          )}
          {canAccessPage('central-servicos', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'central-servicos' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                if (currentPage !== 'central-servicos') {
                  const firstAllowedPage = CENTRAL_SERVICOS_PAGES.find((page) => canAccessPage(getSubmenuPermission(CENTRAL_SERVICOS_PERMISSION_PREFIX, page.id), currentUser))
                  if (firstAllowedPage) setCentralServicosPage(firstAllowedPage.id)
                }
                setCurrentPage('central-servicos')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'central-servicos' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="central-servicos" />
                </svg>
              </span>
              <span>Central de Serviços</span>
            </button>
          )}
          {canAccessPage('faturamento-visitor', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'faturamento-visitor' ? 'sidebar__link--active' : ''}`}
              onClick={() => abrirFaturamento()}
              aria-current={currentPage === 'faturamento-visitor' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="faturamento-visitor" />
                </svg>
              </span>
              <span>Faturamento Visitor</span>
            </button>
          )}
          {canAccessPage('ticket-hub', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'ticket-hub' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                if (currentPage !== 'ticket-hub') setTicketHubPage('todos')
                setCurrentPage('ticket-hub')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'ticket-hub' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="ticket-hub" />
                </svg>
              </span>
              <span>Central de Chamados</span>
            </button>
          )}
          {canAccessPage('propostas', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'propostas' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                setCurrentPage('propostas')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'propostas' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="propostas" />
                </svg>
              </span>
              <span>Propostas Comerciais</span>
            </button>
          )}
          {canAccessPage('rubricas-validacao', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'rubricas-validacao' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                const isRubricasSubmenuOpen = openSidebarSubmenu === 'rubricas-validacao' || openSidebarSubmenu === 'rubricas-cadastros'
                const shouldCollapse = currentPage === 'rubricas-validacao' && isRubricasSubmenuOpen
                setCurrentPage('rubricas-validacao')
                setOpenSidebarSubmenu(shouldCollapse ? null : 'rubricas-validacao')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'rubricas-validacao' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="rubricas-validacao" />
                </svg>
              </span>
              <span>Validação de Rubricas</span>
            </button>
          )}
          {canAccessPage('rubricas-validacao', currentUser) && currentPage === 'rubricas-validacao' && (openSidebarSubmenu === 'rubricas-validacao' || openSidebarSubmenu === 'rubricas-cadastros') && (
            <div className="sidebar__subnav" aria-label="Validação de Rubricas">
              <button
                type="button"
                className={`sidebar__sublink ${openSidebarSubmenu === 'rubricas-cadastros' ? 'sidebar__sublink--active' : ''}`}
                onClick={() => {
                  setOpenSidebarSubmenu(openSidebarSubmenu === 'rubricas-cadastros' ? 'rubricas-validacao' : 'rubricas-cadastros')
                  setShowSourceMenu(false)
                }}
                aria-expanded={openSidebarSubmenu === 'rubricas-cadastros'}
              >
                Cadastros
              </button>
              {openSidebarSubmenu === 'rubricas-cadastros' && (
                <div className="sidebar__subnav sidebar__subnav--nested" aria-label="Cadastros de Rubricas">
                  {canAccessPage('rubrica-natureza', currentUser) && <button
                    type="button"
                    className={`sidebar__sublink ${selectedRubricaCatalogKey === 'rubrica-natureza' ? 'sidebar__sublink--active' : ''}`}
                    onClick={() => {
                      setSelectedRubricaCatalogKey('rubrica-natureza')
                      setOpenSidebarSubmenu('rubricas-cadastros')
                      setShowSourceMenu(false)
                    }}
                    aria-current={selectedRubricaCatalogKey === 'rubrica-natureza' ? 'page' : undefined}
                  >
                    Natureza de Rubricas
                  </button>}
                  {canAccessPage('rubrica-inc-cp', currentUser) && <button type="button" className={`sidebar__sublink ${selectedRubricaCatalogKey === 'rubrica-inc-cp' ? 'sidebar__sublink--active' : ''}`} onClick={() => {
                    setSelectedRubricaCatalogKey('rubrica-inc-cp')
                    setOpenSidebarSubmenu('rubricas-cadastros')
                    setShowSourceMenu(false)
                  }} aria-current={selectedRubricaCatalogKey === 'rubrica-inc-cp' ? 'page' : undefined}>Inc. CP</button>}
                  {canAccessPage('rubrica-inc-fgts', currentUser) && <button type="button" className={`sidebar__sublink ${selectedRubricaCatalogKey === 'rubrica-inc-fgts' ? 'sidebar__sublink--active' : ''}`} onClick={() => {
                    setSelectedRubricaCatalogKey('rubrica-inc-fgts')
                    setOpenSidebarSubmenu('rubricas-cadastros')
                    setShowSourceMenu(false)
                  }} aria-current={selectedRubricaCatalogKey === 'rubrica-inc-fgts' ? 'page' : undefined}>Inc. FGTS</button>}
                  {canAccessPage('rubrica-inc-pis', currentUser) && <button type="button" className={`sidebar__sublink ${selectedRubricaCatalogKey === 'rubrica-inc-pis' ? 'sidebar__sublink--active' : ''}`} onClick={() => {
                    setSelectedRubricaCatalogKey('rubrica-inc-pis')
                    setOpenSidebarSubmenu('rubricas-cadastros')
                    setShowSourceMenu(false)
                  }} aria-current={selectedRubricaCatalogKey === 'rubrica-inc-pis' ? 'page' : undefined}>Inc. PIS</button>}
                  {canAccessPage('rubrica-inc-rpps', currentUser) && <button type="button" className={`sidebar__sublink ${selectedRubricaCatalogKey === 'rubrica-inc-rpps' ? 'sidebar__sublink--active' : ''}`} onClick={() => {
                    setSelectedRubricaCatalogKey('rubrica-inc-rpps')
                    setOpenSidebarSubmenu('rubricas-cadastros')
                    setShowSourceMenu(false)
                  }} aria-current={selectedRubricaCatalogKey === 'rubrica-inc-rpps' ? 'page' : undefined}>Inc. RPPS</button>}
                  {canAccessPage('rubrica-inc-irrf', currentUser) && <button type="button" className={`sidebar__sublink ${selectedRubricaCatalogKey === 'rubrica-inc-irrf' ? 'sidebar__sublink--active' : ''}`} onClick={() => {
                    setSelectedRubricaCatalogKey('rubrica-inc-irrf')
                    setOpenSidebarSubmenu('rubricas-cadastros')
                    setShowSourceMenu(false)
                  }} aria-current={selectedRubricaCatalogKey === 'rubrica-inc-irrf' ? 'page' : undefined}>Inc. IRRF</button>}
                  {canAccessPage('rubrica-dirf', currentUser) && <button type="button" className={`sidebar__sublink ${selectedRubricaCatalogKey === 'rubrica-dirf' ? 'sidebar__sublink--active' : ''}`} onClick={() => {
                    setSelectedRubricaCatalogKey('rubrica-dirf')
                    setOpenSidebarSubmenu('rubricas-cadastros')
                    setShowSourceMenu(false)
                  }} aria-current={selectedRubricaCatalogKey === 'rubrica-dirf' ? 'page' : undefined}>DIRF - Protheus</button>}
                  {canAccessPage('rubrica-id-calculo', currentUser) && <button type="button" className={`sidebar__sublink ${selectedRubricaCatalogKey === 'rubrica-id-calculo' ? 'sidebar__sublink--active' : ''}`} onClick={() => {
                    setSelectedRubricaCatalogKey('rubrica-id-calculo')
                    setOpenSidebarSubmenu('rubricas-cadastros')
                    setShowSourceMenu(false)
                  }} aria-current={selectedRubricaCatalogKey === 'rubrica-id-calculo' ? 'page' : undefined}>ID CÁLCULO - Protheus</button>}
                  {canAccessPage('rubrica-regra', currentUser) && <button type="button" className={`sidebar__sublink ${selectedRubricaCatalogKey === 'rubrica-regra' ? 'sidebar__sublink--active' : ''}`} onClick={() => {
                    setSelectedRubricaCatalogKey('rubrica-regra')
                    setOpenSidebarSubmenu('rubricas-cadastros')
                    setShowSourceMenu(false)
                  }} aria-current={selectedRubricaCatalogKey === 'rubrica-regra' ? 'page' : undefined}>Tabela de Regra</button>}
                </div>
              )}
              {canAccessPage('rubrica-regra-comparacao', currentUser) && <button
                type="button"
                className={`sidebar__sublink ${selectedRubricaCatalogKey === 'rubrica-regra-comparacao' ? 'sidebar__sublink--active' : ''}`}
                onClick={() => {
                  setSelectedRubricaCatalogKey('rubrica-regra-comparacao')
                  setOpenSidebarSubmenu('rubricas-validacao')
                  setShowSourceMenu(false)
                }}
                aria-current={selectedRubricaCatalogKey === 'rubrica-regra-comparacao' ? 'page' : undefined}
              >
                Comparação Tabela de Regra
              </button>}
            </div>
          )}
          {canAccessPage('user-admin', currentUser) && (
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'user-admin' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                setCurrentPage('user-admin')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'user-admin' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="user-admin" />
                </svg>
              </span>
              <span>Usuarios e Acessos</span>
            </button>
          )}
        </nav>
        <div className="sidebar__spacer" />
        {currentUser && (
          <div className="sidebar__footer">
            <button
              type="button"
              className={`sidebar__link ${currentPage === 'change-password' ? 'sidebar__link--active' : ''}`}
              onClick={() => {
                setCurrentPage('change-password')
                setShowSourceMenu(false)
              }}
              aria-current={currentPage === 'change-password' ? 'page' : undefined}
            >
              <span className="sidebar__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <SidebarIcon name="change-password" />
                </svg>
              </span>
              <span>Alterar Senha</span>
            </button>
          </div>
        )}
      </aside>
      <div className={`app app--${currentPage}`}>
        {/* A rotina Faturamento Visitor tem títulos próprios e continua montada ao trocar de módulo, para não perder o que está sendo digitado. */}
        {faturamentoAberto && currentUser && canAccessPage('faturamento-visitor', currentUser) && (
          <div hidden={currentPage !== 'faturamento-visitor'}>
            <Suspense fallback={toolFallback}>
              <FaturamentoVisitorTool
                page={faturamentoPage}
                navegacao={faturamentoNavegacao}
                onPageChange={setFaturamentoPage}
                currentUsername={currentUser.username}
              />
            </Suspense>
          </div>
        )}
        {currentPage !== 'faturamento-visitor' && (
        <>
        <header className="app__header">
          <div>
            <h1>
              {currentPage === 'home'
                ? 'Visitor Tools'
                : currentPage === 'process'
                  ? 'Compara Projeto'
                : currentPage === 'data-compare'
                  ? 'Comparar Arquivos'
                  : currentPage === 'excel-csv-sqlite'
                    ? 'Excel/CSV para SQL'
                  : currentPage === 'resume-ranking'
                    ? 'Ranking de Currículos'
                : currentPage === 'estimativas'
                  ? 'Controle de Estimativas'
                : currentPage === 'projeto-dev'
                  ? 'Projeto Dev'
                : currentPage === 'daily-activities'
                  ? 'Apontamentos'
                : currentPage === 'digte-demands'
                  ? 'Demandas DIGTE'
                : currentPage === 'user-admin'
                  ? 'Usuarios e Acessos'
                : currentPage === 'change-password'
                  ? 'Alterar Senha'
                : currentPage === 'customer-hub'
                  ? 'Central de Clientes'
                : currentPage === 'central-servicos'
                  ? 'Central de Serviços'
                : currentPage === 'ticket-hub'
                  ? 'Central de Chamados'
                : currentPage === 'propostas'
                  ? 'Propostas Comerciais'
                : currentPage === 'rubricas-validacao'
                  ? `Validação de Rubricas • ${
                      selectedRubricaCatalogKey === 'rubrica-natureza' ? 'Natureza de Rubricas'
                        : selectedRubricaCatalogKey === 'rubrica-inc-cp' ? 'Inc. CP'
                        : selectedRubricaCatalogKey === 'rubrica-inc-fgts' ? 'Inc. FGTS'
                        : selectedRubricaCatalogKey === 'rubrica-inc-pis' ? 'Inc. PIS'
                        : selectedRubricaCatalogKey === 'rubrica-inc-rpps' ? 'Inc. RPPS'
                        : selectedRubricaCatalogKey === 'rubrica-inc-irrf' ? 'Inc. IRRF'
                        : selectedRubricaCatalogKey === 'rubrica-dirf' ? 'DIRF Protheus'
                        : selectedRubricaCatalogKey === 'rubrica-regra' ? 'Tabela de Regra'
                        : selectedRubricaCatalogKey === 'rubrica-regra-comparacao' ? 'Comparação Tabela de Regra'
                        : 'ID CÁLCULO Protheus'
                    }`
                    : `XML para Excel • ${selectedXmlRoutine.id.toUpperCase()}`}
            </h1>
            <p className="app__subtitle">
              {currentPage === 'home'
                ? 'Central de ferramentas da Visitor Consultoria.'
                : currentPage === 'process'
                  ? 'Comparar projeto com o inspetor de objetos'
                : currentPage === 'data-compare'
                  ? 'Compare dois arquivos por chave e exporte divergencias em Excel.'
                  : currentPage === 'excel-csv-sqlite'
                    ? 'Gere scripts SQL de insercao a partir de planilhas Excel e arquivos CSV.'
                  : currentPage === 'resume-ranking'
                    ? 'Avalie e ranqueie currículos com base na descrição da vaga'
                : currentPage === 'estimativas'
                  ? 'Controle e acompanhamento de envio de estimativas de demandas'
                : currentPage === 'projeto-dev'
                  ? 'Cadastro de projetos de desenvolvimento e detalhamento de itens por modulo.'
                : currentPage === 'daily-activities'
                  ? 'Registro diario das atividades executadas por recurso.'
                : currentPage === 'digte-demands'
                  ? 'Registro e acompanhamento das demandas atendidas para a DIGTE.'
                : currentPage === 'user-admin'
                  ? 'Cadastro de usuarios e definicao de acesso aos itens de menu.'
                : currentPage === 'change-password'
                  ? 'Altere sua senha de acesso ao sistema.'
                : currentPage === 'customer-hub'
                  ? 'Gestão de clientes, contatos, sistemas e atividades.'
                : currentPage === 'central-servicos'
                  ? 'Gestão de recursos, contratos, despesas, faturamentos e pagamentos.'
                : currentPage === 'ticket-hub'
                  ? 'Gestão de chamados e tickets através do TomTicket.'
                : currentPage === 'propostas'
                  ? 'Criação e gestão de propostas comerciais da Visitor Consultoria.'
                : currentPage === 'rubricas-validacao'
                  ? selectedRubricaCatalogKey === 'rubrica-regra'
                    ? 'Importe planilhas modelo, mantenha diversos cadastros de regra e replique estruturas com CRUD completo.'
                    : selectedRubricaCatalogKey === 'rubrica-regra-comparacao'
                      ? 'Selecione um cadastro de Tabela de Regra e compare com uma planilha importada.'
                    : 'Cadastros básicos para validação das rubricas.'
                    : 'Consolidação de múltiplos XMLs do eSocial em uma única planilha Excel'}
            </p>
          </div>
        </header>

        <div key={currentPage} className="page-transition">
        {currentPage === 'home' ? (
          <div className="home">
            <section className="card home-hero">
              <img src={mascoteInicio} alt="" className="home-hero__mascot" />
              <div>
              <h2>O que vamos fazer hoje?</h2>
              <p>
                Organize e execute tarefas de apoio para projetos da Visitor Consultoria em um
                único lugar.
              </p>
              <div className="home-actions">
                {canAccessPage('process', currentUser) && (
                  <button
                    type="button"
                    className="button-primary"
                    onClick={() => setCurrentPage('process')}
                  >
                    Abrir Comparar Projeto
                  </button>
                )}
                {canAccessPage('data-compare', currentUser) && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('data-compare')}
                  >
                    Abrir Comparar Arquivos
                  </button>
                )}
                {canAccessPage('xml-excel', currentUser) && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('xml-excel')}
                  >
                    Abrir XML para Excel
                  </button>
                )}
                {canAccessPage('excel-csv-sqlite', currentUser) && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('excel-csv-sqlite')}
                  >
                    Abrir Excel/CSV para SQL
                  </button>
                )}
                {canAccessPage('estimativas', currentUser) && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('estimativas')}
                  >
                    Abrir Estimativas
                  </button>
                )}
                {canAccessPage('projeto-dev', currentUser) && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('projeto-dev')}
                  >
                    Abrir Projeto Dev
                  </button>
                )}
                {canAccessPage('daily-activities', currentUser) && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('daily-activities')}
                  >
                    Abrir Apontamentos
                  </button>
                )}
                {canAccessPage('digte-demands', currentUser) && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('digte-demands')}
                  >
                    Abrir Demandas DIGTE
                  </button>
                )}
                {canAccessPage('user-admin', currentUser) && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('user-admin')}
                  >
                    Abrir Usuarios e Acessos
                  </button>
                )}
                {canAccessPage('customer-hub', currentUser) && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => { setCurrentPage('customer-hub'); setCustomerHubPage('dashboard') }}
                  >
                    Abrir Central de Clientes
                  </button>
                )}
                {canAccessPage('central-servicos', currentUser) && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => { setCurrentPage('central-servicos'); setCentralServicosPage('dashboard') }}
                  >
                    Abrir Central de Serviços
                  </button>
                )}
                {canAccessPage('ticket-hub', currentUser) && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => {
                      setCurrentPage('ticket-hub')
                      setTicketHubPage('todos')
                    }}
                  >
                    Abrir Central de Chamados
                  </button>
                )}
                {canAccessPage('rubricas-validacao', currentUser) && (
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => {
                      setCurrentPage('rubricas-validacao')
                      setSelectedRubricaCatalogKey('rubrica-natureza')
                      setOpenSidebarSubmenu('rubricas-cadastros')
                    }}
                  >
                    Abrir Validação de Rubricas
                  </button>
                )}
                {canAccessPage('faturamento-visitor', currentUser) && (
                  <button type="button" className="button-secondary" onClick={() => abrirFaturamento()}>
                    Abrir Faturamento Visitor
                  </button>
                )}
              </div>
              </div>
            </section>
            <div className="grid">
              {canAccessPage('faturamento-visitor', currentUser) && (
                <section className="card home-tool">
                  <h3>Faturamento Visitor</h3>
                  <p>Monte o relatório do mês, prepare a nota e o e-mail, controle repasses e feche a margem dos sócios.</p>
                  <button type="button" className="button-secondary" onClick={() => abrirFaturamento()}>
                    Acessar
                  </button>
                </section>
              )}
              {canAccessPage('process', currentUser) && (
                <section className="card home-tool">
                  <h3>Comparar Projeto</h3>
                  <p>Importe o CSV do inspetor e compare com arquivos da pasta ou zip.</p>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('process')}
                  >
                    Acessar
                  </button>
                </section>
              )}
              {canAccessPage('data-compare', currentUser) && (
                <section className="card home-tool">
                  <h3>Comparar Arquivos</h3>
                  <p>Compare arquivos CSV, Excel, TXT ou PDF por chaves e gere planilha com divergencias.</p>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('data-compare')}
                  >
                    Acessar
                  </button>
                </section>
              )}
              {canAccessPage('xml-excel', currentUser) && (
                <section className="card home-tool">
                  <h3>XML para Excel</h3>
                  <p>Leia múltiplos XMLs e consolide tudo em uma única planilha .xlsx.</p>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('xml-excel')}
                  >
                    Acessar
                  </button>
                </section>
              )}
              {canAccessPage('excel-csv-sqlite', currentUser) && (
                <section className="card home-tool">
                  <h3>Excel/CSV para SQL</h3>
                  <p>Converta arquivos .xlsx, .xls e .csv em script SQL com INSERT para tabela destino.</p>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('excel-csv-sqlite')}
                  >
                    Acessar
                  </button>
                </section>
              )}
              {canAccessPage('resume-ranking', currentUser) && (
                <section className="card home-tool">
                  <h3>Ranking de Currículos</h3>
                  <p>Avalie múltiplos currículos (PDF/DOC) e gere um ranking por aderência à vaga.</p>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('resume-ranking')}
                  >
                    Acessar
                  </button>
                </section>
              )}
              {canAccessPage('estimativas', currentUser) && (
                <section className="card home-tool">
                  <h3>Estimativas</h3>
                  <p>Controle envios de estimativas de demandas com base na planilha do Google Docs.</p>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('estimativas')}
                  >
                    Acessar
                  </button>
                </section>
              )}
              {canAccessPage('projeto-dev', currentUser) && (
                <section className="card home-tool">
                  <h3>Projeto Dev</h3>
                  <p>Cadastre projetos com cliente, data e descricao e detalhe os itens tecnicos em grade.</p>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('projeto-dev')}
                  >
                    Acessar
                  </button>
                </section>
              )}
              {canAccessPage('daily-activities', currentUser) && (
                <section className="card home-tool">
                  <h3>Apontamentos</h3>
                  <p>Registre atividades, horas e observações executadas por recurso em cada dia.</p>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('daily-activities')}
                  >
                    Acessar
                  </button>
                </section>
              )}
              {canAccessPage('digte-demands', currentUser) && (
                <section className="card home-tool">
                  <h3>Demandas DIGTE</h3>
                  <p>Registre e acompanhe as demandas atendidas para a DIGTE por status e responsável.</p>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('digte-demands')}
                  >
                    Acessar
                  </button>
                </section>
              )}
              {canAccessPage('user-admin', currentUser) && (
                <section className="card home-tool">
                  <h3>Usuarios e Acessos</h3>
                  <p>Cadastre usuarios e defina quais itens do menu cada um pode acessar.</p>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setCurrentPage('user-admin')}
                  >
                    Acessar
                  </button>
                </section>
              )}
              {canAccessPage('customer-hub', currentUser) && (
                <section className="card home-tool">
                  <h3>Central de Clientes</h3>
                  <p>Gerencie clientes, contatos, sistemas implementados, processos e histórico de atividades.</p>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => { setCurrentPage('customer-hub'); setCustomerHubPage('dashboard') }}
                  >
                    Acessar
                  </button>
                </section>
              )}
              {canAccessPage('central-servicos', currentUser) && (
                <section className="card home-tool">
                  <h3>Central de Serviços</h3>
                  <p>Controle recursos, contratos, despesas, faturamentos e pagamentos em um único lugar.</p>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => { setCurrentPage('central-servicos'); setCentralServicosPage('dashboard') }}
                  >
                    Acessar
                  </button>
                </section>
              )}
              {canAccessPage('ticket-hub', currentUser) && (
                <section className="card home-tool">
                  <h3>Central de Chamados</h3>
                  <p>Gerencie chamados e tickets integrados com a API do TomTicket.</p>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => {
                      setCurrentPage('ticket-hub')
                      setTicketHubPage('todos')
                    }}
                  >
                    Acessar
                  </button>
                </section>
              )}
              {canAccessPage('rubricas-validacao', currentUser) && (
                <section className="card home-tool">
                  <h3>Validação de Rubricas</h3>
                  <p>Gerencie 8 catálogos de rubricas com CRUD completo e vigência.</p>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => {
                      setCurrentPage('rubricas-validacao')
                      setSelectedRubricaCatalogKey('rubrica-natureza')
                      setOpenSidebarSubmenu('rubricas-cadastros')
                    }}
                  >
                    Acessar
                  </button>
                </section>
              )}
            </div>
          </div>
        ) : currentPage === 'process' ? (
        <div className="grid page-process">
        <section className="card">
          <h2>1) Importar arquivo CSV</h2>
          <label className="file-input">
            <input type="file" accept=".csv" onChange={handleCsvChange} />
            <span>Selecionar CSV</span>
          </label>
          {csvFileName && <p className="muted">Arquivo: {csvFileName}</p>}
          {csvError && <p className="error">{csvError}</p>}
          {csvData && (
            <div className="csv-preview">
              <div className="csv-summary">
                <span>Colunas: {csvData.headers.length}</span>
                <span>Linhas: {csvData.rows.length}</span>
              </div>
              <div className="csv-table">
                <table>
                  <thead>
                    <tr>
                      {csvData.headers.map((header, index) => (
                        <th key={`${header}-${index}`}>{header || `Coluna ${index + 1}`}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {csvData.rows.slice(0, MAX_PREVIEW_ROWS).map((row, rowIndex) => (
                      <tr key={`row-${rowIndex}`}>
                        {csvData.headers.map((_, colIndex) => (
                          <td key={`cell-${rowIndex}-${colIndex}`}>{row[colIndex] ?? ''}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {csvData.rows.length > MAX_PREVIEW_ROWS && (
                <p className="muted">Pré-visualização limitada a {MAX_PREVIEW_ROWS} linhas.</p>
              )}
            </div>
          )}
        </section>

        <section className="card">
          <h2>2) Selecionar pasta ou arquivos compactados</h2>
          <div className="controls" style={{ position: 'relative' }}>
            <div ref={sourceMenuRef} style={{ position: 'relative', display: 'inline-block' }}>
              <button
                type="button"
                className="button-primary"
                onClick={() => setShowSourceMenu(!showSourceMenu)}
                disabled={isScanning}
                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
              >
                {isScanning ? 'Escaneando...' : 'Selecionar fonte'}
                <span style={{ fontSize: '0.75rem' }}>▼</span>
              </button>
              {showSourceMenu && (
                <div
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    background: '#fff',
                    border: '1px solid #d8e3df',
                    borderRadius: '10px',
                    minWidth: '200px',
                    marginTop: '0.5rem',
                    boxShadow: '0 4px 12px rgba(15, 61, 53, 0.12)',
                    zIndex: 10,
                  }}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault()
                      setShowSourceMenu(false)
                      handlePickDirectory()
                    }}
                    style={{
                      display: 'block',
                      width: '100%',
                      padding: '0.75rem 1rem',
                      background: 'transparent',
                      border: 'none',
                      textAlign: 'left',
                      cursor: 'pointer',
                      fontSize: '0.95rem',
                      color: '#203b35',
                      borderBottom: '1px solid #e4ebe8',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = '#f0f7f5'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent'
                    }}
                  >
                    📁 Pasta local
                  </button>
                  <label
                    style={{
                      display: 'block',
                      padding: '0.75rem 1rem',
                      cursor: 'pointer',
                      fontSize: '0.95rem',
                      color: '#203b35',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = '#f0f7f5'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent'
                    }}
                  >
                    <input
                      type="file"
                      accept=".zip,.rar,.7z"
                      onChange={(e) => {
                        handleCompressedFilesChange(e)
                        setShowSourceMenu(false)
                      }}
                      disabled={isScanning}
                      multiple
                      style={{ display: 'none' }}
                    />
                    📦 Arquivos compactados
                  </label>
                </div>
              )}
            </div>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={includeSubfolders}
                onChange={(event) => setIncludeSubfolders(event.target.checked)}
              />
              Incluir subpastas
            </label>
          </div>
          {directoryName && <p className="muted">Pasta: {directoryName}</p>}
          {scanError && <p className="error">{scanError}</p>}

          <div className="results">
            <div className="results__header">
              <div>
                <strong>{matches.length}</strong> arquivo(s) encontrado(s)
                {csvData && (
                  <>
                    <span> • </span>
                    <span style={{ color: '#2f8f74' }}>
                      <strong>{matches.filter((m) => m.foundInCsv).length}</strong> no CSV
                    </span>
                    <span> • </span>
                    <span style={{ color: '#d97706' }}>
                      <strong>{matches.filter((m) => !m.foundInCsv).length}</strong> não encontrado
                    </span>
                  </>
                )}
              </div>
              <div className="results__actions">
                <button
                  type="button"
                  className="button-secondary"
                  onClick={handleExportReport}
                  disabled={!matches.length}
                >
                  Gerar relatorio
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem', flexWrap: 'wrap' }}>
              {csvData && (
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={showOnlyNotFound}
                    onChange={(event) => setShowOnlyNotFound(event.target.checked)}
                  />
                  Mostrar apenas não encontrados
                </label>
              )}
              <input
                type="search"
                placeholder="Filtrar por caminho"
                value={filterText}
                onChange={(event) => setFilterText(event.target.value)}
                style={{ flex: 1, minWidth: '200px' }}
              />
            </div>
            <ul>
              {filteredMatches.map((item) => (
                <li
                  key={item.path}
                  style={{
                    opacity: csvData ? 1 : 0.7,
                    borderLeft: `4px solid ${item.foundInCsv ? '#2f8f74' : '#d97706'}`,
                    paddingLeft: '0.75rem',
                  }}
                >
                  <span className={`badge badge--${item.ext.replace('.', '')}`}>{item.ext}</span>
                  <span>{item.path}</span>
                  {csvData && (
                    <span
                      style={{
                        marginLeft: '0.5rem',
                        fontSize: '0.875rem',
                        color: item.foundInCsv ? '#2f8f74' : '#d97706',
                        fontWeight: 500,
                      }}
                    >
                      {item.foundInCsv ? '✓ No CSV' : '✗ Não encontrado'}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {!filteredMatches.length && <p className="muted">Nenhum arquivo listado.</p>}
          </div>
        </section>
        </div>
        ) : (
          <Suspense fallback={toolFallback}>
            {currentPage === 'data-compare' ? (
              <DataComparisonTool />
            ) : currentPage === 'excel-csv-sqlite' ? (
              <ExcelCsvToSqliteTool />
            ) : currentPage === 'resume-ranking' ? (
              <ResumeRankingTool />
            ) : currentPage === 'estimativas' ? (
              <EstimativasTool />
            ) : currentPage === 'projeto-dev' ? (
              <ProjetoDevTool />
            ) : currentPage === 'daily-activities' ? (
              <DailyActivityTool currentUsername={currentUser?.username || ''} currentDisplayName={currentUser?.displayName || ''} hasDigteDemandsAccess={currentUser?.allowedMenus.includes('digte-demands') ?? false} />
            ) : currentPage === 'digte-demands' ? (
              <DigteDemandsTool />
            ) : currentPage === 'customer-hub' ? (
              <CustomerHubTool
                subPage={customerHubPage}
                currentUsername={currentUser?.username || ''}
                currentDisplayName={currentUser?.displayName || ''}
                onOpenStatusReport={() => {
                  setCurrentPage('customer-hub')
                  setCustomerHubPage('status-report')
                }}
              />
            ) : currentPage === 'central-servicos' ? (
              <CentralServicosTool
                subPage={centralServicosPage}
                currentUsername={currentUser?.username || ''}
                currentDisplayName={currentUser?.displayName || ''}
                resourceScope={currentUser?.centralServicosResourceScope ?? 'all'}
              />
            ) : currentPage === 'ticket-hub' ? (
              <TicketHubTool currentUsername={currentUser?.username || ''} subPage={ticketHubPage} />
            ) : currentPage === 'propostas' ? (
              <PropostaComercialTool />
            ) : currentPage === 'rubricas-validacao' ? (
              selectedRubricaCatalogKey === 'rubrica-regra' ? (
                <RubricaRuleTool />
              ) : selectedRubricaCatalogKey === 'rubrica-regra-comparacao' ? (
                <RubricaRuleComparisonTool />
              ) : (
                <RubricasValidationTool catalogPageKey={selectedRubricaCatalogKey} />
              )
            ) : currentPage === 'user-admin' ? (
              <UserAccessTool currentUsername={currentUser?.username || ''} />
            ) : currentPage === 'change-password' ? (
              <ChangePasswordTool currentUsername={currentUser?.username || ''} />
            ) : xmlExcelRoutine === 's-5002' ? (
              <XmlToExcelTool />
            ) : (
              <section className="card">
                <h2>{selectedXmlRoutine.label}</h2>
                <p className="muted">Esta rotina estará disponível em breve.</p>
              </section>
            )}
          </Suspense>
        )}
        </div>
        </>
        )}
      </div>
    </div>
  )
}

export default App

