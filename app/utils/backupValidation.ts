import type { LotteryTicket, TicketDrawVerificationRecord } from '~/stores/lottery'
import { normalizeGoogleDriveSyncSettings, type SettingsState } from '~/stores/settings'
import { extractGoogleDriveFileId, isValidGoogleClientId } from '~/utils/googleDriveSync'
import { isValidGoogleApiKey } from '~/utils/googlePicker'
import type { LotteryOrganization, LotteryStatus } from '~/utils/lotteryGames'
import { sanitizeRasterImageDataUrl } from '~/utils/safeDataUrl'
import { isValidIsoDate, normalizeDrawDates } from '~/utils/ticketDates'

const VALID_ORGANIZATIONS = new Set<LotteryOrganization>(['onlae', 'once', 'otros'])
const VALID_STATUSES = new Set<LotteryStatus>(['pending', 'won', 'lost', 'refund'])
const SAFE_RASTER_MIME_RE = /^image\/(?:jpeg|jpg|png|webp)$/i
const ISO_DATE_PREFIX_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].+)?$/
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const MAX_CURRENCY_LENGTH = 8

export interface SanitizedBackupResult {
  tickets: LotteryTicket[]
  skippedTickets: number
  settings?: Partial<SettingsState>
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

const hasOwn = (record: Record<string, unknown>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(record, key)

const getOwn = (record: Record<string, unknown>, key: string): unknown =>
  hasOwn(record, key) ? record[key] : undefined

const readNonEmptyString = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

const readValidDateString = (value: unknown): string | undefined => {
  const trimmed = readNonEmptyString(value)
  if (!trimmed) return undefined

  const match = ISO_DATE_PREFIX_RE.exec(trimmed)
  if (!match) return undefined

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined

  const calendarCheck = new Date(Date.UTC(year, month - 1, day))
  if (
    calendarCheck.getUTCFullYear() !== year
    || calendarCheck.getUTCMonth() !== month - 1
    || calendarCheck.getUTCDate() !== day
  ) {
    return undefined
  }

  return Number.isFinite(Date.parse(trimmed)) ? trimmed : undefined
}

const readNonNegativeNumber = (value: unknown, fallback = 0): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return fallback
  }
  return value
}

const readOptionalPositiveInteger = (value: unknown): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) {
    return undefined
  }
  return Math.floor(value)
}

const readOptionalNonNegativeNumber = (value: unknown): number | undefined => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined
  }
  return value
}

const readOptionalBoolean = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined

const copySafeOwnProperties = (record: Record<string, unknown>): Record<string, unknown> => {
  const safeCopy: Record<string, unknown> = {}
  for (const key of Object.keys(record)) {
    if (DANGEROUS_KEYS.has(key)) continue
    safeCopy[key] = record[key]
  }
  return safeCopy
}

/**
 * Validates and sanitizes an untrusted lottery ticket record from a JSON backup.
 * Returns null if required fields (id, date) are missing or malformed.
 */
