import type { LotteryTicket, TicketDrawVerificationRecord } from '~/stores/lottery'
import type { SharedTicketTombstone } from '~/utils/appDatabase'
import type { LotteryStatus } from '~/utils/lotteryGames'
import { sanitizeRasterImageDataUrl } from '~/utils/safeDataUrl'
import { isValidIsoDate, normalizeDrawDates } from '~/utils/ticketDates'

export const SHARED_SYNC_FILE_NAME = 'lotocontrol-compartidos.json'
export const SHARED_SYNC_SCHEMA_VERSION = 1
export const MAX_SHARED_PHOTO_BYTES = 500 * 1024
export const MAX_SHARED_DOCUMENT_BYTES = 8 * 1024 * 1024
export const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000
export const GOOGLE_OAUTH_CLIENT_ID_RE = /^\d+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3'
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3'
const DRIVE_FILE_ID_RE = /^[A-Za-z0-9_-]{10,}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const isValidGoogleClientId = (candidate: string | null | undefined): boolean =>
  typeof candidate === 'string' && GOOGLE_OAUTH_CLIENT_ID_RE.test(candidate.trim())

export interface SharedTicketPayload extends Omit<LotteryTicket, 'ticketPhoto' | 'ticketPhotoId' | 'shared'> {
  shared: true
  sharedBy?: string
  sharedUpdatedBy?: string
  ticketPhotoDataUrl?: string
  ticketPhotoName?: string
  ticketPhotoType?: string
  ticketPhotoSize?: number
}

export interface SharedDriveDocument {
  app: 'LotoControl'
  schemaVersion: 1
  groupName?: string
  updatedAt: string
  updatedBy?: string
  revision: number
  tickets: SharedTicketPayload[]
  tombstones: SharedTicketTombstone[]
}

export interface DriveFileSummary {
  id: string
  name: string
  modifiedTime?: string
  version?: string
  shared?: boolean
  ownerName?: string
  ownerEmail?: string
  canEdit: boolean
}

export interface DriveCollaborator {
  id?: string
  emailAddress?: string
  displayName?: string
  role: string
  type?: string
}

export interface DriveFileMetadata {
  id: string
  name: string
  version?: string
  modifiedTime?: string
  trashed?: boolean
  webViewLink?: string
  canEdit: boolean
  permissions?: DriveCollaborator[]
}

export interface SharedSyncSummary {
  syncedAt: string
  pulledCount: number
  pushedCount: number
  deletedLocalCount: number
  deletedRemoteCount: number
  skippedLargePhotos: number
  remoteUpdated: boolean
  revision: number
}

export interface SharedMergeResult {
  mergedDoc: SharedDriveDocument
  localUpserts: SharedTicketPayload[]
  localRemovedIds: string[]
  mergedTombstones: SharedTicketTombstone[]
  remoteChanged: boolean
  localChanged: boolean
  summary: Omit<SharedSyncSummary, 'syncedAt' | 'skippedLargePhotos' | 'remoteUpdated'>
}

export class GoogleDriveApiError extends Error {
  status: number
  code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'GoogleDriveApiError'
    this.status = status
    this.code = code
  }
}

const getDataUrlByteSize = (dataUrl: string): number => {
  const commaIndex = dataUrl.indexOf(',')
  const base64 = commaIndex === -1 ? dataUrl : dataUrl.slice(commaIndex + 1)
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding)
}

const getUtf8ByteLength = (text: string): number => new TextEncoder().encode(text).length

const parseTimestampMs = (iso?: string): number => {
  if (!iso) return 0
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}

const canonicalizeValue = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue)
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(record).sort()) {
      const entry = record[key]
      if (entry !== undefined) {
        sorted[key] = canonicalizeValue(entry)
      }
    }
    return sorted
  }
  return value
}

const canonicalJson = (value: unknown): string => JSON.stringify(canonicalizeValue(value))

const isValidDriveFileId = (candidate: string | null | undefined): boolean =>
  typeof candidate === 'string' && DRIVE_FILE_ID_RE.test(candidate.trim())

