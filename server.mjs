import express from 'express'
import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readdir } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'
import XLSX from 'xlsx'
import { ASSIGNABLE_MENU_KEYS, getEffectiveMenus, isVisitorUsername, normalizeMenuPermissions } from './src/lib/menuConfig.mjs'
import { RUBRICA_RULE_FIELD_DEFINITIONS } from './src/lib/rubricaRuleConfig.mjs'
import { invoiceRepassesOperation } from './lib/faturamentoRepasses.mjs'
import { ErroFaturamento, registrarFaturamentoMensal } from './lib/faturamentoMensal.mjs'
import { criarAutenticacao, ErroLogin, segredoDoToken } from './lib/authToken.mjs'
import { conferirSenha, protegerSenha, protegerSenhasEmTexto } from './lib/senhas.mjs'
import { carteiraPara, exigirMenu, menusDoUsuario, recursosPara } from './lib/permissoesRotas.mjs'

dotenv.config()

const app = express()
const port = Number(process.env.API_PORT || 8787)
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

function normalizeOriginValue(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''

  try {
    return new URL(raw).origin
  } catch {
    return raw.replace(/\/$/, '')
  }
}

const DEFAULT_CORS_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://visitorconsultoria.github.io',
  'https://tools.visitorconsultoria.com',
]

const configuredCorsOrigins = Array.from(new Set([
  ...DEFAULT_CORS_ORIGINS,
  ...String(process.env.CORS_ALLOWED_ORIGINS || '').split(','),
]))
  .map((item) => normalizeOriginValue(item))
  .filter(Boolean)

function getCorsOrigin(originHeader) {
  const requestOrigin = normalizeOriginValue(originHeader)
  if (!requestOrigin) return '*'
  if (!configuredCorsOrigins.length) return '*'
  return configuredCorsOrigins.includes(requestOrigin) ? requestOrigin : ''
}

function setNoCacheHeaders(res) {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
  res.set('Pragma', 'no-cache')
  res.set('Expires', '0')
}

function getSupabaseConfig() {
  return {
    url: process.env.SUPABASE_URL || '',
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    estimativasTable: process.env.SUPABASE_ESTIMATIVAS_TABLE || 'estimativas',
    estimativaItemsTable: process.env.SUPABASE_ESTIMATIVA_ITEMS_TABLE || 'estimativa_items',
    dailyActivitiesTable: process.env.SUPABASE_DAILY_ACTIVITIES_TABLE || 'daily_activities',
    usersTable: process.env.SUPABASE_USERS_TABLE || 'app_users',
    dataDictionaryTable: process.env.SUPABASE_DATA_DICTIONARY_TABLE || 'data_dictionary',
    digtDemandsTable: process.env.SUPABASE_DIGTE_DEMANDS_TABLE || 'digte_demands',
    customerClientsTable: process.env.SUPABASE_CUSTOMER_CLIENTS_TABLE || 'customer_hub_clients',
    customerContactsTable: process.env.SUPABASE_CUSTOMER_CONTACTS_TABLE || 'customer_hub_contacts',
    customerAccessesTable: process.env.SUPABASE_CUSTOMER_ACCESSES_TABLE || 'customer_hub_accesses',
    customerSystemsTable: process.env.SUPABASE_CUSTOMER_SYSTEMS_TABLE || 'customer_hub_systems',
    customerProcessesTable: process.env.SUPABASE_CUSTOMER_PROCESSES_TABLE || 'customer_hub_processes',
    customerActivitiesTable: process.env.SUPABASE_CUSTOMER_ACTIVITIES_TABLE || 'customer_hub_activities',
    customerStatusReportHistoryTable: process.env.SUPABASE_CUSTOMER_STATUS_REPORT_HISTORY_TABLE || 'customer_hub_status_report_history',
    centralServicosRecursosTable: process.env.SUPABASE_CENTRAL_SERVICOS_RECURSOS_TABLE || 'central_servicos_recursos',
    centralServicosContratosServicosTable: process.env.SUPABASE_CENTRAL_SERVICOS_CONTRATOS_SERVICOS_TABLE || 'central_servicos_contratos_servicos',
    centralServicosDespesasTable: process.env.SUPABASE_CENTRAL_SERVICOS_DESPESAS_TABLE || 'central_servicos_despesas',
    centralServicosFaturamentosTable: process.env.SUPABASE_CENTRAL_SERVICOS_FATURAMENTOS_TABLE || 'central_servicos_faturamentos',
    centralServicosPagamentosTable: process.env.SUPABASE_CENTRAL_SERVICOS_PAGAMENTOS_TABLE || 'central_servicos_pagamentos',
    centralServicosAgendasTable: process.env.SUPABASE_CENTRAL_SERVICOS_AGENDAS_TABLE || 'central_servicos_agendas',
    centralServicosAtendimentosTable: process.env.SUPABASE_CENTRAL_SERVICOS_ATENDIMENTOS_TABLE || 'central_servicos_atendimentos',
    centralServicosControlesHorasTable: process.env.SUPABASE_CENTRAL_SERVICOS_CONTROLES_HORAS_TABLE || 'central_servicos_controles_horas',
    ticketHubAccessesTable: process.env.SUPABASE_TICKET_HUB_ACCESSES_TABLE || 'ticket_hub_accesses',
    propostasTable: process.env.SUPABASE_PROPOSTAS_TABLE || 'propostas_comerciais',
    devProjectsTable: process.env.SUPABASE_DEV_PROJECTS_TABLE || 'dev_projects',
    devProjectItemsTable: process.env.SUPABASE_DEV_PROJECT_ITEMS_TABLE || 'dev_project_items',
    rubricaCatalogsTable: process.env.SUPABASE_RUBRICA_CATALOGS_TABLE || 'rubrica_reference_catalogs',
    rubricaItemsTable: process.env.SUPABASE_RUBRICA_ITEMS_TABLE || 'rubrica_reference_items',
    rubricaRuleSetsTable: process.env.SUPABASE_RUBRICA_RULE_SETS_TABLE || 'rubrica_rule_sets',
    rubricaRuleItemsTable: process.env.SUPABASE_RUBRICA_RULE_ITEMS_TABLE || 'rubrica_rule_items',
  }
}

function validateSupabaseConfig() {
  const config = getSupabaseConfig()
  const missing = []

  if (!config.url) missing.push('SUPABASE_URL')
  if (!config.serviceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY')

  return {
    config,
    missing,
  }
}

function getSupabaseClient() {
  const { config, missing } = validateSupabaseConfig()
  if (missing.length) {
    throw new Error(`Configuracao do Supabase incompleta: ${missing.join(', ')}`)
  }

  const client = createClient(config.url, config.serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })

  return {
    client,
    estimativasTable: config.estimativasTable,
    estimativaItemsTable: config.estimativaItemsTable,
    dailyActivitiesTable: config.dailyActivitiesTable,
    usersTable: config.usersTable,
    dataDictionaryTable: config.dataDictionaryTable,
    digtDemandsTable: config.digtDemandsTable,
    customerClientsTable: config.customerClientsTable,
    customerContactsTable: config.customerContactsTable,
    customerAccessesTable: config.customerAccessesTable,
    customerSystemsTable: config.customerSystemsTable,
    customerProcessesTable: config.customerProcessesTable,
    customerActivitiesTable: config.customerActivitiesTable,
    customerStatusReportHistoryTable: config.customerStatusReportHistoryTable,
    centralServicosRecursosTable: config.centralServicosRecursosTable,
    centralServicosContratosServicosTable: config.centralServicosContratosServicosTable,
    centralServicosDespesasTable: config.centralServicosDespesasTable,
    centralServicosFaturamentosTable: config.centralServicosFaturamentosTable,
    centralServicosPagamentosTable: config.centralServicosPagamentosTable,
    centralServicosAgendasTable: config.centralServicosAgendasTable,
    centralServicosAtendimentosTable: config.centralServicosAtendimentosTable,
    centralServicosControlesHorasTable: config.centralServicosControlesHorasTable,
    ticketHubAccessesTable: config.ticketHubAccessesTable,
    propostasTable: config.propostasTable,
    devProjectsTable: config.devProjectsTable,
    devProjectItemsTable: config.devProjectItemsTable,
    rubricaCatalogsTable: config.rubricaCatalogsTable,
    rubricaItemsTable: config.rubricaItemsTable,
    rubricaRuleSetsTable: config.rubricaRuleSetsTable,
    rubricaRuleItemsTable: config.rubricaRuleItemsTable,
  }
}

const MENU_KEYS = [...ASSIGNABLE_MENU_KEYS]
const CENTRAL_SERVICOS_RESOURCE_SCOPES = ['all', 'self']

function isVisitorAdminUser(username) {
  return isVisitorUsername(username)
}

function getAdminUserFromRequest(req) {
  const directHeader = req.headers['x-admin-user']
  const headerValue = Array.isArray(directHeader) ? directHeader[0] : directHeader
  return String(headerValue || '').trim().toLowerCase()
}

function getSessionUserFromRequest(req) {
  const usernameHeader = req.headers['x-user']
  const displayNameHeader = req.headers['x-user-display']

  const usernameRaw = Array.isArray(usernameHeader) ? usernameHeader[0] : usernameHeader
  const displayNameRaw = Array.isArray(displayNameHeader) ? displayNameHeader[0] : displayNameHeader

  const username = String(usernameRaw || '').trim().toLowerCase()
  const displayName = String(displayNameRaw || '').trim()

  if (!username) {
    throw new Error('Usuario de sessao nao informado.')
  }

  return {
    username,
    displayName,
  }
}

function getDailyActivityScopeFromRequest(req) {
  const sessionUser = getSessionUserFromRequest(req)
  return {
    ...sessionUser,
    isVisitor: isVisitorAdminUser(sessionUser.username),
    resourceName: sessionUser.displayName || sessionUser.username,
  }
}

function assertVisitorAdmin(req) {
  const adminUser = getAdminUserFromRequest(req)
  if (!isVisitorAdminUser(adminUser)) {
    throw new Error('Acesso negado: rotina restrita ao usuario visitor.')
  }
}

function normalizeUserRow(row) {
  const username = String(row.username ?? '')
  return {
    id: Number(row.id ?? 0),
    username,
    displayName: String(row.display_name ?? ''),
    isActive: Boolean(row.is_active),
    // como foi salvo: a tela é que completa grupo e submenus. Completar aqui e lá daria todos os submenus.
    allowedMenus: isVisitorAdminUser(username) ? [...MENU_KEYS] : normalizeMenuPermissions(row.allowed_menus, MENU_KEYS),
    centralServicosResourceScope: CENTRAL_SERVICOS_RESOURCE_SCOPES.includes(String(row.central_servicos_resource_scope ?? ''))
      ? String(row.central_servicos_resource_scope)
      : 'all',
  }
}

function parseUserPayload(payload) {
  const centralServicosResourceScope = String(payload.centralServicosResourceScope ?? payload.central_servicos_resource_scope ?? 'all').trim()
  return {
    username: String(payload.username ?? '').trim().toLowerCase(),
    password: String(payload.password ?? '').trim(),
    displayName: String(payload.displayName ?? '').trim(),
    isActive: payload.isActive !== false,
    allowedMenus: normalizeMenuPermissions(payload.allowedMenus, MENU_KEYS),
    centralServicosResourceScope: CENTRAL_SERVICOS_RESOURCE_SCOPES.includes(centralServicosResourceScope) ? centralServicosResourceScope : 'all',
  }
}

function validateUserPayload(parsed, options = { requirePassword: true }) {
  if (!parsed.username) {
    throw new Error('Usuario obrigatorio.')
  }

  if (options.requirePassword && !parsed.password) {
    throw new Error('Senha obrigatoria.')
  }

  if (!parsed.allowedMenus.length && !isVisitorAdminUser(parsed.username)) {
    throw new Error('Selecione ao menos um item de menu para o usuario.')
  }
}

async function authenticateUser(username, password) {
  const { client, usersTable } = getSupabaseClient()

  const normalizedUsername = String(username || '').trim().toLowerCase()
  const normalizedPassword = String(password || '')

  if (!normalizedUsername || !normalizedPassword) {
    throw new Error('Usuario e senha obrigatorios.')
  }

  const { data: row, error } = await client
    .from(usersTable)
    .select('id, username, password, display_name, is_active, allowed_menus, central_servicos_resource_scope')
    .eq('username', normalizedUsername)
    .maybeSingle()

  if (error) {
    throw new Error(error.message)
  }

  if (!row || !(await conferirSenha(normalizedPassword, row.password))) {
    throw new Error('Usuario ou senha invalidos.')
  }

  if (!row.is_active) {
    throw new Error('Usuario inativo. Contate o administrador.')
  }

  const user = normalizeUserRow(row)
  if (isVisitorAdminUser(user.username)) {
    user.allowedMenus = Array.from(new Set([...MENU_KEYS, 'user-admin']))
  }

  return { user, senhaGuardada: String(row.password) }
}

async function listUsers() {
  const { client, usersTable } = getSupabaseClient()
  const { data: rows, error } = await client
    .from(usersTable)
    .select('id, username, display_name, is_active, allowed_menus, central_servicos_resource_scope, created_at')
    .order('created_at', { ascending: true })

  if (error) {
    throw new Error(error.message)
  }

  return (rows || []).map(normalizeUserRow)
}

async function createUser(payload) {
  const parsed = parseUserPayload(payload)
  validateUserPayload(parsed, { requirePassword: true })

  const { client, usersTable } = getSupabaseClient()
  const insertPayload = {
    username: parsed.username,
    password: await protegerSenha(parsed.password),
    display_name: parsed.displayName,
    is_active: parsed.isActive,
    allowed_menus: isVisitorAdminUser(parsed.username) ? MENU_KEYS : parsed.allowedMenus,
    central_servicos_resource_scope: isVisitorAdminUser(parsed.username) ? 'all' : parsed.centralServicosResourceScope,
  }

  const { data: row, error } = await client
    .from(usersTable)
    .insert(insertPayload)
    .select('id, username, display_name, is_active, allowed_menus, central_servicos_resource_scope')
    .single()

  if (error) {
    throw new Error(error.message)
  }

  return normalizeUserRow(row)
}

async function updateUser(id, payload) {
  const { client, usersTable } = getSupabaseClient()

  const { data: currentRow, error: currentError } = await client
    .from(usersTable)
    .select('id, username, display_name, is_active, allowed_menus, central_servicos_resource_scope')
    .eq('id', id)
    .single()

  if (currentError) {
    throw new Error(currentError.message)
  }

  if (isVisitorAdminUser(currentRow.username)) {
    const password = String(payload?.password ?? '').trim()
    if (!password) {
      throw new Error('Para o usuario visitor, informe uma nova senha.')
    }

    const { data: visitorRow, error: visitorError } = await client
      .from(usersTable)
      .update({ password: await protegerSenha(password) })
      .eq('id', id)
      .select('id, username, display_name, is_active, allowed_menus, central_servicos_resource_scope')
      .single()

    if (visitorError) {
      throw new Error(visitorError.message)
    }

    return normalizeUserRow(visitorRow)
  }

  const parsed = parseUserPayload(payload)
  validateUserPayload(parsed, { requirePassword: false })

  const updatePayload = {
    username: parsed.username,
    display_name: parsed.displayName,
    is_active: parsed.isActive,
    allowed_menus: isVisitorAdminUser(parsed.username) ? MENU_KEYS : parsed.allowedMenus,
    central_servicos_resource_scope: isVisitorAdminUser(parsed.username) ? 'all' : parsed.centralServicosResourceScope,
  }

  if (parsed.password) {
    updatePayload.password = await protegerSenha(parsed.password)
  }

  console.log('[updateUser] id:', id, 'allowed_menus a salvar:', updatePayload.allowed_menus)

  const { data: row, error } = await client
    .from(usersTable)
    .update(updatePayload)
    .eq('id', id)
    .select('id, username, display_name, is_active, allowed_menus, central_servicos_resource_scope')
    .single()

  console.log('[updateUser] Supabase retornou - error:', error, 'allowed_menus salvo:', row?.allowed_menus)

  if (error) {
    throw new Error(error.message)
  }

  if (!row) {
    throw new Error('Supabase nao retornou o registro atualizado. Verifique permissoes RLS.')
  }

  return normalizeUserRow(row)
}

async function changeUserPassword(username, currentPassword, newPassword) {
  const { client, usersTable } = getSupabaseClient()

  const normalizedUsername = String(username || '').trim().toLowerCase()
  const normalizedCurrentPassword = String(currentPassword || '')
  const normalizedNewPassword = String(newPassword || '').trim()

  if (!normalizedUsername) {
    throw new Error('Usuario nao informado.')
  }

  if (!normalizedCurrentPassword) {
    throw new Error('Senha atual obrigatoria.')
  }

  if (!normalizedNewPassword) {
    throw new Error('Nova senha obrigatoria.')
  }

  if (normalizedCurrentPassword === normalizedNewPassword) {
    throw new Error('Nova senha deve ser diferente da senha atual.')
  }

  const { data: row, error } = await client
    .from(usersTable)
    .select('id, username, password, is_active')
    .eq('username', normalizedUsername)
    .maybeSingle()

  if (error) {
    throw new Error(error.message)
  }

  if (!row) {
    throw new Error('Usuario nao encontrado.')
  }

  if (!(await conferirSenha(normalizedCurrentPassword, row.password))) {
    throw new Error('Senha atual incorreta.')
  }

  if (!row.is_active) {
    throw new Error('Usuario inativo. Contate o administrador.')
  }

  const senhaGuardada = await protegerSenha(normalizedNewPassword)
  const { error: updateError } = await client
    .from(usersTable)
    .update({ password: senhaGuardada })
    .eq('id', row.id)

  if (updateError) {
    throw new Error(updateError.message)
  }

  return senhaGuardada
}

function normalizeDateInput(value) {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed) return ''

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed

  const br = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (br) return `${br[3]}-${br[2]}-${br[1]}`

  return trimmed
}

function normalizeEstimateStatus(value) {
  const normalized = String(value || '').trim().toLowerCase()
  if (normalized === 'sent') return 'sent'
  if (normalized === 'cancelled') return 'cancelled'
  if (normalized === 'completed') return 'completed'
  return 'pending'
}

function parseEstimateIdInput(value) {
  const id = Number(String(value ?? '').trim())
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('ID da estimativa invalido.')
  }
  return id
}

function parseDailyActivityIdInput(value) {
  const id = Number(String(value ?? '').trim())
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('ID do apontamento invalido.')
  }
  return id
}

function parseDailyActivityAtendimentoIdInput(value) {
  const text = String(value ?? '').trim()
  if (!text) return null

  const id = Number(text)
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('ID do atendimento invalido.')
  }
  return id
}

function normalizeDailyActivityRow(row) {
  return {
    id: Number(row.id ?? 0),
    date: String(row.date ?? ''),
    resource: String(row.resource ?? ''),
    activity: String(row.activity ?? ''),
    hours: String(row.hours ?? ''),
    notes: String(row.notes ?? ''),
    demand: String(row.demand ?? ''),
    atendimentoId: row.atendimento_id == null ? null : Number(row.atendimento_id),
  }
}

function parseDailyActivityPayload(payload) {
  return {
    date: normalizeDateInput(String(payload.date ?? '')),
    resource: String(payload.resource ?? '').trim(),
    activity: String(payload.activity ?? '').trim(),
    hours: String(payload.hours ?? '').replace(',', '.').trim(),
    notes: String(payload.notes ?? '').trim(),
    demand: String(payload.demand ?? '').trim(),
    atendimentoId: parseDailyActivityAtendimentoIdInput(payload.atendimentoId ?? payload.atendimento_id),
  }
}

function validateDailyActivityPayload(parsed) {
  const missing = []
  if (!parsed.date) missing.push('date')
  if (!parsed.resource) missing.push('resource')
  if (!parsed.activity) missing.push('activity')

  if (missing.length) {
    throw new Error(`Campos obrigatorios ausentes: ${missing.join(', ')}`)
  }

  const hours = Number(parsed.hours)
  if (Number.isNaN(hours) || hours <= 0) {
    throw new Error('Horas invalida. Informe valor maior que zero.')
  }
}

async function validateDailyActivityAtendimento(parsed) {
  if (!parsed.atendimentoId) return

  const { client, centralServicosAtendimentosTable } = getSupabaseClient()
  const { data: atendimento, error } = await client
    .from(centralServicosAtendimentosTable)
    .select('id, responsavel, status')
    .eq('id', parsed.atendimentoId)
    .maybeSingle()

  if (error) throw new Error(error.message)
  if (!atendimento) throw new Error('Atendimento nao encontrado.')
  if (!['open', 'in_progress'].includes(String(atendimento.status || ''))) {
    throw new Error('Somente atendimentos abertos ou em andamento podem ser vinculados.')
  }
  if (String(atendimento.responsavel || '').trim().toLowerCase() !== parsed.resource.trim().toLowerCase()) {
    throw new Error('O atendimento selecionado nao pertence ao recurso informado.')
  }
}

async function listDailyActivities(scope) {
  const { client, dailyActivitiesTable } = getSupabaseClient()

  let query = client
    .from(dailyActivitiesTable)
    .select('id, date, resource, activity, hours, notes, demand, atendimento_id, created_at')
    .order('date', { ascending: false })
    .order('id', { ascending: false })

  if (!scope.isVisitor) {
    query = query.eq('resource', scope.resourceName)
  }

  const { data: rows, error } = await query

  if (error) {
    throw new Error(error.message)
  }

  return (rows || []).map(normalizeDailyActivityRow)
}

async function createDailyActivity(payload, scope) {
  const parsed = parseDailyActivityPayload(payload)
  if (!scope.isVisitor) {
    parsed.resource = scope.resourceName
  }
  validateDailyActivityPayload(parsed)
  await validateDailyActivityAtendimento(parsed)

  const { client, dailyActivitiesTable } = getSupabaseClient()
  const insertPayload = {
    date: parsed.date,
    resource: parsed.resource,
    activity: parsed.activity,
    hours: Number(parsed.hours),
    notes: parsed.notes,
    demand: parsed.demand,
    atendimento_id: parsed.atendimentoId,
  }

  const { data: row, error } = await client
    .from(dailyActivitiesTable)
    .insert(insertPayload)
    .select('id, date, resource, activity, hours, notes, demand, atendimento_id')
    .single()

  if (error) {
    throw new Error(error.message)
  }

  return normalizeDailyActivityRow(row)
}

async function updateDailyActivity(id, payload, scope) {
  const parsed = parseDailyActivityPayload(payload)
  if (!scope.isVisitor) {
    parsed.resource = scope.resourceName
  }
  validateDailyActivityPayload(parsed)
  await validateDailyActivityAtendimento(parsed)

  const { client, dailyActivitiesTable } = getSupabaseClient()

  if (!scope.isVisitor) {
    const { data: ownedItem, error: ownershipError } = await client
      .from(dailyActivitiesTable)
      .select('id, resource')
      .eq('id', id)
      .eq('resource', scope.resourceName)
      .maybeSingle()

    if (ownershipError) {
      throw new Error(ownershipError.message)
    }

    if (!ownedItem) {
      throw new Error('Acesso negado: voce pode editar somente seus apontamentos.')
    }
  }

  const updatePayload = {
    date: parsed.date,
    resource: parsed.resource,
    activity: parsed.activity,
    hours: Number(parsed.hours),
    notes: parsed.notes,
    demand: parsed.demand,
    atendimento_id: parsed.atendimentoId,
  }

  const { data: row, error } = await client
    .from(dailyActivitiesTable)
    .update(updatePayload)
    .eq('id', id)
    .select('id, date, resource, activity, hours, notes, demand, atendimento_id')
    .single()

  if (error) {
    throw new Error(error.message)
  }

  return normalizeDailyActivityRow(row)
}

async function deleteDailyActivity(id, scope) {
  const { client, dailyActivitiesTable } = getSupabaseClient()

  if (!scope.isVisitor) {
    const { data: ownedItem, error: ownershipError } = await client
      .from(dailyActivitiesTable)
      .select('id, resource')
      .eq('id', id)
      .eq('resource', scope.resourceName)
      .maybeSingle()

    if (ownershipError) {
      throw new Error(ownershipError.message)
    }

    if (!ownedItem) {
      throw new Error('Acesso negado: voce pode excluir somente seus apontamentos.')
    }
  }

  const { error } = await client
    .from(dailyActivitiesTable)
    .delete()
    .eq('id', id)

  if (error) {
    throw new Error(error.message)
  }
}

function normalizeEstimateRow(row, items = []) {
  return {
    id: Number(row.id ?? 0),
    partner: String(row.partner ?? ''),
    client: String(row.client ?? ''),
    date: String(row.date ?? ''),
    demand: String(row.demand ?? ''),
    notes: String(row.notes ?? ''),
    status: normalizeEstimateStatus(row.status),
    items: items.map((item) => ({
      id: Number(item.id ?? 0),
      detail: String(item.detail ?? ''),
      hours: String(item.hours ?? ''),
    })),
  }
}

function parseEstimatePayload(payload) {
  const header = {
    partner: String(payload.partner ?? '').trim(),
    client: String(payload.client ?? '').trim(),
    date: normalizeDateInput(String(payload.date ?? '')),
    demand: String(payload.demand ?? '').trim(),
    notes: String(payload.notes ?? '').trim(),
    status: normalizeEstimateStatus(payload.status),
  }

  const rawItems = Array.isArray(payload.items) ? payload.items : []
  const items = rawItems
    .map((item, index) => ({
      detail: String(item?.detail ?? '').trim(),
      hours: String(item?.hours ?? '').replace(',', '.').trim(),
      sort_order: index + 1,
    }))
    .filter((item) => item.detail || item.hours)

  return { header, items }
}

function validateEstimatePayload(parsed) {
  const missing = []
  if (!parsed.header.partner) missing.push('partner')
  if (!parsed.header.client) missing.push('client')
  if (!parsed.header.date) missing.push('date')
  if (!parsed.header.demand) missing.push('demand')

  if (missing.length) {
    throw new Error(`Campos obrigatorios ausentes: ${missing.join(', ')}`)
  }

  if (!parsed.items.length) {
    throw new Error('Informe ao menos um item de detalhe/horas.')
  }

  parsed.items.forEach((item, index) => {
    if (!item.detail) {
      throw new Error(`Item ${index + 1}: detalhe obrigatorio.`)
    }

    const hours = Number(item.hours)
    if (Number.isNaN(hours) || hours <= 0) {
      throw new Error(`Item ${index + 1}: horas invalida.`)
    }
  })
}

async function listEstimates() {
  const { client, estimativasTable, estimativaItemsTable } = getSupabaseClient()

  const { data: rows, error } = await client
    .from(estimativasTable)
    .select('id, partner, client, date, demand, notes, status, created_at')
    .order('id', { ascending: false })

  if (error) {
    throw new Error(error.message)
  }

  if (!rows?.length) return []

  const ids = rows.map((row) => Number(row.id))
  const { data: itemRows, error: itemsError } = await client
    .from(estimativaItemsTable)
    .select('id, estimativa_id, detail, hours, sort_order')
    .in('estimativa_id', ids)
    .order('sort_order', { ascending: true })

  if (itemsError) {
    throw new Error(itemsError.message)
  }

  const itemsByEstimate = new Map()
  ;(itemRows || []).forEach((item) => {
    const key = Number(item.estimativa_id)
    const current = itemsByEstimate.get(key) || []
    current.push(item)
    itemsByEstimate.set(key, current)
  })

  return rows.map((row) => normalizeEstimateRow(row, itemsByEstimate.get(Number(row.id)) || []))
}

async function getEstimateById(id) {
  const { client, estimativasTable, estimativaItemsTable } = getSupabaseClient()

  const { data: row, error } = await client
    .from(estimativasTable)
    .select('id, partner, client, date, demand, notes, status')
    .eq('id', id)
    .single()

  if (error) {
    throw new Error(error.message)
  }

  const { data: itemRows, error: itemsError } = await client
    .from(estimativaItemsTable)
    .select('id, detail, hours, sort_order')
    .eq('estimativa_id', id)
    .order('sort_order', { ascending: true })

  if (itemsError) {
    throw new Error(itemsError.message)
  }

  return normalizeEstimateRow(row, itemRows || [])
}

async function createEstimate(payload) {
  const parsed = parseEstimatePayload(payload)
  validateEstimatePayload(parsed)

  const { client, estimativasTable, estimativaItemsTable } = getSupabaseClient()

  const { data: inserted, error } = await client
    .from(estimativasTable)
    .insert(parsed.header)
    .select('id, partner, client, date, demand, notes, status')
    .single()

  if (error) {
    throw new Error(error.message)
  }

  const estimateId = Number(inserted.id)

  const itemsPayload = parsed.items.map((item) => ({
    estimativa_id: estimateId,
    detail: item.detail,
    hours: Number(item.hours),
    sort_order: item.sort_order,
  }))

  const { data: createdItems, error: itemsError } = await client
    .from(estimativaItemsTable)
    .insert(itemsPayload)
    .select('id, detail, hours')

  if (itemsError) {
    // Best effort rollback if children fail.
    await client.from(estimativasTable).delete().eq('id', estimateId)
    throw new Error(itemsError.message)
  }

  return normalizeEstimateRow(inserted, createdItems || [])
}

async function updateEstimate(id, payload) {
  const parsed = parseEstimatePayload(payload)
  validateEstimatePayload(parsed)

  const { client, estimativasTable, estimativaItemsTable } = getSupabaseClient()

  const { error: updateError } = await client
    .from(estimativasTable)
    .update(parsed.header)
    .eq('id', id)

  if (updateError) {
    throw new Error(updateError.message)
  }

  const { error: deleteItemsError } = await client
    .from(estimativaItemsTable)
    .delete()
    .eq('estimativa_id', id)

  if (deleteItemsError) {
    throw new Error(deleteItemsError.message)
  }

  const itemsPayload = parsed.items.map((item) => ({
    estimativa_id: id,
    detail: item.detail,
    hours: Number(item.hours),
    sort_order: item.sort_order,
  }))

  const { error: insertItemsError } = await client
    .from(estimativaItemsTable)
    .insert(itemsPayload)

  if (insertItemsError) {
    throw new Error(insertItemsError.message)
  }

  return getEstimateById(id)
}

async function updateEstimateStatus(id, status) {
  const { client, estimativasTable } = getSupabaseClient()

  const { error } = await client
    .from(estimativasTable)
    .update({ status: normalizeEstimateStatus(status) })
    .eq('id', id)

  if (error) {
    throw new Error(error.message)
  }
}

async function deleteEstimate(id) {
  const { client, estimativasTable } = getSupabaseClient()

  const { error } = await client
    .from(estimativasTable)
    .delete()
    .eq('id', id)

  if (error) {
    throw new Error(error.message)
  }
}

const PROJECT_DEV_ITEM_TYPES = ['cadastro', 'processo', 'relatorio', 'formula', 'dicionario', 'workflow', 'outros']
const PROJECT_DEV_COMPLEXITIES = ['baixa', 'media', 'alta']

function parseProjectDevIdInput(value, fieldLabel = 'ID do projeto') {
  const id = Number(String(value ?? '').trim())
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(`${fieldLabel} invalido.`)
  }
  return id
}

function normalizeProjectDevProjectRow(row, items = []) {
  return {
    id: Number(row.id ?? 0),
    client: String(row.client ?? ''),
    date: String(row.date ?? ''),
    description: String(row.description ?? ''),
    items: items.map((item) => ({
      id: Number(item.id ?? 0),
      module: String(item.module ?? ''),
      type: String(item.type ?? 'outros'),
      description: String(item.description ?? ''),
      complexity: String(item.complexity ?? 'baixa'),
      notes: String(item.notes ?? ''),
      sortOrder: Number(item.sort_order ?? 1),
    })),
  }
}

function parseProjectDevProjectPayload(payload) {
  return {
    client: String(payload.client ?? '').trim(),
    date: normalizeDateInput(String(payload.date ?? '')),
    description: String(payload.description ?? '').trim(),
  }
}

function validateProjectDevProjectPayload(parsed) {
  const missing = []
  if (!parsed.client) missing.push('client')
  if (!parsed.date) missing.push('date')
  if (!parsed.description) missing.push('description')

  if (missing.length) {
    throw new Error(`Campos obrigatorios ausentes: ${missing.join(', ')}`)
  }
}

function parseProjectDevItemPayload(payload) {
  const type = String(payload.type ?? '').trim().toLowerCase()
  const complexity = String(payload.complexity ?? '').trim().toLowerCase()

  return {
    module: String(payload.module ?? '').trim(),
    type: PROJECT_DEV_ITEM_TYPES.includes(type) ? type : 'outros',
    description: String(payload.description ?? '').trim(),
    complexity: PROJECT_DEV_COMPLEXITIES.includes(complexity) ? complexity : 'baixa',
    notes: String(payload.notes ?? '').trim(),
  }
}