export const sanitizeImportedTicket = (raw: unknown): LotteryTicket | null => {
  if (!isPlainObject(raw)) return null

  const id = readNonEmptyString(getOwn(raw, 'id'))
  if (!id) return null

  const date = readValidDateString(getOwn(raw, 'date'))
  if (!date) return null

  const title = readNonEmptyString(getOwn(raw, 'title')) ?? 'Boleto'

  const rawOrg = getOwn(raw, 'organization')
  const organization: LotteryOrganization =
    typeof rawOrg === 'string' && VALID_ORGANIZATIONS.has(rawOrg as LotteryOrganization)
      ? (rawOrg as LotteryOrganization)
      : 'otros'

  const game = readNonEmptyString(getOwn(raw, 'game')) ?? 'otros'
  const gameName = readNonEmptyString(getOwn(raw, 'gameName')) ?? (game === 'otros' ? 'Otros' : game)

  const rawStatus = getOwn(raw, 'status')
  const status: LotteryStatus =
    typeof rawStatus === 'string' && VALID_STATUSES.has(rawStatus as LotteryStatus)
      ? (rawStatus as LotteryStatus)
      : 'pending'

  const cost = readNonNegativeNumber(getOwn(raw, 'cost'), 0)
  const prize = readNonNegativeNumber(getOwn(raw, 'prize'), 0)

  const now = new Date().toISOString()
  const createdAt = readValidDateString(getOwn(raw, 'createdAt')) ?? now
  const updatedAt = readValidDateString(getOwn(raw, 'updatedAt')) ?? now

  const ticket: LotteryTicket = {
    id,
    title,
    organization,
    game,
    gameName,
    date,
    cost,
    status,
    prize,
    createdAt,
    updatedAt
  }

  const rawDrawDate = readValidDateString(getOwn(raw, 'drawDate'))
  const rawDrawDates = getOwn(raw, 'drawDates')
  const validDrawDatesArray = Array.isArray(rawDrawDates)
    ? rawDrawDates
        .map(entry => readValidDateString(entry))
        .filter((entry): entry is string => Boolean(entry))
    : undefined

  const normalizedDrawDates = normalizeDrawDates(validDrawDatesArray, rawDrawDate)
  if (rawDrawDate !== undefined) {
    ticket.drawDate = normalizedDrawDates.length > 1 ? normalizedDrawDates[0]! : rawDrawDate
  } else if (normalizedDrawDates.length > 0) {
    ticket.drawDate = normalizedDrawDates[0]!
  }
  if (normalizedDrawDates.length > 1) {
    ticket.drawDates = normalizedDrawDates
  }

  const rawDrawResults = getOwn(raw, 'drawResults')
  if (isPlainObject(rawDrawResults)) {
    const cleanResults: Record<string, TicketDrawVerificationRecord> = {}
    for (const key of Object.keys(rawDrawResults)) {
      if (DANGEROUS_KEYS.has(key) || !isValidIsoDate(key)) continue
      const entry = rawDrawResults[key]
      if (!isPlainObject(entry)) continue
      const entryStatus = getOwn(entry, 'status')
      if (
        typeof entryStatus !== 'string'
        || entryStatus === 'pending'
        || !VALID_STATUSES.has(entryStatus as LotteryStatus)
      ) {
        continue
      }
      const entryPrize = readNonNegativeNumber(getOwn(entry, 'prize'), -1)
      if (entryPrize < 0) continue
      const checkedAt = readValidDateString(getOwn(entry, 'checkedAt')) ?? now
      cleanResults[key] = {
        status: entryStatus as Exclude<LotteryStatus, 'pending'>,
        prize: Math.round(entryPrize * 100) / 100,
        checkedAt
      }
    }
    if (Object.keys(cleanResults).length > 0) {
      ticket.drawResults = cleanResults
    }
  }

  const numbers = readNonEmptyString(getOwn(raw, 'numbers'))
  if (numbers !== undefined) ticket.numbers = numbers

  const betsCount = readOptionalPositiveInteger(getOwn(raw, 'betsCount'))
  if (betsCount !== undefined) ticket.betsCount = betsCount

  const barcode = readNonEmptyString(getOwn(raw, 'barcode'))
  if (barcode !== undefined) ticket.barcode = barcode

  const barcodeFormat = readNonEmptyString(getOwn(raw, 'barcodeFormat'))
  if (barcodeFormat !== undefined) ticket.barcodeFormat = barcodeFormat

  const notes = readNonEmptyString(getOwn(raw, 'notes'))
  if (notes !== undefined) ticket.notes = notes

  const verified = readOptionalBoolean(getOwn(raw, 'verified'))
  if (verified !== undefined) ticket.verified = verified

  const ocrExtracted = readOptionalBoolean(getOwn(raw, 'ocrExtracted'))
  if (ocrExtracted !== undefined) ticket.ocrExtracted = ocrExtracted

  const collected = readOptionalBoolean(getOwn(raw, 'collected'))
  if (collected !== undefined) ticket.collected = collected

  const collectedAt = readValidDateString(getOwn(raw, 'collectedAt'))
  if (collectedAt !== undefined) ticket.collectedAt = collectedAt

  const shared = readOptionalBoolean(getOwn(raw, 'shared'))
  if (shared !== undefined) ticket.shared = shared

  const sharedBy = readNonEmptyString(getOwn(raw, 'sharedBy'))
  if (sharedBy !== undefined) ticket.sharedBy = sharedBy

  const sharedUpdatedBy = readNonEmptyString(getOwn(raw, 'sharedUpdatedBy'))
  if (sharedUpdatedBy !== undefined) ticket.sharedUpdatedBy = sharedUpdatedBy

  const hasRawPhoto = hasOwn(raw, 'ticketPhoto')
  const safePhoto = hasRawPhoto ? sanitizeRasterImageDataUrl(getOwn(raw, 'ticketPhoto')) : undefined
  const photoWasRejected = hasRawPhoto && !safePhoto

  if (!photoWasRejected) {
    if (safePhoto) {
      ticket.ticketPhoto = safePhoto
    }
    const ticketPhotoId = readNonEmptyString(getOwn(raw, 'ticketPhotoId'))
    if (ticketPhotoId !== undefined) ticket.ticketPhotoId = ticketPhotoId

    const ticketPhotoName = readNonEmptyString(getOwn(raw, 'ticketPhotoName'))
    if (ticketPhotoName !== undefined) ticket.ticketPhotoName = ticketPhotoName

    const rawPhotoType = readNonEmptyString(getOwn(raw, 'ticketPhotoType'))
    if (rawPhotoType && SAFE_RASTER_MIME_RE.test(rawPhotoType)) {
      ticket.ticketPhotoType = rawPhotoType.toLowerCase()
    }

    const ticketPhotoSize = readOptionalNonNegativeNumber(getOwn(raw, 'ticketPhotoSize'))
    if (ticketPhotoSize !== undefined) ticket.ticketPhotoSize = ticketPhotoSize
  }

  return ticket
}

