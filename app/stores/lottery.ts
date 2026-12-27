import { toRaw } from 'vue'
import { defineStore } from 'pinia'
import {
  getSharedTombstones as persistGetSharedTombstones,
  getTickets as persistGetTickets,
  setSharedTombstones as persistSetSharedTombstones,
  setTickets as persistSetTickets,
  type SharedTicketTombstone
} from '~/utils/appDatabase'
import {
  buildLotteryAttachmentId,
  deleteLotteryAttachment,
  deleteLotteryAttachments,
  saveLotteryAttachment
} from '~/utils/lotteryAttachments'
import type { LotteryOrganization, LotteryStatus } from '~/utils/lotteryGames'
import { isDateInPeriod, type PeriodFilter } from '~/utils/lotteryPeriods'
import { sanitizeRasterImageDataUrl } from '~/utils/safeDataUrl'
import {
  getTicketDrawDates,
  getTicketLastDrawDate,
  normalizeDrawDates
} from '~/utils/ticketDates'

export interface TicketDrawVerificationRecord {
  status: Exclude<LotteryStatus, 'pending'>
  prize: number
  checkedAt: string
}

export interface LotteryTicket {
  id: string
  title: string
  organization: LotteryOrganization
  game: string // e.g. 'bonoloto', 'primitiva', 'euromillones', 'cupon_diario', 'cuponazo', 'nacional', etc.
  gameName: string
  date: string // ISO string of purchase or registration
  drawDate?: string // ISO string of the primary draw (fecha del sorteo)
  /** Sorted, deduplicated YYYY-MM-DD draw dates when a ticket plays multiple draws. */
  drawDates?: string[]
  /** Per-draw verification outcomes keyed by YYYY-MM-DD for multi-draw tickets. */
  drawResults?: Record<string, TicketDrawVerificationRecord>
  numbers?: string // e.g. "04 15 23 38 42 49 (R: 5)", "74819 serie 4 frac 1"
  betsCount?: number // number of bets played
  barcode?: string // Scanned 1D/2D barcode or QR payload
  barcodeFormat?: string // Detected symbology (e.g. 'code_128', 'ean_13', 'qr_code')
  cost: number // Gasto en euros
  status: LotteryStatus // 'pending' | 'won' | 'lost' | 'refund'
  prize: number // Premio obtenido en euros (0 si no premiado o pendiente)
  ticketPhoto?: string // data URL in memory
  ticketPhotoId?: string // IndexedDB key
  ticketPhotoName?: string
  ticketPhotoType?: string
  ticketPhotoSize?: number
  notes?: string
  /** True when the user explicitly verified numbers and draw date. */
  verified?: boolean
  /** True when numbers were pre-filled via local OCR. */
  ocrExtracted?: boolean
  /** True once a winning or refund ticket prize has been collected. */
  collected?: boolean
  /** ISO timestamp recorded when the prize was marked as collected. */
  collectedAt?: string
  /** True when this ticket is shared with the Google Drive group. */
  shared?: boolean
  /** Email or display name of the user who originally shared this ticket. */
  sharedBy?: string
  /** Email or display name of the user who last modified this shared ticket. */
  sharedUpdatedBy?: string
  createdAt: string
  updatedAt: string
}

export interface LotterySaveResult {
  ticket: LotteryTicket
  attachmentRemoved: boolean
}

export const LEGACY_SAMPLE_TICKET_ID_RE = /^(?:sample-(?:[1-9]|1[0-4])|mock-ticket-[1-9])$/

export const isLegacySampleTicketId = (id: string): boolean => LEGACY_SAMPLE_TICKET_ID_RE.test(id)

export const removeLegacySampleTickets = (
  tickets: LotteryTicket[]
): { tickets: LotteryTicket[], removed: LotteryTicket[] } => {
  const cleaned: LotteryTicket[] = []
  const removed: LotteryTicket[] = []

  for (const ticket of tickets) {
    if (isLegacySampleTicketId(ticket.id)) {
      removed.push(ticket)
    } else {
      cleaned.push(ticket)
    }
  }

  return { tickets: cleaned, removed }
}

const stripPersistedTicketPhoto = (ticket: LotteryTicket): LotteryTicket => {
  const { ticketPhoto: _p, drawDates, drawResults, ...rest } = toRaw(ticket)
  const plain: LotteryTicket = { ...(rest as LotteryTicket) }
  if (Array.isArray(drawDates)) {
    plain.drawDates = Array.from(toRaw(drawDates))
  }
  if (drawResults && typeof drawResults === 'object') {
    const rawResults = toRaw(drawResults)
    plain.drawResults = Object.fromEntries(
      Object.entries(rawResults).map(([key, value]) => [key, { ...toRaw(value) }])
    )
  }
  return plain
}