export const extractGoogleDriveFileId = (input: string): string | null => {
  const trimmed = input.trim()
  if (!trimmed) return null

  if (isValidDriveFileId(trimmed)) {
    return trimmed
  }

  // Try parsing full URLs first
  try {
    const parsedUrl = new URL(trimmed)
    const driveFileIdParam = parsedUrl.searchParams.get('driveFileId')
    if (driveFileIdParam && isValidDriveFileId(driveFileIdParam)) {
      return driveFileIdParam.trim()
    }

    const idParam = parsedUrl.searchParams.get('id')
    if (idParam && isValidDriveFileId(idParam)) {
      return idParam.trim()
    }

    const pathMatch = parsedUrl.pathname.match(/\/(?:file\/)?d\/([A-Za-z0-9_-]{10,})/)
    if (pathMatch?.[1] && isValidDriveFileId(pathMatch[1])) {
      return pathMatch[1]
    }
  } catch {
    // Fall through to regex extraction for schemeless URLs or query fragments
  }

  const patterns = [
    /[?&]driveFileId=([A-Za-z0-9_-]{10,})/,
    /\/file\/d\/([A-Za-z0-9_-]{10,})/,
    /\/d\/([A-Za-z0-9_-]{10,})/,
    /[?&]id=([A-Za-z0-9_-]{10,})/
  ]

  for (const pattern of patterns) {
    const match = trimmed.match(pattern)
    if (match?.[1] && isValidDriveFileId(match[1])) {
      return match[1]
    }
  }

  return null
}

export const buildSharedInviteUrl = (
  baseUrl: string,
  params: { fileId: string, clientId?: string }
): string => {
  const trimmedBase = baseUrl.trim() || '/'
  const normalizedBase = trimmedBase.endsWith('/') ? trimmedBase : `${trimmedBase}/`
  const searchParams = new URLSearchParams()
  searchParams.set('driveFileId', params.fileId.trim())
  if (params.clientId?.trim()) {
    searchParams.set('driveClientId', params.clientId.trim())
  }
  return `${normalizedBase}settings?${searchParams.toString()}`
}

const extractSingleQueryValue = (raw: unknown): string | null => {
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    return trimmed || null
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && item.trim()) {
        return item.trim()
      }
    }
  }
  return null
}

export const parseSharedInviteParams = (
  query: Record<string, unknown>
): { fileId: string | null, clientId: string | null } => {
  const rawFileId = extractSingleQueryValue(query.driveFileId)
  const rawClientId = extractSingleQueryValue(query.driveClientId)

  return {
    fileId: rawFileId ? extractGoogleDriveFileId(rawFileId) : null,
    clientId: rawClientId && isValidGoogleClientId(rawClientId) ? rawClientId.trim() : null
  }
}

export const createEmptySharedDocument = (
  updatedBy?: string,
  nowIso: string = new Date().toISOString()
): SharedDriveDocument => ({
  app: 'LotoControl',
  schemaVersion: SHARED_SYNC_SCHEMA_VERSION,
  updatedAt: nowIso,
  ...(updatedBy ? { updatedBy } : {}),
  revision: 0,
  tickets: [],
  tombstones: []
})

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const VALID_NON_PENDING_STATUSES = new Set<Exclude<LotteryStatus, 'pending'>>(['won', 'lost', 'refund'])

const sanitizeSharedDrawResults = (
  raw: unknown
): Record<string, TicketDrawVerificationRecord> | undefined => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const proto = Object.getPrototypeOf(raw)
  if (proto !== Object.prototype && proto !== null) return undefined

  const record = raw as Record<string, unknown>
  const cleaned: Record<string, TicketDrawVerificationRecord> = {}
  for (const key of Object.keys(record)) {
    if (DANGEROUS_KEYS.has(key) || !isValidIsoDate(key)) continue
    const entry = record[key]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const entryRec = entry as Record<string, unknown>
    if (
      typeof entryRec.status !== 'string'
      || !VALID_NON_PENDING_STATUSES.has(entryRec.status as Exclude<LotteryStatus, 'pending'>)
    ) {
      continue
    }
    if (typeof entryRec.prize !== 'number' || !Number.isFinite(entryRec.prize) || entryRec.prize < 0) {
      continue
    }
    if (typeof entryRec.checkedAt !== 'string' || !entryRec.checkedAt.trim()) {
      continue
    }
    cleaned[key] = {
      status: entryRec.status as Exclude<LotteryStatus, 'pending'>,
      prize: Math.round(entryRec.prize * 100) / 100,
      checkedAt: entryRec.checkedAt.trim()
    }
  }

  return Object.keys(cleaned).length > 0 ? cleaned : undefined
}