/**
 * Validates and sanitizes an untrusted settings object from a JSON backup.
 * Explicitly strips legacy secrets (such as openAiApiKey), unknown keys,
 * and invalid Google Drive client/file identifiers.
 */
export const sanitizeImportedSettings = (raw: unknown): Partial<SettingsState> | undefined => {
  if (!isPlainObject(raw)) return undefined

  const sanitized: Partial<SettingsState> = {}

  const rawBudget = getOwn(raw, 'monthlyBudget')
  if (typeof rawBudget === 'number' && Number.isFinite(rawBudget) && rawBudget > 0) {
    sanitized.monthlyBudget = rawBudget
  }

  const rawOrg = getOwn(raw, 'defaultOrganization')
  if (typeof rawOrg === 'string' && VALID_ORGANIZATIONS.has(rawOrg as LotteryOrganization)) {
    sanitized.defaultOrganization = rawOrg as LotteryOrganization
  }

  const rawCurrency = readNonEmptyString(getOwn(raw, 'currency'))
  if (rawCurrency && rawCurrency.length <= MAX_CURRENCY_LENGTH && !/[<>]/.test(rawCurrency)) {
    sanitized.currency = rawCurrency
  }

  const rawDriveSync = getOwn(raw, 'googleDriveSync')
  if (isPlainObject(rawDriveSync)) {
    const normalized = normalizeGoogleDriveSyncSettings(copySafeOwnProperties(rawDriveSync))
    const validClientId = isValidGoogleClientId(normalized.clientId)
      ? normalized.clientId.trim()
      : ''
    const validApiKey = isValidGoogleApiKey(normalized.apiKey)
      ? normalized.apiKey.trim()
      : ''
    const validFileId = normalized.fileId
      ? (extractGoogleDriveFileId(normalized.fileId) ?? '')
      : ''

    sanitized.googleDriveSync = {
      ...normalized,
      clientId: validClientId,
      apiKey: validApiKey,
      fileId: validFileId,
      fileName: normalized.fileName.trim()
    }
  }

  return Object.keys(sanitized).length > 0 ? sanitized : undefined
}

/**
 * Validates and sanitizes an entire imported JSON backup payload.
 * Returns null if the payload does not contain a top-level `tickets` array.
 */
export const sanitizeImportedBackup = (raw: unknown): SanitizedBackupResult | null => {
  if (!isPlainObject(raw)) return null

  const rawTickets = getOwn(raw, 'tickets')
  if (!Array.isArray(rawTickets)) return null

  const tickets: LotteryTicket[] = []
  let skippedTickets = 0

  for (const entry of rawTickets) {
    const sanitized = sanitizeImportedTicket(entry)
    if (sanitized) {
      tickets.push(sanitized)
    } else {
      skippedTickets += 1
    }
  }

  const settings = sanitizeImportedSettings(getOwn(raw, 'settings'))

  return {
    tickets,
    skippedTickets,
    ...(settings ? { settings } : {})
  }
}