function validateProjectDevItemPayload(parsed) {
  const missing = []
  if (!parsed.module) missing.push('module')
  if (!parsed.description) missing.push('description')

  if (missing.length) {
    throw new Error(`Campos obrigatorios ausentes: ${missing.join(', ')}`)
  }
}

async function listDevProjects() {
  const { client, devProjectsTable, devProjectItemsTable } = getSupabaseClient()

  const { data: rows, error } = await client
    .from(devProjectsTable)
    .select('id, client, date, description, created_at')
    .order('id', { ascending: false })

  if (error) throw new Error(error.message)
  if (!rows?.length) return []

  const projectIds = rows.map((row) => Number(row.id))
  const { data: itemRows, error: itemsError } = await client
    .from(devProjectItemsTable)
    .select('id, project_id, module, type, description, complexity, notes, sort_order')
    .in('project_id', projectIds)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true })

  if (itemsError) throw new Error(itemsError.message)

  const itemsByProject = new Map()
  ;(itemRows || []).forEach((row) => {
    const key = Number(row.project_id)
    const current = itemsByProject.get(key) || []
    current.push(row)
    itemsByProject.set(key, current)
  })

  return rows.map((row) => normalizeProjectDevProjectRow(row, itemsByProject.get(Number(row.id)) || []))
}

async function getDevProjectById(projectId) {
  const { client, devProjectsTable, devProjectItemsTable } = getSupabaseClient()

  const { data: row, error } = await client
    .from(devProjectsTable)
    .select('id, client, date, description')
    .eq('id', projectId)
    .single()

  if (error) throw new Error(error.message)

  const { data: items, error: itemsError } = await client
    .from(devProjectItemsTable)
    .select('id, project_id, module, type, description, complexity, notes, sort_order')
    .eq('project_id', projectId)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true })

  if (itemsError) throw new Error(itemsError.message)

  return normalizeProjectDevProjectRow(row, items || [])
}

async function createDevProject(payload) {
  const parsed = parseProjectDevProjectPayload(payload)
  validateProjectDevProjectPayload(parsed)

  const { client, devProjectsTable } = getSupabaseClient()

  const { data: row, error } = await client
    .from(devProjectsTable)
    .insert(parsed)
    .select('id, client, date, description')
    .single()

  if (error) throw new Error(error.message)
  return normalizeProjectDevProjectRow(row, [])
}

async function updateDevProject(projectId, payload) {
  const parsed = parseProjectDevProjectPayload(payload)
  validateProjectDevProjectPayload(parsed)

  const { client, devProjectsTable } = getSupabaseClient()

  const { error } = await client
    .from(devProjectsTable)
    .update(parsed)
    .eq('id', projectId)

  if (error) throw new Error(error.message)
  return getDevProjectById(projectId)
}

async function deleteDevProject(projectId) {
  const { client, devProjectsTable } = getSupabaseClient()

  const { error } = await client
    .from(devProjectsTable)
    .delete()
    .eq('id', projectId)

  if (error) throw new Error(error.message)
}

async function createDevProjectItem(projectId, payload) {
  const parsed = parseProjectDevItemPayload(payload)
  validateProjectDevItemPayload(parsed)

  const { client, devProjectItemsTable } = getSupabaseClient()

  const { data: currentItems, error: listError } = await client
    .from(devProjectItemsTable)
    .select('sort_order')
    .eq('project_id', projectId)
    .order('sort_order', { ascending: false })
    .limit(1)

  if (listError) throw new Error(listError.message)

  const sortOrder = Number(currentItems?.[0]?.sort_order ?? 0) + 1
  const insertPayload = {
    project_id: projectId,
    module: parsed.module,
    type: parsed.type,
    description: parsed.description,
    complexity: parsed.complexity,
    notes: parsed.notes,
    sort_order: sortOrder,
  }

  const { error } = await client
    .from(devProjectItemsTable)
    .insert(insertPayload)

  if (error) throw new Error(error.message)
  return getDevProjectById(projectId)
}

async function updateDevProjectItem(projectId, itemId, payload) {
  const parsed = parseProjectDevItemPayload(payload)
  validateProjectDevItemPayload(parsed)

  const { client, devProjectItemsTable } = getSupabaseClient()

  const { error } = await client
    .from(devProjectItemsTable)
    .update({
      module: parsed.module,
      type: parsed.type,
      description: parsed.description,
      complexity: parsed.complexity,
      notes: parsed.notes,
    })
    .eq('id', itemId)
    .eq('project_id', projectId)

  if (error) throw new Error(error.message)
  return getDevProjectById(projectId)
}

async function deleteDevProjectItem(projectId, itemId) {
  const { client, devProjectItemsTable } = getSupabaseClient()

  const { error } = await client
    .from(devProjectItemsTable)
    .delete()
    .eq('id', itemId)
    .eq('project_id', projectId)

  if (error) throw new Error(error.message)
  return getDevProjectById(projectId)
}

const CENTRAL_SERVICOS_RESOURCE_SEXES = ['Nao Informado', 'Masculino', 'Feminino', 'Outro']
const CENTRAL_SERVICOS_RESOURCE_STATUS = ['Ativo', 'Inativo', 'Bloqueado']
const CENTRAL_SERVICOS_RELATION_TYPES = ['Cliente', 'Recurso']
const CENTRAL_SERVICOS_CONTRACT_TYPES = ['Recorrente', 'Banco de Horas', 'Delivery', 'Projeto']
const CENTRAL_SERVICOS_VALUE_TYPES = ['Hora', 'Valor', 'Tarefa']
const CENTRAL_SERVICOS_EXPENSE_TYPES = ['Fixa', 'Avulsa']
const CENTRAL_SERVICOS_INVOICE_STATUS = ['Pendente', 'Faturado', 'Pago']
const CENTRAL_SERVICOS_PAYMENT_STATUS = ['Pendente', 'Pago']
const CENTRAL_SERVICOS_AGENDA_DEDICACOES = ['Full', 'Parcial', 'Avulsa', 'Parcial + Avulsa']
const CENTRAL_SERVICOS_AGENDA_STATUS = ['Ativo', 'Encerrado']
const CENTRAL_SERVICOS_AGENDA_DAYS = ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB', 'DOM']

function parseCentralServicosTextInput(value) {
  return String(value ?? '').trim()
}

function parseCentralServicosNullableDateInput(value) {
  const text = parseCentralServicosTextInput(value)
  return text || null
}

function parseCentralServicosNullableNumberInput(value) {
  const text = parseCentralServicosTextInput(value).replace(',', '.')
  if (!text) return null
  const parsed = Number(text)
  return Number.isFinite(parsed) ? parsed : null
}

function normalizeCentralServicosResourceRow(row) {
  const id = Number(row?.id)
  const nome = parseCentralServicosTextInput(row?.nome)
  if (!Number.isFinite(id) || id <= 0 || !nome) return null

  const sexo = parseCentralServicosTextInput(row?.sexo)
  const status = parseCentralServicosTextInput(row?.status)

  return {
    id,
    contratoId: Number(row?.contrato_id) || null,
    nome,
    cpf: parseCentralServicosTextInput(row?.cpf),
    cnpj: parseCentralServicosTextInput(row?.cnpj),
    sexo: CENTRAL_SERVICOS_RESOURCE_SEXES.includes(sexo) ? sexo : 'Nao Informado',
    dataNascimento: parseCentralServicosTextInput(row?.data_nascimento),
    emailPessoal: parseCentralServicosTextInput(row?.email_pessoal),
    dadosPagamento: parseCentralServicosTextInput(row?.dados_pagamento),
    status: CENTRAL_SERVICOS_RESOURCE_STATUS.includes(status) ? status : 'Ativo',
  }
}

function parseCentralServicosResourcePayload(payload) {
  const sexo = parseCentralServicosTextInput(payload?.sexo)
  const status = parseCentralServicosTextInput(payload?.status)

  return {
    nome: parseCentralServicosTextInput(payload?.nome),
    cpf: parseCentralServicosTextInput(payload?.cpf),
    cnpj: parseCentralServicosTextInput(payload?.cnpj),
    sexo: CENTRAL_SERVICOS_RESOURCE_SEXES.includes(sexo) ? sexo : 'Nao Informado',
    data_nascimento: parseCentralServicosNullableDateInput(payload?.data_nascimento ?? payload?.dataNascimento),
    email_pessoal: parseCentralServicosTextInput(payload?.email_pessoal ?? payload?.emailPessoal),
    dados_pagamento: parseCentralServicosTextInput(payload?.dados_pagamento ?? payload?.dadosPagamento),
    status: CENTRAL_SERVICOS_RESOURCE_STATUS.includes(status) ? status : 'Ativo',
  }
}

function validateCentralServicosResourcePayload(parsed) {
  if (!parsed.nome) {
    throw new Error('Informe o nome do recurso.')
  }
}

function normalizeCentralServicosContractRow(row) {
  const id = Number(row?.id)
  const titulo = parseCentralServicosTextInput(row?.titulo)
  if (!Number.isFinite(id) || id <= 0 || !titulo) return null

  const tipo = parseCentralServicosTextInput(row?.tipo)
  const tipoContrato = parseCentralServicosTextInput(row?.tipo_contrato)
  const tipoValor = parseCentralServicosTextInput(row?.tipo_valor)
  const status = parseCentralServicosTextInput(row?.status)

  return {
    id,
    contratoBaseId: Number(row?.contrato_base_id) || id,
    versao: Number(row?.versao) > 0 ? Number(row.versao) : 1,
    titulo,
    tipo: CENTRAL_SERVICOS_RELATION_TYPES.includes(tipo) ? tipo : 'Cliente',
    relaciona: parseCentralServicosTextInput(row?.relaciona),
    descricao: parseCentralServicosTextInput(row?.descricao),
    tipoContrato: CENTRAL_SERVICOS_CONTRACT_TYPES.includes(tipoContrato) ? tipoContrato : 'Recorrente',
    valorUnitario: row?.valor_unitario === null || row?.valor_unitario === undefined ? null : Number(row.valor_unitario),
    tipoValor: CENTRAL_SERVICOS_VALUE_TYPES.includes(tipoValor) ? tipoValor : 'Hora',
    quantidade: row?.quantidade === null || row?.quantidade === undefined ? null : Number(row.quantidade),
    saldoQuantidade: row?.saldo_quantidade === null || row?.saldo_quantidade === undefined ? null : Number(row.saldo_quantidade),
    saldoValor: row?.saldo_valor === null || row?.saldo_valor === undefined ? null : Number(row.saldo_valor),
    dataInicio: parseCentralServicosTextInput(row?.data_inicio),
    vigenciaInicio: parseCentralServicosTextInput(row?.vigencia_inicio),
    vigenciaTermino: parseCentralServicosTextInput(row?.vigencia_termino),
    observacoes: parseCentralServicosTextInput(row?.observacoes),
    faturamentoCorpoNota: parseCentralServicosTextInput(row?.faturamento_corpo_nota),
    faturamentoDocumentos: parseCentralServicosTextInput(row?.faturamento_documentos),
    faturamentoPrazoEmissao: parseCentralServicosTextInput(row?.faturamento_prazo_emissao),
    faturamentoDataVencimento: parseCentralServicosTextInput(row?.faturamento_data_vencimento),
    faturamentoCodigoServico: parseCentralServicosTextInput(row?.faturamento_codigo_servico),
    status: status === 'Encerrado' ? 'Encerrado' : 'Ativo',
  }
}

function parseCentralServicosContractPayload(payload) {
  const tipo = parseCentralServicosTextInput(payload?.tipo)
  const tipoContrato = parseCentralServicosTextInput(payload?.tipo_contrato ?? payload?.tipoContrato)
  const tipoValor = parseCentralServicosTextInput(payload?.tipo_valor ?? payload?.tipoValor)
  const status = parseCentralServicosTextInput(payload?.status)

  return {
    contrato_base_id: Number(payload?.contrato_base_id) > 0 ? Number(payload.contrato_base_id) : null,
    versao: Number(payload?.versao) > 0 ? Number(payload.versao) : 1,
    titulo: parseCentralServicosTextInput(payload?.titulo),
    tipo: CENTRAL_SERVICOS_RELATION_TYPES.includes(tipo) ? tipo : 'Cliente',
    relaciona: parseCentralServicosTextInput(payload?.relaciona),
    descricao: parseCentralServicosTextInput(payload?.descricao),
    tipo_contrato: CENTRAL_SERVICOS_CONTRACT_TYPES.includes(tipoContrato) ? tipoContrato : 'Recorrente',
    valor_unitario: parseCentralServicosNullableNumberInput(payload?.valor_unitario ?? payload?.valorUnitario),
    tipo_valor: CENTRAL_SERVICOS_VALUE_TYPES.includes(tipoValor) ? tipoValor : 'Hora',
    quantidade: parseCentralServicosNullableNumberInput(payload?.quantidade),
    saldo_quantidade: parseCentralServicosNullableNumberInput(payload?.saldo_quantidade),
    saldo_valor: parseCentralServicosNullableNumberInput(payload?.saldo_valor),
    data_inicio: parseCentralServicosNullableDateInput(payload?.data_inicio ?? payload?.dataInicio),
    vigencia_inicio: parseCentralServicosNullableDateInput(payload?.vigencia_inicio ?? payload?.vigenciaInicio),
    vigencia_termino: parseCentralServicosNullableDateInput(payload?.vigencia_termino ?? payload?.vigenciaTermino),
    observacoes: parseCentralServicosTextInput(payload?.observacoes),
    faturamento_corpo_nota: parseCentralServicosTextInput(payload?.faturamento_corpo_nota ?? payload?.faturamentoCorpoNota),
    faturamento_documentos: parseCentralServicosTextInput(payload?.faturamento_documentos ?? payload?.faturamentoDocumentos),
    faturamento_prazo_emissao: parseCentralServicosTextInput(payload?.faturamento_prazo_emissao ?? payload?.faturamentoPrazoEmissao),
    faturamento_data_vencimento: parseCentralServicosNullableDateInput(payload?.faturamento_data_vencimento ?? payload?.faturamentoDataVencimento),
    faturamento_codigo_servico: parseCentralServicosTextInput(payload?.faturamento_codigo_servico ?? payload?.faturamentoCodigoServico),
    status: status === 'Encerrado' ? 'Encerrado' : 'Ativo',
  }
}

function validateCentralServicosContractPayload(parsed) {
  if (!parsed.titulo) {
    throw new Error('Informe o título do contrato.')
  }
  if (parsed.tipo_contrato === 'Banco de Horas') {
    if (parsed.saldo_quantidade !== null && parsed.saldo_quantidade < 0) {
      throw new Error('O saldo de quantidade não pode ser negativo.')
    }
    if (parsed.saldo_valor !== null && parsed.saldo_valor < 0) {
      throw new Error('O saldo de valor não pode ser negativo.')
    }
  }
}

function normalizeCentralServicosExpenseRow(row) {
  const id = Number(row?.id)
  const titulo = parseCentralServicosTextInput(row?.titulo)
  if (!Number.isFinite(id) || id <= 0 || !titulo) return null

  const tipo = parseCentralServicosTextInput(row?.tipo)
  const tipoDespesa = parseCentralServicosTextInput(row?.tipo_despesa)
  const tipoValor = parseCentralServicosTextInput(row?.tipo_valor)

  return {
    id,
    titulo,
    tipo: CENTRAL_SERVICOS_RELATION_TYPES.includes(tipo) ? tipo : 'Cliente',
    relaciona: parseCentralServicosTextInput(row?.relaciona),
    descricao: parseCentralServicosTextInput(row?.descricao),
    tipoDespesa: CENTRAL_SERVICOS_EXPENSE_TYPES.includes(tipoDespesa) ? tipoDespesa : 'Fixa',
    valorUnitario: row?.valor_unitario === null || row?.valor_unitario === undefined ? null : Number(row.valor_unitario),
    tipoValor: CENTRAL_SERVICOS_VALUE_TYPES.includes(tipoValor) ? tipoValor : 'Hora',
    quantidade: row?.quantidade === null || row?.quantidade === undefined ? null : Number(row.quantidade),
    dataInicio: parseCentralServicosTextInput(row?.data_inicio),
    vigenciaInicio: parseCentralServicosTextInput(row?.vigencia_inicio),
    vigenciaTermino: parseCentralServicosTextInput(row?.vigencia_termino),
    observacoes: parseCentralServicosTextInput(row?.observacoes),
  }
}

function parseCentralServicosExpensePayload(payload) {
  const tipo = parseCentralServicosTextInput(payload?.tipo)
  const tipoDespesa = parseCentralServicosTextInput(payload?.tipo_despesa ?? payload?.tipoDespesa)
  const tipoValor = parseCentralServicosTextInput(payload?.tipo_valor ?? payload?.tipoValor)

  return {
    titulo: parseCentralServicosTextInput(payload?.titulo),
    tipo: CENTRAL_SERVICOS_RELATION_TYPES.includes(tipo) ? tipo : 'Cliente',
    relaciona: parseCentralServicosTextInput(payload?.relaciona),
    descricao: parseCentralServicosTextInput(payload?.descricao),
    tipo_despesa: CENTRAL_SERVICOS_EXPENSE_TYPES.includes(tipoDespesa) ? tipoDespesa : 'Fixa',
    valor_unitario: parseCentralServicosNullableNumberInput(payload?.valor_unitario ?? payload?.valorUnitario),
    tipo_valor: CENTRAL_SERVICOS_VALUE_TYPES.includes(tipoValor) ? tipoValor : 'Hora',
    quantidade: parseCentralServicosNullableNumberInput(payload?.quantidade),
    data_inicio: parseCentralServicosNullableDateInput(payload?.data_inicio ?? payload?.dataInicio),
    vigencia_inicio: parseCentralServicosNullableDateInput(payload?.vigencia_inicio ?? payload?.vigenciaInicio),
    vigencia_termino: parseCentralServicosNullableDateInput(payload?.vigencia_termino ?? payload?.vigenciaTermino),
    observacoes: parseCentralServicosTextInput(payload?.observacoes),
  }
}

function validateCentralServicosExpensePayload(parsed) {
  if (!parsed.titulo) {
    throw new Error('Informe o título da despesa.')
  }
}

const CENTRAL_SERVICOS_INVOICE_COLUMNS = 'id, contrato_id, titulo, nota, emissao, referencia, previsao_pagamento, cliente, contrato, descricao, quantidade, valor, status, data_pagamento, faturamento_corpo_nota, faturamento_documentos, faturamento_prazo_emissao, faturamento_data_vencimento, faturamento_codigo_servico'

function normalizeCentralServicosInvoiceRow(row) {
  const id = Number(row?.id)
  const titulo = parseCentralServicosTextInput(row?.titulo)
  if (!Number.isFinite(id) || id <= 0 || !titulo) return null

  const status = parseCentralServicosTextInput(row?.status)

  return {
    id,
    contratoId: Number(row?.contrato_id) > 0 ? Number(row.contrato_id) : null,
    titulo,
    nota: parseCentralServicosTextInput(row?.nota),
    emissao: parseCentralServicosTextInput(row?.emissao),
    referencia: parseCentralServicosTextInput(row?.referencia),
    previsaoPagamento: parseCentralServicosTextInput(row?.previsao_pagamento),
    cliente: parseCentralServicosTextInput(row?.cliente),
    contrato: parseCentralServicosTextInput(row?.contrato),
    descricao: parseCentralServicosTextInput(row?.descricao),
    quantidade: row?.quantidade === null || row?.quantidade === undefined ? null : Number(row.quantidade),
    valor: row?.valor === null || row?.valor === undefined ? null : Number(row.valor),
    status: CENTRAL_SERVICOS_INVOICE_STATUS.includes(status) ? status : 'Pendente',
    dataPagamento: parseCentralServicosTextInput(row?.data_pagamento),
    faturamentoCorpoNota: parseCentralServicosTextInput(row?.faturamento_corpo_nota),
    faturamentoDocumentos: parseCentralServicosTextInput(row?.faturamento_documentos),
    faturamentoPrazoEmissao: parseCentralServicosTextInput(row?.faturamento_prazo_emissao),
    faturamentoDataVencimento: parseCentralServicosTextInput(row?.faturamento_data_vencimento),
    faturamentoCodigoServico: parseCentralServicosTextInput(row?.faturamento_codigo_servico),
  }
}

function parseCentralServicosInvoicePayload(payload) {
  const status = parseCentralServicosTextInput(payload?.status)

  return {
    contrato_id: Number(payload?.contrato_id) > 0 ? Number(payload.contrato_id) : null,
    titulo: parseCentralServicosTextInput(payload?.titulo),
    nota: parseCentralServicosTextInput(payload?.nota),
    emissao: parseCentralServicosNullableDateInput(payload?.emissao),
    referencia: parseCentralServicosTextInput(payload?.referencia),
    previsao_pagamento: parseCentralServicosNullableDateInput(payload?.previsao_pagamento ?? payload?.previsaoPagamento),
    cliente: parseCentralServicosTextInput(payload?.cliente),
    contrato: parseCentralServicosTextInput(payload?.contrato),
    descricao: parseCentralServicosTextInput(payload?.descricao),
    quantidade: parseCentralServicosNullableNumberInput(payload?.quantidade),
    valor: parseCentralServicosNullableNumberInput(payload?.valor),
    status: CENTRAL_SERVICOS_INVOICE_STATUS.includes(status) ? status : 'Pendente',
    data_pagamento: parseCentralServicosNullableDateInput(payload?.data_pagamento ?? payload?.dataPagamento),
    faturamento_corpo_nota: parseCentralServicosTextInput(payload?.faturamento_corpo_nota ?? payload?.faturamentoCorpoNota),
    faturamento_documentos: parseCentralServicosTextInput(payload?.faturamento_documentos ?? payload?.faturamentoDocumentos),
    faturamento_prazo_emissao: parseCentralServicosTextInput(payload?.faturamento_prazo_emissao ?? payload?.faturamentoPrazoEmissao),
    faturamento_data_vencimento: parseCentralServicosNullableDateInput(payload?.faturamento_data_vencimento ?? payload?.faturamentoDataVencimento),
    faturamento_codigo_servico: parseCentralServicosTextInput(payload?.faturamento_codigo_servico ?? payload?.faturamentoCodigoServico),
  }
}

function validateCentralServicosInvoicePayload(parsed) {
  if (!parsed.titulo) {
    throw new Error('Informe o título do faturamento.')
  }
}

async function getBancoDeHorasContractForInvoice(invoice) {
  const contractId = Number(invoice?.contrato_id)
  if (!Number.isFinite(contractId) || contractId <= 0) return null
  const { client, centralServicosContratosServicosTable } = getSupabaseClient()
  const { data: contract, error } = await client.from(centralServicosContratosServicosTable)
    .select('id, tipo_contrato, saldo_quantidade, saldo_valor, valor_unitario')
    .eq('id', contractId).single()
  if (error) throw new Error(error.message)
  return contract?.tipo_contrato === 'Banco de Horas' ? contract : null
}

function validateBancoDeHorasBalance(contract, invoice) {
  const quantity = Number(invoice.quantidade)
  const value = Number(invoice.valor)
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Faturamento de Banco de Horas exige quantidade maior que zero.')
  if (!Number.isFinite(value) || value <= 0) throw new Error('Faturamento de Banco de Horas exige valor maior que zero.')
  if (Number(contract.saldo_quantidade) < quantity) throw new Error('A quantidade faturada excede o saldo de horas do contrato.')
  if (Number(contract.saldo_valor) < value) throw new Error('O valor faturado excede o saldo financeiro do contrato.')
}

async function adjustBancoDeHorasBalance(contract, invoice, direction) {
  const quantity = Number(invoice.quantidade)
  const value = Number(invoice.valor)
  if (!Number.isFinite(quantity) || !Number.isFinite(value)) return
  const nextQuantity = Number(contract.saldo_quantidade) + (direction * quantity)
  const nextValue = Number(contract.saldo_valor) + (direction * value)
  const { client, centralServicosContratosServicosTable } = getSupabaseClient()
  const { error } = await client.from(centralServicosContratosServicosTable).update({
    saldo_quantidade: Number(nextQuantity.toFixed(2)),
    saldo_valor: Number(nextValue.toFixed(2)),
  }).eq('id', contract.id)
  if (error) throw new Error(error.message)
}

function normalizeCentralServicosPaymentRow(row) {
  const id = Number(row?.id)
  const titulo = parseCentralServicosTextInput(row?.titulo)
  if (!Number.isFinite(id) || id <= 0 || !titulo) return null

  const tipo = parseCentralServicosTextInput(row?.tipo)
  const status = parseCentralServicosTextInput(row?.status)

  return {
    id,
    repasseId: row?.repasse_id == null ? null : Number(row.repasse_id),
    titulo,
    nota: parseCentralServicosTextInput(row?.nota),
    emissao: parseCentralServicosTextInput(row?.emissao),
    referencia: parseCentralServicosTextInput(row?.referencia),
    previsaoPagamento: parseCentralServicosTextInput(row?.previsao_pagamento),
    tipo: CENTRAL_SERVICOS_RELATION_TYPES.includes(tipo) ? tipo : 'Cliente',
    relaciona: parseCentralServicosTextInput(row?.relaciona),
    contrato: parseCentralServicosTextInput(row?.contrato),
    descricao: parseCentralServicosTextInput(row?.descricao),
    valor: row?.valor === null || row?.valor === undefined ? null : Number(row.valor),
    status: CENTRAL_SERVICOS_PAYMENT_STATUS.includes(status) ? status : 'Pendente',
    dataPagamento: parseCentralServicosTextInput(row?.data_pagamento),
  }
}

function parseCentralServicosPaymentPayload(payload) {
  const tipo = parseCentralServicosTextInput(payload?.tipo)
  const status = parseCentralServicosTextInput(payload?.status)

  return {
    titulo: parseCentralServicosTextInput(payload?.titulo),
    nota: parseCentralServicosTextInput(payload?.nota),
    emissao: parseCentralServicosNullableDateInput(payload?.emissao),
    referencia: parseCentralServicosTextInput(payload?.referencia),
    previsao_pagamento: parseCentralServicosNullableDateInput(payload?.previsao_pagamento ?? payload?.previsaoPagamento),
    tipo: CENTRAL_SERVICOS_RELATION_TYPES.includes(tipo) ? tipo : 'Cliente',
    relaciona: parseCentralServicosTextInput(payload?.relaciona),
    contrato: parseCentralServicosTextInput(payload?.contrato),
    descricao: parseCentralServicosTextInput(payload?.descricao),
    valor: parseCentralServicosNullableNumberInput(payload?.valor),
    status: CENTRAL_SERVICOS_PAYMENT_STATUS.includes(status) ? status : 'Pendente',
    data_pagamento: parseCentralServicosNullableDateInput(payload?.data_pagamento ?? payload?.dataPagamento),
  }
}

function validateCentralServicosPaymentPayload(parsed) {
  if (!parsed.titulo) {
    throw new Error('Informe o título do pagamento.')
  }
}

async function listCentralServicosItems(tableName, columns, orderColumn, normalizeRow) {
  const { client } = getSupabaseClient()

  const { data: rows, error } = await client
    .from(tableName)
    .select(columns)
    .order(orderColumn, { ascending: true })

  if (error) throw new Error(error.message)
  return (rows || []).map(normalizeRow).filter(Boolean)
}

async function createCentralServicosItem(tableName, payload, selectColumns, parsePayload, validatePayload, normalizeRow) {
  const parsed = parsePayload(payload)
  validatePayload(parsed)

  const { client } = getSupabaseClient()
  const { data: row, error } = await client
    .from(tableName)
    .insert(parsed)
    .select(selectColumns)
    .single()

  if (error) throw new Error(error.message)
  return normalizeRow(row)
}

async function updateCentralServicosItem(tableName, id, payload, selectColumns, parsePayload, validatePayload, normalizeRow) {
  const parsed = parsePayload(payload)
  validatePayload(parsed)

  const { client } = getSupabaseClient()
  const { data: row, error } = await client
    .from(tableName)
    .update(parsed)
    .eq('id', id)
    .select(selectColumns)
    .single()

  if (error) throw new Error(error.message)
  return normalizeRow(row)
}

async function deleteCentralServicosItem(tableName, id) {
  const { client } = getSupabaseClient()
  const { error } = await client
    .from(tableName)
    .delete()
    .eq('id', id)

  if (error) throw new Error(error.message)
}

async function listCentralServicosRecursos() {
  const { centralServicosRecursosTable } = getSupabaseClient()
  return listCentralServicosItems(
    centralServicosRecursosTable,
    'id, nome, cpf, cnpj, sexo, data_nascimento, email_pessoal, dados_pagamento, status',
    'nome',
    normalizeCentralServicosResourceRow,
  )
}

async function createCentralServicosRecurso(payload) {
  const { centralServicosRecursosTable } = getSupabaseClient()
  return createCentralServicosItem(
    centralServicosRecursosTable,
    payload,
    'id, nome, cpf, cnpj, sexo, data_nascimento, email_pessoal, dados_pagamento, status',
    parseCentralServicosResourcePayload,
    validateCentralServicosResourcePayload,
    normalizeCentralServicosResourceRow,
  )
}

async function updateCentralServicosRecurso(id, payload) {
  const { centralServicosRecursosTable } = getSupabaseClient()
  return updateCentralServicosItem(
    centralServicosRecursosTable,
    id,
    payload,
    'id, nome, cpf, cnpj, sexo, data_nascimento, email_pessoal, dados_pagamento, status',
    parseCentralServicosResourcePayload,
    validateCentralServicosResourcePayload,
    normalizeCentralServicosResourceRow,
  )
}

async function deleteCentralServicosRecurso(id) {
  const { centralServicosRecursosTable } = getSupabaseClient()
  await deleteCentralServicosItem(centralServicosRecursosTable, id)
}

async function listCentralServicosContratos() {
  const { centralServicosContratosServicosTable } = getSupabaseClient()
  return listCentralServicosItems(
    centralServicosContratosServicosTable,
    'id, contrato_base_id, versao, titulo, tipo, relaciona, descricao, tipo_contrato, valor_unitario, tipo_valor, quantidade, saldo_quantidade, saldo_valor, data_inicio, vigencia_inicio, vigencia_termino, observacoes, faturamento_corpo_nota, faturamento_documentos, faturamento_prazo_emissao, faturamento_data_vencimento, faturamento_codigo_servico, status',
    'titulo',
    normalizeCentralServicosContractRow,
  )
}

async function createCentralServicosContrato(payload) {
  const { centralServicosContratosServicosTable } = getSupabaseClient()
  const parsed = parseCentralServicosContractPayload(payload)
  validateCentralServicosContractPayload(parsed)
  if (parsed.tipo_contrato === 'Banco de Horas') {
    if (!Number.isFinite(parsed.quantidade) || parsed.quantidade <= 0 || !Number.isFinite(parsed.valor_unitario) || parsed.valor_unitario <= 0) {
      throw new Error('Banco de Horas exige quantidade e valor unitário maiores que zero.')
    }
    parsed.saldo_quantidade = parsed.quantidade
    parsed.saldo_valor = parsed.quantidade * parsed.valor_unitario
  }
  return createCentralServicosItem(
    centralServicosContratosServicosTable,
    parsed,
    'id, contrato_base_id, versao, titulo, tipo, relaciona, descricao, tipo_contrato, valor_unitario, tipo_valor, quantidade, saldo_quantidade, saldo_valor, data_inicio, vigencia_inicio, vigencia_termino, observacoes, faturamento_corpo_nota, faturamento_documentos, faturamento_prazo_emissao, faturamento_data_vencimento, faturamento_codigo_servico, status',
    parseCentralServicosContractPayload,
    validateCentralServicosContractPayload,
    normalizeCentralServicosContractRow,
  )
}

async function updateCentralServicosContrato(id, payload) {
  const { centralServicosContratosServicosTable } = getSupabaseClient()
  return updateCentralServicosItem(
    centralServicosContratosServicosTable,
    id,
    payload,
    'id, contrato_base_id, versao, titulo, tipo, relaciona, descricao, tipo_contrato, valor_unitario, tipo_valor, quantidade, saldo_quantidade, saldo_valor, data_inicio, vigencia_inicio, vigencia_termino, observacoes, faturamento_corpo_nota, faturamento_documentos, faturamento_prazo_emissao, faturamento_data_vencimento, faturamento_codigo_servico, status',
    parseCentralServicosContractPayload,
    validateCentralServicosContractPayload,
    normalizeCentralServicosContractRow,
  )
}

async function deleteCentralServicosContrato(id) {
  const { centralServicosContratosServicosTable } = getSupabaseClient()
  await deleteCentralServicosItem(centralServicosContratosServicosTable, id)
}