export const sanitizeSharedTicketPayload = (raw: unknown): SharedTicketPayload | null => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  if (typeof record.id !== 'string' || !record.id.trim()) return null

  const {
    ticketPhoto: _ignoredPhoto,
    ticketPhotoId: _ignoredPhotoId,
    ticketPhotoDataUrl: rawPhotoDataUrl,
    drawDates: rawDrawDates,
    drawResults: rawDrawResults,
    ...rest
  } = record

  const safePhotoDataUrl = sanitizeRasterImageDataUrl(rawPhotoDataUrl)
  const sanitizedRest = { ...rest }
  if (rawPhotoDataUrl !== undefined && !safePhotoDataUrl) {
    delete sanitizedRest.ticketPhotoName
    delete sanitizedRest.ticketPhotoType
    delete sanitizedRest.ticketPhotoSize
  }

  const drawDateStr = typeof record.drawDate === 'string' ? record.drawDate : undefined
  const drawDatesList = Array.isArray(rawDrawDates)
    ? rawDrawDates.filter((entry): entry is string => typeof entry === 'string')
    : undefined
  const normalizedDrawDates = normalizeDrawDates(drawDatesList, drawDateStr)
  const safeDrawResults = sanitizeSharedDrawResults(rawDrawResults)

  return {
    ...(sanitizedRest as unknown as SharedTicketPayload),
    id: record.id,
    shared: true,
    ...(normalizedDrawDates.length > 1 ? { drawDates: normalizedDrawDates } : {}),
    ...(safeDrawResults ? { drawResults: safeDrawResults } : {}),
    ...(safePhotoDataUrl ? { ticketPhotoDataUrl: safePhotoDataUrl } : {})
  }
}

const sanitizeTombstone = (raw: unknown): SharedTicketTombstone | null => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  if (typeof record.id !== 'string' || !record.id.trim()) return null
  if (typeof record.deletedAt !== 'string' || !record.deletedAt.trim()) return null

  return {
    id: record.id,
    deletedAt: record.deletedAt,
    ...(typeof record.deletedBy === 'string' && record.deletedBy ? { deletedBy: record.deletedBy } : {})
  }
}

export const parseSharedDriveDocument = (raw: unknown): SharedDriveDocument => {
  if (raw === null || raw === undefined) {
    return createEmptySharedDocument()
  }

  let parsed: unknown = raw
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) {
      return createEmptySharedDocument()
    }
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      throw new Error('El archivo de Google Drive no contiene un JSON válido de LotoControl.')
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('El archivo de Google Drive no tiene un formato válido de LotoControl.')
  }

  const record = parsed as Record<string, unknown>
  if (Object.keys(record).length === 0) {
    return createEmptySharedDocument()
  }

  if (
    record.app !== 'LotoControl'
    || record.schemaVersion !== SHARED_SYNC_SCHEMA_VERSION
    || !Array.isArray(record.tickets)
    || (record.tombstones !== undefined && !Array.isArray(record.tombstones))
  ) {
    throw new Error('El archivo seleccionado no corresponde a un archivo compartido válido de LotoControl.')
  }

  const tickets = record.tickets
    .map(sanitizeSharedTicketPayload)
    .filter((ticket): ticket is SharedTicketPayload => Boolean(ticket))

  const tombstones = Array.isArray(record.tombstones)
    ? record.tombstones
      .map(sanitizeTombstone)
      .filter((entry): entry is SharedTicketTombstone => Boolean(entry))
    : []

  const revision = typeof record.revision === 'number' && Number.isFinite(record.revision) && record.revision >= 0
    ? record.revision
    : 0

  return {
    app: 'LotoControl',
    schemaVersion: SHARED_SYNC_SCHEMA_VERSION,
    ...(typeof record.groupName === 'string' && record.groupName ? { groupName: record.groupName } : {}),
    updatedAt: typeof record.updatedAt === 'string' && record.updatedAt
      ? record.updatedAt
      : new Date().toISOString(),
    ...(typeof record.updatedBy === 'string' && record.updatedBy ? { updatedBy: record.updatedBy } : {}),
    revision,
    tickets,
    tombstones
  }
}