const persistTicketsSnapshot = async (tickets: LotteryTicket[]): Promise<void> => {
  await persistSetTickets(tickets.map(stripPersistedTicketPhoto))
}

const clonePlainTombstone = (tombstone: SharedTicketTombstone): SharedTicketTombstone => {
  const raw = toRaw(tombstone)
  return {
    id: raw.id,
    deletedAt: raw.deletedAt,
    ...(raw.deletedBy ? { deletedBy: raw.deletedBy } : {})
  }
}

const persistTombstonesSnapshot = async (tombstones: SharedTicketTombstone[]): Promise<void> => {
  await persistSetSharedTombstones(tombstones.map(clonePlainTombstone))
}

const upsertSharedTombstone = (
  tombstones: SharedTicketTombstone[],
  id: string,
  deletedAt: string,
  deletedBy?: string
): SharedTicketTombstone[] => [
  ...tombstones.filter(entry => entry.id !== id),
  {
    id,
    deletedAt,
    ...(deletedBy ? { deletedBy } : {})
  }
]

const removeSharedTombstone = (
  tombstones: SharedTicketTombstone[],
  id: string
): SharedTicketTombstone[] => tombstones.filter(entry => entry.id !== id)

const prepareTicketForSave = async (ticket: LotteryTicket): Promise<LotteryTicket> => {
  if (!ticket.ticketPhoto) return ticket

  const safePhoto = sanitizeRasterImageDataUrl(ticket.ticketPhoto)
  if (!safePhoto) {
    const {
      ticketPhoto: _ignoredPhoto,
      ticketPhotoId: _ignoredPhotoId,
      ticketPhotoName: _ignoredPhotoName,
      ticketPhotoType: _ignoredPhotoType,
      ticketPhotoSize: _ignoredPhotoSize,
      ...rest
    } = ticket
    return rest
  }

  const photoId = ticket.ticketPhotoId || buildLotteryAttachmentId(ticket.id)
  const saved = await saveLotteryAttachment({
    id: photoId,
    dataUrl: safePhoto,
    name: ticket.ticketPhotoName,
    type: ticket.ticketPhotoType
  })

  return {
    ...ticket,
    ticketPhoto: safePhoto,
    ticketPhotoId: photoId,
    ticketPhotoSize: saved.size
  }
}