async function versionarCentralServicosContrato(id, payload) {
  const { client, centralServicosContratosServicosTable } = getSupabaseClient()
  const { data: current, error: currentError } = await client
    .from(centralServicosContratosServicosTable)
    .select('id, contrato_base_id, versao, titulo, tipo, relaciona, descricao, tipo_contrato, valor_unitario, tipo_valor, quantidade, saldo_quantidade, saldo_valor, data_inicio, vigencia_inicio, vigencia_termino, observacoes, faturamento_corpo_nota, faturamento_documentos, faturamento_prazo_emissao, faturamento_data_vencimento, faturamento_codigo_servico, status')
    .eq('id', id)
    .single()

  if (currentError) throw new Error(currentError.message)
  if (current.status === 'Encerrado') throw new Error('A versão selecionada já está encerrada.')

  const parsed = parseCentralServicosContractPayload({ ...current, ...payload })
  validateCentralServicosContractPayload(parsed)
  const baseId = Number(current.contrato_base_id) > 0 ? Number(current.contrato_base_id) : id
  const nextVersion = Number(current.versao) > 0 ? Number(current.versao) + 1 : 2
  if (parsed.tipo_contrato === 'Banco de Horas') {
    if (!Number.isFinite(parsed.quantidade) || parsed.quantidade <= 0 || !Number.isFinite(parsed.valor_unitario) || parsed.valor_unitario <= 0) {
      throw new Error('Banco de Horas exige quantidade e valor unitário maiores que zero.')
    }
    parsed.saldo_quantidade = parsed.quantidade
    parsed.saldo_valor = parsed.quantidade * parsed.valor_unitario
  }

  const { error: closeError } = await client
    .from(centralServicosContratosServicosTable)
    .update({ status: 'Encerrado' })
    .eq('id', id)

  if (closeError) throw new Error(closeError.message)

  const { data: row, error } = await client
    .from(centralServicosContratosServicosTable)
    .insert({ ...parsed, contrato_base_id: baseId, versao: nextVersion, status: 'Ativo' })
    .select('id, contrato_base_id, versao, titulo, tipo, relaciona, descricao, tipo_contrato, valor_unitario, tipo_valor, quantidade, saldo_quantidade, saldo_valor, data_inicio, vigencia_inicio, vigencia_termino, observacoes, faturamento_corpo_nota, faturamento_documentos, faturamento_prazo_emissao, faturamento_data_vencimento, faturamento_codigo_servico, status')
    .single()

  if (error) throw new Error(error.message)
  return normalizeCentralServicosContractRow(row)
}

async function listCentralServicosDespesas() {
  const { centralServicosDespesasTable } = getSupabaseClient()
  return listCentralServicosItems(
    centralServicosDespesasTable,
    'id, titulo, tipo, relaciona, descricao, tipo_despesa, valor_unitario, tipo_valor, quantidade, data_inicio, vigencia_inicio, vigencia_termino, observacoes',
    'titulo',
    normalizeCentralServicosExpenseRow,
  )
}

async function createCentralServicosDespesa(payload) {
  const { centralServicosDespesasTable } = getSupabaseClient()
  return createCentralServicosItem(
    centralServicosDespesasTable,
    payload,
    'id, titulo, tipo, relaciona, descricao, tipo_despesa, valor_unitario, tipo_valor, quantidade, data_inicio, vigencia_inicio, vigencia_termino, observacoes',
    parseCentralServicosExpensePayload,
    validateCentralServicosExpensePayload,
    normalizeCentralServicosExpenseRow,
  )
}

async function updateCentralServicosDespesa(id, payload) {
  const { centralServicosDespesasTable } = getSupabaseClient()
  return updateCentralServicosItem(
    centralServicosDespesasTable,
    id,
    payload,
    'id, titulo, tipo, relaciona, descricao, tipo_despesa, valor_unitario, tipo_valor, quantidade, data_inicio, vigencia_inicio, vigencia_termino, observacoes',
    parseCentralServicosExpensePayload,
    validateCentralServicosExpensePayload,
    normalizeCentralServicosExpenseRow,
  )
}

async function deleteCentralServicosDespesa(id) {
  const { centralServicosDespesasTable } = getSupabaseClient()
  await deleteCentralServicosItem(centralServicosDespesasTable, id)
}

async function listCentralServicosFaturamentos() {
  const { centralServicosFaturamentosTable } = getSupabaseClient()
  return listCentralServicosItems(
    centralServicosFaturamentosTable,
    CENTRAL_SERVICOS_INVOICE_COLUMNS,
    'titulo',
    normalizeCentralServicosInvoiceRow,
  )
}