export const toSharedTicketPayload = (
  ticket: LotteryTicket,
  options?: {
    photoDataUrl?: string
    actor?: string
    includePhotos?: boolean
  }
): { payload: SharedTicketPayload, skippedLargePhoto: boolean } => {
  const {
    ticketPhoto,
    ticketPhotoId: _ignoredPhotoId,
    shared: _ignoredShared,
    ...rest
  } = ticket

  const sharedBy = ticket.sharedBy || options?.actor
  const sharedUpdatedBy = ticket.sharedUpdatedBy || options?.actor || ticket.sharedBy
  const includePhotos = options?.includePhotos !== false
  const candidatePhoto = sanitizeRasterImageDataUrl(options?.photoDataUrl ?? ticketPhoto)

  let skippedLargePhoto = false
  let photoDataUrlToEmbed: string | undefined
  let resolvedPhotoSize = rest.ticketPhotoSize

  if (includePhotos && candidatePhoto) {
    const byteSize = getDataUrlByteSize(candidatePhoto)
    if (byteSize > MAX_SHARED_PHOTO_BYTES) {
      skippedLargePhoto = true
    } else {
      photoDataUrlToEmbed = candidatePhoto
      resolvedPhotoSize = byteSize
    }
  }

  const payload: SharedTicketPayload = {
    ...rest,
    shared: true,
    ...(sharedBy ? { sharedBy } : {}),
    ...(sharedUpdatedBy ? { sharedUpdatedBy } : {}),
    ...(photoDataUrlToEmbed ? { ticketPhotoDataUrl: photoDataUrlToEmbed } : {}),
    ...(resolvedPhotoSize !== undefined ? { ticketPhotoSize: resolvedPhotoSize } : {})
  }

  return { payload, skippedLargePhoto }
}

export const fromSharedTicketPayload = (payload: SharedTicketPayload): LotteryTicket => {
  const { ticketPhotoDataUrl, ...rest } = payload
  const safePhotoDataUrl = sanitizeRasterImageDataUrl(ticketPhotoDataUrl)
  return {
    ...rest,
    shared: true,
    ...(safePhotoDataUrl ? { ticketPhoto: safePhotoDataUrl } : {})
  }
}

const preserveMatchingPhoto = (
  winner: SharedTicketPayload,
  other: SharedTicketPayload
): SharedTicketPayload => {
  const safeOtherPhoto = sanitizeRasterImageDataUrl(other.ticketPhotoDataUrl)
  if (
    !winner.ticketPhotoDataUrl
    && safeOtherPhoto
    && winner.ticketPhotoName
    && winner.ticketPhotoName === other.ticketPhotoName
  ) {
    return {
      ...winner,
      ticketPhotoDataUrl: safeOtherPhoto,
      ...(winner.ticketPhotoType ? {} : (other.ticketPhotoType ? { ticketPhotoType: other.ticketPhotoType } : {})),
      ...(winner.ticketPhotoSize !== undefined
        ? {}
        : (other.ticketPhotoSize !== undefined ? { ticketPhotoSize: other.ticketPhotoSize } : {}))
    }
  }
  return { ...winner }
}

const enforceDocumentSizeLimit = (
  tickets: SharedTicketPayload[],
  docShell: Omit<SharedDriveDocument, 'tickets'>
): SharedTicketPayload[] => {
  const result = tickets.map(ticket => ({ ...ticket }))
  const currentSize = () => getUtf8ByteLength(JSON.stringify({ ...docShell, tickets: result }))

  if (currentSize() <= MAX_SHARED_DOCUMENT_BYTES) {
    return result
  }

  const indicesWithPhotos = result
    .map((ticket, index) => ({
      index,
      ts: parseTimestampMs(ticket.updatedAt || ticket.createdAt),
      id: ticket.id,
      hasPhoto: Boolean(ticket.ticketPhotoDataUrl)
    }))
    .filter(entry => entry.hasPhoto)
    .sort((a, b) => (a.ts - b.ts) || a.id.localeCompare(b.id))

  for (const entry of indicesWithPhotos) {
    if (currentSize() <= MAX_SHARED_DOCUMENT_BYTES) {
      break
    }
    const target = result[entry.index]
    if (target) {
      delete target.ticketPhotoDataUrl
    }
  }

  return result
}