export const useLotteryStore = defineStore('lottery', {
  state: () => ({
    tickets: [] as LotteryTicket[],
    sharedTombstones: [] as SharedTicketTombstone[],
    isLoaded: false
  }),

  getters: {
    // Total spent across all tickets
    allTotalCost: (state): number =>
      state.tickets.reduce((sum, t) => sum + (t.cost || 0), 0),

    // Total prizes won across all tickets
    allTotalPrizes: (state): number =>
      state.tickets.reduce((sum, t) => sum + (t.prize || 0), 0),

    // Net balance across all tickets (Premios - Gasto)
    allNetBalance(): number {
      return this.allTotalPrizes - this.allTotalCost
    },

    // Count of tickets shared with the Google Drive group
    sharedTicketsCount: (state): number =>
      state.tickets.filter(t => Boolean(t.shared)).length,

    // Return filtered tickets by period, organization, game, status and visibility
    getFilteredTickets: (state) => (options?: {
      period?: PeriodFilter
      organization?: LotteryOrganization | 'all'
      game?: string | 'all'
      status?: LotteryStatus | 'all'
      visibility?: 'all' | 'shared' | 'private'
      search?: string
    }): LotteryTicket[] => {
      let result = [...state.tickets]

      if (options?.period && options.period.type !== 'all') {
        result = result.filter(t => getTicketDrawDates(t).some(d => isDateInPeriod(d, options.period!)))
      }

      if (options?.organization && options.organization !== 'all') {
        result = result.filter(t => t.organization === options.organization)
      }

      if (options?.game && options.game !== 'all') {
        result = result.filter(t => t.game === options.game)
      }

      if (options?.status && options.status !== 'all') {
        result = result.filter(t => t.status === options.status)
      }

      if (options?.visibility === 'shared') {
        result = result.filter(t => Boolean(t.shared))
      } else if (options?.visibility === 'private') {
        result = result.filter(t => !t.shared)
      }

      if (options?.search && options.search.trim()) {
        const query = options.search.toLowerCase().trim()
        result = result.filter(t =>
          t.title.toLowerCase().includes(query) ||
          t.gameName.toLowerCase().includes(query) ||
          (t.numbers && t.numbers.toLowerCase().includes(query)) ||
          (t.barcode && t.barcode.toLowerCase().includes(query)) ||
          (t.notes && t.notes.toLowerCase().includes(query))
        )
      }

      // Sort by latest drawDate descending (most recent first)
      return result.sort((a, b) => {
        const dateA = new Date(getTicketLastDrawDate(a) || a.date).getTime()
        const dateB = new Date(getTicketLastDrawDate(b) || b.date).getTime()
        return dateB - dateA
      })
    },

    // Calculate simultaneous financial metrics for any filtered tickets subset
    calculateMetrics: () => (ticketsList: LotteryTicket[]) => {
      const totalCost = ticketsList.reduce((sum, t) => sum + (t.cost || 0), 0)
      const totalPrizes = ticketsList.reduce((sum, t) => sum + (t.prize || 0), 0)
      const netBalance = totalPrizes - totalCost
      const roi = totalCost > 0 ? (totalPrizes / totalCost) * 100 : 0

      const totalCount = ticketsList.length
      const wonCount = ticketsList.filter(t => t.status === 'won').length
      const lostCount = ticketsList.filter(t => t.status === 'lost').length
      const pendingCount = ticketsList.filter(t => t.status === 'pending').length
      const refundCount = ticketsList.filter(t => t.status === 'refund').length

      const winRate = (wonCount + refundCount + lostCount) > 0
        ? ((wonCount + refundCount) / (wonCount + refundCount + lostCount)) * 100
        : 0

      const maxPrize = ticketsList.reduce((max, t) => Math.max(max, t.prize || 0), 0)

      return {
        totalCost,
        totalPrizes,
        netBalance,
        roi,
        totalCount,
        wonCount,
        lostCount,
        pendingCount,
        refundCount,
        winRate,
        maxPrize
      }
    }
  },

  actions: {
    async loadTickets(): Promise<void> {
      if (this.isLoaded) return
      try {
        const [stored, tombstones] = await Promise.all([
          persistGetTickets(),
          persistGetSharedTombstones()
        ])
        if (stored && Array.isArray(stored)) {
          const { tickets: cleaned, removed } = removeLegacySampleTickets(stored)
          this.tickets = cleaned
          if (removed.length > 0) {
            const photoIds = removed
              .map(ticket => ticket.ticketPhotoId)
              .filter((id): id is string => Boolean(id))
            if (photoIds.length > 0) {
              await deleteLotteryAttachments(photoIds)
            }
            await persistTicketsSnapshot(cleaned)
          }
        }
        this.sharedTombstones = Array.isArray(tombstones) ? tombstones : []
      } catch (e) {
        console.error('Error loading tickets from IndexedDB:', e)
      } finally {
        this.isLoaded = true
      }
    },

    async saveTicket(ticket: LotteryTicket): Promise<LotterySaveResult> {
      const now = new Date().toISOString()
      const existingIndex = this.tickets.findIndex(t => t.id === ticket.id)
      const existing = existingIndex !== -1 ? this.tickets[existingIndex] : undefined

      let attachmentRemoved = false
      if (existing) {
        if (existing.ticketPhotoId && !ticket.ticketPhoto && !ticket.ticketPhotoId) {
          await deleteLotteryAttachment(existing.ticketPhotoId)
          attachmentRemoved = true
        }
      }

      let tombstonesChanged = false
      if (existing?.shared && !ticket.shared) {
        this.sharedTombstones = upsertSharedTombstone(this.sharedTombstones, ticket.id, now)
        tombstonesChanged = true
      } else if (ticket.shared && this.sharedTombstones.some(entry => entry.id === ticket.id)) {
        this.sharedTombstones = removeSharedTombstone(this.sharedTombstones, ticket.id)
        tombstonesChanged = true
      }

      const normalizedDates = normalizeDrawDates(ticket.drawDates, ticket.drawDate)
      const cleanedDrawResults = (() => {
        if (!ticket.drawResults || normalizedDates.length <= 1) return undefined
        const allowed = new Set(normalizedDates)
        const next: Record<string, TicketDrawVerificationRecord> = {}
        for (const [key, value] of Object.entries(ticket.drawResults)) {
          if (allowed.has(key) && value && value.status) {
            next[key] = value
          }
        }
        return Object.keys(next).length > 0 ? next : undefined
      })()

      const preparedTicket = await prepareTicketForSave({
        ...ticket,
        drawDate: normalizedDates[0] ?? ticket.drawDate,
        drawDates: normalizedDates.length > 1 ? normalizedDates : undefined,
        drawResults: cleanedDrawResults,
        ...(ticket.shared && !ticket.sharedBy && existing?.sharedBy ? { sharedBy: existing.sharedBy } : {}),
        ...(ticket.shared && !ticket.sharedUpdatedBy && existing?.sharedUpdatedBy ? { sharedUpdatedBy: existing.sharedUpdatedBy } : {}),
        updatedAt: now,
        createdAt: ticket.createdAt || now
      })

      if (existingIndex !== -1) {
        this.tickets[existingIndex] = preparedTicket
      } else {
        this.tickets.unshift(preparedTicket)
      }

      await persistTicketsSnapshot(this.tickets)
      if (tombstonesChanged) {
        await persistTombstonesSnapshot(this.sharedTombstones)
      }
      return { ticket: preparedTicket, attachmentRemoved }
    },

    async toggleTicketShared(ticketId: string, shared: boolean, actor?: string): Promise<void> {
      const ticket = this.tickets.find(t => t.id === ticketId)
      if (!ticket) return

      const now = new Date().toISOString()
      const wasShared = Boolean(ticket.shared)
      ticket.shared = shared

      if (shared) {
        if (!ticket.sharedBy && actor) {
          ticket.sharedBy = actor
        }
        if (actor) {
          ticket.sharedUpdatedBy = actor
        }
        this.sharedTombstones = removeSharedTombstone(this.sharedTombstones, ticketId)
      } else if (wasShared) {
        if (actor) {
          ticket.sharedUpdatedBy = actor
        }
        this.sharedTombstones = upsertSharedTombstone(this.sharedTombstones, ticketId, now, actor)
      }

      ticket.updatedAt = now
      await Promise.all([
        persistTicketsSnapshot(this.tickets),
        persistTombstonesSnapshot(this.sharedTombstones)
      ])
    },

    async applySharedSyncResult(payload: {
      upserted: LotteryTicket[]
      removedIds: string[]
      tombstones: SharedTicketTombstone[]
    }): Promise<void> {
      for (const incoming of payload.upserted) {
        const existingIndex = this.tickets.findIndex(t => t.id === incoming.id)
        const existing = existingIndex !== -1 ? this.tickets[existingIndex] : undefined
        const normalized: LotteryTicket = { ...incoming }

        const safePhoto = sanitizeRasterImageDataUrl(incoming.ticketPhoto)
        if (safePhoto) {
          const photoId = buildLotteryAttachmentId(incoming.id)
          const saved = await saveLotteryAttachment({
            id: photoId,
            dataUrl: safePhoto,
            name: incoming.ticketPhotoName,
            type: incoming.ticketPhotoType
          })
          normalized.ticketPhotoId = photoId
          normalized.ticketPhotoSize = saved.size
          delete normalized.ticketPhoto
        } else if (incoming.ticketPhoto !== undefined) {
          delete normalized.ticketPhoto
          delete normalized.ticketPhotoId
          delete normalized.ticketPhotoName
          delete normalized.ticketPhotoType
          delete normalized.ticketPhotoSize
        } else if (
          existing?.ticketPhotoId
          && normalized.ticketPhotoName
          && existing.ticketPhotoName === normalized.ticketPhotoName
        ) {
          normalized.ticketPhotoId = existing.ticketPhotoId
          normalized.ticketPhotoSize = normalized.ticketPhotoSize ?? existing.ticketPhotoSize
        }

        if (existingIndex !== -1) {
          this.tickets[existingIndex] = normalized
        } else {
          this.tickets.unshift(normalized)
        }
      }

      for (const id of payload.removedIds) {
        const index = this.tickets.findIndex(t => t.id === id)
        if (index === -1) continue

        const removed = this.tickets[index]
        if (removed?.ticketPhotoId) {
          await deleteLotteryAttachment(removed.ticketPhotoId)
        }
        this.tickets.splice(index, 1)
      }

      this.sharedTombstones = payload.tombstones.map(clonePlainTombstone)
      await Promise.all([
        persistTicketsSnapshot(this.tickets),
        persistTombstonesSnapshot(this.sharedTombstones)
      ])
    },

    async updatePrizeStatus(ticketId: string, status: LotteryStatus, prizeAmount: number = 0): Promise<void> {
      const ticket = this.tickets.find(t => t.id === ticketId)
      if (!ticket) return

      ticket.status = status
      ticket.prize = status === 'won' ? Math.max(0, prizeAmount) : (status === 'refund' ? ticket.cost : 0)
      if (status === 'pending') {
        ticket.drawResults = undefined
      }
      ticket.updatedAt = new Date().toISOString()

      await persistTicketsSnapshot(this.tickets)
    },

    async applyVerificationResult(
      ticketId: string,
      status: LotteryStatus,
      prizeAmount: number,
      options?: { markVerified?: boolean, drawDate?: string }
    ): Promise<void> {
      const ticket = this.tickets.find(t => t.id === ticketId)
      if (!ticket) return

      const now = new Date().toISOString()
      const drawDates = getTicketDrawDates(ticket)

      if (drawDates.length > 1 && options?.drawDate && drawDates.includes(options.drawDate)) {
        let nextResults: Record<string, TicketDrawVerificationRecord> = {
          ...(ticket.drawResults ?? {})
        }
        if (status === 'pending') {
          nextResults = Object.fromEntries(
            Object.entries(nextResults).filter(([key]) => key !== options.drawDate)
          )
        } else {
          const perDrawRefund = Math.round((ticket.cost / drawDates.length) * 100) / 100
          const resolvedPrize = status === 'won'
            ? Math.max(0, prizeAmount)
            : (status === 'refund' ? (prizeAmount > 0 ? prizeAmount : perDrawRefund) : 0)
          nextResults[options.drawDate] = {
            status,
            prize: Math.round(resolvedPrize * 100) / 100,
            checkedAt: now
          }
        }

        ticket.drawResults = Object.keys(nextResults).length > 0 ? nextResults : undefined

        const recordedEntries = drawDates
          .map(date => nextResults[date])
          .filter((entry): entry is TicketDrawVerificationRecord => Boolean(entry))

        ticket.prize = Math.round(
          recordedEntries.reduce((sum, entry) => sum + entry.prize, 0) * 100
        ) / 100

        if (recordedEntries.length < drawDates.length) {
          ticket.status = 'pending'
        } else if (recordedEntries.some(entry => entry.status === 'won')) {
          ticket.status = 'won'
        } else if (recordedEntries.some(entry => entry.status === 'refund')) {
          ticket.status = 'refund'
        } else {
          ticket.status = 'lost'
        }
      } else {
        ticket.status = status
        if (status === 'won') {
          ticket.prize = Math.max(0, prizeAmount)
        } else if (status === 'refund') {
          ticket.prize = prizeAmount > 0 ? prizeAmount : ticket.cost
        } else {
          ticket.prize = 0
        }
      }

      if (options?.markVerified) {
        ticket.verified = true
      }

      ticket.updatedAt = now
      await persistTicketsSnapshot(this.tickets)
    },

    async setPrizeCollected(ticketId: string, collected: boolean): Promise<void> {
      const ticket = this.tickets.find(t => t.id === ticketId)
      if (!ticket) return

      ticket.collected = collected
      ticket.collectedAt = collected ? new Date().toISOString() : undefined
      ticket.updatedAt = new Date().toISOString()

      await persistTicketsSnapshot(this.tickets)
    },

    async deleteTicket(id: string): Promise<void> {
      const index = this.tickets.findIndex(t => t.id === id)
      if (index === -1) return

      const ticket = this.tickets[index]
      if (ticket?.ticketPhotoId) {
        await deleteLotteryAttachment(ticket.ticketPhotoId)
      }

      const wasShared = Boolean(ticket?.shared)
      this.tickets.splice(index, 1)

      if (wasShared) {
        this.sharedTombstones = upsertSharedTombstone(
          this.sharedTombstones,
          id,
          new Date().toISOString()
        )
        await Promise.all([
          persistTicketsSnapshot(this.tickets),
          persistTombstonesSnapshot(this.sharedTombstones)
        ])
        return
      }

      await persistTicketsSnapshot(this.tickets)
    },

    async clearAll(): Promise<void> {
      const photoIds = this.tickets
        .map(t => t.ticketPhotoId)
        .filter((id): id is string => Boolean(id))

      if (photoIds.length > 0) {
        await deleteLotteryAttachments(photoIds)
      }

      this.tickets = []
      this.sharedTombstones = []
      await Promise.all([
        persistTicketsSnapshot([]),
        persistTombstonesSnapshot([])
      ])
    }
  }
})