async function createCentralServicosFaturamento(payload) {
  const parsed = parseCentralServicosInvoicePayload(payload)
  validateCentralServicosInvoicePayload(parsed)
  const contract = await getBancoDeHorasContractForInvoice(parsed)
  const { client, centralServicosFaturamentosTable } = getSupabaseClient()
  if (contract) validateBancoDeHorasBalance(contract, parsed)
  const { data: row, error } = await client
    .from(centralServicosFaturamentosTable)
    .insert(parsed)
    .select(CENTRAL_SERVICOS_INVOICE_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  if (contract) await adjustBancoDeHorasBalance(contract, parsed, -1)
  return normalizeCentralServicosInvoiceRow(row)
}

async function updateCentralServicosFaturamento(id, payload) {
  const parsed = parseCentralServicosInvoicePayload(payload)
  validateCentralServicosInvoicePayload(parsed)
  const { client, centralServicosFaturamentosTable } = getSupabaseClient()
  const { data: previous, error: previousError } = await client.from(centralServicosFaturamentosTable).select('id, contrato_id, quantidade, valor').eq('id', id).single()
  if (previousError) throw new Error(previousError.message)
  const previousContract = await getBancoDeHorasContractForInvoice(previous)
  let nextContract = await getBancoDeHorasContractForInvoice(parsed)
  if (previousContract) await adjustBancoDeHorasBalance(previousContract, previous, 1)
  try {
    if (nextContract && previousContract?.id === nextContract.id) {
      nextContract = await getBancoDeHorasContractForInvoice(parsed)
    }
    if (nextContract) validateBancoDeHorasBalance(nextContract, parsed)
    const { data: row, error } = await client.from(centralServicosFaturamentosTable).update(parsed).eq('id', id)
      .select(CENTRAL_SERVICOS_INVOICE_COLUMNS).single()
    if (error) throw new Error(error.message)
    if (nextContract) await adjustBancoDeHorasBalance(nextContract, parsed, -1)
    return normalizeCentralServicosInvoiceRow(row)
  } catch (error) {
    if (previousContract) await adjustBancoDeHorasBalance(previousContract, previous, -1)
    throw error
  }
}

async function deleteCentralServicosFaturamento(id) {
  const config = getSupabaseClient()
  if (config.centralServicosFaturamentosTable !== 'central_servicos_faturamentos'
      || config.centralServicosPagamentosTable !== 'central_servicos_pagamentos'
      || config.centralServicosRecursosTable !== 'central_servicos_recursos'
      || config.centralServicosContratosServicosTable !== 'central_servicos_contratos_servicos') {
    throw new Error('A exclusão transacional exige os nomes padrão das tabelas de Faturamentos, Pagamentos, Recursos e Contratos.')
  }
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('ID do faturamento inválido.')
  const { error } = await config.client.rpc('central_servicos_excluir_faturamento', { p_faturamento_id: id })
  if (error) {
    const migrationHint = ['PGRST202', '42P01', '42703', '42883'].includes(error.code)
      ? ' Verifique a migração supabase-faturamento-repasses.sql.'
      : ''
    throw new Error(`Falha ao excluir faturamento: ${error.message}.${migrationHint}`)
  }
}

async function listCentralServicosPagamentos() {
  const { centralServicosPagamentosTable } = getSupabaseClient()
  return listCentralServicosItems(
    centralServicosPagamentosTable,
    'id, repasse_id, titulo, nota, emissao, referencia, previsao_pagamento, tipo, relaciona, contrato, descricao, valor, status, data_pagamento',
    'titulo',
    normalizeCentralServicosPaymentRow,
  )
}

async function createCentralServicosPagamento(payload) {
  const { centralServicosPagamentosTable } = getSupabaseClient()
  return createCentralServicosItem(
    centralServicosPagamentosTable,
    payload,
    'id, repasse_id, titulo, nota, emissao, referencia, previsao_pagamento, tipo, relaciona, contrato, descricao, valor, status, data_pagamento',
    parseCentralServicosPaymentPayload,
    validateCentralServicosPaymentPayload,
    normalizeCentralServicosPaymentRow,
  )
}

async function updateCentralServicosPagamento(id, payload) {
  const { centralServicosPagamentosTable } = getSupabaseClient()
  return updateCentralServicosItem(
    centralServicosPagamentosTable,
    id,
    payload,
    'id, repasse_id, titulo, nota, emissao, referencia, previsao_pagamento, tipo, relaciona, contrato, descricao, valor, status, data_pagamento',
    parseCentralServicosPaymentPayload,
    validateCentralServicosPaymentPayload,
    normalizeCentralServicosPaymentRow,
  )
}

async function deleteCentralServicosPagamento(id) {
  const { centralServicosPagamentosTable } = getSupabaseClient()
  await deleteCentralServicosItem(centralServicosPagamentosTable, id)
}

function normalizeCentralServicosAgendaRow(row) {
  const id = Number(row?.id)
  const recurso = parseCentralServicosTextInput(row?.recurso)
  const cliente = parseCentralServicosTextInput(row?.cliente)
  if (!Number.isFinite(id) || id <= 0 || !recurso || !cliente) return null

  const dedicacao = parseCentralServicosTextInput(row?.dedicacao)
  const status = parseCentralServicosTextInput(row?.status)
  const diasSemana = Array.isArray(row?.dias_semana)
    ? row.dias_semana.map((day) => parseCentralServicosTextInput(day)).filter((day) => CENTRAL_SERVICOS_AGENDA_DAYS.includes(day))
    : []
  const datasAvulsas = Array.isArray(row?.datas_avulsas)
    ? row.datas_avulsas.map((date) => parseCentralServicosNullableDateInput(date)).filter(Boolean)
    : []

  return {
    id,
    recurso,
    cliente,
    contratoId: Number(row?.contrato_id) || null,
    contrato: parseCentralServicosTextInput(row?.contrato),
    dedicacao: CENTRAL_SERVICOS_AGENDA_DEDICACOES.includes(dedicacao) ? dedicacao : 'Full',
    diasSemana,
    datasAvulsas,
    vigenciaInicio: parseCentralServicosTextInput(row?.vigencia_inicio),
    vigenciaTermino: parseCentralServicosTextInput(row?.vigencia_termino),
    observacoes: parseCentralServicosTextInput(row?.observacoes),
    status: CENTRAL_SERVICOS_AGENDA_STATUS.includes(status) ? status : 'Ativo',
  }
}

function parseCentralServicosAgendaPayload(payload) {
  const dedicacao = parseCentralServicosTextInput(payload?.dedicacao)
  const status = parseCentralServicosTextInput(payload?.status)
  const rawDias = Array.isArray(payload?.dias_semana ?? payload?.diasSemana) ? (payload?.dias_semana ?? payload?.diasSemana) : []
  const diasSemana = rawDias.map((day) => parseCentralServicosTextInput(day)).filter((day) => CENTRAL_SERVICOS_AGENDA_DAYS.includes(day))
  const rawDatasAvulsas = Array.isArray(payload?.datas_avulsas ?? payload?.datasAvulsas) ? (payload?.datas_avulsas ?? payload?.datasAvulsas) : []
  const datasAvulsas = Array.from(new Set(rawDatasAvulsas.map((date) => parseCentralServicosNullableDateInput(date)).filter(Boolean))).sort()
  const normalizedDedicacao = CENTRAL_SERVICOS_AGENDA_DEDICACOES.includes(dedicacao) ? dedicacao : 'Full'

  return {
    recurso: parseCentralServicosTextInput(payload?.recurso),
    cliente: parseCentralServicosTextInput(payload?.cliente),
    contrato_id: Number(payload?.contrato_id ?? payload?.contratoId) > 0 ? Number(payload?.contrato_id ?? payload?.contratoId) : null,
    contrato: parseCentralServicosTextInput(payload?.contrato),
    dedicacao: normalizedDedicacao,
    dias_semana: normalizedDedicacao === 'Full'
      ? ['SEG', 'TER', 'QUA', 'QUI', 'SEX']
      : normalizedDedicacao === 'Avulsa'
        ? []
        : diasSemana,
    datas_avulsas: normalizedDedicacao === 'Avulsa' || normalizedDedicacao === 'Parcial + Avulsa' ? datasAvulsas : [],
    vigencia_inicio: parseCentralServicosNullableDateInput(payload?.vigencia_inicio ?? payload?.vigenciaInicio),
    vigencia_termino: parseCentralServicosNullableDateInput(payload?.vigencia_termino ?? payload?.vigenciaTermino),
    observacoes: parseCentralServicosTextInput(payload?.observacoes),
    status: CENTRAL_SERVICOS_AGENDA_STATUS.includes(status) ? status : 'Ativo',
  }
}

function validateCentralServicosAgendaPayload(parsed) {
  if (!parsed.recurso) {
    throw new Error('Informe o recurso do planejamento.')
  }
  if (!parsed.cliente) {
    throw new Error('Informe o cliente ou projeto do planejamento.')
  }
  if ((parsed.dedicacao === 'Parcial' || parsed.dedicacao === 'Parcial + Avulsa') && parsed.dias_semana.length === 0) {
    throw new Error('Selecione ao menos um dia da semana para dedicação parcial.')
  }
  if (parsed.dedicacao === 'Avulsa' && parsed.datas_avulsas.length === 0) {
    throw new Error('Selecione ao menos uma data para dedicação avulsa.')
  }
}

async function listCentralServicosAgendas() {
  const { centralServicosAgendasTable } = getSupabaseClient()
  return listCentralServicosItems(
    centralServicosAgendasTable,
    'id, recurso, cliente, contrato_id, contrato, dedicacao, dias_semana, datas_avulsas, vigencia_inicio, vigencia_termino, observacoes, status',
    'recurso',
    normalizeCentralServicosAgendaRow,
  )
}

async function getCentralServicosAgendaScopeFromRequest(req) {
  const usernameHeader = req.headers['x-user']
  const displayNameHeader = req.headers['x-user-display']
  const usernameRaw = Array.isArray(usernameHeader) ? usernameHeader[0] : usernameHeader
  const displayNameRaw = Array.isArray(displayNameHeader) ? displayNameHeader[0] : displayNameHeader
  const username = String(usernameRaw || '').trim().toLowerCase()
  const displayName = String(displayNameRaw || '').trim()

  if (!username || isVisitorAdminUser(username)) {
    return { scope: 'all', resourceName: '' }
  }

  const { client, usersTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(usersTable)
    .select('display_name, central_servicos_resource_scope')
    .eq('username', username)
    .maybeSingle()

  if (error) throw new Error(error.message)

  const scope = CENTRAL_SERVICOS_RESOURCE_SCOPES.includes(String(row?.central_servicos_resource_scope ?? ''))
    ? String(row.central_servicos_resource_scope)
    : 'all'

  return {
    scope,
    resourceName: String(row?.display_name || displayName || username).trim(),
  }
}

function assertCentralServicosAgendaPayloadAllowedForScope(payload, scope) {
  if (scope.scope !== 'self') return
  const payloadResource = parseCentralServicosTextInput(payload?.recurso)
  if (payloadResource.trim().toLowerCase() !== scope.resourceName.trim().toLowerCase()) {
    throw new Error('Acesso negado: usuario limitado ao proprio recurso.')
  }
}

async function createCentralServicosAgenda(payload) {
  const { centralServicosAgendasTable } = getSupabaseClient()
  return createCentralServicosItem(
    centralServicosAgendasTable,
    payload,
    'id, recurso, cliente, contrato_id, contrato, dedicacao, dias_semana, datas_avulsas, vigencia_inicio, vigencia_termino, observacoes, status',
    parseCentralServicosAgendaPayload,
    validateCentralServicosAgendaPayload,
    normalizeCentralServicosAgendaRow,
  )
}

async function updateCentralServicosAgenda(id, payload) {
  const { centralServicosAgendasTable } = getSupabaseClient()
  return updateCentralServicosItem(
    centralServicosAgendasTable,
    id,
    payload,
    'id, recurso, cliente, contrato_id, contrato, dedicacao, dias_semana, datas_avulsas, vigencia_inicio, vigencia_termino, observacoes, status',
    parseCentralServicosAgendaPayload,
    validateCentralServicosAgendaPayload,
    normalizeCentralServicosAgendaRow,
  )
}

async function deleteCentralServicosAgenda(id) {
  const { centralServicosAgendasTable } = getSupabaseClient()
  await deleteCentralServicosItem(centralServicosAgendasTable, id)
}

function parseDataDictionarySyncPayload(payload) {
  const sourceFileName = String(payload?.sourceFileName ?? '').trim() || null
  const replaceAll = payload?.replaceAll === true
  const rawItems = Array.isArray(payload?.items) ? payload.items : []

  const unique = new Map()
  for (const item of rawItems) {
    const fieldName = String(item?.fieldName ?? '').trim().toUpperCase()
    const rawType = String(item?.fieldType ?? '').trim().toUpperCase()
    const fieldType = rawType ? rawType.slice(0, 1) : ''
    if (!fieldName || !fieldType) continue
    unique.set(fieldName, {
      field_name: fieldName,
      field_type: fieldType,
      source_file_name: sourceFileName,
      updated_at: new Date().toISOString(),
    })
  }

  const items = Array.from(unique.values())
  if (!items.length) {
    throw new Error('Nenhum mapeamento valido recebido para sincronizacao.')
  }

  return { items, replaceAll }
}

async function syncDataDictionary(payload) {
  const { client, dataDictionaryTable } = getSupabaseClient()
  const parsed = parseDataDictionarySyncPayload(payload)

  if (parsed.replaceAll) {
    const { error: clearError } = await client
      .from(dataDictionaryTable)
      .delete()
      .neq('field_name', '')

    if (clearError) {
      throw new Error(clearError.message)
    }
  }

  const { error: insertError } = await client
    .from(dataDictionaryTable)
    .upsert(parsed.items, { onConflict: 'field_name' })

  if (insertError) {
    throw new Error(insertError.message)
  }

  return { count: parsed.items.length }
}

async function listDataDictionary() {
  const { client, dataDictionaryTable } = getSupabaseClient()
  const pageSize = 1000
  let from = 0
  const rows = []

  while (true) {
    const to = from + pageSize - 1
    const { data: pageRows, error } = await client
      .from(dataDictionaryTable)
      .select('field_name, field_type')
      .order('field_name', { ascending: true })
      .range(from, to)

    if (error) {
      throw new Error(error.message)
    }

    const batch = pageRows || []
    rows.push(...batch)

    if (batch.length < pageSize) break
    from += pageSize
  }

  const items = rows
    .map((row) => ({
      fieldName: String(row.field_name ?? '').trim().toUpperCase(),
      fieldType: String(row.field_type ?? '').trim().toUpperCase(),
    }))
    .filter((item) => item.fieldName && item.fieldType)

  return { items }
}

// ---- Central de Clientes ----

const CUSTOMER_CLIENT_STATUSES = ['Ativo', 'Inativo', 'Em Implantacao']
const CUSTOMER_CLIENT_FONTES = ['interno', 'totvs', 'outros']
const CUSTOMER_CONTACT_TYPES = ['comercial', 'servicos', 'tecnico', 'usuario', 'gestao', 'outros']
const CUSTOMER_ACCESS_TYPES = ['vpn', 'servidores', 'protheus', 'outros']
const CUSTOMER_PROCESS_PERIODICITIES = ['diario', 'semanal', 'quinzenal', 'mensal', 'semestral', 'anual', 'sazonal']
const CUSTOMER_PROCESS_CRITICALITIES = ['baixa', 'media', 'alta']
const STATUS_REPORT_PHASES = ['pending', 'typed', 'sent']

function parseCustomerHubIdInput(value, label) {
  const id = Number(String(value ?? '').trim())
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(`ID de ${label} invalido.`)
  }
  return id
}

function normalizeCustomerClientStatus(value) {
  const status = String(value || '').trim()
  return CUSTOMER_CLIENT_STATUSES.includes(status) ? status : 'Ativo'
}

function normalizeCustomerClientFonte(value) {
  const fonte = String(value || '').trim().toLowerCase()
  return CUSTOMER_CLIENT_FONTES.includes(fonte) ? fonte : 'interno'
}

function normalizeCustomerContactType(value) {
  const type = String(value || '').trim().toLowerCase()
  return CUSTOMER_CONTACT_TYPES.includes(type) ? type : 'comercial'
}

function normalizeCustomerAccessType(value) {
  const type = String(value || '').trim().toLowerCase()
  return CUSTOMER_ACCESS_TYPES.includes(type) ? type : 'vpn'
}

function normalizeCustomerProcessPeriodicity(value) {
  const v = String(value || '').trim().toLowerCase()
  return CUSTOMER_PROCESS_PERIODICITIES.includes(v) ? v : 'mensal'
}

function normalizeCustomerProcessCriticality(value) {
  const v = String(value || '').trim().toLowerCase()
  return CUSTOMER_PROCESS_CRITICALITIES.includes(v) ? v : 'media'
}

function normalizeCustomerClientRow(row) {
  return {
    id: Number(row.id ?? 0),
    nome: String(row.nome ?? ''),
    cnpj: String(row.cnpj ?? ''),
    segmento: String(row.segmento ?? ''),
    cidade: String(row.cidade ?? ''),
    status: normalizeCustomerClientStatus(row.status),
    organizations: String(row.organizations ?? ''),
    dataInicio: row.data_inicio ? String(row.data_inicio) : '',
    fonte: normalizeCustomerClientFonte(row.fonte),
    nomeRelatorio: String(row.nome_relatorio ?? ''),
    sigla: String(row.sigla ?? ''),
    contato: String(row.contato ?? ''),
    emailContato: String(row.email_contato ?? ''),
  }
}

function normalizeCustomerContactRow(row) {
  return {
    id: Number(row.id ?? 0),
    nome: String(row.nome ?? ''),
    clienteId: Number(row.cliente_id ?? 0),
    cargo: String(row.cargo ?? ''),
    departamento: String(row.departamento ?? ''),
    email: String(row.email ?? ''),
    telefone: String(row.telefone ?? ''),
    tipo: normalizeCustomerContactType(row.tipo),
  }
}

function normalizeCustomerSystemRow(row) {
  return {
    id: Number(row.id ?? 0),
    produto: String(row.produto ?? ''),
    clienteId: Number(row.cliente_id ?? 0),
    modulo: String(row.modulo ?? ''),
    versao: String(row.versao ?? ''),
    contatoId: row.contato_id == null ? null : Number(row.contato_id),
    integracoes: String(row.integracoes ?? ''),
    responsavel: String(row.responsavel ?? ''),
    observacoes: String(row.observacoes ?? ''),
  }
}

function normalizeCustomerAccessRow(row) {
  return {
    id: Number(row.id ?? 0),
    clienteId: Number(row.cliente_id ?? 0),
    tipo: normalizeCustomerAccessType(row.tipo),
    nome: String(row.nome ?? ''),
    endereco: String(row.endereco ?? ''),
    usuario: String(row.usuario ?? ''),
    senha: String(row.senha ?? ''),
    observacoes: String(row.observacoes ?? ''),
    particular: Boolean(row.particular),
    createdByUsername: String(row.created_by_username ?? ''),
  }
}

function normalizeCustomerProcessRow(row) {
  return {
    id: Number(row.id ?? 0),
    clienteId: Number(row.cliente_id ?? 0),
    nome: String(row.nome ?? ''),
    descricao: String(row.descricao ?? ''),
    criadoEm: String(row.criado_em ?? ''),
    sistemaNome: String(row.sistema_nome ?? ''),
    modulo: String(row.modulo ?? ''),
    responsavel: String(row.responsavel ?? ''),
    detalhamento: String(row.detalhamento ?? ''),
    observacoes: String(row.observacoes ?? ''),
    periodicidade: normalizeCustomerProcessPeriodicity(row.periodicidade),
    criticidade: normalizeCustomerProcessCriticality(row.criticidade),
  }
}

function normalizeCustomerActivityRow(row) {
  return {
    id: Number(row.id ?? 0),
    clienteId: Number(row.cliente_id ?? 0),
    tipo: String(row.tipo ?? ''),
    descricao: String(row.descricao ?? ''),
    data: String(row.data ?? ''),
    evento: String(row.evento ?? ''),
    sistemaNome: String(row.sistema_nome ?? ''),
    modulo: String(row.modulo ?? ''),
    responsavel: String(row.responsavel ?? ''),
    processoNome: String(row.processo_nome ?? ''),
    observacoes: String(row.observacoes ?? ''),
  }
}

function normalizeStatusReportPhase(value) {
  const phase = String(value || '').trim().toLowerCase()
  return STATUS_REPORT_PHASES.includes(phase) ? phase : 'pending'
}

function normalizeStatusReportHistoryTicket(ticket) {
  const data = ticket && typeof ticket === 'object' && !Array.isArray(ticket)
    ? ticket
    : {}

  return {
    ticketKey: String(data.ticketKey ?? '').trim(),
    ticketId: String(data.ticketId ?? '').trim(),
    protocol: String(data.protocol ?? '').trim(),
    subject: String(data.subject ?? '').trim(),
    organizationName: String(data.organizationName ?? '').trim(),
    sourceStatus: String(data.sourceStatus ?? '').trim(),
    sourceSituation: String(data.sourceSituation ?? '').trim(),
    reportStatus: String(data.reportStatus ?? '').trim(),
    reportPhase: normalizeStatusReportPhase(data.reportPhase),
  }
}

function normalizeCustomerStatusReportHistoryRow(row) {
  const ticketsRaw = Array.isArray(row.tickets_json) ? row.tickets_json : []
  const tickets = ticketsRaw
    .map(normalizeStatusReportHistoryTicket)
    .filter((ticket) => ticket.ticketKey || ticket.protocol || ticket.ticketId || ticket.subject)

  return {
    id: Number(row.id ?? 0),
    clientId: Number(row.cliente_id ?? 0),
    createdByUsername: String(row.created_by_username ?? ''),
    createdByDisplayName: String(row.created_by_display_name ?? ''),
    sentAt: String(row.sent_at ?? row.created_at ?? ''),
    totalTickets: Number(row.total_tickets ?? tickets.length),
    tickets,
  }
}

function parseCustomerClientPayload(payload) {
  const payloadAsObject = payload && typeof payload === 'object' ? payload : {}
  const organizations = normalizeOrganizationIds(payloadAsObject.organizations ?? payloadAsObject.partnerOrganizations)

  return {
    nome: String(payload.nome ?? '').trim(),
    cnpj: String(payload.cnpj ?? '').trim(),
    segmento: String(payload.segmento ?? '').trim(),
    cidade: String(payload.cidade ?? '').trim(),
    status: normalizeCustomerClientStatus(payload.status),
    organizations: organizations.join(','),
    data_inicio: normalizeDateInput(String(payload.dataInicio ?? '')) || null,
    fonte: normalizeCustomerClientFonte(payload.fonte),
    // campos do cadastro do Faturamento; quem não os envia não os apaga
    ...(payload.nomeRelatorio === undefined ? {} : { nome_relatorio: String(payload.nomeRelatorio).trim() }),
    ...(payload.sigla === undefined ? {} : { sigla: String(payload.sigla).trim() }),
    ...(payload.contato === undefined ? {} : { contato: String(payload.contato).trim() }),
    ...(payload.emailContato === undefined ? {} : { email_contato: String(payload.emailContato).trim() }),
  }
}

function validateCustomerClientPayload(parsed) {
  if (!parsed.nome) {
    throw new Error('Nome do cliente obrigatorio.')
  }
}

function parseCustomerContactPayload(payload) {
  return {
    nome: String(payload.nome ?? '').trim(),
    cliente_id: parseCustomerHubIdInput(payload.clienteId, 'cliente'),
    cargo: String(payload.cargo ?? '').trim(),
    departamento: String(payload.departamento ?? '').trim(),
    email: String(payload.email ?? '').trim(),
    telefone: String(payload.telefone ?? '').trim(),
    tipo: normalizeCustomerContactType(payload.tipo),
  }
}

function validateCustomerContactPayload(parsed) {
  if (!parsed.nome) {
    throw new Error('Nome do contato obrigatorio.')
  }
}

function parseCustomerSystemPayload(payload) {
  const rawContatoId = payload.contatoId
  const contatoIdText = String(rawContatoId ?? '').trim()

  return {
    produto: String(payload.produto ?? '').trim(),
    cliente_id: parseCustomerHubIdInput(payload.clienteId, 'cliente'),
    modulo: String(payload.modulo ?? '').trim(),
    versao: String(payload.versao ?? '').trim(),
    contato_id: contatoIdText ? parseCustomerHubIdInput(rawContatoId, 'contato') : null,
    integracoes: String(payload.integracoes ?? '').trim(),
    responsavel: String(payload.responsavel ?? '').trim(),
    observacoes: String(payload.observacoes ?? '').trim(),
  }
}

function validateCustomerSystemPayload(parsed) {
  if (!parsed.produto) {
    throw new Error('Produto/Sistema obrigatorio.')
  }
}

function parseCustomerAccessPayload(payload) {
  return {
    cliente_id: parseCustomerHubIdInput(payload.clienteId, 'cliente'),
    tipo: normalizeCustomerAccessType(payload.tipo),
    nome: String(payload.nome ?? '').trim(),
    endereco: String(payload.endereco ?? '').trim(),
    usuario: String(payload.usuario ?? '').trim(),
    senha: String(payload.senha ?? '').trim(),
    observacoes: String(payload.observacoes ?? '').trim(),
    particular: payload.particular === true,
  }
}

function validateCustomerAccessPayload(parsed) {
  if (!parsed.nome) {
    throw new Error('Nome do acesso obrigatorio.')
  }
}

function parseCustomerProcessPayload(payload) {
  return {
    cliente_id: parseCustomerHubIdInput(payload.clienteId, 'cliente'),
    nome: String(payload.nome ?? '').trim(),
    descricao: String(payload.descricao ?? '').trim(),
    criado_em: normalizeDateInput(String(payload.criadoEm ?? '')) || new Date().toISOString().slice(0, 10),
    sistema_nome: String(payload.sistemaNome ?? '').trim(),
    modulo: String(payload.modulo ?? '').trim(),
    responsavel: String(payload.responsavel ?? '').trim(),
    detalhamento: String(payload.detalhamento ?? '').trim(),
    observacoes: String(payload.observacoes ?? '').trim(),
    periodicidade: normalizeCustomerProcessPeriodicity(payload.periodicidade),
    criticidade: normalizeCustomerProcessCriticality(payload.criticidade),
  }
}

function validateCustomerProcessPayload(parsed) {
  if (!parsed.nome) {
    throw new Error('Nome do processo obrigatorio.')
  }
}

function parseCustomerActivityPayload(payload) {
  return {
    cliente_id: parseCustomerHubIdInput(payload.clienteId, 'cliente'),
    tipo: String(payload.tipo ?? '').trim() || 'Atividade',
    descricao: String(payload.descricao ?? '').trim(),
    data: normalizeDateInput(String(payload.data ?? '')) || new Date().toISOString().slice(0, 10),
    evento: String(payload.evento ?? '').trim(),
    sistema_nome: String(payload.sistemaNome ?? '').trim(),
    modulo: String(payload.modulo ?? '').trim(),
    responsavel: String(payload.responsavel ?? '').trim(),
    processo_nome: String(payload.processoNome ?? '').trim(),
    observacoes: String(payload.observacoes ?? '').trim(),
  }
}

function validateCustomerActivityPayload(parsed) {
  if (!parsed.descricao) {
    throw new Error('Descricao da atividade obrigatoria.')
  }
}

function parseCustomerStatusReportHistoryPayload(payload) {
  const source = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? payload
    : {}
  const sentAtRaw = String(source.sentAt ?? '').trim()

  const ticketsInput = Array.isArray(source.tickets) ? source.tickets : []
  const tickets = ticketsInput
    .map(normalizeStatusReportHistoryTicket)
    .filter((ticket) => ticket.ticketKey || ticket.protocol || ticket.ticketId || ticket.subject)

  return {
    cliente_id: parseCustomerHubIdInput(source.clientId, 'cliente'),
    sent_at: sentAtRaw || new Date().toISOString(),
    tickets_json: tickets,
    total_tickets: tickets.length,
  }
}

function validateCustomerStatusReportHistoryPayload(parsed) {
  if (!Array.isArray(parsed.tickets_json) || parsed.tickets_json.length === 0) {
    throw new Error('Informe ao menos um ticket enviado para gravar o historico.')
  }
}

async function listCustomerClients() {
  const { client, customerClientsTable } = getSupabaseClient()
  const { data: rows, error } = await client
    .from(customerClientsTable)
    .select('id, nome, cnpj, segmento, cidade, status, organizations, data_inicio, fonte, nome_relatorio, sigla, contato, email_contato, created_at')
    .order('nome', { ascending: true })

  if (error) throw new Error(error.message)
  return (rows || []).map(normalizeCustomerClientRow)
}

// O banco mantém este cadastro igual ao do Faturamento Visitor (scripts/supabase-clientes-unificados.sql).
async function createCustomerClient(payload) {
  const parsed = parseCustomerClientPayload(payload)
  validateCustomerClientPayload(parsed)

  const { client, customerClientsTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(customerClientsTable)
    .insert(parsed)
    .select('id, nome, cnpj, segmento, cidade, status, organizations, data_inicio, fonte, nome_relatorio, sigla, contato, email_contato')
    .single()

  if (error) throw new Error(error.message)
  return normalizeCustomerClientRow(row)
}

async function updateCustomerClient(id, payload) {
  const parsed = parseCustomerClientPayload(payload)
  validateCustomerClientPayload(parsed)

  const { client, customerClientsTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(customerClientsTable)
    .update(parsed)
    .eq('id', id)
    .select('id, nome, cnpj, segmento, cidade, status, organizations, data_inicio, fonte, nome_relatorio, sigla, contato, email_contato')
    .single()

  if (error) throw new Error(error.message)
  return normalizeCustomerClientRow(row)
}

async function deleteCustomerClient(id) {
  const { client, customerClientsTable } = getSupabaseClient()
  const { error } = await client
    .from(customerClientsTable)
    .delete()
    .eq('id', id)

  if (error) throw new Error(error.message)
}

async function listCustomerContacts(clientId) {
  const { client, customerContactsTable } = getSupabaseClient()
  let query = client
    .from(customerContactsTable)
    .select('id, nome, cliente_id, cargo, departamento, email, telefone, tipo, created_at')
    .order('nome', { ascending: true })

  if (clientId) {
    query = query.eq('cliente_id', clientId)
  }

  const { data: rows, error } = await query
  if (error) throw new Error(error.message)
  return (rows || []).map(normalizeCustomerContactRow)
}

async function createCustomerContact(payload) {
  const parsed = parseCustomerContactPayload(payload)
  validateCustomerContactPayload(parsed)

  const { client, customerContactsTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(customerContactsTable)
    .insert(parsed)
    .select('id, nome, cliente_id, cargo, departamento, email, telefone, tipo')
    .single()

  if (error) throw new Error(error.message)
  return normalizeCustomerContactRow(row)
}

async function updateCustomerContact(id, payload) {
  const parsed = parseCustomerContactPayload(payload)
  validateCustomerContactPayload(parsed)

  const { client, customerContactsTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(customerContactsTable)
    .update(parsed)
    .eq('id', id)
    .select('id, nome, cliente_id, cargo, departamento, email, telefone, tipo')
    .single()

  if (error) throw new Error(error.message)
  return normalizeCustomerContactRow(row)
}

async function deleteCustomerContact(id) {
  const { client, customerContactsTable } = getSupabaseClient()
  const { error } = await client
    .from(customerContactsTable)
    .delete()
    .eq('id', id)

  if (error) throw new Error(error.message)
}

async function listCustomerSystems(clientId) {
  const { client, customerSystemsTable } = getSupabaseClient()
  let query = client
    .from(customerSystemsTable)
    .select('id, produto, cliente_id, modulo, versao, contato_id, integracoes, responsavel, observacoes, created_at')
    .order('produto', { ascending: true })

  if (clientId) {
    query = query.eq('cliente_id', clientId)
  }

  const { data: rows, error } = await query
  if (error) throw new Error(error.message)
  return (rows || []).map(normalizeCustomerSystemRow)
}

async function createCustomerSystem(payload) {
  const parsed = parseCustomerSystemPayload(payload)
  validateCustomerSystemPayload(parsed)

  const { client, customerSystemsTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(customerSystemsTable)
    .insert(parsed)
    .select('id, produto, cliente_id, modulo, versao, contato_id, integracoes, responsavel, observacoes')
    .single()

  if (error) throw new Error(error.message)
  return normalizeCustomerSystemRow(row)
}

async function updateCustomerSystem(id, payload) {
  const parsed = parseCustomerSystemPayload(payload)
  validateCustomerSystemPayload(parsed)

  const { client, customerSystemsTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(customerSystemsTable)
    .update(parsed)
    .eq('id', id)
    .select('id, produto, cliente_id, modulo, versao, contato_id, integracoes, responsavel, observacoes')
    .single()

  if (error) throw new Error(error.message)
  return normalizeCustomerSystemRow(row)
}

async function deleteCustomerSystem(id) {
  const { client, customerSystemsTable } = getSupabaseClient()
  const { error } = await client
    .from(customerSystemsTable)
    .delete()
    .eq('id', id)

  if (error) throw new Error(error.message)
}

async function listCustomerAccesses(clientId, scope) {
  const { client, customerAccessesTable } = getSupabaseClient()
  let query = client
    .from(customerAccessesTable)
    .select('id, cliente_id, tipo, nome, endereco, usuario, senha, observacoes, particular, created_by_username, created_at')
    .order('nome', { ascending: true })

  if (clientId) {
    query = query.eq('cliente_id', clientId)
  }

  const { data: rows, error } = await query
  if (error) throw new Error(error.message)

  const normalizedRows = (rows || []).map(normalizeCustomerAccessRow)
  if (!scope?.username) {
    return normalizedRows.filter((item) => !item.particular)
  }

  return normalizedRows.filter((item) => !item.particular || item.createdByUsername === scope.username)
}

async function createCustomerAccess(payload, scope) {
  const parsed = parseCustomerAccessPayload(payload)
  validateCustomerAccessPayload(parsed)
  if (!scope?.username) {
    throw new Error('Usuario de sessao nao informado.')
  }

  parsed.created_by_username = scope.username

  const { client, customerAccessesTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(customerAccessesTable)
    .insert(parsed)
    .select('id, cliente_id, tipo, nome, endereco, usuario, senha, observacoes, particular, created_by_username')
    .single()

  if (error) throw new Error(error.message)
  return normalizeCustomerAccessRow(row)
}

async function updateCustomerAccess(id, payload, scope) {
  const parsed = parseCustomerAccessPayload(payload)
  validateCustomerAccessPayload(parsed)
  if (!scope?.username) {
    throw new Error('Usuario de sessao nao informado.')
  }

  const { client, customerAccessesTable } = getSupabaseClient()
  const { data: currentRow, error: currentError } = await client
    .from(customerAccessesTable)
    .select('id, particular, created_by_username')
    .eq('id', id)
    .maybeSingle()

  if (currentError) throw new Error(currentError.message)
  if (!currentRow) throw new Error('Acesso nao encontrado.')

  if (currentRow.particular === true && String(currentRow.created_by_username ?? '') !== scope.username) {
    throw new Error('Acesso negado: apenas o criador pode alterar este acesso particular.')
  }

  const updatePayload = { ...parsed }
  if (parsed.particular === true && !String(currentRow.created_by_username ?? '').trim()) {
    updatePayload.created_by_username = scope.username
  }

  const { data: row, error } = await client
    .from(customerAccessesTable)
    .update(updatePayload)
    .eq('id', id)
    .select('id, cliente_id, tipo, nome, endereco, usuario, senha, observacoes, particular, created_by_username')
    .single()

  if (error) throw new Error(error.message)
  return normalizeCustomerAccessRow(row)
}

async function deleteCustomerAccess(id, scope) {
  const { client, customerAccessesTable } = getSupabaseClient()

  const { data: currentRow, error: currentError } = await client
    .from(customerAccessesTable)
    .select('id, particular, created_by_username')
    .eq('id', id)
    .maybeSingle()

  if (currentError) throw new Error(currentError.message)
  if (!currentRow) throw new Error('Acesso nao encontrado.')

  if (currentRow.particular === true && String(currentRow.created_by_username ?? '') !== String(scope?.username ?? '')) {
    throw new Error('Acesso negado: apenas o criador pode excluir este acesso particular.')
  }

  const { error } = await client
    .from(customerAccessesTable)
    .delete()
    .eq('id', id)

  if (error) throw new Error(error.message)
}

async function listCustomerProcesses(clientId) {
  const { client, customerProcessesTable } = getSupabaseClient()
  let query = client
    .from(customerProcessesTable)
    .select('id, cliente_id, nome, descricao, criado_em, sistema_nome, modulo, responsavel, detalhamento, observacoes, periodicidade, criticidade, created_at')
    .order('criado_em', { ascending: false })
    .order('id', { ascending: false })

  if (clientId) {
    query = query.eq('cliente_id', clientId)
  }

  const { data: rows, error } = await query
  if (error) throw new Error(error.message)
  return (rows || []).map(normalizeCustomerProcessRow)
}

async function createCustomerProcess(payload) {
  const parsed = parseCustomerProcessPayload(payload)
  validateCustomerProcessPayload(parsed)

  const { client, customerProcessesTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(customerProcessesTable)
    .insert(parsed)
    .select('id, cliente_id, nome, descricao, criado_em, sistema_nome, modulo, responsavel, detalhamento, observacoes, periodicidade, criticidade')
    .single()

  if (error) throw new Error(error.message)
  return normalizeCustomerProcessRow(row)
}

async function updateCustomerProcess(id, payload) {
  const parsed = parseCustomerProcessPayload(payload)
  validateCustomerProcessPayload(parsed)

  const { client, customerProcessesTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(customerProcessesTable)
    .update(parsed)
    .eq('id', id)
    .select('id, cliente_id, nome, descricao, criado_em, sistema_nome, modulo, responsavel, detalhamento, observacoes, periodicidade, criticidade')
    .single()

  if (error) throw new Error(error.message)
  return normalizeCustomerProcessRow(row)
}

async function deleteCustomerProcess(id) {
  const { client, customerProcessesTable } = getSupabaseClient()
  const { error } = await client
    .from(customerProcessesTable)
    .delete()
    .eq('id', id)

  if (error) throw new Error(error.message)
}

async function listCustomerActivities(clientId) {
  const { client, customerActivitiesTable } = getSupabaseClient()
  let query = client
    .from(customerActivitiesTable)
    .select('id, cliente_id, tipo, descricao, data, evento, sistema_nome, modulo, responsavel, processo_nome, observacoes, created_at')
    .order('data', { ascending: false })
    .order('id', { ascending: false })

  if (clientId) {
    query = query.eq('cliente_id', clientId)
  }

  const { data: rows, error } = await query
  if (error) throw new Error(error.message)
  return (rows || []).map(normalizeCustomerActivityRow)
}

async function createCustomerActivity(payload) {
  const parsed = parseCustomerActivityPayload(payload)
  validateCustomerActivityPayload(parsed)

  const { client, customerActivitiesTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(customerActivitiesTable)
    .insert(parsed)
    .select('id, cliente_id, tipo, descricao, data, evento, sistema_nome, modulo, responsavel, processo_nome, observacoes')
    .single()

  if (error) throw new Error(error.message)
  return normalizeCustomerActivityRow(row)
}

async function updateCustomerActivity(id, payload) {
  const parsed = parseCustomerActivityPayload(payload)
  validateCustomerActivityPayload(parsed)

  const { client, customerActivitiesTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(customerActivitiesTable)
    .update(parsed)
    .eq('id', id)
    .select('id, cliente_id, tipo, descricao, data, evento, sistema_nome, modulo, responsavel, processo_nome, observacoes')
    .single()

  if (error) throw new Error(error.message)
  return normalizeCustomerActivityRow(row)
}

async function deleteCustomerActivity(id) {
  const { client, customerActivitiesTable } = getSupabaseClient()
  const { error } = await client
    .from(customerActivitiesTable)
    .delete()
    .eq('id', id)

  if (error) throw new Error(error.message)
}

async function listCustomerStatusReportHistory(clientId, limit = 10) {
  const { client, customerStatusReportHistoryTable } = getSupabaseClient()
  const safeLimit = Number.isFinite(Number(limit)) && Number(limit) > 0
    ? Math.min(50, Math.floor(Number(limit)))
    : 10

  const { data: rows, error } = await client
    .from(customerStatusReportHistoryTable)
    .select('id, cliente_id, created_by_username, created_by_display_name, sent_at, total_tickets, tickets_json, created_at')
    .eq('cliente_id', clientId)
    .order('sent_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(safeLimit)

  if (error) throw new Error(error.message)
  return (rows || []).map(normalizeCustomerStatusReportHistoryRow)
}

async function createCustomerStatusReportHistory(payload, scope) {
  if (!scope?.username) {
    throw new Error('Usuario de sessao nao informado.')
  }

  const parsed = parseCustomerStatusReportHistoryPayload(payload)
  validateCustomerStatusReportHistoryPayload(parsed)

  const insertPayload = {
    ...parsed,
    created_by_username: scope.username,
    created_by_display_name: String(scope.displayName || '').trim(),
  }

  const { client, customerStatusReportHistoryTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(customerStatusReportHistoryTable)
    .insert(insertPayload)
    .select('id, cliente_id, created_by_username, created_by_display_name, sent_at, total_tickets, tickets_json, created_at')
    .single()

  if (error) throw new Error(error.message)
  return normalizeCustomerStatusReportHistoryRow(row)
}

async function getCustomerHubBootstrap(scope) {
  const [clientes, contatos, acessos, sistemas, processos, atividades] = await Promise.all([
    listCustomerClients(),
    listCustomerContacts(),
    listCustomerAccesses(null, scope),
    listCustomerSystems(),
    listCustomerProcesses(),
    listCustomerActivities(),
  ])

  return {
    // Backward-compatible payload: frontend uses English keys today.
    clients: clientes,
    contacts: contatos,
    accesses: acessos,
    systems: sistemas,
    processes: processos,
    activities: atividades,
    clientes,
    contatos,
    acessos,
    sistemas,
    processos,
    atividades,
  }
}

const TOMTICKET_OPEN_SITUATIONS = '0,1,2,3,6,7,8,9,10,11'
const STATUS_REPORT_TICKETS_CACHE_TTL_MS = 30_000
const statusReportTicketsCache = new Map()

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function normalizeTomTicketComparableText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase()
}

function parseLinkedTomTicketOrganizationIds(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return []

  const normalized = raw
    .replace(/\r?\n/g, ',')
    .replace(/[;|]/g, ',')

  const ids = normalized
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const bracketMatch = item.match(/\[([^\]]+)\]/)
      return bracketMatch?.[1]?.trim() || item
    })

  return Array.from(new Set(ids))
}

function normalizeCustomerStatusReportTicket(ticket) {
  const extractString = (value) => {
    if (value == null) return ''
    if (typeof value === 'object' && !Array.isArray(value)) {
      const objectValue = value
      const candidate = objectValue.name ?? objectValue.label ?? objectValue.description ?? objectValue.title ?? objectValue.id
      return String(candidate ?? '').trim()
    }
    return String(value).trim()
  }

  const readNested = (value, path) => {
    let current = value
    for (const segment of path) {
      if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined
      current = current[segment]
    }
    return current
  }

  const pickFirst = (...values) => {
    for (const value of values) {
      const parsed = extractString(value)
      if (parsed) return parsed
    }
    return ''
  }

  const customer = ticket.customer && typeof ticket.customer === 'object' ? ticket.customer : null
  const organization = ticket.organization && typeof ticket.organization === 'object' ? ticket.organization : null

  return {
    id: pickFirst(ticket.id, ticket.ticket_id, ticket.ticketId, ticket.id_ticket, ticket.idTicket, ticket.ticket_hash, ticket.hash, readNested(ticket, ['ticket', 'id']), readNested(ticket, ['data', 'id'])),
    organizationId: pickFirst(organization?.id, ticket.organization_id, ticket.id_organization, ticket.organizationId, ticket.org_id),
    protocol: pickFirst(ticket.protocol, ticket.ticket_protocol, ticket.number, ticket.protocolo),
    subject: pickFirst(ticket.subject, ticket.title, ticket.assunto),
    department: pickFirst(ticket.department_name, ticket.department, ticket.queue_name, ticket.group_name),
    client: pickFirst(customer?.name, ticket.customer_name, ticket.client_name, ticket.requester_name, ticket.user_name),
    status: pickFirst(ticket.status_name, ticket.status, ticket.status_label),
    situation: pickFirst(ticket.situation_name, ticket.situation, ticket.state_name),
    organizationName: pickFirst(organization?.name, ticket.organization_name, ticket.org_name, ticket.company_name),
    createdAt: pickFirst(ticket.creation_date, ticket.created_at, ticket.created, ticket.created_date, ticket.opened_at, ticket.date_create),
    updatedAt: pickFirst(ticket.updated_at, ticket.updated, ticket.last_update, ticket.date_update),
  }
}

function ticketMatchesCustomer(ticket, customerName) {
  const needle = normalizeTomTicketComparableText(customerName)
  if (!needle) return false

  const haystack = normalizeTomTicketComparableText([
    ticket.client,
    ticket.organizationName,
    ticket.subject,
    ticket.department,
    ticket.status,
    ticket.situation,
  ].filter(Boolean).join(' '))

  if (!haystack) return false
  if (haystack.includes(needle) || needle.includes(haystack)) return true

  const tokens = needle.split(/\s+/).filter((token) => token.length >= 3)
  return tokens.some((token) => haystack.includes(token))
}

function isTomTicketFinalized(ticket) {
  const rawSituation = String(ticket.situation ?? '').trim()
  if (rawSituation === '5') {
    return true
  }

  const normalizedSituation = normalizeTomTicketComparableText(ticket.situation)
  return normalizedSituation === 'finalizado'
}

function parseTomTicketDate(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return null

  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return null
  return parsed
}

function isExcludedFromStatusReport(ticket) {
  const marker = 'sustentacao continuada'
  const haystack = normalizeTomTicketComparableText([
    ticket.subject,
    ticket.department,
    ticket.client,
    ticket.organizationName,
    ticket.status,
    ticket.situation,
  ].filter(Boolean).join(' '))

  return haystack.includes(marker)
}

function getStatusReportTicketMatchKey(ticket) {
  return [
    String(ticket.id || '').trim(),
    String(ticket.protocol || '').trim(),
    String(ticket.subject || '').trim().toLowerCase(),
    String(ticket.organizationId || '').trim(),
  ].join('|')
}

async function listOpenTicketHubTicketsForUsername(username, situationFilter = TOMTICKET_OPEN_SITUATIONS, organizationIds = null) {
  const userAccess = await getTicketHubUserAccessByUsername(username)
  if (!TOMTICKET_API_TOKEN) {
    throw new Error('Token TomTicket não configurado no servidor.')
  }

  const requestedOrganizationIds = Array.isArray(organizationIds)
    ? normalizeOrganizationIds(organizationIds)
    : []
  const userOrganizationIds = normalizeOrganizationIds(userAccess.organizations)
  const allowedOrganizationIds = new Set(userOrganizationIds)
  const scopedOrganizationIds = requestedOrganizationIds.length
    ? (userAccess.isVisitor
      ? requestedOrganizationIds
      : requestedOrganizationIds.filter((organizationId) => allowedOrganizationIds.has(organizationId)))
    : userOrganizationIds

  const cacheOrganizations = requestedOrganizationIds.length
    ? [...scopedOrganizationIds].sort((a, b) => String(a).localeCompare(String(b)))
    : (userAccess.isVisitor
      ? ['*visitor*']
      : [...userOrganizationIds].sort((a, b) => String(a).localeCompare(String(b))))
  const cacheKey = JSON.stringify({
    username,
    organizations: cacheOrganizations,
    situationFilter: String(situationFilter ?? ''),
  })
  const cachedEntry = statusReportTicketsCache.get(cacheKey)
  if (cachedEntry && (Date.now() - Number(cachedEntry.createdAt ?? 0)) < STATUS_REPORT_TICKETS_CACHE_TTL_MS) {
    return cachedEntry.tickets
  }

  const maxTomTicketPagesRaw = Number(process.env.TOMTICKET_STATUS_REPORT_MAX_PAGES || '1000')
  const maxTomTicketPages = Number.isFinite(maxTomTicketPagesRaw) && maxTomTicketPagesRaw > 0
    ? Math.floor(maxTomTicketPagesRaw)
    : 1000
  const headers = {
    'Authorization': `Bearer ${TOMTICKET_API_TOKEN}`,
    'Content-Type': 'application/json',
  }

  const fetchTomTicketList = async (organizationId = '', page = 1, sit = situationFilter) => {
    const url = new URL(`${TOMTICKET_API_BASE_URL}/ticket/list`)
    url.searchParams.set('page', String(page))
    if (organizationId) {
      url.searchParams.set('organization_id', organizationId)
    }
    const finalUrl = sit ? `${url.toString()}&situation=${sit}` : url.toString()

    const maxAttempts = 3
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const response = await fetch(finalUrl, { method: 'GET', headers })

      if (response.status === 429) {
        if (attempt === maxAttempts) {
          throw new Error('TomTicket atingiu limite de requisições (429). Tente novamente em alguns segundos.')
        }

        const retryAfterRaw = Number(response.headers.get('retry-after') || '')
        const retryAfterMs = Number.isFinite(retryAfterRaw) && retryAfterRaw > 0
          ? retryAfterRaw * 1000
          : attempt * 900
        await waitMs(retryAfterMs)
        continue
      }

      if (!response.ok) {
        const detail = await response.text()
        throw new Error(detail || `Erro ${response.status} na API TomTicket.`)
      }

      return response.json()
    }

    throw new Error('Falha ao consultar chamados no TomTicket.')
  }

  const fetchTomTicketListAllPages = async (organizationId = '', sit = situationFilter) => {
    const mapByKey = new Map()
    let repeatedPagesWithoutNewItems = 0

    for (let page = 1; page <= maxTomTicketPages; page += 1) {
      let data
      try {
        data = await fetchTomTicketList(organizationId, page, sit)
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error ?? '')
        if (/page not found/i.test(detail) || /"errorcode"\s*:\s*404/i.test(detail)) {
          break
        }
        throw error
      }

      const items = extractTomTicketTickets(data)
      if (!items.length) break

      let addedInPage = 0
      for (const item of items) {
        const key = JSON.stringify(item)
        if (!mapByKey.has(key)) {
          mapByKey.set(key, item)
          addedInPage += 1
        }
      }

      if (addedInPage === 0) {
        repeatedPagesWithoutNewItems += 1
      } else {
        repeatedPagesWithoutNewItems = 0
      }

      if (repeatedPagesWithoutNewItems >= 2) break
    }

    return Array.from(mapByKey.values())
  }

  let tickets = []
  try {
    if (!requestedOrganizationIds.length && userAccess.isVisitor) {
      tickets = await fetchTomTicketListAllPages('', situationFilter)
    } else if (!scopedOrganizationIds.length) {
      tickets = []
    } else {
      const mapByKey = new Map()
      for (const organizationId of scopedOrganizationIds) {
        try {
          const items = await fetchTomTicketListAllPages(organizationId, situationFilter)
          for (const item of items) {
            const key = JSON.stringify(item)
            if (!mapByKey.has(key)) {
              mapByKey.set(key, item)
            }
          }
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error ?? '')
          if (/organization not found/i.test(detail)) {
            continue
          }
          throw error
        }
      }
      tickets = Array.from(mapByKey.values())
    }
  } catch (error) {
    if (cachedEntry?.tickets) {
      return cachedEntry.tickets
    }
    throw error
  }

  const normalizedTickets = tickets.map(normalizeCustomerStatusReportTicket)
  statusReportTicketsCache.set(cacheKey, {
    createdAt: Date.now(),
    tickets: normalizedTickets,
  })

  return normalizedTickets
}

const SYSTEM_PROMPT = `Voce e um especialista em recrutamento e selecao de RH. Analise o curriculo fornecido em relacao a descricao da vaga e retorne SOMENTE um objeto JSON valido, sem texto adicional, com exatamente esta estrutura:
{
  "score": <inteiro de 0 a 100 representando a aderencia geral do candidato a vaga>,
  "resumo": "<2 a 3 frases em portugues descrevendo o perfil do candidato e seu grau de adequacao a vaga>",
  "pontos_fortes": ["<ponto forte relevante para a vaga>", ...],
  "lacunas": ["<gap ou requisito nao atendido>", ...],
  "habilidades_encontradas": ["<habilidade/tecnologia/requisito presente no curriculo>", ...],
  "habilidades_ausentes": ["<habilidade/tecnologia/requisito da vaga nao encontrado no curriculo>", ...]
}
Seja objetivo e preciso. Limite pontos_fortes e lacunas a no maximo 4 itens cada. Limite habilidades a no maximo 12 itens cada.`

const DATA_COMPARISON_SYSTEM_PROMPT = `Voce e um especialista em reconciliacao de dados financeiros. Recebera um resumo de comparacao entre arquivo base e arquivos comparados, focado em itens ausentes no arquivo comparado.
Retorne SOMENTE um objeto JSON valido, sem texto adicional, com exatamente esta estrutura:
{
  "resumoGeral": "<resumo em portugues com foco no impacto dos itens ausentes>",
  "arquivos": [
    {
      "comparedFile": "<nome do arquivo comparado>",
      "diagnosis": "<diagnostico objetivo da causa provavel das ausencias>",
      "missingCount": <numero de itens ausentes>,
      "missingValueTotal": <valor total ausente em numero>,
      "topMissingKeys": ["<ate 8 chaves mais criticas>"],
      "recommendations": ["<acoes praticas de correcao>"]
    }
  ],
  "alertas": ["<riscos ou inconsistencias de alto impacto>"],
  "planoAcao": ["<passo 1>", "<passo 2>"]
}
Regras:
- Foco principal: identificar e explicar o que existe no base e esta ausente no comparado.
- Seja direto e acionavel.
- recommendations com no maximo 5 itens por arquivo.
- alertas com no maximo 8 itens.
- planoAcao com no maximo 8 passos.`

app.use((req, res, next) => {
  const requestOrigin = String(req.headers.origin || '')
  const allowedOrigin = getCorsOrigin(requestOrigin)

  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin)
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-admin-user, x-user, x-user-display')
  res.setHeader('Access-Control-Expose-Headers', 'x-auth-token, x-auth-expired')

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204)
  }

  return next()
})

const autenticacao = criarAutenticacao({
  obterSegredo: () => segredoDoToken(process.env),
  async buscarUsuario(username) {
    const { client, usersTable } = getSupabaseClient()
    const { data: row, error } = await client
      .from(usersTable)
      .select('username, password, display_name, is_active, allowed_menus')
      .eq('username', username)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return row && {
      username: String(row.username ?? ''),
      displayName: String(row.display_name ?? ''),
      password: String(row.password ?? ''),
      isActive: Boolean(row.is_active),
      menus: menusDoUsuario(row.username, row.allowed_menus),
    }
  },
})

// Todas as rotas abaixo exigem o token de login, menos /api/health e /api/auth/login.
// Fica antes da leitura do corpo: quem não entrou não consegue nem enviar arquivos.
app.use(autenticacao.exigirLogin)
app.use(exigirMenu)
app.use(express.json({ limit: '40mb' }))

app.get('/api/health', (_req, res) => {
  const configured = Boolean(process.env.GITHUB_MODELS_TOKEN)
  const supabaseStatus = validateSupabaseConfig()
  res.json({
    status: configured ? 'ok' : 'missing_token',
    provider: 'github-models',
    model: process.env.GITHUB_MODELS_MODEL || 'gpt-4o-mini',
    estimativas: supabaseStatus.missing.length
      ? `missing:${supabaseStatus.missing.join(',')}`
      : 'ok',
  })
})

app.get('/api/estimativas', async (_req, res) => {
  try {
    const items = await listEstimates()
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar estimativas: ${detail}` })
  }
})

app.get('/api/daily-activities', async (req, res) => {
  try {
    const scope = getDailyActivityScopeFromRequest(req)
    const items = await listDailyActivities(scope)
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /sessao nao informado|acesso negado/i.test(detail) ? 403 : 500
    return res.status(status).json({ error: `Falha ao buscar apontamentos: ${detail}` })
  }
})

app.post('/api/daily-activities', async (req, res) => {
  try {
    const scope = getDailyActivityScopeFromRequest(req)
    const item = await createDailyActivity(req.body || {}, scope)
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /sessao nao informado|acesso negado/i.test(detail) ? 403 : 400
    return res.status(status).json({ error: `Falha ao salvar apontamento: ${detail}` })
  }
})

app.put('/api/daily-activities/:id', async (req, res) => {
  try {
    const scope = getDailyActivityScopeFromRequest(req)
    const id = parseDailyActivityIdInput(req.params.id)
    const item = await updateDailyActivity(id, req.body || {}, scope)
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /sessao nao informado|acesso negado/i.test(detail) ? 403 : 400
    return res.status(status).json({ error: `Falha ao atualizar apontamento: ${detail}` })
  }
})

app.delete('/api/daily-activities/:id', async (req, res) => {
  try {
    const scope = getDailyActivityScopeFromRequest(req)
    const id = parseDailyActivityIdInput(req.params.id)
    await deleteDailyActivity(id, scope)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /sessao nao informado|acesso negado/i.test(detail) ? 403 : 500
    return res.status(status).json({ error: `Falha ao excluir apontamento: ${detail}` })
  }
})

app.post('/api/auth/login', async (req, res) => {
  try {
    const username = String(req.body?.username || '').trim().toLowerCase()
    const password = String(req.body?.password || '')
    autenticacao.limite.conferir(username)
    let acesso
    try {
      acesso = await authenticateUser(username, password)
    } catch (error) {
      if (/invalidos/i.test(error instanceof Error ? error.message : '')) autenticacao.limite.falhou(username)
      throw error
    }
    autenticacao.limite.acertou(username)
    autenticacao.esquecer()
    res.set('Cache-Control', 'no-store')
    return res.json({ ok: true, user: acesso.user, token: autenticacao.emitir(acesso.user.username, acesso.senhaGuardada) })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(error instanceof ErroLogin ? error.status : 401).json({ error: detail })
  }
})

app.get('/api/auth/me', async (req, res) => {
  try {
    const usernameHeader = req.headers['x-user']
    const raw = Array.isArray(usernameHeader) ? usernameHeader[0] : usernameHeader
    const username = String(raw || '').trim().toLowerCase()

    if (!username) {
      return res.status(400).json({ error: 'Usuario nao informado.' })
    }

    const { client, usersTable } = getSupabaseClient()

    if (isVisitorAdminUser(username)) {
      return res.json({
        ok: true,
        allowedMenus: Array.from(new Set([...MENU_KEYS, 'user-admin'])),
        centralServicosResourceScope: 'all',
      })
    }

    const { data: row, error } = await client
      .from(usersTable)
      .select('is_active, allowed_menus, central_servicos_resource_scope')
      .eq('username', username)
      .maybeSingle()

    if (error) throw new Error(error.message)
    if (!row || !row.is_active) {
      return res.status(403).json({ error: 'Usuario inativo ou nao encontrado.' })
    }

    return res.json({
      ok: true,
      allowedMenus: normalizeMenuPermissions(row.allowed_menus),
      centralServicosResourceScope: CENTRAL_SERVICOS_RESOURCE_SCOPES.includes(String(row.central_servicos_resource_scope ?? ''))
        ? String(row.central_servicos_resource_scope)
        : 'all',
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao obter permissoes: ${detail}` })
  }
})

app.post('/api/auth/change-password', async (req, res) => {
  try {
    const usernameHeader = req.headers['x-user']
    const raw = Array.isArray(usernameHeader) ? usernameHeader[0] : usernameHeader
    const username = String(raw || '').trim().toLowerCase()

    if (!username) {
      return res.status(400).json({ error: 'Usuario nao informado.' })
    }

    const currentPassword = String(req.body?.currentPassword || '')
    const newPassword = String(req.body?.newPassword || '').trim()
    const confirmPassword = String(req.body?.confirmPassword || '').trim()

    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'Nova senha e confirmacao nao conferem.' })
    }

    const senhaGuardada = await changeUserPassword(username, currentPassword, newPassword)
    // a senha nova invalida todas as sessões abertas; esta continua com um token novo
    autenticacao.esquecer()
    res.set('x-auth-token', autenticacao.emitir(username, senhaGuardada))
    return res.json({ ok: true, message: 'Senha alterada com sucesso.' })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /incorreta|nao encontrado|inativo/i.test(detail) ? 401 : 400
    return res.status(status).json({ error: detail })
  }
})

app.get('/api/users', async (req, res) => {
  try {
    assertVisitorAdmin(req)
    const items = await listUsers()
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /acesso negado/i.test(detail) ? 403 : 500
    return res.status(status).json({ error: `Falha ao listar usuarios: ${detail}` })
  }
})

app.post('/api/users', async (req, res) => {
  try {
    assertVisitorAdmin(req)
    const item = await createUser(req.body || {})
    autenticacao.esquecer()
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /acesso negado/i.test(detail) ? 403 : 400
    return res.status(status).json({ error: `Falha ao criar usuario: ${detail}` })
  }
})

app.put('/api/users/:id', async (req, res) => {
  try {
    assertVisitorAdmin(req)
    const id = Number(String(req.params.id || '').trim())
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID do usuario invalido.' })
    }

    const item = await updateUser(id, req.body || {})
    autenticacao.esquecer()
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /acesso negado/i.test(detail) ? 403 : 400
    return res.status(status).json({ error: `Falha ao atualizar usuario: ${detail}` })
  }
})