export const mergeSharedDocuments = (params: {
  localSharedTickets: SharedTicketPayload[]
  localTombstones: SharedTicketTombstone[]
  remoteDoc: SharedDriveDocument
  actorEmail?: string
  nowIso?: string
}): SharedMergeResult => {
  const nowIso = params.nowIso ?? new Date().toISOString()
  const nowMs = parseTimestampMs(nowIso) || Date.now()

  // 1. Merge & prune tombstones (keeping newest deletedAt per ID, pruning >90d)
  const tombstoneMap = new Map<string, SharedTicketTombstone>()
  const ingestTombstone = (entry: SharedTicketTombstone) => {
    const ts = parseTimestampMs(entry.deletedAt)
    if (ts > 0 && nowMs - ts > TOMBSTONE_TTL_MS) {
      return
    }
    const existing = tombstoneMap.get(entry.id)
    if (!existing) {
      tombstoneMap.set(entry.id, { ...entry })
      return
    }
    const existingTs = parseTimestampMs(existing.deletedAt)
    if (ts > existingTs || (ts === existingTs && !existing.deletedBy && entry.deletedBy)) {
      tombstoneMap.set(entry.id, { ...entry })
    }
  }

  for (const remoteTombstone of params.remoteDoc.tombstones) {
    ingestTombstone(remoteTombstone)
  }
  for (const localTombstone of params.localTombstones) {
    ingestTombstone(localTombstone)
  }

  // 2. Index tickets by ID
  const localMap = new Map<string, SharedTicketPayload>()
  for (const ticket of params.localSharedTickets) {
    localMap.set(ticket.id, ticket)
  }

  const remoteMap = new Map<string, SharedTicketPayload>()
  for (const ticket of params.remoteDoc.tickets) {
    remoteMap.set(ticket.id, ticket)
  }

  const allIds = Array.from(new Set([...localMap.keys(), ...remoteMap.keys()])).sort((a, b) =>
    a.localeCompare(b)
  )

  const mergedTickets: SharedTicketPayload[] = []
  const localUpserts: SharedTicketPayload[] = []
  const localRemovedIds: string[] = []

  let pulledCount = 0
  let pushedCount = 0
  let deletedLocalCount = 0
  let deletedRemoteCount = 0

  for (const id of allIds) {
    const local = localMap.get(id)
    const remote = remoteMap.get(id)
    const tombstone = tombstoneMap.get(id)

    const localTs = parseTimestampMs(local?.updatedAt || local?.createdAt)
    const remoteTs = parseTimestampMs(remote?.updatedAt || remote?.createdAt)
    const tombTs = parseTimestampMs(tombstone?.deletedAt)

    if (tombstone && tombTs >= Math.max(localTs, remoteTs)) {
      if (local) {
        localRemovedIds.push(id)
        deletedLocalCount++
      }
      if (remote) {
        deletedRemoteCount++
      }
      continue
    }

    // Ticket survives (or was revived by a newer edit/re-share) -> clear any older tombstone
    if (tombstone) {
      tombstoneMap.delete(id)
    }

    if (remote && !local) {
      const winner = { ...remote }
      mergedTickets.push(winner)
      localUpserts.push(winner)
      pulledCount++
    } else if (local && !remote) {
      const winner = { ...local }
      mergedTickets.push(winner)
      pushedCount++
    } else if (local && remote) {
      if (localTs > remoteTs) {
        const winner = preserveMatchingPhoto(local, remote)
        if (params.actorEmail) {
          winner.sharedUpdatedBy = params.actorEmail
        }
        mergedTickets.push(winner)
        pushedCount++
      } else {
        // Remote is newer or exact timestamp tie -> prefer remote deterministically
        const winner = preserveMatchingPhoto(remote, local)
        mergedTickets.push(winner)
        if (canonicalJson(winner) !== canonicalJson(local)) {
          localUpserts.push(winner)
          pulledCount++
        }
      }
    }
  }

  mergedTickets.sort((a, b) => a.id.localeCompare(b.id))
  const mergedTombstones = Array.from(tombstoneMap.values()).sort((a, b) =>
    a.id.localeCompare(b.id)
  )

  const sortedRemoteTickets = params.remoteDoc.tickets.toSorted((a, b) => a.id.localeCompare(b.id))
  const sortedRemoteTombstones = params.remoteDoc.tombstones.toSorted((a, b) => a.id.localeCompare(b.id))
  const sortedLocalTombstones = params.localTombstones.toSorted((a, b) => a.id.localeCompare(b.id))

  const preliminaryShell: Omit<SharedDriveDocument, 'tickets'> = {
    app: 'LotoControl',
    schemaVersion: SHARED_SYNC_SCHEMA_VERSION,
    ...(params.remoteDoc.groupName ? { groupName: params.remoteDoc.groupName } : {}),
    updatedAt: nowIso,
    ...(params.actorEmail ? { updatedBy: params.actorEmail } : (params.remoteDoc.updatedBy ? { updatedBy: params.remoteDoc.updatedBy } : {})),
    revision: (params.remoteDoc.revision || 0) + 1,
    tombstones: mergedTombstones
  }

  const sizeCappedTickets = enforceDocumentSizeLimit(mergedTickets, preliminaryShell)

  const remoteChanged =
    canonicalJson(sizeCappedTickets) !== canonicalJson(sortedRemoteTickets)
    || canonicalJson(mergedTombstones) !== canonicalJson(sortedRemoteTombstones)

  const localChanged =
    localUpserts.length > 0
    || localRemovedIds.length > 0
    || canonicalJson(mergedTombstones) !== canonicalJson(sortedLocalTombstones)

  const nextRevision = remoteChanged
    ? (params.remoteDoc.revision || 0) + 1
    : (params.remoteDoc.revision || 0)

  const mergedDoc: SharedDriveDocument = {
    app: 'LotoControl',
    schemaVersion: SHARED_SYNC_SCHEMA_VERSION,
    ...(params.remoteDoc.groupName ? { groupName: params.remoteDoc.groupName } : {}),
    updatedAt: remoteChanged ? nowIso : (params.remoteDoc.updatedAt || nowIso),
    ...(remoteChanged
      ? (params.actorEmail
          ? { updatedBy: params.actorEmail }
          : (params.remoteDoc.updatedBy ? { updatedBy: params.remoteDoc.updatedBy } : {}))
      : (params.remoteDoc.updatedBy ? { updatedBy: params.remoteDoc.updatedBy } : {})),
    revision: nextRevision,
    tickets: sizeCappedTickets,
    tombstones: mergedTombstones
  }

  return {
    mergedDoc,
    localUpserts,
    localRemovedIds,
    mergedTombstones,
    remoteChanged,
    localChanged,
    summary: {
      pulledCount,
      pushedCount,
      deletedLocalCount,
      deletedRemoteCount,
      revision: nextRevision
    }
  }
}