app.post('/api/data-dictionary/sync', async (req, res) => {
  try {
    const result = await syncDataDictionary(req.body || {})
    return res.json({ ok: true, ...result })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao sincronizar dicionario: ${detail}` })
  }
})

app.get('/api/data-dictionary', async (_req, res) => {
  try {
    const result = await listDataDictionary()
    return res.json(result)
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar dicionario: ${detail}` })
  }
})

app.post('/api/estimativas', async (req, res) => {
  try {
    const item = await createEstimate(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao salvar estimativa: ${detail}` })
  }
})

app.put('/api/estimativas/:id', async (req, res) => {
  try {
    const id = parseEstimateIdInput(req.params.id)

    const item = await updateEstimate(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar estimativa: ${detail}` })
  }
})

app.patch('/api/estimativas/:id/status', async (req, res) => {
  try {
    const id = parseEstimateIdInput(req.params.id)
    const status = req.body?.status

    if (status !== 'pending' && status !== 'sent' && status !== 'cancelled' && status !== 'completed') {
      return res.status(400).json({ error: 'Status invalido. Use pending, sent, cancelled ou completed.' })
    }

    await updateEstimateStatus(id, status)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao atualizar status: ${detail}` })
  }
})

app.delete('/api/estimativas/:id', async (req, res) => {
  try {
    const id = parseEstimateIdInput(req.params.id)

    await deleteEstimate(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir estimativa: ${detail}` })
  }
})

app.get('/api/projeto-dev/projects', async (_req, res) => {
  try {
    const items = await listDevProjects()
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar projetos dev: ${detail}` })
  }
})

app.post('/api/projeto-dev/projects', async (req, res) => {
  try {
    const item = await createDevProject(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao criar projeto dev: ${detail}` })
  }
})

app.put('/api/projeto-dev/projects/:id', async (req, res) => {
  try {
    const projectId = parseProjectDevIdInput(req.params.id)
    const item = await updateDevProject(projectId, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar projeto dev: ${detail}` })
  }
})

app.delete('/api/projeto-dev/projects/:id', async (req, res) => {
  try {
    const projectId = parseProjectDevIdInput(req.params.id)
    await deleteDevProject(projectId)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir projeto dev: ${detail}` })
  }
})

app.post('/api/projeto-dev/projects/:id/items', async (req, res) => {
  try {
    const projectId = parseProjectDevIdInput(req.params.id)
    const item = await createDevProjectItem(projectId, req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao criar item do projeto dev: ${detail}` })
  }
})

app.put('/api/projeto-dev/projects/:id/items/:itemId', async (req, res) => {
  try {
    const projectId = parseProjectDevIdInput(req.params.id)
    const itemId = parseProjectDevIdInput(req.params.itemId, 'ID do item')
    const item = await updateDevProjectItem(projectId, itemId, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar item do projeto dev: ${detail}` })
  }
})

app.delete('/api/projeto-dev/projects/:id/items/:itemId', async (req, res) => {
  try {
    const projectId = parseProjectDevIdInput(req.params.id)
    const itemId = parseProjectDevIdInput(req.params.itemId, 'ID do item')
    const item = await deleteDevProjectItem(projectId, itemId)
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir item do projeto dev: ${detail}` })
  }
})

app.get('/api/central-servicos/recursos', async (req, res) => {
  try {
    const items = recursosPara(req.usuario, await listCentralServicosRecursos())
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar recursos: ${detail}` })
  }
})

app.post('/api/central-servicos/recursos', async (req, res) => {
  try {
    const item = await createCentralServicosRecurso(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao criar recurso: ${detail}` })
  }
})

app.put('/api/central-servicos/recursos/:id', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID do recurso')
    const item = await updateCentralServicosRecurso(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar recurso: ${detail}` })
  }
})

app.delete('/api/central-servicos/recursos/:id', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID do recurso')
    await deleteCentralServicosRecurso(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir recurso: ${detail}` })
  }
})

app.get('/api/central-servicos/contratos-servicos', async (_req, res) => {
  try {
    const items = await listCentralServicosContratos()
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar contratos: ${detail}` })
  }
})

app.post('/api/central-servicos/contratos-servicos', async (req, res) => {
  try {
    const item = await createCentralServicosContrato(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao criar contrato: ${detail}` })
  }
})

app.put('/api/central-servicos/contratos-servicos/:id', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID do contrato')
    const item = await updateCentralServicosContrato(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar contrato: ${detail}` })
  }
})

app.post('/api/central-servicos/contratos-servicos/:id/versionar', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID do contrato')
    const item = await versionarCentralServicosContrato(id, req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao versionar contrato: ${detail}` })
  }
})

app.delete('/api/central-servicos/contratos-servicos/:id', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID do contrato')
    await deleteCentralServicosContrato(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir contrato: ${detail}` })
  }
})

app.get('/api/central-servicos/despesas', async (_req, res) => {
  try {
    const items = await listCentralServicosDespesas()
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar despesas: ${detail}` })
  }
})

app.post('/api/central-servicos/despesas', async (req, res) => {
  try {
    const item = await createCentralServicosDespesa(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao criar despesa: ${detail}` })
  }
})

app.put('/api/central-servicos/despesas/:id', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID da despesa')
    const item = await updateCentralServicosDespesa(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar despesa: ${detail}` })
  }
})

app.delete('/api/central-servicos/despesas/:id', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID da despesa')
    await deleteCentralServicosDespesa(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir despesa: ${detail}` })
  }
})

app.get('/api/central-servicos/faturamentos', async (_req, res) => {
  try {
    const items = await listCentralServicosFaturamentos()
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar faturamentos: ${detail}` })
  }
})

app.post('/api/central-servicos/faturamentos', async (req, res) => {
  try {
    const item = await createCentralServicosFaturamento(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao criar faturamento: ${detail}` })
  }
})

app.put('/api/central-servicos/faturamentos/:id', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID do faturamento')
    const item = await updateCentralServicosFaturamento(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar faturamento: ${detail}` })
  }
})

app.delete('/api/central-servicos/faturamentos/:id', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID do faturamento')
    await deleteCentralServicosFaturamento(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir faturamento: ${detail}` })
  }
})

app.get('/api/central-servicos/faturamentos/:id/repasses', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID do faturamento')
    const items = await invoiceRepassesOperation(getSupabaseClient(), id)
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao carregar repasses: ${detail}` })
  }
})

app.put('/api/central-servicos/faturamentos/:id/repasses', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID do faturamento')
    const items = await invoiceRepassesOperation(getSupabaseClient(), id, req.body?.items ?? null)
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao salvar repasses: ${detail}` })
  }
})

app.post('/api/central-servicos/faturamentos/:id/repasses/confirmar', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID do faturamento')
    const items = await invoiceRepassesOperation(getSupabaseClient(), id, undefined, true)
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao confirmar repasses: ${detail}` })
  }
})

app.get('/api/central-servicos/pagamentos', async (_req, res) => {
  try {
    const items = await listCentralServicosPagamentos()
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar pagamentos: ${detail}` })
  }
})

app.post('/api/central-servicos/pagamentos', async (req, res) => {
  try {
    const item = await createCentralServicosPagamento(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao criar pagamento: ${detail}` })
  }
})

app.put('/api/central-servicos/pagamentos/:id', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID do pagamento')
    const item = await updateCentralServicosPagamento(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar pagamento: ${detail}` })
  }
})

app.delete('/api/central-servicos/pagamentos/:id', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID do pagamento')
    await deleteCentralServicosPagamento(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir pagamento: ${detail}` })
  }
})

app.get('/api/central-servicos/agendas', async (req, res) => {
  try {
    const scope = await getCentralServicosAgendaScopeFromRequest(req)
    const items = await listCentralServicosAgendas()
    const scopedItems = scope.scope === 'self'
      ? items.filter((item) => item.recurso.trim().toLowerCase() === scope.resourceName.trim().toLowerCase())
      : items
    return res.json({ items: scopedItems })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar agendas: ${detail}` })
  }
})

app.post('/api/central-servicos/agendas', async (req, res) => {
  try {
    const scope = await getCentralServicosAgendaScopeFromRequest(req)
    assertCentralServicosAgendaPayloadAllowedForScope(req.body || {}, scope)
    const item = await createCentralServicosAgenda(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao criar agenda: ${detail}` })
  }
})

app.put('/api/central-servicos/agendas/:id', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID da agenda')
    const scope = await getCentralServicosAgendaScopeFromRequest(req)
    assertCentralServicosAgendaPayloadAllowedForScope(req.body || {}, scope)
    const item = await updateCentralServicosAgenda(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar agenda: ${detail}` })
  }
})

app.delete('/api/central-servicos/agendas/:id', async (req, res) => {
  try {
    const id = parseProjectDevIdInput(req.params.id, 'ID da agenda')
    await deleteCentralServicosAgenda(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir agenda: ${detail}` })
  }
})

// ---- DIGTE Demands ----

const DIGTE_DEMAND_STATUSES = ['open', 'in_progress', 'done', 'cancelled']

function normalizeDigteDemandStatus(value) {
  const s = String(value || '').trim()
  return DIGTE_DEMAND_STATUSES.includes(s) ? s : 'open'
}

function parseDigteDemandIdInput(value) {
  const id = Number(String(value ?? '').trim())
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('ID da demanda invalido.')
  }
  return id
}

function normalizeDigteDemandRow(row) {
  return {
    id: Number(row.id ?? 0),
    number: String(row.number ?? ''),
    date: String(row.date ?? ''),
    type: String(row.type ?? ''),
    client: String(row.client ?? ''),
    requester: String(row.requester ?? ''),
    description: String(row.description ?? ''),
    responsible: String(row.responsible ?? ''),
    status: normalizeDigteDemandStatus(row.status),
    notes: String(row.notes ?? ''),
  }
}

function parseDigteDemandPayload(payload) {
  return {
    number: String(payload.number ?? '').trim(),
    date: normalizeDateInput(String(payload.date ?? '')),
    type: String(payload.type ?? '').trim(),
    client: String(payload.client ?? '').trim(),
    requester: String(payload.requester ?? '').trim(),
    description: String(payload.description ?? '').trim(),
    responsible: String(payload.responsible ?? '').trim(),
    status: normalizeDigteDemandStatus(payload.status),
    notes: String(payload.notes ?? '').trim(),
  }
}

function validateDigteDemandPayload(parsed) {
  const missing = []
  if (!parsed.date) missing.push('date')
  if (!parsed.requester) missing.push('requester')
  if (!parsed.description) missing.push('description')
  if (!parsed.responsible) missing.push('responsible')
  if (missing.length) {
    throw new Error(`Campos obrigatorios ausentes: ${missing.join(', ')}`)
  }
}

async function listDigteDemands() {
  const { client, digtDemandsTable } = getSupabaseClient()
  const { data: rows, error } = await client
    .from(digtDemandsTable)
    .select('id, number, date, type, client, requester, description, responsible, status, notes, created_at')
    .order('date', { ascending: false })
    .order('id', { ascending: false })

  if (error) {
    throw new Error(error.message)
  }

  return (rows || []).map(normalizeDigteDemandRow)
}

async function createDigteDemand(payload) {
  const parsed = parseDigteDemandPayload(payload)
  validateDigteDemandPayload(parsed)

  const { client, digtDemandsTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(digtDemandsTable)
    .insert(parsed)
    .select('id, number, date, type, client, requester, description, responsible, status, notes')
    .single()

  if (error) {
    throw new Error(error.message)
  }

  return normalizeDigteDemandRow(row)
}

async function updateDigteDemand(id, payload) {
  const parsed = parseDigteDemandPayload(payload)
  validateDigteDemandPayload(parsed)

  const { client, digtDemandsTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(digtDemandsTable)
    .update(parsed)
    .eq('id', id)
    .select('id, number, date, type, client, requester, description, responsible, status, notes')
    .single()

  if (error) {
    throw new Error(error.message)
  }

  return normalizeDigteDemandRow(row)
}

async function deleteDigteDemand(id) {
  const { client, digtDemandsTable } = getSupabaseClient()
  const { error } = await client
    .from(digtDemandsTable)
    .delete()
    .eq('id', id)

  if (error) {
    throw new Error(error.message)
  }
}

app.get('/api/digte-demands', async (_req, res) => {
  try {
    const items = await listDigteDemands()
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar demandas: ${detail}` })
  }
})

app.post('/api/digte-demands', async (req, res) => {
  try {
    const item = await createDigteDemand(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao salvar demanda: ${detail}` })
  }
})

app.put('/api/digte-demands/:id', async (req, res) => {
  try {
    const id = parseDigteDemandIdInput(req.params.id)
    const item = await updateDigteDemand(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar demanda: ${detail}` })
  }
})

app.delete('/api/digte-demands/:id', async (req, res) => {
  try {
    const id = parseDigteDemandIdInput(req.params.id)
    await deleteDigteDemand(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir demanda: ${detail}` })
  }
})

// ---- Central de Serviços: Relatórios de Atendimento ----

const CENTRAL_SERVICOS_ATENDIMENTO_STATUSES = ['open', 'in_progress', 'done', 'cancelled']

function normalizeCentralServicosAtendimentoStatus(value) {
  const s = String(value || '').trim()
  return CENTRAL_SERVICOS_ATENDIMENTO_STATUSES.includes(s) ? s : 'open'
}

function parseCentralServicosAtendimentoIdInput(value) {
  const id = Number(String(value ?? '').trim())
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('ID do atendimento invalido.')
  }
  return id
}

function normalizeCentralServicosAtendimentoRow(row) {
  return {
    id: Number(row.id ?? 0),
    numero: String(row.numero ?? ''),
    titulo: String(row.titulo ?? ''),
    data: String(row.data ?? ''),
    dataPrevista: String(row.data_prevista ?? ''),
    dataConclusao: String(row.data_conclusao ?? ''),
    tipo: String(row.tipo ?? ''),
    cliente: String(row.cliente ?? ''),
    solicitante: String(row.solicitante ?? ''),
    descricao: String(row.descricao ?? ''),
    responsavel: String(row.responsavel ?? ''),
    status: normalizeCentralServicosAtendimentoStatus(row.status),
    observacoes: String(row.observacoes ?? ''),
  }
}

function parseCentralServicosAtendimentoPayload(payload) {
  return {
    numero: parseCentralServicosTextInput(payload?.numero),
    titulo: parseCentralServicosTextInput(payload?.titulo),
    data: parseCentralServicosNullableDateInput(payload?.data),
    data_prevista: parseCentralServicosNullableDateInput(payload?.data_prevista ?? payload?.dataPrevista),
    data_conclusao: parseCentralServicosNullableDateInput(payload?.data_conclusao ?? payload?.dataConclusao),
    tipo: parseCentralServicosTextInput(payload?.tipo),
    cliente: parseCentralServicosTextInput(payload?.cliente),
    solicitante: parseCentralServicosTextInput(payload?.solicitante),
    descricao: parseCentralServicosTextInput(payload?.descricao),
    responsavel: parseCentralServicosTextInput(payload?.responsavel),
    status: normalizeCentralServicosAtendimentoStatus(payload?.status),
    observacoes: parseCentralServicosTextInput(payload?.observacoes),
  }
}

function validateCentralServicosAtendimentoPayload(parsed) {
  const missing = []
  if (!parsed.data) missing.push('data')
  if (!parsed.solicitante) missing.push('solicitante')
  if (!parsed.descricao) missing.push('descricao')
  if (!parsed.responsavel) missing.push('responsavel')
  if (missing.length) {
    throw new Error(`Campos obrigatorios ausentes: ${missing.join(', ')}`)
  }
}

function throwCentralServicosAtendimentoError(error) {
  const migrationError = ['PGRST202', '42P01', '42703', '42501'].includes(error.code)
  throw new Error(`${error.message}${migrationError
    ? ' Verifique a migração supabase-atendimentos-historico.sql e a chave SUPABASE_SERVICE_ROLE_KEY da API.'
    : ''}`)
}

async function listCentralServicosAtendimentos(resourceName = '') {
  const { client, centralServicosAtendimentosTable } = getSupabaseClient()
  let query = client
    .from(centralServicosAtendimentosTable)
    .select('id, numero, titulo, data, data_prevista, data_conclusao, tipo, cliente, solicitante, descricao, responsavel, status, observacoes')
    .order('data', { ascending: false })
    .order('id', { ascending: false })

  if (resourceName.trim()) {
    query = query.ilike('responsavel', resourceName.trim()).in('status', ['open', 'in_progress'])
  }

  const { data: rows, error } = await query

  if (error) throwCentralServicosAtendimentoError(error)
  return (rows || []).map(normalizeCentralServicosAtendimentoRow)
}

async function saveCentralServicosAtendimento(id, payload, sessionUser) {
  const { client, centralServicosAtendimentosTable } = getSupabaseClient()
  if (centralServicosAtendimentosTable !== 'central_servicos_atendimentos') {
    throw new Error('A migração do histórico exige o nome padrão da tabela de Atendimentos.')
  }
  if (!sessionUser?.username?.trim()) throw new Error('Usuario de sessao nao informado.')
  if (id !== null) parseCentralServicosAtendimentoIdInput(id)
  const parsed = parseCentralServicosAtendimentoPayload(payload)
  validateCentralServicosAtendimentoPayload(parsed)
  const { data: row, error } = await client.rpc('central_servicos_salvar_atendimento', {
    p_id: id,
    p_dados: parsed,
    p_usuario: sessionUser.username,
    p_usuario_nome: sessionUser.displayName,
  })
  if (error) throwCentralServicosAtendimentoError(error)
  if (!row || !Number.isSafeInteger(Number(row.id)) || Number(row.id) <= 0) {
    throw new Error('Resposta inválida ao salvar atendimento.')
  }
  return normalizeCentralServicosAtendimentoRow(row)
}

async function createCentralServicosAtendimento(payload, sessionUser) {
  return saveCentralServicosAtendimento(null, payload, sessionUser)
}

async function updateCentralServicosAtendimento(id, payload, sessionUser) {
  return saveCentralServicosAtendimento(id, payload, sessionUser)
}

async function listCentralServicosAtendimentoHistorico(id) {
  const { client, centralServicosAtendimentosTable } = getSupabaseClient()
  if (centralServicosAtendimentosTable !== 'central_servicos_atendimentos') {
    throw new Error('A migração do histórico exige o nome padrão da tabela de Atendimentos.')
  }
  const { data: atendimento, error: atendimentoError } = await client
    .from(centralServicosAtendimentosTable).select('id').eq('id', id).maybeSingle()
  if (atendimentoError) throwCentralServicosAtendimentoError(atendimentoError)
  if (!atendimento) throw new Error('Atendimento não encontrado.')
  const { data: rows, error } = await client
    .from('central_servicos_atendimento_historico')
    .select('id, acao, ocorrido_em, usuario, usuario_nome, alteracoes')
    .eq('atendimento_id', id)
    .order('id', { ascending: false })
  if (error) throwCentralServicosAtendimentoError(error)
  return (rows || []).map((row) => ({
    id: Number(row.id),
    acao: row.acao,
    ocorridoEm: row.ocorrido_em,
    usuario: row.usuario,
    usuarioNome: row.usuario_nome,
    alteracoes: row.alteracoes,
  }))
}

async function deleteCentralServicosAtendimento(id) {
  const { centralServicosAtendimentosTable } = getSupabaseClient()
  await deleteCentralServicosItem(centralServicosAtendimentosTable, id)
}

app.get('/api/central-servicos/atendimentos', async (req, res) => {
  try {
    const resourceName = String(req.query.resource || '').trim()
    const items = await listCentralServicosAtendimentos(resourceName)
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar atendimentos: ${detail}` })
  }
})

app.post('/api/central-servicos/atendimentos', async (req, res) => {
  try {
    const sessionUser = getSessionUserFromRequest(req)
    const item = await createCentralServicosAtendimento(req.body || {}, sessionUser)
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao salvar atendimento: ${detail}` })
  }
})

app.put('/api/central-servicos/atendimentos/:id', async (req, res) => {
  try {
    const id = parseCentralServicosAtendimentoIdInput(req.params.id)
    const sessionUser = getSessionUserFromRequest(req)
    const item = await updateCentralServicosAtendimento(id, req.body || {}, sessionUser)
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar atendimento: ${detail}` })
  }
})

app.get('/api/central-servicos/atendimentos/:id/historico', async (req, res) => {
  try {
    getSessionUserFromRequest(req)
    const id = parseCentralServicosAtendimentoIdInput(req.params.id)
    const items = await listCentralServicosAtendimentoHistorico(id)
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar histórico do atendimento: ${detail}` })
  }
})

app.delete('/api/central-servicos/atendimentos/:id', async (req, res) => {
  try {
    const id = parseCentralServicosAtendimentoIdInput(req.params.id)
    await deleteCentralServicosAtendimento(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir atendimento: ${detail}` })
  }
})

// ---- Central de Serviços: Controle de Banco de Horas ----

const CENTRAL_SERVICOS_CONTROLE_HORAS_STATUS = ['Aberto', 'Fechado']
const CENTRAL_SERVICOS_CONTROLE_HORAS_TIPOS = ['Prévia', 'Débito']
const CENTRAL_SERVICOS_CONTROLE_HORAS_COLUMNS = 'id, titulo, cliente, contrato_id, contrato, competencia, horas_contratadas, valor_hora_cliente, valor_hora_consultor, percentual_impostos, percentual_margem, horas_reserva, consultores_pagos, movimentos, observacoes, status, updated_at'

function parseCentralServicosControleHorasIdInput(value) {
  const id = Number(String(value ?? '').trim())
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('ID do controle invalido.')
  }
  return id
}

function toCentralServicosNumberOrNull(value) {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(String(value).replace(',', '.'))
  return Number.isFinite(parsed) ? parsed : null
}

function normalizeCentralServicosControleHorasMovimento(input, index) {
  const item = input && typeof input === 'object' ? input : {}
  const tipo = String(item.tipo ?? '').trim()
  const recursoId = Number(item.recursoId ?? item.recurso_id)
  return {
    id: String(item.id ?? '').trim() || `mov-${index + 1}`,
    movimento: String(item.movimento ?? '').trim() || 'AGENDA',
    data: String(item.data ?? '').trim(),
    tipo: CENTRAL_SERVICOS_CONTROLE_HORAS_TIPOS.includes(tipo) ? tipo : 'Prévia',
    referencia: String(item.referencia ?? '').trim(),
    recursoId: Number.isInteger(recursoId) && recursoId > 0 ? recursoId : null,
    consultor: String(item.consultor ?? '').trim(),
    horas: toCentralServicosNumberOrNull(item.horas) ?? 0,
    valorHoraConsultor: toCentralServicosNumberOrNull(item.valorHoraConsultor ?? item.valor_hora_consultor),
  }
}

function normalizeCentralServicosControleHorasRow(row) {
  const status = String(row?.status ?? '').trim()
  const movimentos = Array.isArray(row?.movimentos) ? row.movimentos : []
  return {
    id: Number(row?.id ?? 0),
    titulo: String(row?.titulo ?? ''),
    cliente: String(row?.cliente ?? ''),
    contratoId: row?.contrato_id == null ? null : Number(row.contrato_id),
    contrato: String(row?.contrato ?? ''),
    competencia: String(row?.competencia ?? ''),
    horasContratadas: toCentralServicosNumberOrNull(row?.horas_contratadas),
    valorHoraCliente: toCentralServicosNumberOrNull(row?.valor_hora_cliente),
    valorHoraConsultor: toCentralServicosNumberOrNull(row?.valor_hora_consultor),
    percentualImpostos: toCentralServicosNumberOrNull(row?.percentual_impostos),
    percentualMargem: toCentralServicosNumberOrNull(row?.percentual_margem),
    horasReserva: toCentralServicosNumberOrNull(row?.horas_reserva),
    consultoresPagos: Array.isArray(row?.consultores_pagos) ? row.consultores_pagos.map((v) => String(v)) : [],
    movimentos: movimentos.map(normalizeCentralServicosControleHorasMovimento),
    observacoes: String(row?.observacoes ?? ''),
    status: CENTRAL_SERVICOS_CONTROLE_HORAS_STATUS.includes(status) ? status : 'Aberto',
    updatedAt: String(row?.updated_at ?? ''),
  }
}

function parseCentralServicosControleHorasPayload(payload) {
  const status = parseCentralServicosTextInput(payload?.status)
  const contratoId = Number(payload?.contratoId ?? payload?.contrato_id)
  const movimentos = Array.isArray(payload?.movimentos) ? payload.movimentos : []
  const pagos = Array.isArray(payload?.consultoresPagos) ? payload.consultoresPagos : []
  return {
    titulo: parseCentralServicosTextInput(payload?.titulo),
    cliente: parseCentralServicosTextInput(payload?.cliente),
    contrato_id: Number.isInteger(contratoId) && contratoId > 0 ? contratoId : null,
    contrato: parseCentralServicosTextInput(payload?.contrato),
    competencia: parseCentralServicosTextInput(payload?.competencia),
    horas_contratadas: parseCentralServicosNullableNumberInput(payload?.horasContratadas),
    valor_hora_cliente: parseCentralServicosNullableNumberInput(payload?.valorHoraCliente),
    valor_hora_consultor: parseCentralServicosNullableNumberInput(payload?.valorHoraConsultor),
    percentual_impostos: parseCentralServicosNullableNumberInput(payload?.percentualImpostos),
    percentual_margem: parseCentralServicosNullableNumberInput(payload?.percentualMargem),
    horas_reserva: parseCentralServicosNullableNumberInput(payload?.horasReserva),
    consultores_pagos: Array.from(new Set(pagos.map((v) => String(v ?? '').trim()).filter(Boolean))),
    movimentos: movimentos.map(normalizeCentralServicosControleHorasMovimento),
    observacoes: parseCentralServicosTextInput(payload?.observacoes),
    status: CENTRAL_SERVICOS_CONTROLE_HORAS_STATUS.includes(status) ? status : 'Aberto',
  }
}

async function resolveCentralServicosControleHorasPayload(payload) {
  const parsed = parseCentralServicosControleHorasPayload(payload)

  const missing = []
  if (!parsed.titulo) missing.push('titulo')
  if (!parsed.cliente) missing.push('cliente')
  if (missing.length) {
    throw new Error(`Campos obrigatorios ausentes: ${missing.join(', ')}`)
  }

  // O consultor de cada movimento precisa existir no cadastro de Recursos.
  const { client, centralServicosRecursosTable } = getSupabaseClient()
  const { data: resources, error } = await client
    .from(centralServicosRecursosTable)
    .select('id, nome')

  if (error) throw new Error(error.message)

  const resourcesById = new Map((resources || []).map((row) => [Number(row.id), String(row.nome ?? '').trim()]))
  const resourcesByName = new Map((resources || []).map((row) => [String(row.nome ?? '').trim().toLowerCase(), Number(row.id)]))

  parsed.movimentos = parsed.movimentos.map((movimento, index) => {
    let recursoId = movimento.recursoId
    if (!recursoId && movimento.consultor) {
      recursoId = resourcesByName.get(movimento.consultor.toLowerCase()) ?? null
    }
    const nome = recursoId ? resourcesById.get(recursoId) : undefined
    if (!recursoId || !nome) {
      throw new Error(`Movimento ${index + 1}: consultor nao encontrado no cadastro de Recursos.`)
    }
    if (!(movimento.horas > 0)) {
      throw new Error(`Movimento ${index + 1}: informe a quantidade de horas.`)
    }
    return { ...movimento, recursoId, consultor: nome }
  })

  return parsed
}

async function listCentralServicosControlesHoras() {
  const { client, centralServicosControlesHorasTable } = getSupabaseClient()
  const { data: rows, error } = await client
    .from(centralServicosControlesHorasTable)
    .select(CENTRAL_SERVICOS_CONTROLE_HORAS_COLUMNS)
    .order('competencia', { ascending: false })
    .order('id', { ascending: false })

  if (error) throw new Error(error.message)
  return (rows || []).map(normalizeCentralServicosControleHorasRow)
}

async function createCentralServicosControleHoras(payload) {
  const parsed = await resolveCentralServicosControleHorasPayload(payload)
  const { client, centralServicosControlesHorasTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(centralServicosControlesHorasTable)
    .insert(parsed)
    .select(CENTRAL_SERVICOS_CONTROLE_HORAS_COLUMNS)
    .single()

  if (error) throw new Error(error.message)
  return normalizeCentralServicosControleHorasRow(row)
}

async function updateCentralServicosControleHoras(id, payload) {
  const parsed = await resolveCentralServicosControleHorasPayload(payload)
  const { client, centralServicosControlesHorasTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(centralServicosControlesHorasTable)
    .update({ ...parsed, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select(CENTRAL_SERVICOS_CONTROLE_HORAS_COLUMNS)
    .single()

  if (error) throw new Error(error.message)
  return normalizeCentralServicosControleHorasRow(row)
}

app.get('/api/central-servicos/controles-horas', async (_req, res) => {
  try {
    const items = await listCentralServicosControlesHoras()
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar controles de horas: ${detail}` })
  }
})

app.post('/api/central-servicos/controles-horas', async (req, res) => {
  try {
    const item = await createCentralServicosControleHoras(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao salvar controle de horas: ${detail}` })
  }
})

app.put('/api/central-servicos/controles-horas/:id', async (req, res) => {
  try {
    const id = parseCentralServicosControleHorasIdInput(req.params.id)
    const item = await updateCentralServicosControleHoras(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar controle de horas: ${detail}` })
  }
})

app.delete('/api/central-servicos/controles-horas/:id', async (req, res) => {
  try {
    const id = parseCentralServicosControleHorasIdInput(req.params.id)
    const { centralServicosControlesHorasTable } = getSupabaseClient()
    await deleteCentralServicosItem(centralServicosControlesHorasTable, id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir controle de horas: ${detail}` })
  }
})

app.get('/api/customer-hub/bootstrap', async (req, res) => {
  try {
    const scope = getSessionUserFromRequest(req)
    const data = carteiraPara(req.usuario, await getCustomerHubBootstrap(scope))
    return res.json(data)
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /sessao nao informado/i.test(detail) ? 403 : 500
    return res.status(status).json({ error: `Falha ao carregar Central de Clientes: ${detail}` })
  }
})

app.get('/api/customer-hub/organizations', async (req, res) => {
  try {
    const scope = getSessionUserFromRequest(req)
    const organizations = await listTicketHubOrganizationsForScope(scope)
    return res.json({ organizations })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /sessao nao informado/i.test(detail) ? 403 : /acesso negado/i.test(detail) ? 403 : 500
    return res.status(status).json({ error: `Falha ao carregar organizacoes: ${detail}` })
  }
})

app.get('/api/customer-hub/status-report', async (req, res) => {
  try {
    setNoCacheHeaders(res)

    const periodDaysRaw = Array.isArray(req.query.periodDays) ? req.query.periodDays[0] : req.query.periodDays
    const parsedPeriodDays = Number.parseInt(String(periodDaysRaw ?? '').trim(), 10)
    const periodDays = Number.isFinite(parsedPeriodDays)
      ? Math.max(1, Math.min(90, parsedPeriodDays))
      : 7

    const emptyDashboard = {
      periodDays,
      openedLast15Days: 0,
      finalizedLast15Days: 0,
      openedPrevious15Days: 0,
      finalizedPrevious15Days: 0,
      openedCurrentTickets: [],
      finalizedCurrentTickets: [],
      openedPreviousTickets: [],
      finalizedPreviousTickets: [],
    }

    const scope = getSessionUserFromRequest(req)
    const clientIdRaw = Array.isArray(req.query.clientId) ? req.query.clientId[0] : req.query.clientId
    const organizationIdsRaw = Array.isArray(req.query.organizationIds) ? req.query.organizationIds.join(',') : req.query.organizationIds
    const { client, customerClientsTable } = getSupabaseClient()
    let clientData = null

    const queryOrganizationIds = parseLinkedTomTicketOrganizationIds(organizationIdsRaw)
    let linkedOrganizationIds = queryOrganizationIds

    if (clientIdRaw != null && String(clientIdRaw).trim()) {
      const clientId = parseCustomerHubIdInput(clientIdRaw, 'cliente')

      const { data: clientRow, error: clientError } = await client
        .from(customerClientsTable)
        .select('id, nome, cnpj, segmento, cidade, status, organizations, data_inicio, fonte, nome_relatorio, sigla, contato, email_contato, created_at')
        .eq('id', clientId)
        .maybeSingle()

      if (clientError) throw new Error(clientError.message)
      if (!clientRow) {
        return res.status(404).json({ error: 'Cliente não encontrado.' })
      }

      clientData = normalizeCustomerClientRow(clientRow)
      if (!linkedOrganizationIds.length) {
        linkedOrganizationIds = parseLinkedTomTicketOrganizationIds(clientData.organizations)
      }
    }

    const userAccess = await getTicketHubUserAccessByUsername(scope.username)
    const allowedOrganizationIds = new Set(normalizeOrganizationIds(userAccess.organizations))
    const matchedOrganizationIds = userAccess.isVisitor
      ? linkedOrganizationIds
      : linkedOrganizationIds.filter((organizationId) => allowedOrganizationIds.has(organizationId))

    if (!matchedOrganizationIds.length) {
      return res.json({
        client: clientData,
        tickets: [],
        totalTickets: 0,
        dashboard: emptyDashboard,
      })
    }

    if (!TOMTICKET_API_TOKEN) {
      return res.json({
        client: clientData,
        tickets: [],
        totalTickets: 0,
        dashboard: emptyDashboard,
        warning: 'Token TomTicket não configurado no servidor.',
      })
    }

    const tickets = await listOpenTicketHubTicketsForUsername(
      scope.username,
      TOMTICKET_OPEN_SITUATIONS,
      matchedOrganizationIds,
    )
    const nonFinalizedTickets = tickets
      .filter((ticket) => !isTomTicketFinalized(ticket))
      .filter((ticket) => !isExcludedFromStatusReport(ticket))

    const matchedTickets = Array.from(new Map(
      nonFinalizedTickets.map((ticket) => [getStatusReportTicketMatchKey(ticket), ticket]),
    ).values())

    const ticketsFor15dWindow = await listOpenTicketHubTicketsForUsername(
      scope.username,
      '',
      matchedOrganizationIds,
    )

    const toDashboardTicketItem = (ticket) => ({
      ticketId: String(ticket.id || '').trim(),
      protocol: String(ticket.protocol || ticket.id || '').trim(),
      subject: String(ticket.subject || '').trim(),
      organizationName: String(ticket.organizationName || '').trim(),
    })

    const now = Date.now()
    const periodDurationMs = periodDays * 24 * 60 * 60 * 1000
    const periodStartMs = now - periodDurationMs
    const previousPeriodStartMs = now - (periodDurationMs * 2)

    const openedCurrentTickets = ticketsFor15dWindow.filter((ticket) => {
      const createdAt = parseTomTicketDate(ticket.createdAt)
      if (!createdAt) return false
      return createdAt.getTime() >= periodStartMs
    })

    const openedLast15Days = openedCurrentTickets.length

    const openedPreviousTickets = ticketsFor15dWindow.filter((ticket) => {
      const createdAt = parseTomTicketDate(ticket.createdAt)
      if (!createdAt) return false
      const createdAtMs = createdAt.getTime()
      return createdAtMs >= previousPeriodStartMs && createdAtMs < periodStartMs
    })

    const openedPrevious15Days = openedPreviousTickets.length

    const finalizedCurrentTickets = ticketsFor15dWindow.filter((ticket) => {
      if (!isTomTicketFinalized(ticket)) return false

      const updatedAt = parseTomTicketDate(ticket.updatedAt)
      const createdAt = parseTomTicketDate(ticket.createdAt)
      const referenceDate = updatedAt || createdAt
      if (!referenceDate) return false
      return referenceDate.getTime() >= periodStartMs
    })

    const finalizedLast15Days = finalizedCurrentTickets.length

    const finalizedPreviousTickets = ticketsFor15dWindow.filter((ticket) => {
      if (!isTomTicketFinalized(ticket)) return false

      const updatedAt = parseTomTicketDate(ticket.updatedAt)
      const createdAt = parseTomTicketDate(ticket.createdAt)
      const referenceDate = updatedAt || createdAt
      if (!referenceDate) return false

      const referenceDateMs = referenceDate.getTime()
      return referenceDateMs >= previousPeriodStartMs && referenceDateMs < periodStartMs
    })

    const finalizedPrevious15Days = finalizedPreviousTickets.length

    return res.json({
      client: clientData,
      tickets: matchedTickets,
      totalTickets: matchedTickets.length,
      dashboard: {
        periodDays,
        openedLast15Days,
        finalizedLast15Days,
        openedPrevious15Days,
        finalizedPrevious15Days,
        openedCurrentTickets: openedCurrentTickets.map(toDashboardTicketItem),
        finalizedCurrentTickets: finalizedCurrentTickets.map(toDashboardTicketItem),
        openedPreviousTickets: openedPreviousTickets.map(toDashboardTicketItem),
        finalizedPreviousTickets: finalizedPreviousTickets.map(toDashboardTicketItem),
      },
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /sessao nao informado/i.test(detail) ? 403 : /acesso negado/i.test(detail) ? 403 : 500
    return res.status(status).json({ error: `Falha ao carregar status report: ${detail}` })
  }
})

app.get('/api/customer-hub/status-report/history', async (req, res) => {
  try {
    const scope = getSessionUserFromRequest(req)
    const clientIdRaw = Array.isArray(req.query.clientId) ? req.query.clientId[0] : req.query.clientId
    const clientId = parseCustomerHubIdInput(clientIdRaw, 'cliente')
    const limitRaw = Array.isArray(req.query.limit) ? req.query.limit[0] : req.query.limit
    const limit = Number(String(limitRaw ?? '').trim() || '10')

    const items = await listCustomerStatusReportHistory(clientId, limit)
    return res.json({
      clientId,
      items,
      total: items.length,
      requestedBy: scope.username,
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /sessao nao informado/i.test(detail) ? 403 : 400
    return res.status(status).json({ error: `Falha ao carregar historico do status report: ${detail}` })
  }
})

app.post('/api/customer-hub/status-report/history', async (req, res) => {
  try {
    const scope = getSessionUserFromRequest(req)
    const item = await createCustomerStatusReportHistory(req.body || {}, scope)
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /sessao nao informado/i.test(detail) ? 403 : 400
    return res.status(status).json({ error: `Falha ao gravar historico do status report: ${detail}` })
  }
})

app.get('/api/customer-hub/clients', async (_req, res) => {
  try {
    const items = await listCustomerClients()
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar clientes: ${detail}` })
  }
})

app.post('/api/customer-hub/clients', async (req, res) => {
  try {
    const item = await createCustomerClient(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao salvar cliente: ${detail}` })
  }
})

app.put('/api/customer-hub/clients/:id', async (req, res) => {
  try {
    const id = parseCustomerHubIdInput(req.params.id, 'cliente')
    const item = await updateCustomerClient(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar cliente: ${detail}` })
  }
})

app.delete('/api/customer-hub/clients/:id', async (req, res) => {
  try {
    const id = parseCustomerHubIdInput(req.params.id, 'cliente')
    await deleteCustomerClient(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir cliente: ${detail}` })
  }
})

app.get('/api/customer-hub/contacts', async (req, res) => {
  try {
    const clientIdRaw = String(req.query.clientId ?? '').trim()
    const clientId = clientIdRaw ? parseCustomerHubIdInput(clientIdRaw, 'cliente') : null
    const items = await listCustomerContacts(clientId)
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao buscar contatos: ${detail}` })
  }
})

app.post('/api/customer-hub/contacts', async (req, res) => {
  try {
    const item = await createCustomerContact(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao salvar contato: ${detail}` })
  }
})

app.put('/api/customer-hub/contacts/:id', async (req, res) => {
  try {
    const id = parseCustomerHubIdInput(req.params.id, 'contato')
    const item = await updateCustomerContact(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar contato: ${detail}` })
  }
})

app.delete('/api/customer-hub/contacts/:id', async (req, res) => {
  try {
    const id = parseCustomerHubIdInput(req.params.id, 'contato')
    await deleteCustomerContact(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir contato: ${detail}` })
  }
})

app.get('/api/customer-hub/accesses', async (req, res) => {
  try {
    const scope = getSessionUserFromRequest(req)
    const clientIdRaw = String(req.query.clientId ?? '').trim()
    const clientId = clientIdRaw ? parseCustomerHubIdInput(clientIdRaw, 'cliente') : null
    const items = await listCustomerAccesses(clientId, scope)
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /sessao nao informado/i.test(detail) ? 403 : 400
    return res.status(status).json({ error: `Falha ao buscar acessos: ${detail}` })
  }
})

app.post('/api/customer-hub/accesses', async (req, res) => {
  try {
    const scope = getSessionUserFromRequest(req)
    const item = await createCustomerAccess(req.body || {}, scope)
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /sessao nao informado/i.test(detail) ? 403 : 400
    return res.status(status).json({ error: `Falha ao salvar acesso: ${detail}` })
  }
})

app.put('/api/customer-hub/accesses/:id', async (req, res) => {
  try {
    const scope = getSessionUserFromRequest(req)
    const id = parseCustomerHubIdInput(req.params.id, 'acesso')
    const item = await updateCustomerAccess(id, req.body || {}, scope)
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /sessao nao informado|acesso negado/i.test(detail) ? 403 : 400
    return res.status(status).json({ error: `Falha ao atualizar acesso: ${detail}` })
  }
})

app.delete('/api/customer-hub/accesses/:id', async (req, res) => {
  try {
    const scope = getSessionUserFromRequest(req)
    const id = parseCustomerHubIdInput(req.params.id, 'acesso')
    await deleteCustomerAccess(id, scope)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /sessao nao informado|acesso negado/i.test(detail) ? 403 : 500
    return res.status(status).json({ error: `Falha ao excluir acesso: ${detail}` })
  }
})

app.get('/api/customer-hub/systems', async (req, res) => {
  try {
    const clientIdRaw = String(req.query.clientId ?? '').trim()
    const clientId = clientIdRaw ? parseCustomerHubIdInput(clientIdRaw, 'cliente') : null
    const items = await listCustomerSystems(clientId)
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao buscar sistemas: ${detail}` })
  }
})

app.post('/api/customer-hub/systems', async (req, res) => {
  try {
    const item = await createCustomerSystem(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao salvar sistema: ${detail}` })
  }
})

app.put('/api/customer-hub/systems/:id', async (req, res) => {
  try {
    const id = parseCustomerHubIdInput(req.params.id, 'sistema')
    const item = await updateCustomerSystem(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar sistema: ${detail}` })
  }
})

app.delete('/api/customer-hub/systems/:id', async (req, res) => {
  try {
    const id = parseCustomerHubIdInput(req.params.id, 'sistema')
    await deleteCustomerSystem(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir sistema: ${detail}` })
  }
})

app.get('/api/customer-hub/processes', async (req, res) => {
  try {
    const clientIdRaw = String(req.query.clientId ?? '').trim()
    const clientId = clientIdRaw ? parseCustomerHubIdInput(clientIdRaw, 'cliente') : null
    const items = await listCustomerProcesses(clientId)
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao buscar processos: ${detail}` })
  }
})

app.post('/api/customer-hub/processes', async (req, res) => {
  try {
    const item = await createCustomerProcess(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao salvar processo: ${detail}` })
  }
})

app.put('/api/customer-hub/processes/:id', async (req, res) => {
  try {
    const id = parseCustomerHubIdInput(req.params.id, 'processo')
    const item = await updateCustomerProcess(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar processo: ${detail}` })
  }
})

app.delete('/api/customer-hub/processes/:id', async (req, res) => {
  try {
    const id = parseCustomerHubIdInput(req.params.id, 'processo')
    await deleteCustomerProcess(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir processo: ${detail}` })
  }
})

app.get('/api/customer-hub/activities', async (req, res) => {
  try {
    const clientIdRaw = String(req.query.clientId ?? '').trim()
    const clientId = clientIdRaw ? parseCustomerHubIdInput(clientIdRaw, 'cliente') : null
    const items = await listCustomerActivities(clientId)
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao buscar atividades: ${detail}` })
  }
})

app.post('/api/customer-hub/activities', async (req, res) => {
  try {
    const item = await createCustomerActivity(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao salvar atividade: ${detail}` })
  }
})

app.put('/api/customer-hub/activities/:id', async (req, res) => {
  try {
    const id = parseCustomerHubIdInput(req.params.id, 'atividade')
    const item = await updateCustomerActivity(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar atividade: ${detail}` })
  }
})

app.delete('/api/customer-hub/activities/:id', async (req, res) => {
  try {
    const id = parseCustomerHubIdInput(req.params.id, 'atividade')
    await deleteCustomerActivity(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir atividade: ${detail}` })
  }
})

// ---- Resume Ranking ----

app.post('/api/resume-ranking/analyze', async (req, res) => {
  try {
    const githubModelsToken = process.env.GITHUB_MODELS_TOKEN || ''
    const githubModelsModel = process.env.GITHUB_MODELS_MODEL || 'gpt-4o-mini'

    if (!githubModelsToken) {
      return res.status(500).json({
        error: 'Servidor sem token configurado. Defina GITHUB_MODELS_TOKEN no arquivo .env.',
      })
    }

    const { resumeText, jobDescription } = req.body || {}
    if (typeof resumeText !== 'string' || typeof jobDescription !== 'string') {
      return res.status(400).json({ error: 'Payload invalido.' })
    }

    const userMessage = `DESCRICAO DA VAGA:\n${jobDescription.slice(0, 3000)}\n\nCURRICULO:\n${resumeText.slice(0, 8000)}`

    const response = await fetch('https://models.inference.ai.azure.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${githubModelsToken}`,
      },
      body: JSON.stringify({
        model: githubModelsModel,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userMessage },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.2,
        max_tokens: 900,
      }),
    })

    if (!response.ok) {
      let detail = ''
      try {
        const err = await response.json()
        detail = err?.error?.message || response.statusText
      } catch {
        detail = response.statusText
      }

      if (response.status === 401 && /models permission is required|models:read|permission/i.test(detail)) {
        return res.status(502).json({
          error: 'Erro 401 no provedor: o token do GitHub precisa da permissao models:read.',
        })
      }

      return res.status(502).json({
        error: `Erro ${response.status} no provedor: ${detail}`,
      })
    }

    const data = await response.json()
    const content = data?.choices?.[0]?.message?.content || '{}'

    let parsed
    try {
      parsed = JSON.parse(content)
    } catch {
      return res.status(502).json({ error: 'Resposta da IA em formato invalido.' })
    }

    return res.json({
      score: typeof parsed.score === 'number' ? Math.min(100, Math.max(0, Math.round(parsed.score))) : 0,
      resumo: typeof parsed.resumo === 'string' ? parsed.resumo : '',
      pontos_fortes: Array.isArray(parsed.pontos_fortes) ? parsed.pontos_fortes.slice(0, 4) : [],
      lacunas: Array.isArray(parsed.lacunas) ? parsed.lacunas.slice(0, 4) : [],
      habilidades_encontradas: Array.isArray(parsed.habilidades_encontradas)
        ? parsed.habilidades_encontradas.slice(0, 12)
        : [],
      habilidades_ausentes: Array.isArray(parsed.habilidades_ausentes)
        ? parsed.habilidades_ausentes.slice(0, 12)
        : [],
    })
  } catch {
    return res.status(500).json({ error: 'Falha interna ao analisar curriculo.' })
  }
})

app.post('/api/data-comparison/analyze', async (req, res) => {
  try {
    const githubModelsToken = process.env.GITHUB_MODELS_TOKEN || ''
    const githubModelsModel = process.env.GITHUB_MODELS_MODEL || 'gpt-4o-mini'

    if (!githubModelsToken) {
      return res.status(500).json({
        error: 'Servidor sem token configurado. Defina GITHUB_MODELS_TOKEN no arquivo .env.',
      })
    }

    const payload = req.body || {}
    if (
      typeof payload !== 'object'
      || typeof payload.baseFileName !== 'string'
      || !Array.isArray(payload.keyFields)
      || !Array.isArray(payload.files)
    ) {
      return res.status(400).json({ error: 'Payload invalido para analise de comparacao.' })
    }

    const safePayload = {
      comparisonMode: String(payload.comparisonMode || 'row'),
      baseFileName: String(payload.baseFileName || ''),
      keyFields: payload.keyFields.slice(0, 10).map((item) => String(item || '')),
      valueFields: Array.isArray(payload.valueFields)
        ? payload.valueFields.slice(0, 10).map((item) => String(item || ''))
        : [],
      files: payload.files.slice(0, 25).map((item) => ({
        comparedFile: String(item?.comparedFile || ''),
        missingCount: Number(item?.missingCount || 0),
        missingValueTotal: Number(item?.missingValueTotal || 0),
        missingItems: Array.isArray(item?.missingItems)
          ? item.missingItems.slice(0, 60).map((missing) => ({
            key: String(missing?.key || ''),
            baseValue: typeof missing?.baseValue === 'string' ? missing.baseValue : '',
            baseTotal: Number(missing?.baseTotal || 0),
          }))
          : [],
      })),
    }

    const userMessage = `RESUMO PARA ANALISE DE AUSENCIAS:\n${JSON.stringify(safePayload).slice(0, 22000)}`

    const response = await fetch('https://models.inference.ai.azure.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${githubModelsToken}`,
      },
      body: JSON.stringify({
        model: githubModelsModel,
        messages: [
          { role: 'system', content: DATA_COMPARISON_SYSTEM_PROMPT },
          { role: 'user', content: userMessage },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.15,
        max_tokens: 1200,
      }),
    })

    if (!response.ok) {
      let detail = ''
      try {
        const err = await response.json()
        detail = err?.error?.message || response.statusText
      } catch {
        detail = response.statusText
      }

      if (response.status === 401 && /models permission is required|models:read|permission/i.test(detail)) {
        return res.status(502).json({
          error: 'Erro 401 no provedor: o token do GitHub precisa da permissao models:read.',
        })
      }

      return res.status(502).json({
        error: `Erro ${response.status} no provedor: ${detail}`,
      })
    }

    const data = await response.json()
    const content = data?.choices?.[0]?.message?.content || '{}'

    let parsed
    try {
      parsed = JSON.parse(content)
    } catch {
      return res.status(502).json({ error: 'Resposta da IA em formato invalido.' })
    }

    const arquivos = Array.isArray(parsed.arquivos)
      ? parsed.arquivos.slice(0, 25).map((item) => ({
        comparedFile: String(item?.comparedFile || ''),
        diagnosis: String(item?.diagnosis || ''),
        missingCount: Number(item?.missingCount || 0),
        missingValueTotal: Number(item?.missingValueTotal || 0),
        topMissingKeys: Array.isArray(item?.topMissingKeys)
          ? item.topMissingKeys.slice(0, 8).map((value) => String(value || ''))
          : [],
        recommendations: Array.isArray(item?.recommendations)
          ? item.recommendations.slice(0, 5).map((value) => String(value || ''))
          : [],
      }))
      : []

    return res.json({
      resumoGeral: String(parsed.resumoGeral || ''),
      arquivos,
      alertas: Array.isArray(parsed.alertas)
        ? parsed.alertas.slice(0, 8).map((item) => String(item || ''))
        : [],
      planoAcao: Array.isArray(parsed.planoAcao)
        ? parsed.planoAcao.slice(0, 8).map((item) => String(item || ''))
        : [],
    })
  } catch {
    return res.status(500).json({ error: 'Falha interna ao analisar comparacao de dados.' })
  }
})

// ---- Ticket Hub ----

const TOMTICKET_API_TOKEN = String(
  process.env.TOMTICKET_API_TOKEN
  || process.env.VITE_TOMTICKET_TOKEN
  || '',
).trim()
const TOMTICKET_API_BASE_URL = String(
  process.env.TOMTICKET_API_BASE_URL
  || process.env.VITE_TOMTICKET_API_BASE
  || 'https://api.tomticket.com/v2.0',
).replace(/\/+$/, '')
const TOMTICKET_DEFAULT_OPERATOR_ID = '07af7d3bb8d9636238663974e409e569'

function extractTomTicketOrganizations(payload) {
  const arrays = []

  const collect = (node, depth = 0) => {
    if (depth > 4 || node == null) return

    if (Array.isArray(node)) {
      arrays.push(node)
      for (const item of node) {
        collect(item, depth + 1)
      }
      return
    }

    if (typeof node !== 'object') return

    const commonKeys = ['organizations', 'organization', 'data', 'results', 'result', 'items']
    for (const key of commonKeys) {
      if (Object.prototype.hasOwnProperty.call(node, key)) {
        collect(node[key], depth + 1)
      }
    }
  }

  collect(payload)

  const getId = (item) => {
    const candidates = [item.id, item.organization_id, item.id_organization, item.organizationId, item.org_id]
    for (const candidate of candidates) {
      const value = String(candidate ?? '').trim()
      if (value) return value
    }
    return ''
  }

  const getName = (item) => {
    const candidates = [item.name, item.organization_name, item.org_name, item.fantasia, item.company_name]
    for (const candidate of candidates) {
      const value = String(candidate ?? '').trim()
      if (value) return value
    }
    return ''
  }

  const mapById = new Map()
  for (const list of arrays) {
    for (const item of list) {
      if (!item || typeof item !== 'object') continue
      const id = getId(item)
      const name = getName(item)
      if (!id || !name) continue
      if (!mapById.has(id)) {
        mapById.set(id, { id, name })
      }
    }
  }

  return Array.from(mapById.values())
}

async function listTicketHubOrganizationsForScope(scope) {
  if (!TOMTICKET_API_TOKEN) {
    return []
  }

  let userAccess
  try {
    userAccess = await getTicketHubUserAccessByUsername(scope.username)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error ?? '')
    if (/acesso negado|nao encontrado|sessao/i.test(detail)) {
      return []
    }
    throw error
  }

  const response = await fetch(`${TOMTICKET_API_BASE_URL}/organization/list`, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${TOMTICKET_API_TOKEN}`,
      'Content-Type': 'application/json',
    },
  })

  if (!response.ok) {
    const detail = await response.text()
    throw new Error(detail || `Erro ${response.status} na API TomTicket (organizations).`)
  }

  const data = await response.json()
  const organizations = extractTomTicketOrganizations(data)

  if (userAccess.isVisitor) {
    return organizations
  }

  const allowedOrganizations = new Set(normalizeOrganizationIds(userAccess.organizations))
  if (!allowedOrganizations.size) {
    return []
  }

  return organizations.filter((item) => allowedOrganizations.has(String(item.id)))
}

app.get('/api/ticket-hub/organizations', async (_req, res) => {
  if (!TOMTICKET_API_TOKEN) {
    return res.status(500).json({ error: 'Token TomTicket não configurado no servidor.' })
  }

  try {
    const response = await fetch(`${TOMTICKET_API_BASE_URL}/organization/list`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${TOMTICKET_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
    })

    if (!response.ok) {
      const detail = await response.text()
      return res.status(response.status).json({ error: `Erro na API TomTicket: ${detail}` })
    }

    const data = await response.json()
    const organizations = extractTomTicketOrganizations(data)
    return res.json({ organizations })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao consultar TomTicket: ${detail}` })
  }
})

function normalizeOrganizationIds(organizations) {
  const normalized = Array.isArray(organizations)
    ? organizations.map((item) => String(item ?? '').trim()).filter(Boolean)
    : []
  return Array.from(new Set(normalized))
}

function extractTicketDetailOrganizationIds(detailData) {
  const ids = [
    detailData?.customer?.organization?.id,
    detailData?.organization?.id,
    detailData?.organization_id,
    detailData?.id_organization,
    detailData?.org_id,
  ]

  return normalizeOrganizationIds(ids)
}

function extractTomTicketTickets(payload) {
  const arrays = []

  const collect = (node, depth = 0) => {
    if (depth > 4 || node == null) return

    if (Array.isArray(node)) {
      arrays.push(node)
      for (const item of node) {
        collect(item, depth + 1)
      }
      return
    }

    if (typeof node !== 'object') return

    const commonKeys = ['tickets', 'ticket', 'data', 'results', 'result', 'items']
    for (const key of commonKeys) {
      if (Object.prototype.hasOwnProperty.call(node, key)) {
        collect(node[key], depth + 1)
      }
    }
  }

  collect(payload)

  const seen = new Set()
  const list = []
  for (const array of arrays) {
    for (const item of array) {
      if (!item || typeof item !== 'object') continue
      const key = JSON.stringify(item)
      if (seen.has(key)) continue
      seen.add(key)
      list.push(item)
    }
  }

  return list
}

async function getTicketHubUserAccessByUsername(username) {
  const normalizedUsername = String(username || '').trim().toLowerCase()
  if (!normalizedUsername) {
    throw new Error('Usuario da sessao nao informado.')
  }

  if (isVisitorAdminUser(normalizedUsername)) {
    return {
      isVisitor: true,
      organizations: [],
    }
  }

  const { client, usersTable, ticketHubAccessesTable } = getSupabaseClient()
  const { data: userRow, error: userError } = await client
    .from(usersTable)
    .select('id, username, allowed_menus')
    .eq('username', normalizedUsername)
    .maybeSingle()

  if (userError) throw new Error(userError.message)
  if (!userRow) throw new Error('Usuario nao encontrado para acesso da Central de Chamados.')

  const allowedMenus = normalizeMenuPermissions(userRow.allowed_menus, MENU_KEYS)
  if (!allowedMenus.includes('ticket-hub')) {
    throw new Error('Acesso negado: usuario sem permissao para a Central de Chamados.')
  }

  const { data: accessRow, error: accessError } = await client
    .from(ticketHubAccessesTable)
    .select('organizations')
    .eq('user_id', Number(userRow.id))
    .maybeSingle()

  if (accessError) throw new Error(accessError.message)

  return {
    isVisitor: false,
    organizations: normalizeOrganizationIds(accessRow?.organizations),
  }
}

async function upsertTicketHubOrganizations(userId, organizations) {
  const { client, ticketHubAccessesTable } = getSupabaseClient()
  const normalizedOrganizations = normalizeOrganizationIds(organizations)

  const { error } = await client
    .from(ticketHubAccessesTable)
    .upsert(
      {
        user_id: userId,
        organizations: normalizedOrganizations,
      },
      { onConflict: 'user_id' },
    )

  if (error) throw new Error(error.message)

  return normalizedOrganizations
}

async function getTicketHubOrganizationMap(userIds) {
  const normalizedIds = (Array.isArray(userIds) ? userIds : [])
    .map((id) => Number(id))
    .filter((id) => Number.isInteger(id) && id > 0)

  if (!normalizedIds.length) {
    return new Map()
  }

  const { client, ticketHubAccessesTable } = getSupabaseClient()
  const { data, error } = await client
    .from(ticketHubAccessesTable)
    .select('user_id, organizations')
    .in('user_id', normalizedIds)

  if (error) throw new Error(error.message)

  const map = new Map()
  for (const row of (data || [])) {
    const id = Number(row.user_id)
    if (!Number.isInteger(id) || id <= 0) continue
    map.set(id, normalizeOrganizationIds(row.organizations))
  }

  return map
}

async function listTicketHubAppUsers() {
  const { client, usersTable } = getSupabaseClient()
  const { data, error } = await client
    .from(usersTable)
    .select('id, username, display_name, is_active, allowed_menus')
    .order('username', { ascending: true })

  if (error) throw new Error(error.message)

  return (data || [])
    .filter((row) => !isVisitorAdminUser(row.username))
    .map((row) => {
      const allowedMenus = normalizeMenuPermissions(row.allowed_menus, MENU_KEYS)
      return {
        id: Number(row.id),
        username: String(row.username ?? ''),
        displayName: String(row.display_name ?? ''),
        isActive: Boolean(row.is_active),
        hasTicketHubAccess: allowedMenus.includes('ticket-hub'),
      }
    })
}

// Helper: load all app users that have 'ticket-hub' permission and merge their org assignments
async function getTicketHubUsers() {
  const { client, usersTable } = getSupabaseClient()
  const { data, error } = await client
    .from(usersTable)
    .select('id, username, display_name, is_active, allowed_menus')
    .contains('allowed_menus', ['ticket-hub'])
    .order('username', { ascending: true })

  if (error) throw new Error(error.message)

  const users = (data || [])
  const organizationMap = await getTicketHubOrganizationMap(users.map((row) => Number(row.id)))

  return users.map((row) => ({
    id: Number(row.id),
    username: String(row.username ?? ''),
    displayName: String(row.display_name ?? ''),
    isActive: Boolean(row.is_active),
    ticketOrganizations: organizationMap.get(Number(row.id)) ?? [],
  }))
}

async function grantTicketHubAccess(userId, organizations) {
  const { client, usersTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(usersTable)
    .select('id, username, display_name, is_active, allowed_menus')
    .eq('id', userId)
    .single()

  if (error) throw new Error(error.message)

  if (isVisitorAdminUser(row.username)) {
    throw new Error('O usuario visitor nao pode ser cadastrado nesta administracao.')
  }

  const currentMenus = normalizeMenuPermissions(row.allowed_menus, MENU_KEYS)
  const nextMenus = currentMenus.includes('ticket-hub')
    ? currentMenus
    : [...currentMenus, 'ticket-hub']

  const { data: updatedRow, error: updateError } = await client
    .from(usersTable)
    .update({ allowed_menus: nextMenus })
    .eq('id', userId)
    .select('id, username, display_name, is_active, allowed_menus')
    .single()

  if (updateError) throw new Error(updateError.message)

  const savedOrganizations = await upsertTicketHubOrganizations(userId, organizations)

  return {
    id: Number(updatedRow.id),
    username: String(updatedRow.username ?? ''),
    displayName: String(updatedRow.display_name ?? ''),
    isActive: Boolean(updatedRow.is_active),
    ticketOrganizations: savedOrganizations,
  }
}

app.get('/api/ticket-hub/app-users', async (req, res) => {
  try {
    assertVisitorAdmin(req)
    const users = await listTicketHubAppUsers()
    return res.json(users)
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /acesso negado/i.test(detail) ? 403 : 500
    return res.status(status).json({ error: `Falha ao buscar usuarios da aplicacao: ${detail}` })
  }
})

app.get('/api/ticket-hub/users', async (req, res) => {
  try {
    assertVisitorAdmin(req)
    const users = await getTicketHubUsers()
    return res.json(users)
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /acesso negado/i.test(detail) ? 403 : 500
    return res.status(status).json({ error: `Falha ao buscar usuarios: ${detail}` })
  }
})

app.post('/api/ticket-hub/users', async (req, res) => {
  try {
    assertVisitorAdmin(req)

    const userId = Number(String(req.body?.userId ?? '').trim())
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ error: 'Usuario selecionado invalido.' })
    }

    const organizations = normalizeOrganizationIds(req.body?.organizations)

    const item = await grantTicketHubAccess(userId, organizations)
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /acesso negado/i.test(detail) ? 403 : 400
    return res.status(status).json({ error: `Falha ao cadastrar acesso: ${detail}` })
  }
})

app.put('/api/ticket-hub/users/:id/organizations', async (req, res) => {
  try {
    assertVisitorAdmin(req)
    const id = Number(String(req.params.id ?? '').trim())
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID de usuario invalido.' })
    }

    const orgs = normalizeOrganizationIds(req.body?.organizations)

    // Confirm user exists and has ticket-hub permission
    const { client, usersTable } = getSupabaseClient()
    const { data, error } = await client
      .from(usersTable)
      .select('id')
      .eq('id', id)
      .contains('allowed_menus', ['ticket-hub'])
      .maybeSingle()

    if (error) throw new Error(error.message)
    if (!data) {
      return res.status(404).json({ error: 'Usuario nao encontrado ou sem permissao ticket-hub.' })
    }

    const savedOrganizations = await upsertTicketHubOrganizations(id, orgs)
    return res.json({ ok: true, organizations: savedOrganizations })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /acesso negado/i.test(detail) ? 403 : 400
    return res.status(status).json({ error: `Falha ao atualizar organizacoes: ${detail}` })
  }
})