const buildDriveError = async (response: Response): Promise<GoogleDriveApiError> => {
  let apiMessage: string | undefined
  let reason: string | undefined

  try {
    const body = await response.json() as {
      error?: {
        message?: string
        errors?: Array<{ reason?: string }>
      }
    }
    apiMessage = body?.error?.message
    reason = body?.error?.errors?.[0]?.reason
  } catch {
    // Ignore non-JSON error payloads
  }

  let message: string
  switch (response.status) {
    case 401:
      message = 'Tu sesión de Google ha caducado. Vuelve a conectar para sincronizar.'
      break
    case 403:
      message = 'No tienes permisos suficientes en este archivo de Google Drive. Solicita acceso de editor.'
      break
    case 404:
      message = 'No se encontró el archivo compartido en Google Drive. Comprueba el enlace o si fue eliminado.'
      break
    case 429:
      message = 'Google Drive ha limitado temporalmente las peticiones. Inténtalo de nuevo en unos segundos.'
      break
    default:
      message = apiMessage || `Error al comunicarse con Google Drive (HTTP ${response.status}).`
  }

  return new GoogleDriveApiError(message, response.status, reason)
}

const driveFetch = async (
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch = fetch
): Promise<Response> => {
  const response = await fetchImpl(url, init)
  if (!response.ok) {
    throw await buildDriveError(response)
  }
  return response
}

const mapDriveCollaborator = (raw: Record<string, unknown>): DriveCollaborator => ({
  ...(typeof raw.id === 'string' ? { id: raw.id } : {}),
  ...(typeof raw.emailAddress === 'string' ? { emailAddress: raw.emailAddress } : {}),
  ...(typeof raw.displayName === 'string' ? { displayName: raw.displayName } : {}),
  role: typeof raw.role === 'string' ? raw.role : 'reader',
  ...(typeof raw.type === 'string' ? { type: raw.type } : {})
})