app.get('/api/ticket-hub/tickets', async (req, res) => {
  if (!TOMTICKET_API_TOKEN) {
    return res.status(500).json({ error: 'Token TomTicket não configurado no servidor.' })
  }

  try {
    const sessionUser = getSessionUserFromRequest(req)
    const userAccess = await getTicketHubUserAccessByUsername(sessionUser.username)
    const parsePositiveNumber = (value) => {
      const parsed = Number(value)
      if (!Number.isFinite(parsed) || parsed <= 0) return null
      return Math.floor(parsed)
    }
    const requestedPage = parsePositiveNumber(req.query.page)
    const situationRaw = String(req.query.situation ?? '').trim()
    const situation = /^[\d,]+$/.test(situationRaw) ? situationRaw : ''

    // Non-visitor users can only query tickets for organizations granted in administration.
    if (!userAccess.isVisitor && !userAccess.organizations.length) {
      if (requestedPage) {
        return res.json({
          tickets: [],
          page: requestedPage,
          pages: null,
          next_page: null,
          previous_page: requestedPage > 1 ? requestedPage - 1 : null,
        })
      }
      return res.json({ tickets: [] })
    }

    const headers = {
      'Authorization': `Bearer ${TOMTICKET_API_TOKEN}`,
      'Content-Type': 'application/json',
    }
    const MAX_TOMTICKET_PAGES = 200
    const DEFAULT_TOMTICKET_PAGE_SIZE = 50

    const getTicketKey = (item) => String(item?.id ?? item?.ticket_id ?? '') || JSON.stringify(item)

    const getTicketPaginationInfo = (payload) => {
      const readNestedPaginationValue = (node, keys, depth = 0) => {
        if (!node || depth > 5) return null

        if (Array.isArray(node)) {
          for (const item of node) {
            const value = readNestedPaginationValue(item, keys, depth + 1)
            if (value != null) return value
          }
          return null
        }

        if (typeof node !== 'object') return null
        for (const key of keys) {
          if (Object.prototype.hasOwnProperty.call(node, key)) {
            return node[key]
          }
        }

        for (const value of Object.values(node)) {
          const nested = readNestedPaginationValue(value, keys, depth + 1)
          if (nested != null) return nested
        }

        return null
      }

      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return {
          currentPage: null,
          totalPages: null,
          pageSize: null,
          nextPage: null,
          previousPage: null,
        }
      }

      return {
        currentPage: parsePositiveNumber(readNestedPaginationValue(payload, ['page', 'current_page', 'currentPage'])),
        totalPages: parsePositiveNumber(readNestedPaginationValue(payload, ['pages', 'total_pages', 'totalPages', 'last_page', 'lastPage'])),
        pageSize: parsePositiveNumber(readNestedPaginationValue(payload, ['per_page', 'page_size', 'pageSize', 'limit'])),
        nextPage: parsePositiveNumber(readNestedPaginationValue(payload, ['next_page', 'nextPage'])),
        previousPage: parsePositiveNumber(readNestedPaginationValue(payload, ['previous_page', 'previousPage', 'prev_page', 'prevPage'])),
      }
    }

    const fetchTomTicketList = async (organizationId = '', page = 1, sit = '') => {
      const url = new URL(`${TOMTICKET_API_BASE_URL}/ticket/list`)
      url.searchParams.set('page', String(page))
      if (organizationId) {
        url.searchParams.set('organization_id', organizationId)
      }
      // Append situation without encoding commas (URLSearchParams.set encodes them as %2C)
      const finalUrl = sit ? `${url.toString()}&situation=${sit}` : url.toString()

      const response = await fetch(finalUrl, {
        method: 'GET',
        headers,
      })

      if (!response.ok) {
        const detail = await response.text()
        throw new Error(detail || `Erro ${response.status} na API TomTicket.`)
      }

      return response.json()
    }

    const fetchTomTicketListPage = async (organizationId = '', page = 1, sit = '') => {
      const data = await fetchTomTicketList(organizationId, page, sit)
      return {
        items: extractTomTicketTickets(data),
        pageInfo: getTicketPaginationInfo(data),
      }
    }

    if (requestedPage) {
      if (userAccess.isVisitor) {
        const { items, pageInfo } = await fetchTomTicketListPage('', requestedPage, situation)
        const expectedPageSize = pageInfo.pageSize || DEFAULT_TOMTICKET_PAGE_SIZE
        const pages = pageInfo.totalPages
        const nextPage = pageInfo.nextPage
          ?? (pages && requestedPage < pages ? requestedPage + 1 : (items.length >= expectedPageSize ? requestedPage + 1 : null))
        const previousPage = pageInfo.previousPage ?? (requestedPage > 1 ? requestedPage - 1 : null)

        return res.json({
          tickets: items,
          page: requestedPage,
          pages,
          next_page: nextPage,
          previous_page: previousPage,
        })
      }

      const mapByKey = new Map()
      let aggregatedPages = null
      let hasAnyNextPage = false
      for (const organizationId of userAccess.organizations) {
        try {
          const { items, pageInfo } = await fetchTomTicketListPage(organizationId, requestedPage, situation)
          for (const item of items) {
            const key = getTicketKey(item)
            if (!mapByKey.has(key)) {
              mapByKey.set(key, item)
            }
          }

          const expectedPageSize = pageInfo.pageSize || DEFAULT_TOMTICKET_PAGE_SIZE
          const orgHasNextPage = pageInfo.nextPage
            ? true
            : (pageInfo.totalPages ? requestedPage < pageInfo.totalPages : items.length >= expectedPageSize)
          if (orgHasNextPage) hasAnyNextPage = true

          if (pageInfo.totalPages) {
            aggregatedPages = aggregatedPages ? Math.max(aggregatedPages, pageInfo.totalPages) : pageInfo.totalPages
          }
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error ?? '')
          if (/organization not found/i.test(detail)) {
            continue
          }
          throw error
        }
      }

      return res.json({
        tickets: Array.from(mapByKey.values()),
        page: requestedPage,
        pages: aggregatedPages,
        next_page: hasAnyNextPage ? requestedPage + 1 : null,
        previous_page: requestedPage > 1 ? requestedPage - 1 : null,
      })
    }

    const fetchTomTicketListAllPages = async (organizationId = '', sit = '') => {
      const mapByKey = new Map()
      let repeatedPagesWithoutNewItems = 0

      for (let page = 1; page <= MAX_TOMTICKET_PAGES; page += 1) {
        const data = await fetchTomTicketList(organizationId, page, sit)
        const items = extractTomTicketTickets(data)
        if (!items.length) {
          break
        }

        let addedInPage = 0
        for (const item of items) {
          const key = getTicketKey(item)
          if (!mapByKey.has(key)) {
            mapByKey.set(key, item)
            addedInPage += 1
          }
        }

        const pageInfo = getTicketPaginationInfo(data)
        if (pageInfo.totalPages && page >= pageInfo.totalPages) {
          break
        }

        const expectedPageSize = pageInfo.pageSize || DEFAULT_TOMTICKET_PAGE_SIZE
        if (items.length < expectedPageSize) {
          break
        }

        if (addedInPage === 0) {
          repeatedPagesWithoutNewItems += 1
        } else {
          repeatedPagesWithoutNewItems = 0
        }

        // Safety guard if API keeps returning duplicated pages.
        if (repeatedPagesWithoutNewItems >= 2) {
          break
        }
      }

      return Array.from(mapByKey.values())
    }

    let tickets = []
    if (userAccess.isVisitor) {
      tickets = await fetchTomTicketListAllPages('', situation)
    } else {
      const mapByKey = new Map()
      for (const organizationId of userAccess.organizations) {
        try {
          const items = await fetchTomTicketListAllPages(organizationId, situation)
          for (const item of items) {
            const key = getTicketKey(item)
            if (!mapByKey.has(key)) {
              mapByKey.set(key, item)
            }
          }
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error ?? '')
          if (/organization not found/i.test(detail)) {
            continue
          }
          throw error
        }
      }
      tickets = Array.from(mapByKey.values())
    }

    return res.json({ tickets })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /acesso negado/i.test(detail) ? 403 : 500
    return res.status(status).json({ error: `Falha ao consultar chamados: ${detail}` })
  }
})

async function handleTicketHubTicketDetail(req, res) {
  if (!TOMTICKET_API_TOKEN) {
    return res.status(500).json({ error: 'Token TomTicket não configurado no servidor.' })
  }

  try {
    const queryTicketIdRaw = Array.isArray(req.query.ticket_id) ? req.query.ticket_id[0] : req.query.ticket_id
    const ensureOperatorLinkRaw = Array.isArray(req.query.ensure_operator_linked)
      ? req.query.ensure_operator_linked[0]
      : req.query.ensure_operator_linked
    const shouldEnsureOperatorLink = String(ensureOperatorLinkRaw || '').trim() === '1'
    const paramTicketIdRaw = req.params?.ticketId
    const ticketId = String(queryTicketIdRaw || paramTicketIdRaw || '').trim()
    if (!ticketId) {
      return res.status(400).json({ error: 'ID do chamado não informado.' })
    }

    const sessionUser = getSessionUserFromRequest(req)
    const userAccess = await getTicketHubUserAccessByUsername(sessionUser.username)

    const url = new URL(`${TOMTICKET_API_BASE_URL}/ticket/detail`)
    url.searchParams.set('ticket_id', ticketId)

    const fetchTicketDetailFromApi = async () => {
      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${TOMTICKET_API_TOKEN}`,
          'Content-Type': 'application/json',
        },
      })

      if (!response.ok) {
        const detail = await response.text()
        throw new Error(detail || `Erro ${response.status} na API TomTicket.`)
      }

      const payload = await response.json()
      const detailData = payload?.data && typeof payload.data === 'object' ? payload.data : payload

      if (!detailData || typeof detailData !== 'object') {
        throw new Error('Resposta inválida da API de detalhe do chamado.')
      }

      return detailData
    }

    let detailData = await fetchTicketDetailFromApi()

    if (shouldEnsureOperatorLink) {
      const operator = detailData?.operator && typeof detailData.operator === 'object'
        ? detailData.operator
        : null
      const operatorId = String(operator?.id ?? '').trim()
      const operatorName = String(operator?.name ?? '').trim().toUpperCase()
      const shouldLinkOperator = operatorId !== TOMTICKET_DEFAULT_OPERATOR_ID || operatorName !== 'VISITOR'

      if (shouldLinkOperator) {
        const formPayload = new URLSearchParams({
          ticket_id: ticketId,
          operator_id: TOMTICKET_DEFAULT_OPERATOR_ID,
        })

        let linkResponse = await fetch(`${TOMTICKET_API_BASE_URL}/ticket/operator/link`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${TOMTICKET_API_TOKEN}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: formPayload.toString(),
        })

        if (!linkResponse.ok) {
          // Some TomTicket environments only parse multipart bodies for this endpoint.
          const multipartPayload = new FormData()
          multipartPayload.append('ticket_id', ticketId)
          multipartPayload.append('operator_id', TOMTICKET_DEFAULT_OPERATOR_ID)

          linkResponse = await fetch(`${TOMTICKET_API_BASE_URL}/ticket/operator/link`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${TOMTICKET_API_TOKEN}`,
            },
            body: multipartPayload,
          })
        }

        if (!linkResponse.ok) {
          const detail = await linkResponse.text()
          throw new Error(detail || `Erro ${linkResponse.status} ao vincular operador na API TomTicket.`)
        }

        // Reload detail after linking so frontend receives operator already associated.
        detailData = await fetchTicketDetailFromApi()
      }
    }

    if (!userAccess.isVisitor) {
      const allowedOrganizationIds = new Set(normalizeOrganizationIds(userAccess.organizations))
      const ticketOrganizationIds = extractTicketDetailOrganizationIds(detailData)
      const hasAllowedOrganization = ticketOrganizationIds.some((organizationId) => allowedOrganizationIds.has(organizationId))

      if (ticketOrganizationIds.length > 0 && !hasAllowedOrganization) {
        return res.status(403).json({ error: 'Acesso negado para este chamado.' })
      }
    }

    return res.json({ detail: detailData })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /acesso negado/i.test(detail) ? 403 : 500
    return res.status(status).json({ error: `Falha ao consultar detalhe do chamado: ${detail}` })
  }
}

app.get('/api/ticket-hub/tickets/detail', handleTicketHubTicketDetail)

app.get('/api/ticket-hub/tickets/:ticketId/detail', async (req, res) => {
  return handleTicketHubTicketDetail(req, res)
})

app.post('/api/ticket-hub/tickets/reply/operator', async (req, res) => {
  if (!TOMTICKET_API_TOKEN) {
    return res.status(500).json({ error: 'Token TomTicket não configurado no servidor.' })
  }

  try {
    const sessionUser = getSessionUserFromRequest(req)
    const userAccess = await getTicketHubUserAccessByUsername(sessionUser.username)

    const ticketId = String(req.body?.ticket_id ?? '').trim()
    const message = String(req.body?.message ?? '').trim()
    const attachmentsRaw = Array.isArray(req.body?.attachment) ? req.body.attachment : []
    const startDate = String(req.body?.start_date ?? '').trim()
    const endDate = String(req.body?.end_date ?? '').trim()

    if (!ticketId) {
      return res.status(400).json({ error: 'Campo ticket_id é obrigatório.' })
    }

    if (!message) {
      return res.status(400).json({ error: 'Campo message é obrigatório.' })
    }

    const detailUrl = new URL(`${TOMTICKET_API_BASE_URL}/ticket/detail`)
    detailUrl.searchParams.set('ticket_id', ticketId)
    const detailResponse = await fetch(detailUrl.toString(), {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${TOMTICKET_API_TOKEN}`,
        'Content-Type': 'application/json',
      },
    })

    if (!detailResponse.ok) {
      const detail = await detailResponse.text()
      throw new Error(detail || `Erro ${detailResponse.status} ao validar ticket na API TomTicket.`)
    }

    const detailPayload = await detailResponse.json()
    const detailData = detailPayload?.data && typeof detailPayload.data === 'object' ? detailPayload.data : detailPayload

    if (!userAccess.isVisitor) {
      const allowedOrganizationIds = new Set(normalizeOrganizationIds(userAccess.organizations))
      const ticketOrganizationIds = extractTicketDetailOrganizationIds(detailData)
      const hasAllowedOrganization = ticketOrganizationIds.some((organizationId) => allowedOrganizationIds.has(organizationId))

      if (ticketOrganizationIds.length > 0 && !hasAllowedOrganization) {
        return res.status(403).json({ error: 'Acesso negado para responder este chamado.' })
      }
    }

    const form = new FormData()
    form.append('ticket_id', ticketId)
    form.append('message', message)

    if (startDate && endDate) {
      form.append('start_date', startDate)
      form.append('end_date', endDate)
    }

    for (let index = 0; index < attachmentsRaw.length; index += 1) {
      const attachment = attachmentsRaw[index]
      if (!attachment || typeof attachment !== 'object') continue

      const fileName = String(attachment.name ?? '').trim() || `attachment-${index + 1}.bin`
      const contentType = String(attachment.type ?? '').trim() || 'application/octet-stream'
      const base64Raw = String(attachment.contentBase64 ?? '').trim()
      const base64 = base64Raw.includes(',') ? base64Raw.split(',').pop() : base64Raw

      if (!base64) continue

      const bytes = Buffer.from(base64, 'base64')
      const blob = new Blob([bytes], { type: contentType })
      form.append(`attachment[${index}]`, blob, fileName)
    }

    const response = await fetch(`${TOMTICKET_API_BASE_URL}/ticket/reply/operator`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${TOMTICKET_API_TOKEN}`,
      },
      body: form,
    })

    if (!response.ok) {
      const detail = await response.text()
      throw new Error(detail || `Erro ${response.status} na API TomTicket ao responder chamado.`)
    }

    const data = await response.json()
    return res.json({ ok: true, data })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    const status = /acesso negado/i.test(detail) ? 403 : 500
    return res.status(status).json({ error: `Falha ao responder chamado: ${detail}` })
  }
})

// ─── Cadastros Basicos > Validacao de Rubricas ───────────────────────────────

const RUBRICA_CATALOG_OPTIONS = Object.freeze([
  { key: 'natureza-rubricas', label: 'Tabela de Natureza de Rubricas', allowMultipleLinks: false },
  { key: 'inc-cp', label: 'Tabela Inc. CP', allowMultipleLinks: false },
  { key: 'inc-fgts', label: 'Tabela Inc. FGTS', allowMultipleLinks: false },
  { key: 'inc-pis', label: 'Tabela Inc. PIS', allowMultipleLinks: false },
  { key: 'inc-rpps', label: 'Tabela Inc. RPPS', allowMultipleLinks: false },
  { key: 'inc-irrf', label: 'Tabela Inc. IRRF', allowMultipleLinks: false },
  { key: 'dirf-protheus', label: 'Tabela DIRF - Protheus', allowMultipleLinks: false },
  { key: 'id-calculo-protheus', label: 'Tabela ID CALCULO - Protheus', allowMultipleLinks: true },
])

const RUBRICA_CATALOG_BY_KEY = new Map(RUBRICA_CATALOG_OPTIONS.map((item) => [item.key, item]))

const RUBRICA_CATALOG_SELECT = 'id, catalog_key, catalog_label, allow_multiple_links'
const RUBRICA_ITEM_SELECT = 'id, catalog_id, code, short_description, full_description, valid_from, valid_to, reference_links, created_at, updated_at'

function parseRubricaCatalogKey(raw) {
  const key = String(raw ?? '').trim()
  const catalog = RUBRICA_CATALOG_BY_KEY.get(key)
  if (!catalog) {
    throw new Error('Cadastro de rubrica invalido.')
  }
  return catalog
}

function normalizeRubricaCatalogDbRow(row) {
  const key = String(row?.catalog_key ?? '').trim()
  const configured = RUBRICA_CATALOG_BY_KEY.get(key)
  return {
    id: Number(row?.id ?? 0),
    key,
    label: String(row?.catalog_label ?? configured?.label ?? key),
    allowMultipleLinks: row?.allow_multiple_links === true || configured?.allowMultipleLinks === true,
  }
}

async function getRubricaCatalogFromDb(catalogKey) {
  const { client, rubricaCatalogsTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(rubricaCatalogsTable)
    .select(RUBRICA_CATALOG_SELECT)
    .eq('catalog_key', catalogKey)
    .maybeSingle()

  if (error) throw new Error(error.message)

  if (!row) {
    const fallback = RUBRICA_CATALOG_BY_KEY.get(catalogKey)
    if (!fallback) {
      throw new Error('Cadastro de rubrica invalido.')
    }

    const { data: inserted, error: insertError } = await client
      .from(rubricaCatalogsTable)
      .insert({
        catalog_key: fallback.key,
        catalog_label: fallback.label,
        allow_multiple_links: fallback.allowMultipleLinks,
      })
      .select(RUBRICA_CATALOG_SELECT)
      .single()

    if (insertError) throw new Error(insertError.message)
    return normalizeRubricaCatalogDbRow(inserted)
  }

  return normalizeRubricaCatalogDbRow(row)
}

function parseRubricaItemIdInput(raw) {
  const id = Number(String(raw ?? '').trim())
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('ID do cadastro invalido.')
  }
  return id
}

function normalizeRubricaDateInput(value) {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed) return ''

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed

  const br = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (br) return `${br[3]}-${br[2]}-${br[1]}`

  return trimmed
}

function normalizeRubricaLinks(raw) {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map((item) => String(item ?? '').trim()).filter(Boolean)))
  }

  if (typeof raw === 'string') {
    return Array.from(
      new Set(
        raw
          .split(/\r?\n|;/g)
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    )
  }

  return []
}

const RUBRICA_FILE_TO_CATALOG_KEY = [
  { match: /natureza/i, key: 'natureza-rubricas' },
  { match: /inc\.?\s*cp/i, key: 'inc-cp' },
  { match: /inc\.?\s*fgts/i, key: 'inc-fgts' },
  { match: /inc\.?\s*pis/i, key: 'inc-pis' },
  { match: /inc\.?\s*rpps/i, key: 'inc-rpps' },
  { match: /inc\.?\s*irrf/i, key: 'inc-irrf' },
  { match: /dirf/i, key: 'dirf-protheus' },
  { match: /id\s*c[aá]lculo/i, key: 'id-calculo-protheus' },
]

let rubricaDefaultsBootstrapPromise = null
let rubricaDefaultsBootstrapCompleted = false