const mapDriveFileMetadata = (raw: Record<string, unknown>): DriveFileMetadata => {
  const capabilities = raw.capabilities && typeof raw.capabilities === 'object'
    ? (raw.capabilities as Record<string, unknown>)
    : undefined

  const permissions = Array.isArray(raw.permissions)
    ? raw.permissions
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
      .map(mapDriveCollaborator)
    : undefined

  return {
    id: String(raw.id ?? ''),
    name: typeof raw.name === 'string' && raw.name ? raw.name : SHARED_SYNC_FILE_NAME,
    ...(raw.version !== undefined && raw.version !== null ? { version: String(raw.version) } : {}),
    ...(typeof raw.modifiedTime === 'string' ? { modifiedTime: raw.modifiedTime } : {}),
    ...(typeof raw.trashed === 'boolean' ? { trashed: raw.trashed } : {}),
    ...(typeof raw.webViewLink === 'string' ? { webViewLink: raw.webViewLink } : {}),
    canEdit: capabilities ? capabilities.canEdit !== false : true,
    ...(permissions ? { permissions } : {})
  }
}

export const createSharedDriveFile = async (
  accessToken: string,
  initialDoc: SharedDriveDocument,
  options?: { fileName?: string, fetchImpl?: typeof fetch }
): Promise<DriveFileMetadata> => {
  const fetchImpl = options?.fetchImpl ?? fetch
  const fileName = options?.fileName?.trim() || SHARED_SYNC_FILE_NAME
  const boundary = 'lotocontrol_drive_boundary'

  const metadataPart = {
    name: fileName,
    mimeType: 'application/json',
    appProperties: {
      lotocontrolShared: 'true'
    }
  }

  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadataPart),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(initialDoc),
    `--${boundary}--`,
    ''
  ].join('\r\n')

  const url = `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,version,modifiedTime,webViewLink,capabilities(canEdit)`
  const response = await driveFetch(
    url,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body
    },
    fetchImpl
  )

  const data = await response.json() as Record<string, unknown>
  return mapDriveFileMetadata(data)
}

export const listSharedDriveFiles = async (
  accessToken: string,
  options?: { fetchImpl?: typeof fetch }
): Promise<DriveFileSummary[]> => {
  const fetchImpl = options?.fetchImpl ?? fetch
  const params = new URLSearchParams({
    q: `(appProperties has { key='lotocontrolShared' and value='true' } or name='${SHARED_SYNC_FILE_NAME}') and trashed=false`,
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,owners(displayName,emailAddress),modifiedTime,version,shared,capabilities(canEdit))'
  })

  const response = await driveFetch(
    `${DRIVE_API_BASE}/files?${params.toString()}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    },
    fetchImpl
  )

  const payload = await response.json() as { files?: Array<Record<string, unknown>> }
  const files = Array.isArray(payload.files) ? payload.files : []

  return files.map((file) => {
    const owners = Array.isArray(file.owners) ? file.owners : []
    const firstOwner = owners[0] && typeof owners[0] === 'object'
      ? (owners[0] as Record<string, unknown>)
      : undefined
    const capabilities = file.capabilities && typeof file.capabilities === 'object'
      ? (file.capabilities as Record<string, unknown>)
      : undefined

    return {
      id: String(file.id ?? ''),
      name: typeof file.name === 'string' && file.name ? file.name : SHARED_SYNC_FILE_NAME,
      ...(typeof file.modifiedTime === 'string' ? { modifiedTime: file.modifiedTime } : {}),
      ...(file.version !== undefined && file.version !== null ? { version: String(file.version) } : {}),
      ...(typeof file.shared === 'boolean' ? { shared: file.shared } : {}),
      ...(typeof firstOwner?.displayName === 'string' ? { ownerName: firstOwner.displayName } : {}),
      ...(typeof firstOwner?.emailAddress === 'string' ? { ownerEmail: firstOwner.emailAddress } : {}),
      canEdit: capabilities ? capabilities.canEdit !== false : true
    }
  })
}

export const getDriveFileMetadata = async (
  accessToken: string,
  fileId: string,
  options?: { fetchImpl?: typeof fetch }
): Promise<DriveFileMetadata> => {
  const fetchImpl = options?.fetchImpl ?? fetch
  const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=id,name,version,modifiedTime,trashed,webViewLink,capabilities(canEdit),permissions(id,emailAddress,displayName,role,type)`

  const response = await driveFetch(
    url,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    },
    fetchImpl
  )

  const data = await response.json() as Record<string, unknown>
  return mapDriveFileMetadata(data)
}