function normalizeRubricaHeader(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function getFirstNonEmpty(...values) {
  for (const value of values) {
    const text = String(value ?? '').trim()
    if (text) return text
  }
  return ''
}

function parseRubricaSpreadsheetDate(value) {
  const text = String(value ?? '').trim()
  if (!text) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text

  const br = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (br) return `${br[3]}-${br[2]}-${br[1]}`

  const asDate = new Date(text)
  if (!Number.isNaN(asDate.getTime())) {
    return asDate.toISOString().slice(0, 10)
  }

  return null
}

function resolveRubricaCatalogKeyByFilename(fileName) {
  const baseName = fileName.replace(/^\d+\.\s+/, '').trim()
  const normalized = normalizeRubricaHeader(baseName)
  const match = RUBRICA_FILE_TO_CATALOG_KEY.find((item) => item.match.test(normalized))
  return match?.key || ''
}

function extractRubricaRowsFromWorkbook(filePath) {
  const workbook = XLSX.readFile(filePath, { cellDates: false })
  const firstSheetName = workbook.SheetNames[0]
  const sheet = workbook.Sheets[firstSheetName]
  if (!sheet) return []

  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' })
  if (!Array.isArray(matrix) || !matrix.length) return []

  const headerRow = matrix[0].map((cell) => normalizeRubricaHeader(cell))
  const byKeywords = (keywords) => {
    for (let index = 0; index < headerRow.length; index += 1) {
      const header = headerRow[index]
      if (keywords.some((kw) => header.includes(kw))) return index
    }
    return -1
  }

  const idxCodigoNatureza = byKeywords(['codigo da natureza'])
  const idxCodigo = byKeywords(['codigo'])
  const idxDescAbrev = byKeywords(['descricao abreviada'])
  const idxDescComp = byKeywords(['descricao completa'])
  const idxInicio = byKeywords(['inicio da vigencia'])
  const idxFim = byKeywords(['fim da vigencia'])
  const idxLinks = byKeywords(['links de referencia', 'link de referencia', 'link referencia'])

  return matrix
    .slice(1)
    .map((row) => {
      const code = getFirstNonEmpty(row[idxCodigoNatureza], row[idxCodigo])
      const shortDescription = getFirstNonEmpty(row[idxDescAbrev])
      const fullDescription = getFirstNonEmpty(row[idxDescComp], shortDescription)
      const validFrom = parseRubricaSpreadsheetDate(row[idxInicio])
      const validTo = parseRubricaSpreadsheetDate(row[idxFim])
      const rawLinks = getFirstNonEmpty(row[idxLinks])
      const referenceLinks = rawLinks
        ? Array.from(new Set(String(rawLinks).split(/\r?\n|;/g).map((item) => item.trim()).filter(Boolean)))
        : []

      return { code, shortDescription, fullDescription, validFrom, validTo, referenceLinks }
    })
    .filter((item) => item.code && item.shortDescription)
}

async function getRubricaDefaultXlsxFiles() {
  const possibleDirs = [
    path.resolve(__dirname, 'scripts', 'rubricas-defaults'),
    path.resolve(__dirname, 'scripts'),
  ]

  for (const dirPath of possibleDirs) {
    try {
      const entries = await readdir(dirPath, { withFileTypes: true })
      const files = entries
        .filter((entry) => entry.isFile() && /\.xlsx$/i.test(entry.name))
        .map((entry) => path.join(dirPath, entry.name))
      if (files.length) return files
    } catch {
      // try the next possible directory
    }
  }

  return []
}

async function bootstrapRubricaDefaultDataIfNeeded() {
  if (rubricaDefaultsBootstrapCompleted) {
    return
  }

  if (rubricaDefaultsBootstrapPromise) {
    return rubricaDefaultsBootstrapPromise
  }

  rubricaDefaultsBootstrapPromise = (async () => {
    const { client, rubricaCatalogsTable, rubricaItemsTable } = getSupabaseClient()

    const { count, error: countError } = await client
      .from(rubricaItemsTable)
      .select('id', { count: 'exact', head: true })

    if (countError) {
      console.warn(`[rubricas-default] Nao foi possivel verificar registros existentes: ${countError.message}`)
      return
    }

    if ((count || 0) > 0) {
      rubricaDefaultsBootstrapCompleted = true
      return
    }

    const { error: catalogSeedError } = await client
      .from(rubricaCatalogsTable)
      .upsert(
        RUBRICA_CATALOG_OPTIONS.map((catalog) => ({
          catalog_key: catalog.key,
          catalog_label: catalog.label,
          allow_multiple_links: catalog.allowMultipleLinks,
        })),
        { onConflict: 'catalog_key' },
      )

    if (catalogSeedError) {
      console.warn(`[rubricas-default] Falha ao garantir catalogos: ${catalogSeedError.message}`)
      return
    }

    const xlsxFiles = await getRubricaDefaultXlsxFiles()
    if (!xlsxFiles.length) {
      console.warn('[rubricas-default] Nenhuma planilha .xlsx encontrada para carga automatica.')
      return
    }

    let totalImported = 0

    const { data: catalogRows, error: catalogRowsError } = await client
      .from(rubricaCatalogsTable)
      .select(RUBRICA_CATALOG_SELECT)

    if (catalogRowsError) {
      console.warn(`[rubricas-default] Falha ao ler catalogos apos seed: ${catalogRowsError.message}`)
      return
    }

    const catalogByKey = new Map((catalogRows || []).map((row) => {
      const normalized = normalizeRubricaCatalogDbRow(row)
      return [normalized.key, normalized]
    }))

    for (const filePath of xlsxFiles) {
      const fileName = path.basename(filePath)
      const catalogKey = resolveRubricaCatalogKeyByFilename(fileName)
      if (!catalogKey) continue

      const catalog = catalogByKey.get(catalogKey)
      if (!catalog || !catalog.id) continue

      const rows = extractRubricaRowsFromWorkbook(filePath)
      if (!rows.length) continue

      const payload = rows.map((row) => ({
        catalog_id: catalog.id,
        catalog_key: catalog.key,
        code: row.code,
        short_description: row.shortDescription,
        full_description: row.fullDescription,
        valid_from: row.validFrom,
        valid_to: row.validTo,
        reference_links: catalogKey === 'id-calculo-protheus' ? row.referenceLinks : row.referenceLinks.slice(0, 1),
      }))

      const deduped = Array.from(new Map(payload.map((item) => [item.code, item])).values())
      if (!deduped.length) continue

      const { error } = await client.from(rubricaItemsTable).upsert(deduped, { onConflict: 'catalog_id,code' })
      if (error) {
        console.warn(`[rubricas-default] Falha ao importar ${fileName}: ${error.message}`)
        continue
      }

      totalImported += deduped.length
    }

    if (totalImported > 0) {
      console.log(`[rubricas-default] Carga automatica concluida com ${totalImported} registro(s).`)
      rubricaDefaultsBootstrapCompleted = true
      return
    }

    const { count: finalCount, error: finalCountError } = await client
      .from(rubricaItemsTable)
      .select('id', { count: 'exact', head: true })

    if (finalCountError) {
      console.warn(`[rubricas-default] Nao foi possivel validar carga final: ${finalCountError.message}`)
      return
    }

    if ((finalCount || 0) > 0) {
      rubricaDefaultsBootstrapCompleted = true
      console.log(`[rubricas-default] Tabela de itens ja possui ${finalCount} registro(s) apos bootstrap.`)
      return
    }

    console.warn('[rubricas-default] Bootstrap concluido sem registros importados; nova tentativa sera feita no proximo acesso.')
  })().finally(() => {
    rubricaDefaultsBootstrapPromise = null
  })

  return rubricaDefaultsBootstrapPromise
}

function normalizeRubricaCatalogRow(row) {
  const normalized = normalizeRubricaCatalogDbRow(row)
  return {
    id: normalized.id,
    key: normalized.key,
    label: normalized.label,
    allowMultipleLinks: normalized.allowMultipleLinks,
  }
}

function normalizeRubricaItemRow(row, catalogKey = '') {
  const normalizedCatalogKey = String(catalogKey || row.catalog_key || '').trim()
  return {
    id: Number(row.id ?? 0),
    catalogKey: normalizedCatalogKey,
    code: String(row.code ?? ''),
    shortDescription: String(row.short_description ?? ''),
    fullDescription: String(row.full_description ?? ''),
    validFrom: String(row.valid_from ?? ''),
    validTo: String(row.valid_to ?? ''),
    referenceLinks: normalizeRubricaLinks(row.reference_links),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  }
}

function parseRubricaItemPayload(payload, catalog) {
  const links = normalizeRubricaLinks(payload.referenceLinks ?? payload.referenceLinksText)
  return {
    catalog_id: catalog.id,
    catalog_key: catalog.key,
    code: String(payload.code ?? '').trim(),
    short_description: String(payload.shortDescription ?? '').trim(),
    full_description: String(payload.fullDescription ?? '').trim(),
    valid_from: normalizeRubricaDateInput(payload.validFrom) || null,
    valid_to: normalizeRubricaDateInput(payload.validTo) || null,
    reference_links: catalog.allowMultipleLinks ? links : links.slice(0, 1),
    updated_at: new Date().toISOString(),
  }
}

function validateRubricaItemPayload(parsed) {
  if (!parsed.code) {
    throw new Error('Codigo obrigatorio.')
  }

  if (!parsed.short_description) {
    throw new Error('Descricao abreviada obrigatoria.')
  }

  if (!parsed.full_description) {
    throw new Error('Descricao completa obrigatoria.')
  }

  if (parsed.valid_from && parsed.valid_to && parsed.valid_to < parsed.valid_from) {
    throw new Error('Fim da vigencia nao pode ser menor que o inicio da vigencia.')
  }
}

async function listRubricaCatalogs() {
  await bootstrapRubricaDefaultDataIfNeeded()

  const { client, rubricaCatalogsTable } = getSupabaseClient()
  const { data: rows, error } = await client
    .from(rubricaCatalogsTable)
    .select(RUBRICA_CATALOG_SELECT)
    .order('id', { ascending: true })

  if (error) throw new Error(error.message)

  const fromDb = Array.isArray(rows) ? rows.map(normalizeRubricaCatalogRow) : []
  const finalCatalogs = fromDb.length
    ? fromDb
    : RUBRICA_CATALOG_OPTIONS.map((item) => ({
      key: item.key,
      label: item.label,
      allowMultipleLinks: item.allowMultipleLinks,
    }))

  return finalCatalogs.filter((item) => RUBRICA_CATALOG_BY_KEY.has(item.key))
}

async function listRubricaItems(catalog) {
  await bootstrapRubricaDefaultDataIfNeeded()

  const catalogRow = await getRubricaCatalogFromDb(catalog.key)

  const { client, rubricaItemsTable } = getSupabaseClient()
  const { data: rows, error } = await client
    .from(rubricaItemsTable)
    .select(RUBRICA_ITEM_SELECT)
    .eq('catalog_id', catalogRow.id)
    .order('code', { ascending: true })
    .order('id', { ascending: true })

  if (error) throw new Error(error.message)
  return (rows || []).map((row) => normalizeRubricaItemRow(row, catalogRow.key))
}

async function createRubricaItem(catalog, payload) {
  const catalogRow = await getRubricaCatalogFromDb(catalog.key)
  const parsed = parseRubricaItemPayload(payload, catalogRow)
  validateRubricaItemPayload(parsed)

  const { client, rubricaItemsTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(rubricaItemsTable)
    .insert({ ...parsed, created_at: new Date().toISOString() })
    .select(RUBRICA_ITEM_SELECT)
    .single()

  if (error) throw new Error(error.message)
  return normalizeRubricaItemRow(row, catalogRow.key)
}

async function updateRubricaItem(id, catalog, payload) {
  const catalogRow = await getRubricaCatalogFromDb(catalog.key)
  const parsed = parseRubricaItemPayload(payload, catalogRow)
  validateRubricaItemPayload(parsed)

  const { client, rubricaItemsTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(rubricaItemsTable)
    .update(parsed)
    .eq('id', id)
    .eq('catalog_id', catalogRow.id)
    .select(RUBRICA_ITEM_SELECT)
    .single()

  if (error) throw new Error(error.message)
  return normalizeRubricaItemRow(row, catalogRow.key)
}

async function deleteRubricaItem(id, catalog) {
  const catalogRow = await getRubricaCatalogFromDb(catalog.key)
  const { client, rubricaItemsTable } = getSupabaseClient()
  const { error } = await client
    .from(rubricaItemsTable)
    .delete()
    .eq('id', id)
    .eq('catalog_id', catalogRow.id)

  if (error) throw new Error(error.message)
}

const RUBRICA_RULE_SET_SELECT = 'id, name, description, source_file_name, created_at, updated_at'
const RUBRICA_RULE_ITEM_SELECT = '*'

const RUBRICA_RULE_SETUP_SQL = `
create table if not exists public.rubrica_rule_sets (
  id bigserial primary key,
  name text not null unique,
  description text not null default '',
  source_file_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.rubrica_rule_items (
  id bigserial primary key,
  rule_set_id bigint not null
    references public.rubrica_rule_sets(id)
    on update cascade
    on delete cascade,
  sort_order integer not null default 0,
  ${RUBRICA_RULE_FIELD_DEFINITIONS.map((field) => `${field.key} text not null default ''`).join(',\n  ')},
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'rubrica_rule_items'
      and column_name = 'rv_origem'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'rubrica_rule_items'
      and column_name = 'rv_naturez'
  ) then
    alter table public.rubrica_rule_items
      add column rv_naturez text not null default '';
  end if;

  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'rubrica_rule_items'
      and column_name = 'rv_origem'
  ) then
    update public.rubrica_rule_items
    set rv_naturez = rv_origem
    where coalesce(rv_naturez, '') = ''
      and coalesce(rv_origem, '') <> '';
  end if;
end;
$$;

create index if not exists idx_rubrica_rule_items_rule_set_sort
  on public.rubrica_rule_items (rule_set_id, sort_order, id);

create or replace function public.set_rubrica_rule_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_rubrica_rule_sets_updated_at on public.rubrica_rule_sets;

create trigger trg_rubrica_rule_sets_updated_at
before update on public.rubrica_rule_sets
for each row
execute function public.set_rubrica_rule_updated_at();

drop trigger if exists trg_rubrica_rule_items_updated_at on public.rubrica_rule_items;

create trigger trg_rubrica_rule_items_updated_at
before update on public.rubrica_rule_items
for each row
execute function public.set_rubrica_rule_updated_at();

alter table public.rubrica_rule_sets disable row level security;
alter table public.rubrica_rule_items disable row level security;
`

let rubricaRuleSetupPromise = null
let rubricaRuleSetupCompleted = false
let rubricaRuleNatureColumn = 'rv_naturez'
let rubricaRuleNatureColumnPromise = null

function getSupabaseErrorText(error) {
  return [
    String(error?.message || '').trim(),
    String(error?.details || '').trim(),
    String(error?.hint || '').trim(),
    String(error?.code || '').trim(),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function isRelationMissingError(error) {
  const message = getSupabaseErrorText(error)
  return (
    message.includes('does not exist') ||
    message.includes('not found') ||
    message.includes('42p01') ||
    message.includes('schema cache') ||
    message.includes('could not find the table')
  )
}

function isExecFunctionMissingError(error) {
  const message = getSupabaseErrorText(error)
  return message.includes('function public.exec(sql)') || message.includes('function exec')
}

function isMissingColumnErrorForName(error, columnName) {
  const message = getSupabaseErrorText(error)
  const normalizedColumn = String(columnName || '').trim().toLowerCase()
  return message.includes(`could not find the '${normalizedColumn}' column`) || message.includes(`column ${normalizedColumn} does not exist`)
}

function remapNatureColumnToLegacy(payload) {
  if (Array.isArray(payload)) {
    return payload.map((item) => remapNatureColumnToLegacy(item))
  }

  if (!payload || typeof payload !== 'object') {
    return payload
  }

  const data = { ...payload }
  if (Object.prototype.hasOwnProperty.call(data, 'rv_naturez') && !Object.prototype.hasOwnProperty.call(data, 'rv_origem')) {
    data.rv_origem = data.rv_naturez
    delete data.rv_naturez
  }

  return data
}

async function checkRubricaRuleTablesAccessible(client) {
  const [setsResult, itemsResult] = await Promise.all([
    client.from('rubrica_rule_sets').select('id').limit(1),
    client.from('rubrica_rule_items').select('id').limit(1),
  ])

  return {
    setsError: setsResult.error,
    itemsError: itemsResult.error,
    accessible: !setsResult.error && !itemsResult.error,
  }
}

async function ensureRubricaRuleTables() {
  if (rubricaRuleSetupCompleted) {
    return
  }

  if (rubricaRuleSetupPromise) {
    return rubricaRuleSetupPromise
  }

  rubricaRuleSetupPromise = (async () => {
    const { client } = getSupabaseClient()

    const beforeSetup = await checkRubricaRuleTablesAccessible(client)
    if (beforeSetup.accessible) {
      rubricaRuleSetupCompleted = true
      return
    }

    const { error } = await client.rpc('exec', { sql: RUBRICA_RULE_SETUP_SQL })
    if (!error) {
      rubricaRuleSetupCompleted = true
      return
    }

    const afterSetup = await checkRubricaRuleTablesAccessible(client)
    if (afterSetup.accessible) {
      rubricaRuleSetupCompleted = true
      return
    }

    const tableErrors = [afterSetup.setsError, afterSetup.itemsError].filter(Boolean)
    const hasMissingTables = tableErrors.some((currentError) => isRelationMissingError(currentError))
    if (isExecFunctionMissingError(error) && (hasMissingTables || tableErrors.length > 0)) {
      const details = tableErrors.map((currentError) => String(currentError?.message || '')).filter(Boolean).join(' | ')
      throw new Error(
        `Falha ao preparar tabelas da Tabela de Regra: a funcao RPC public.exec(sql) nao existe neste projeto Supabase e as tabelas rubrica_rule_sets/rubrica_rule_items nao estao acessiveis. Execute "npm run setup:rubricas" para criar o schema ou rode o SQL de setup manualmente no Supabase SQL Editor.${details ? ` Detalhes: ${details}` : ''}`
      )
    }

    throw new Error(`Falha ao preparar tabelas da Tabela de Regra: ${error.message}`)
  })().finally(() => {
    rubricaRuleSetupPromise = null
  })

  return rubricaRuleSetupPromise
}

function parseRubricaRuleSetIdInput(raw) {
  const id = Number(String(raw ?? '').trim())
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('ID do cadastro de regra invalido.')
  }
  return id
}

function parseRubricaRuleItemIdInput(raw) {
  const id = Number(String(raw ?? '').trim())
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('ID da regra invalido.')
  }
  return id
}

function normalizeRubricaRuleSetRow(row) {
  return {
    id: Number(row?.id ?? 0),
    name: String(row?.name ?? ''),
    description: String(row?.description ?? ''),
    sourceFileName: String(row?.source_file_name ?? ''),
    createdAt: String(row?.created_at ?? ''),
    updatedAt: String(row?.updated_at ?? ''),
  }
}

function normalizeRubricaRuleItemRow(row) {
  const base = {
    id: Number(row?.id ?? 0),
    ruleSetId: Number(row?.rule_set_id ?? 0),
    sortOrder: Number(row?.sort_order ?? 0),
    createdAt: String(row?.created_at ?? ''),
    updatedAt: String(row?.updated_at ?? ''),
  }

  for (const field of RUBRICA_RULE_FIELD_DEFINITIONS) {
    if (field.key === 'rv_naturez') {
      const currentNature = String(row?.rv_naturez ?? '').trim()
      const legacyNature = String(row?.rv_origem ?? '').trim()
      base[field.key] = currentNature || legacyNature
      continue
    }

    base[field.key] = String(row?.[field.key] ?? '')
  }

  return base
}

async function resolveRubricaRuleNatureColumn() {
  if (rubricaRuleNatureColumnPromise) {
    return rubricaRuleNatureColumnPromise
  }

  rubricaRuleNatureColumnPromise = (async () => {
    const { client, rubricaRuleItemsTable } = getSupabaseClient()

    const natureProbe = await client
      .from(rubricaRuleItemsTable)
      .select('rv_naturez')
      .limit(1)

    if (!natureProbe.error) {
      rubricaRuleNatureColumn = 'rv_naturez'
      return rubricaRuleNatureColumn
    }

    if (!isMissingColumnErrorForName(natureProbe.error, 'rv_naturez')) {
      rubricaRuleNatureColumn = 'rv_naturez'
      return rubricaRuleNatureColumn
    }

    const legacyProbe = await client
      .from(rubricaRuleItemsTable)
      .select('rv_origem')
      .limit(1)

    if (!legacyProbe.error) {
      rubricaRuleNatureColumn = 'rv_origem'
      return rubricaRuleNatureColumn
    }

    rubricaRuleNatureColumn = 'rv_naturez'
    return rubricaRuleNatureColumn
  })().finally(() => {
    rubricaRuleNatureColumnPromise = null
  })

  return rubricaRuleNatureColumnPromise
}

function parseRubricaRuleSetPayload(payload) {
  return {
    name: String(payload?.name ?? '').trim(),
    description: String(payload?.description ?? '').trim(),
    source_file_name: String(payload?.sourceFileName ?? payload?.source_file_name ?? '').trim(),
    updated_at: new Date().toISOString(),
  }
}

function validateRubricaRuleSetPayload(parsed) {
  if (!parsed.name) {
    throw new Error('Nome do cadastro de regra obrigatorio.')
  }
}

async function parseRubricaRuleItemPayload(ruleSetId, payload, defaultSortOrder = 0) {
  const sortOrder = Number(payload?.sortOrder ?? payload?.sort_order ?? defaultSortOrder)
  const natureColumn = await resolveRubricaRuleNatureColumn()
  const parsed = {
    rule_set_id: ruleSetId,
    sort_order: Number.isFinite(sortOrder) ? sortOrder : defaultSortOrder,
    updated_at: new Date().toISOString(),
  }

  for (const field of RUBRICA_RULE_FIELD_DEFINITIONS) {
    const value = String(payload?.[field.key] ?? '').trim()
    if (field.key === 'rv_naturez') {
      parsed[natureColumn] = value
      continue
    }

    parsed[field.key] = value
  }

  return parsed
}

function validateRubricaRuleItemPayload(parsed) {
  for (const field of RUBRICA_RULE_FIELD_DEFINITIONS) {
    if (field.required && !String(parsed[field.key] ?? '').trim()) {
      throw new Error(`Campo obrigatorio nao informado: ${field.label}.`)
    }
  }
}

async function getRubricaRuleSetById(id) {
  await ensureRubricaRuleTables()

  const { client, rubricaRuleSetsTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(rubricaRuleSetsTable)
    .select(RUBRICA_RULE_SET_SELECT)
    .eq('id', id)
    .single()

  if (error) throw new Error(error.message)
  return normalizeRubricaRuleSetRow(row)
}

async function listRubricaRuleSets() {
  await ensureRubricaRuleTables()

  const { client, rubricaRuleSetsTable } = getSupabaseClient()
  const { data: rows, error } = await client
    .from(rubricaRuleSetsTable)
    .select(RUBRICA_RULE_SET_SELECT)
    .order('created_at', { ascending: true })

  if (error) throw new Error(error.message)
  return (rows || []).map(normalizeRubricaRuleSetRow)
}

async function findAvailableRubricaRuleSetName(baseName) {
  const seed = String(baseName || '').trim()
  if (!seed) {
    throw new Error('Nome do cadastro de regra nao informado.')
  }

  const { client, rubricaRuleSetsTable } = getSupabaseClient()
  const normalizedSeed = seed.toLowerCase()

  for (let attempt = 0; attempt < 500; attempt += 1) {
    const candidate = attempt === 0 ? seed : `${seed} (${attempt + 1})`
    const { data: row, error } = await client
      .from(rubricaRuleSetsTable)
      .select('id, name')
      .eq('name', candidate)
      .maybeSingle()

    if (error) {
      throw new Error(error.message)
    }

    if (!row) {
      return candidate
    }

    if (attempt === 0 && String(row.name || '').trim().toLowerCase() === normalizedSeed) {
      continue
    }
  }

  throw new Error('Nao foi possivel gerar um nome disponivel para o cadastro de regra.')
}

async function createRubricaRuleSet(payload, options = { resolveDuplicateName: false }) {
  await ensureRubricaRuleTables()

  const parsed = parseRubricaRuleSetPayload(payload)
  validateRubricaRuleSetPayload(parsed)

  const nameToInsert = options.resolveDuplicateName
    ? await findAvailableRubricaRuleSetName(parsed.name)
    : parsed.name

  const { client, rubricaRuleSetsTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(rubricaRuleSetsTable)
    .insert({
      name: nameToInsert,
      description: parsed.description,
      source_file_name: parsed.source_file_name,
      created_at: new Date().toISOString(),
    })
    .select(RUBRICA_RULE_SET_SELECT)
    .single()

  if (error) throw new Error(error.message)
  return normalizeRubricaRuleSetRow(row)
}

async function updateRubricaRuleSet(id, payload) {
  await ensureRubricaRuleTables()

  const parsed = parseRubricaRuleSetPayload(payload)
  validateRubricaRuleSetPayload(parsed)

  const { client, rubricaRuleSetsTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(rubricaRuleSetsTable)
    .update({
      name: parsed.name,
      description: parsed.description,
      source_file_name: parsed.source_file_name,
      updated_at: parsed.updated_at,
    })
    .eq('id', id)
    .select(RUBRICA_RULE_SET_SELECT)
    .single()

  if (error) throw new Error(error.message)
  return normalizeRubricaRuleSetRow(row)
}

async function deleteRubricaRuleSet(id) {
  await ensureRubricaRuleTables()

  const { client, rubricaRuleSetsTable } = getSupabaseClient()
  const { error } = await client
    .from(rubricaRuleSetsTable)
    .delete()
    .eq('id', id)

  if (error) throw new Error(error.message)
}

async function listRubricaRuleItems(ruleSetId) {
  await ensureRubricaRuleTables()
  await getRubricaRuleSetById(ruleSetId)

  const { client, rubricaRuleItemsTable } = getSupabaseClient()
  const { data: rows, error } = await client
    .from(rubricaRuleItemsTable)
    .select(RUBRICA_RULE_ITEM_SELECT)
    .eq('rule_set_id', ruleSetId)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true })

  if (error) throw new Error(error.message)
  return (rows || []).map(normalizeRubricaRuleItemRow)
}

async function createRubricaRuleItem(ruleSetId, payload) {
  await ensureRubricaRuleTables()
  await getRubricaRuleSetById(ruleSetId)

  const parsed = await parseRubricaRuleItemPayload(ruleSetId, payload)
  validateRubricaRuleItemPayload(parsed)

  const { client, rubricaRuleItemsTable } = getSupabaseClient()
  let insertPayload = { ...parsed, created_at: new Date().toISOString() }
  let { data: row, error } = await client
    .from(rubricaRuleItemsTable)
    .insert(insertPayload)
    .select(RUBRICA_RULE_ITEM_SELECT)
    .single()

  if (error && isMissingColumnErrorForName(error, 'rv_naturez')) {
    rubricaRuleNatureColumn = 'rv_origem'
    insertPayload = remapNatureColumnToLegacy(insertPayload)

    const retryResult = await client
      .from(rubricaRuleItemsTable)
      .insert(insertPayload)
      .select(RUBRICA_RULE_ITEM_SELECT)
      .single()

    row = retryResult.data
    error = retryResult.error
  }

  if (error) throw new Error(error.message)
  return normalizeRubricaRuleItemRow(row)
}

async function updateRubricaRuleItem(ruleSetId, itemId, payload) {
  await ensureRubricaRuleTables()
  await getRubricaRuleSetById(ruleSetId)

  const parsed = await parseRubricaRuleItemPayload(ruleSetId, payload)
  validateRubricaRuleItemPayload(parsed)

  const { client, rubricaRuleItemsTable } = getSupabaseClient()
  let updatePayload = { ...parsed }
  let { data: row, error } = await client
    .from(rubricaRuleItemsTable)
    .update(updatePayload)
    .eq('id', itemId)
    .eq('rule_set_id', ruleSetId)
    .select(RUBRICA_RULE_ITEM_SELECT)
    .single()

  if (error && isMissingColumnErrorForName(error, 'rv_naturez')) {
    rubricaRuleNatureColumn = 'rv_origem'
    updatePayload = remapNatureColumnToLegacy(updatePayload)

    const retryResult = await client
      .from(rubricaRuleItemsTable)
      .update(updatePayload)
      .eq('id', itemId)
      .eq('rule_set_id', ruleSetId)
      .select(RUBRICA_RULE_ITEM_SELECT)
      .single()

    row = retryResult.data
    error = retryResult.error
  }

  if (error) throw new Error(error.message)
  return normalizeRubricaRuleItemRow(row)
}

async function deleteRubricaRuleItem(ruleSetId, itemId) {
  await ensureRubricaRuleTables()

  const { client, rubricaRuleItemsTable } = getSupabaseClient()
  const { error } = await client
    .from(rubricaRuleItemsTable)
    .delete()
    .eq('id', itemId)
    .eq('rule_set_id', ruleSetId)

  if (error) throw new Error(error.message)
}

async function replicateRubricaRuleSet(ruleSetId, payload) {
  await ensureRubricaRuleTables()

  const sourceSet = await getRubricaRuleSetById(ruleSetId)
  const sourceItems = await listRubricaRuleItems(ruleSetId)
  const clonedSet = await createRubricaRuleSet({
    name: payload?.name,
    description: payload?.description || sourceSet.description,
    sourceFileName: sourceSet.sourceFileName,
  })

  if (!sourceItems.length) {
    return clonedSet
  }

  const { client, rubricaRuleItemsTable } = getSupabaseClient()
  const rowsToInsert = await Promise.all(sourceItems.map(async (item, index) => {
    const parsed = await parseRubricaRuleItemPayload(clonedSet.id, item, item.sortOrder || index + 1)
    return {
      ...parsed,
      created_at: new Date().toISOString(),
    }
  }))

  let { error } = await client.from(rubricaRuleItemsTable).insert(rowsToInsert)
  if (error && isMissingColumnErrorForName(error, 'rv_naturez')) {
    rubricaRuleNatureColumn = 'rv_origem'
    const legacyRowsToInsert = remapNatureColumnToLegacy(rowsToInsert)
    const retryResult = await client.from(rubricaRuleItemsTable).insert(legacyRowsToInsert)
    error = retryResult.error
  }

  if (error) {
    await deleteRubricaRuleSet(clonedSet.id)
    throw new Error(error.message)
  }

  return clonedSet
}

async function importRubricaRuleSet(payload) {
  await ensureRubricaRuleTables()

  const rows = Array.isArray(payload?.rows) ? payload.rows : []
  if (!rows.length) {
    throw new Error('Nenhuma regra valida foi enviada para importacao.')
  }

  const createdSet = await createRubricaRuleSet(payload, { resolveDuplicateName: true })

  try {
    const { client, rubricaRuleItemsTable } = getSupabaseClient()
    const insertPayload = await Promise.all(rows.map(async (row, index) => {
      const parsed = await parseRubricaRuleItemPayload(createdSet.id, row, index + 1)
      validateRubricaRuleItemPayload(parsed)
      return {
        ...parsed,
        created_at: new Date().toISOString(),
      }
    }))

    let { error } = await client.from(rubricaRuleItemsTable).insert(insertPayload)
    if (error && isMissingColumnErrorForName(error, 'rv_naturez')) {
      rubricaRuleNatureColumn = 'rv_origem'
      const legacyInsertPayload = remapNatureColumnToLegacy(insertPayload)
      const retryResult = await client.from(rubricaRuleItemsTable).insert(legacyInsertPayload)
      error = retryResult.error
    }

    if (error) {
      throw new Error(error.message)
    }

    return {
      item: createdSet,
      importedCount: insertPayload.length,
    }
  } catch (error) {
    await deleteRubricaRuleSet(createdSet.id)
    throw error
  }
}

app.get('/api/rubricas/catalogs', async (_req, res) => {
  try {
    setNoCacheHeaders(res)
    const items = await listRubricaCatalogs()
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar cadastros de rubricas: ${detail}` })
  }
})

app.get('/api/rubricas/catalogs/:catalogKey/items', async (req, res) => {
  try {
    setNoCacheHeaders(res)
    const catalog = parseRubricaCatalogKey(req.params.catalogKey)
    const items = await listRubricaItems(catalog)
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao buscar registros do cadastro: ${detail}` })
  }
})

app.post('/api/rubricas/catalogs/:catalogKey/items', async (req, res) => {
  try {
    const catalog = parseRubricaCatalogKey(req.params.catalogKey)
    const item = await createRubricaItem(catalog, req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao criar registro de rubrica: ${detail}` })
  }
})

app.put('/api/rubricas/catalogs/:catalogKey/items/:id', async (req, res) => {
  try {
    const catalog = parseRubricaCatalogKey(req.params.catalogKey)
    const id = parseRubricaItemIdInput(req.params.id)
    const item = await updateRubricaItem(id, catalog, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar registro de rubrica: ${detail}` })
  }
})

app.delete('/api/rubricas/catalogs/:catalogKey/items/:id', async (req, res) => {
  try {
    const catalog = parseRubricaCatalogKey(req.params.catalogKey)
    const id = parseRubricaItemIdInput(req.params.id)
    await deleteRubricaItem(id, catalog)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir registro de rubrica: ${detail}` })
  }
})

app.get('/api/rubricas/regras/sets', async (_req, res) => {
  try {
    setNoCacheHeaders(res)
    const items = await listRubricaRuleSets()
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar cadastros da Tabela de Regra: ${detail}` })
  }
})

app.post('/api/rubricas/regras/sets', async (req, res) => {
  try {
    const item = await createRubricaRuleSet(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao criar cadastro da Tabela de Regra: ${detail}` })
  }
})

app.put('/api/rubricas/regras/sets/:id', async (req, res) => {
  try {
    const id = parseRubricaRuleSetIdInput(req.params.id)
    const item = await updateRubricaRuleSet(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar cadastro da Tabela de Regra: ${detail}` })
  }
})

app.delete('/api/rubricas/regras/sets/:id', async (req, res) => {
  try {
    const id = parseRubricaRuleSetIdInput(req.params.id)
    await deleteRubricaRuleSet(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir cadastro da Tabela de Regra: ${detail}` })
  }
})

app.post('/api/rubricas/regras/sets/:id/replicate', async (req, res) => {
  try {
    const id = parseRubricaRuleSetIdInput(req.params.id)
    const item = await replicateRubricaRuleSet(id, req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao replicar cadastro da Tabela de Regra: ${detail}` })
  }
})

app.get('/api/rubricas/regras/sets/:id/items', async (req, res) => {
  try {
    setNoCacheHeaders(res)
    const id = parseRubricaRuleSetIdInput(req.params.id)
    const items = await listRubricaRuleItems(id)
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao buscar regras do cadastro: ${detail}` })
  }
})

app.post('/api/rubricas/regras/sets/:id/items', async (req, res) => {
  try {
    const id = parseRubricaRuleSetIdInput(req.params.id)
    const item = await createRubricaRuleItem(id, req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao criar regra do cadastro: ${detail}` })
  }
})

app.put('/api/rubricas/regras/sets/:id/items/:itemId', async (req, res) => {
  try {
    const id = parseRubricaRuleSetIdInput(req.params.id)
    const itemId = parseRubricaRuleItemIdInput(req.params.itemId)
    const item = await updateRubricaRuleItem(id, itemId, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar regra do cadastro: ${detail}` })
  }
})

app.delete('/api/rubricas/regras/sets/:id/items/:itemId', async (req, res) => {
  try {
    const id = parseRubricaRuleSetIdInput(req.params.id)
    const itemId = parseRubricaRuleItemIdInput(req.params.itemId)
    await deleteRubricaRuleItem(id, itemId)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir regra do cadastro: ${detail}` })
  }
})

app.post('/api/rubricas/regras/import', async (req, res) => {
  try {
    const result = await importRubricaRuleSet(req.body || {})
    return res.status(201).json({ ok: true, ...result })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao importar planilha de regra: ${detail}` })
  }
})

// ─── Propostas Comerciais ────────────────────────────────────────────────────

function parseIncludeFlag(value) {
  if (value === false || value === 0) return false
  if (value === true || value === 1) return true
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase()
    if (v === 'false' || v === '0' || v === 'off' || v === 'nao' || v === 'não') return false
    if (v === 'true' || v === '1' || v === 'on' || v === 'sim') return true
  }
  if (value == null) return true
  return Boolean(value)
}

function normalizePropostaRow(row) {
  const parseJsonb = (val) => {
    if (Array.isArray(val)) return val
    if (typeof val === 'string') {
      try { return JSON.parse(val) } catch { return [] }
    }
    return []
  }

  return {
    id: Number(row.id ?? 0),
    cliente: String(row.cliente ?? ''),
    projeto: String(row.projeto ?? ''),
    contato: String(row.contato ?? ''),
    tipo: String(row.tipo ?? ''),
    dataProposta: String(row.data_proposta ?? ''),
    desenvolvimento: Boolean(row.desenvolvimento),
    objetivo: String(row.objetivo ?? ''),
    escopoTitulo: String(row.escopo_titulo ?? ''),
    escopoConteudo: String(row.escopo_conteudo ?? ''),
    precificacaoTitulo: String(row.precificacao_titulo ?? ''),
    precificacaoDescricao: String(row.precificacao_descricao ?? ''),
    precificacaoItens: parseJsonb(row.precificacao_itens),
    bancoHorasConteudo: String(row.banco_horas_conteudo ?? ''),
    deliveryItens: parseJsonb(row.delivery_itens),
    outrasInformacoes: String(row.outras_informacoes ?? ''),
    incluirObjetivo: parseIncludeFlag(row.incluir_objetivo),
    incluirEscopo: parseIncludeFlag(row.incluir_escopo),
    incluirPrecificacao: parseIncludeFlag(row.incluir_precificacao),
    incluirBancoHoras: parseIncludeFlag(row.incluir_banco_horas),
    incluirDelivery: parseIncludeFlag(row.incluir_delivery),
    incluirOutrasInformacoes: parseIncludeFlag(row.incluir_outras_informacoes),
    status: row.status === 'sent' ? 'sent' : 'draft',
    estimativaId: row.estimativa_id ? Number(row.estimativa_id) : null,
  }
}

function parsePropostaPayload(payload) {
  const parseJsonbField = (val) => {
    if (Array.isArray(val)) return val
    return []
  }

  return {
    cliente: String(payload.cliente ?? '').trim(),
    projeto: String(payload.projeto ?? '').trim(),
    contato: String(payload.contato ?? '').trim(),
    tipo: String(payload.tipo ?? '').trim(),
    data_proposta: String(payload.dataProposta ?? '').trim(),
    desenvolvimento: Boolean(payload.desenvolvimento),
    objetivo: String(payload.objetivo ?? ''),
    escopo_titulo: String(payload.escopoTitulo ?? '').trim(),
    escopo_conteudo: String(payload.escopoConteudo ?? ''),
    precificacao_titulo: String(payload.precificacaoTitulo ?? '').trim(),
    precificacao_descricao: String(payload.precificacaoDescricao ?? ''),
    precificacao_itens: parseJsonbField(payload.precificacaoItens),
    banco_horas_conteudo: String(payload.bancoHorasConteudo ?? ''),
    delivery_itens: parseJsonbField(payload.deliveryItens),
    outras_informacoes: String(payload.outrasInformacoes ?? ''),
    incluir_objetivo: parseIncludeFlag(payload.incluirObjetivo),
    incluir_escopo: parseIncludeFlag(payload.incluirEscopo),
    incluir_precificacao: parseIncludeFlag(payload.incluirPrecificacao),
    incluir_banco_horas: parseIncludeFlag(payload.incluirBancoHoras),
    incluir_delivery: parseIncludeFlag(payload.incluirDelivery),
    incluir_outras_informacoes: parseIncludeFlag(payload.incluirOutrasInformacoes),
    status: payload.status === 'sent' ? 'sent' : 'draft',
    estimativa_id: payload.estimativaId ? Number(payload.estimativaId) : null,
    updated_at: new Date().toISOString(),
  }
}

function validatePropostaPayload(parsed) {
  if (!parsed.cliente) throw new Error('Cliente obrigatorio.')
  if (!parsed.projeto) throw new Error('Projeto obrigatorio.')
  if (!parsed.data_proposta) throw new Error('Data da proposta obrigatoria.')
}

function parsePropIdInput(raw) {
  const id = Number(String(raw ?? '').trim())
  if (!Number.isFinite(id) || id <= 0) throw new Error('ID de proposta invalido.')
  return id
}

const PROPOSTA_SELECT = 'id, cliente, projeto, contato, tipo, data_proposta, desenvolvimento, objetivo, escopo_titulo, escopo_conteudo, precificacao_titulo, precificacao_descricao, precificacao_itens, banco_horas_conteudo, delivery_itens, outras_informacoes, incluir_objetivo, incluir_escopo, incluir_precificacao, incluir_banco_horas, incluir_delivery, incluir_outras_informacoes, status, estimativa_id, created_at, updated_at'

async function listPropostas() {
  const { client, propostasTable } = getSupabaseClient()
  const { data: rows, error } = await client
    .from(propostasTable)
    .select(PROPOSTA_SELECT)
    .order('id', { ascending: false })

  if (error) throw new Error(error.message)
  return (rows || []).map(normalizePropostaRow)
}

async function createProposta(payload) {
  const parsed = parsePropostaPayload(payload)
  validatePropostaPayload(parsed)

  const { client, propostasTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(propostasTable)
    .insert({ ...parsed, created_at: new Date().toISOString() })
    .select(PROPOSTA_SELECT)
    .single()

  if (error) throw new Error(error.message)
  return normalizePropostaRow(row)
}

async function updateProposta(id, payload) {
  const parsed = parsePropostaPayload(payload)
  validatePropostaPayload(parsed)

  const { client, propostasTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(propostasTable)
    .update(parsed)
    .eq('id', id)
    .select(PROPOSTA_SELECT)
    .single()

  if (error) throw new Error(error.message)
  return normalizePropostaRow(row)
}

async function deleteProposta(id) {
  const { client, propostasTable } = getSupabaseClient()
  const { error } = await client
    .from(propostasTable)
    .delete()
    .eq('id', id)

  if (error) throw new Error(error.message)
}

async function updatePropostaStatus(id, status) {
  const nextStatus = status === 'sent' ? 'sent' : 'draft'
  const { client, propostasTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(propostasTable)
    .update({ status: nextStatus, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select(PROPOSTA_SELECT)
    .single()

  if (error) throw new Error(error.message)
  return normalizePropostaRow(row)
}

function parsePropostaIncludeFlagsPayload(payload) {
  const src = payload && typeof payload === 'object' ? payload : {}
  const map = [
    ['incluirObjetivo', 'incluir_objetivo'],
    ['incluirEscopo', 'incluir_escopo'],
    ['incluirPrecificacao', 'incluir_precificacao'],
    ['incluirBancoHoras', 'incluir_banco_horas'],
    ['incluirDelivery', 'incluir_delivery'],
    ['incluirOutrasInformacoes', 'incluir_outras_informacoes'],
  ]

  const updates = {}
  for (const [apiKey, dbKey] of map) {
    if (Object.prototype.hasOwnProperty.call(src, apiKey)) {
      updates[dbKey] = parseIncludeFlag(src[apiKey])
    }
  }

  if (!Object.keys(updates).length) {
    throw new Error('Nenhum tópico de inclusão informado para atualização.')
  }

  updates.updated_at = new Date().toISOString()
  return updates
}

async function updatePropostaIncludeFlags(id, payload) {
  const updates = parsePropostaIncludeFlagsPayload(payload)
  const { client, propostasTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(propostasTable)
    .update(updates)
    .eq('id', id)
    .select(PROPOSTA_SELECT)
    .single()

  if (error) throw new Error(error.message)
  return normalizePropostaRow(row)
}

app.get('/api/propostas', async (_req, res) => {
  try {
    const items = await listPropostas()
    return res.json({ items })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao buscar propostas: ${detail}` })
  }
})

app.post('/api/propostas', async (req, res) => {
  try {
    const item = await createProposta(req.body || {})
    return res.status(201).json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao criar proposta: ${detail}` })
  }
})

app.put('/api/propostas/:id', async (req, res) => {
  try {
    const id = parsePropIdInput(req.params.id)
    const item = await updateProposta(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar proposta: ${detail}` })
  }
})

app.delete('/api/propostas/:id', async (req, res) => {
  try {
    const id = parsePropIdInput(req.params.id)
    await deleteProposta(id)
    return res.json({ ok: true })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(500).json({ error: `Falha ao excluir proposta: ${detail}` })
  }
})

app.patch('/api/propostas/:id/status', async (req, res) => {
  try {
    const id = parsePropIdInput(req.params.id)
    const status = String(req.body?.status || '').trim()
    const item = await updatePropostaStatus(id, status)
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar status da proposta: ${detail}` })
  }
})

app.patch('/api/propostas/:id/flags', async (req, res) => {
  try {
    const id = parsePropIdInput(req.params.id)
    const item = await updatePropostaIncludeFlags(id, req.body || {})
    return res.json({ ok: true, item })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro inesperado'
    return res.status(400).json({ error: `Falha ao atualizar tópicos da proposta: ${detail}` })
  }
})

// ── Faturamento Visitor ──────────────────────────────────────────────────────

async function autorizarFaturamentoMensal(req) {
  let username = ''
  try {
    ({ username } = getSessionUserFromRequest(req))
  } catch {
    throw new ErroFaturamento(401, 'Usuario de sessao nao informado.')
  }
  if (isVisitorAdminUser(username)) return username

  const { client, usersTable } = getSupabaseClient()
  const { data: row, error } = await client
    .from(usersTable)
    .select('is_active, allowed_menus')
    .eq('username', username)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!row?.is_active || !getEffectiveMenus(username, row.allowed_menus, MENU_KEYS).includes('faturamento-visitor')) {
    throw new ErroFaturamento(403, 'Seu usuário não tem acesso ao Faturamento Visitor.')
  }
  return username
}

registrarFaturamentoMensal(app, {
  getClient: () => getSupabaseClient().client,
  autorizar: autorizarFaturamentoMensal,
})

// ─────────────────────────────────────────────────────────────────────────────

app.listen(port, () => {
  console.log(`API de ranking rodando em http://localhost:${port}`)

  // Só na API publicada: uma API local usa o mesmo banco, e converter antes da publicação
  // impediria o login na versão antiga, que ainda compara a senha em texto.
  if (process.env.RENDER === 'true' || process.env.AUTH_PROTEGER_SENHAS === 'true') {
    Promise.resolve()
      .then(() => {
        const { client, usersTable } = getSupabaseClient()
        return protegerSenhasEmTexto(client, usersTable)
      })
      .then((total) => {
        autenticacao.esquecer()
        if (total) console.log(`[senhas] ${total} senha(s) em texto convertida(s).`)
      })
      .catch((error) => console.error('[senhas] nao foi possivel converter agora:', error instanceof Error ? error.message : error))
  }
})