export const downloadSharedDriveFile = async (
  accessToken: string,
  fileId: string,
  options?: { fetchImpl?: typeof fetch }
): Promise<{ metadata: DriveFileMetadata, document: SharedDriveDocument }> => {
  const fetchImpl = options?.fetchImpl ?? fetch
  const metadata = await getDriveFileMetadata(accessToken, fileId, { fetchImpl })

  if (metadata.trashed) {
    throw new GoogleDriveApiError(
      'El archivo compartido está en la papelera de Google Drive.',
      404,
      'trashed'
    )
  }

  const contentUrl = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`
  const response = await driveFetch(
    contentUrl,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`
      },
      cache: 'no-store'
    },
    fetchImpl
  )

  const rawText = await response.text()
  const document = parseSharedDriveDocument(rawText)
  return { metadata, document }
}

export const uploadSharedDriveFile = async (
  accessToken: string,
  fileId: string,
  doc: SharedDriveDocument,
  options?: { expectedVersion?: string, fetchImpl?: typeof fetch }
): Promise<{ metadata: DriveFileMetadata, conflict: boolean }> => {
  const fetchImpl = options?.fetchImpl ?? fetch

  if (options?.expectedVersion) {
    const currentMetadata = await getDriveFileMetadata(accessToken, fileId, { fetchImpl })
    if (currentMetadata.trashed) {
      throw new GoogleDriveApiError(
        'El archivo compartido está en la papelera de Google Drive.',
        404,
        'trashed'
      )
    }
    if (currentMetadata.version && currentMetadata.version !== options.expectedVersion) {
      return { metadata: currentMetadata, conflict: true }
    }
  }

  const uploadUrl = `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(fileId)}?uploadType=media&supportsAllDrives=true&fields=id,name,version,modifiedTime,webViewLink,capabilities(canEdit)`
  const response = await driveFetch(
    uploadUrl,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8'
      },
      body: JSON.stringify(doc)
    },
    fetchImpl
  )

  const data = await response.json() as Record<string, unknown>
  return {
    metadata: mapDriveFileMetadata(data),
    conflict: false
  }
}

export const shareDriveFileWithEmail = async (
  accessToken: string,
  fileId: string,
  email: string,
  options?: { fetchImpl?: typeof fetch }
): Promise<DriveCollaborator> => {
  const fetchImpl = options?.fetchImpl ?? fetch
  const cleanEmail = email.trim()
  if (!EMAIL_RE.test(cleanEmail)) {
    throw new Error('Introduce una dirección de correo electrónico válida.')
  }

  const url = `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}/permissions?sendNotificationEmail=true&supportsAllDrives=true`
  const response = await driveFetch(
    url,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8'
      },
      body: JSON.stringify({
        type: 'user',
        role: 'writer',
        emailAddress: cleanEmail
      })
    },
    fetchImpl
  )

  const data = await response.json() as Record<string, unknown>
  return mapDriveCollaborator({
    emailAddress: cleanEmail,
    role: 'writer',
    type: 'user',
    ...data
  })
}

export const formatSharedSyncSummary = (
  summary: Pick<
    SharedSyncSummary,
    'pulledCount' | 'pushedCount' | 'deletedLocalCount' | 'deletedRemoteCount' | 'skippedLargePhotos'
  >
): { title: string, description: string } => {
  const parts: string[] = []
  if (summary.pulledCount > 0) parts.push(`+${summary.pulledCount} recibidos`)
  if (summary.pushedCount > 0) parts.push(`↑${summary.pushedCount} enviados`)
  if (summary.deletedLocalCount > 0) parts.push(`${summary.deletedLocalCount} eliminados aquí`)
  if (summary.deletedRemoteCount > 0) parts.push(`${summary.deletedRemoteCount} eliminados en Drive`)
  if (summary.skippedLargePhotos > 0) parts.push(`${summary.skippedLargePhotos} foto(s) omitidas (> 500 KB)`)

  if (parts.length === 0) {
    return {
      title: 'Todo al día',
      description: 'No había cambios nuevos en los boletos compartidos.'
    }
  }

  return {
    title: 'Sincronización completada',
    description: parts.join(' · ')
  }
}
