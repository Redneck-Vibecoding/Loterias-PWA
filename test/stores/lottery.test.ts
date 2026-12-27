import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import {
  removeLegacySampleTickets,
  useLotteryStore,
  type LotteryTicket
} from '~/stores/lottery'
import { getSharedTombstones, getTickets, setSharedTombstones, setTickets } from '~/utils/appDatabase'
import {
  buildLotteryAttachmentId,
  getLotteryAttachment,
  saveLotteryAttachment
} from '~/utils/lotteryAttachments'

const buildTicket = (overrides: Partial<LotteryTicket> = {}): LotteryTicket => ({
  id: 'ticket-1',
  title: 'Bonoloto',
  organization: 'onlae',
  game: 'bonoloto',
  gameName: 'Bonoloto',
  date: '2026-11-20',
  cost: 1.00,
  prize: 0,
  status: 'pending',
  createdAt: '2026-11-20T10:00:00Z',
  updatedAt: '2026-11-20T10:00:00Z',
  ...overrides
})

describe('useLotteryStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('starts with an empty tickets list and no loadSampleData action', () => {
    const store = useLotteryStore()

    expect(store.tickets).toEqual([])
    expect('loadSampleData' in store).toBe(false)
  })

  it('removes only legacy sample-1..14 and mock-ticket-1..9 IDs while preserving real tickets', () => {
    const sample1 = buildTicket({ id: 'sample-1', title: 'Sample 1' })
    const sample14 = buildTicket({ id: 'sample-14', title: 'Sample 14' })
    const mock1 = buildTicket({ id: 'mock-ticket-1', title: 'Mock 1' })
    const mock9 = buildTicket({ id: 'mock-ticket-9', title: 'Mock 9' })
    const realUuid = buildTicket({ id: '550e8400-e29b-41d4-a716-446655440000', title: 'Real UUID' })
    const sample15 = buildTicket({ id: 'sample-15', title: 'Non-legacy sample-15' })
    const customId = buildTicket({ id: 'my-ticket-1', title: 'Custom Ticket' })

    const result = removeLegacySampleTickets([
      sample1,
      realUuid,
      sample14,
      mock1,
      sample15,
      mock9,
      customId
    ])

    expect(result.removed.map(t => t.id)).toEqual(['sample-1', 'sample-14', 'mock-ticket-1', 'mock-ticket-9'])
    expect(result.tickets.map(t => t.id)).toEqual([
      '550e8400-e29b-41d4-a716-446655440000',
      'sample-15',
      'my-ticket-1'
    ])
  })

  it('calculates total cost, total prizes, net balance, winRate, maxPrize, and zero-cost edge cases', () => {
    const store = useLotteryStore()

    expect(store.calculateMetrics([])).toMatchObject({
      totalCost: 0,
      totalPrizes: 0,
      netBalance: 0,
      roi: 0,
      winRate: 0,
      maxPrize: 0
    })

    const ticket1 = buildTicket({
      id: '1',
      drawDate: '2026-11-20',
      cost: 2.00,
      prize: 0,
      status: 'lost'
    })
    const ticket2 = buildTicket({
      id: '2',
      title: 'Cuponazo',
      organization: 'once',
      game: 'cuponazo',
      gameName: 'Cuponazo',
      date: '2026-11-21',
      drawDate: '2026-11-21',
      cost: 3.00,
      prize: 25.00,
      status: 'won'
    })
    const ticket3 = buildTicket({
      id: '3',
      date: '2026-11-22',
      drawDate: '2026-11-22',
      cost: 1.00,
      prize: 1.00,
      status: 'refund'
    })
    const ticket4 = buildTicket({
      id: '4',
      date: '2026-11-23',
      cost: 1.00,
      prize: 0,
      status: 'pending'
    })

    store.tickets = [ticket1, ticket2, ticket3, ticket4]

    expect(store.allTotalCost).toBe(7.00)
    expect(store.allTotalPrizes).toBe(26.00)
    expect(store.allNetBalance).toBe(19.00)

    const metrics = store.calculateMetrics(store.tickets)
    expect(metrics.totalCost).toBe(7.00)
    expect(metrics.totalPrizes).toBe(26.00)
    expect(metrics.netBalance).toBe(19.00)
    expect(metrics.totalCount).toBe(4)
    expect(metrics.wonCount).toBe(1)
    expect(metrics.lostCount).toBe(1)
    expect(metrics.refundCount).toBe(1)
    expect(metrics.pendingCount).toBe(1)
    expect(metrics.maxPrize).toBe(25.00)
    expect(metrics.winRate).toBeCloseTo((2 / 3) * 100, 5)
  })

  it('filters tickets by period, organization, game, status, visibility, and search sorted newest-first', () => {
    const store = useLotteryStore()

    store.tickets = [
      buildTicket({
        id: '1',
        title: 'Euromillones',
        organization: 'onlae',
        game: 'euromillones',
        gameName: 'Euromillones',
        date: '2026-11-10',
        drawDate: '2026-11-10',
        numbers: '01 02 03 04 05 + 01 02',
        notes: 'Peña oficina',
        cost: 2.50,
        status: 'pending',
        shared: true
      }),
      buildTicket({
        id: '2',
        title: 'Cuponazo ONCE',
        organization: 'once',
        game: 'cuponazo',
        gameName: 'Cuponazo',
        date: '2026-11-21',
        drawDate: '2026-11-21',
        barcode: '84123456789012345678',
        cost: 3.00,
        prize: 50.00,
        status: 'won',
        shared: false
      })
    ]

    expect(store.sharedTicketsCount).toBe(1)
    expect(store.getFilteredTickets().map(t => t.id)).toEqual(['2', '1'])
    expect(store.getFilteredTickets({ period: { type: 'month', year: 2026, month: 11 } })).toHaveLength(2)
    expect(store.getFilteredTickets({ game: 'euromillones' }).map(t => t.id)).toEqual(['1'])
    expect(store.getFilteredTickets({ visibility: 'shared' }).map(t => t.id)).toEqual(['1'])
    expect(store.getFilteredTickets({ visibility: 'private' }).map(t => t.id)).toEqual(['2'])
    expect(store.getFilteredTickets({ search: 'oficina' }).map(t => t.id)).toEqual(['1'])
    expect(store.getFilteredTickets({ search: '01 02 03' }).map(t => t.id)).toEqual(['1'])
    expect(store.getFilteredTickets({ search: '841234567' }).map(t => t.id)).toEqual(['2'])
  })

  it('hydrates from IndexedDB once and cleans legacy sample tickets and attachments', async () => {
    await saveLotteryAttachment({
      id: 'ticket_photo:sample-1',
      dataUrl: 'data:image/jpeg;base64,SGVsbG8h'
    })
    await setTickets([
      buildTicket({ id: 'sample-1', ticketPhotoId: 'ticket_photo:sample-1' }),
      buildTicket({ id: 'real-1', title: 'Real ticket' })
    ])
    await setSharedTombstones([
      { id: 'deleted-shared', deletedAt: '2026-11-20T00:00:00.000Z' }
    ])

    const store = useLotteryStore()
    await store.loadTickets()

    expect(store.isLoaded).toBe(true)
    expect(store.tickets.map(t => t.id)).toEqual(['real-1'])
    expect(store.sharedTombstones).toHaveLength(1)
    expect(await getLotteryAttachment('ticket_photo:sample-1')).toBeNull()
    expect((await getTickets())?.map(t => t.id)).toEqual(['real-1'])

    // Subsequent calls short-circuit once isLoaded is true
    await setTickets([])
    await store.loadTickets()
    expect(store.tickets).toHaveLength(1)
  })

  it('saves tickets with photos, strips removed photos, and tracks shared tombstones', async () => {
    const store = useLotteryStore()
    const created = await store.saveTicket(buildTicket({
      id: 't-photo',
      ticketPhoto: 'data:image/jpeg;base64,SGVsbG8h',
      ticketPhotoName: 'resguardo.jpg',
      ticketPhotoType: 'image/jpeg',
      shared: true,
      sharedBy: 'alice@example.com',
      sharedUpdatedBy: 'alice@example.com'
    }))

    expect(created.attachmentRemoved).toBe(false)
    expect(created.ticket.ticketPhotoId).toBe(buildLotteryAttachmentId('t-photo'))
    expect(created.ticket.ticketPhotoSize).toBe(6)
    expect(await getLotteryAttachment(created.ticket.ticketPhotoId!)).not.toBeNull()

    // Persisted snapshot must not store raw ticketPhoto data URL inside tickets array
    const persisted = await getTickets()
    expect(persisted?.[0]?.ticketPhoto).toBeUndefined()

    // Unsharing via saveTicket records a tombstone and preserves removed photo cleanup when cleared
    const unshared = await store.saveTicket(buildTicket({
      id: 't-photo',
      shared: false,
      ticketPhoto: undefined,
      ticketPhotoId: undefined
    }))
    expect(unshared.attachmentRemoved).toBe(true)
    expect(await getLotteryAttachment(buildLotteryAttachmentId('t-photo'))).toBeNull()
    expect(store.sharedTombstones.map(t => t.id)).toContain('t-photo')

    // Re-sharing removes the tombstone
    await store.saveTicket(buildTicket({ id: 't-photo', shared: true }))
    expect(store.sharedTombstones.map(t => t.id)).not.toContain('t-photo')
  })

  it('toggles shared state, applies remote sync payloads, updates prize/verification/collected states, deletes, and clears all', async () => {
    const store = useLotteryStore()
    await store.saveTicket(buildTicket({ id: 't-1', cost: 2 }))

    await store.toggleTicketShared('missing-id', true, 'alice@example.com')
    await store.toggleTicketShared('t-1', true, 'alice@example.com')
    expect(store.tickets[0]?.shared).toBe(true)
    expect(store.tickets[0]?.sharedBy).toBe('alice@example.com')

    await store.toggleTicketShared('t-1', false, 'bob@example.com')
    expect(store.tickets[0]?.shared).toBe(false)
    expect(store.sharedTombstones.find(t => t.id === 't-1')?.deletedBy).toBe('bob@example.com')

    // applySharedSyncResult upserts photo, preserves local photo if remote omits data, and deletes removedIds
    await store.applySharedSyncResult({
      upserted: [
        buildTicket({
          id: 'remote-with-photo',
          shared: true,
          ticketPhoto: 'data:image/jpeg;base64,SGVsbG8=',
          ticketPhotoName: 'remote.jpg'
        })
      ],
      removedIds: ['t-1'],
      tombstones: [{ id: 't-1', deletedAt: '2026-11-21T12:00:00.000Z' }]
    })
    expect(store.tickets.map(t => t.id)).toEqual(['remote-with-photo'])
    expect(await getLotteryAttachment(buildLotteryAttachmentId('remote-with-photo'))).not.toBeNull()

    await store.applySharedSyncResult({
      upserted: [
        buildTicket({
          id: 'remote-with-photo',
          title: 'Updated title',
          shared: true,
          ticketPhotoName: 'remote.jpg'
        })
      ],
      removedIds: [],
      tombstones: []
    })
    expect(store.tickets[0]?.ticketPhotoId).toBe(buildLotteryAttachmentId('remote-with-photo'))

    // updatePrizeStatus, applyVerificationResult, setPrizeCollected
    await store.updatePrizeStatus('remote-with-photo', 'won', -10)
    expect(store.tickets[0]?.prize).toBe(0)
    await store.updatePrizeStatus('remote-with-photo', 'refund')
    expect(store.tickets[0]?.prize).toBe(1)
    await store.updatePrizeStatus('remote-with-photo', 'lost')
    expect(store.tickets[0]?.prize).toBe(0)

    await store.applyVerificationResult('remote-with-photo', 'won', 50, { markVerified: true })
    expect(store.tickets[0]?.status).toBe('won')
    expect(store.tickets[0]?.prize).toBe(50)
    expect(store.tickets[0]?.verified).toBe(true)

    await store.applyVerificationResult('remote-with-photo', 'refund', 0)
    expect(store.tickets[0]?.prize).toBe(1)

    await store.setPrizeCollected('remote-with-photo', true)
    expect(store.tickets[0]?.collected).toBe(true)
    expect(store.tickets[0]?.collectedAt).toBeTruthy()
    await store.setPrizeCollected('remote-with-photo', false)
    expect(store.tickets[0]?.collected).toBe(false)
    expect(store.tickets[0]?.collectedAt).toBeUndefined()

    // deleteTicket creates tombstone for shared ticket and removes its attachment
    await store.deleteTicket('nonexistent')
    await store.deleteTicket('remote-with-photo')
    expect(store.tickets).toEqual([])
    expect(await getLotteryAttachment(buildLotteryAttachmentId('remote-with-photo'))).toBeNull()
    expect((await getSharedTombstones()).map(t => t.id)).toContain('remote-with-photo')

    // clearAll wipes tickets, tombstones, and all photo attachments
    await store.saveTicket(buildTicket({
      id: 't-clear',
      ticketPhoto: 'data:image/jpeg;base64,SGVsbG8h'
    }))
    await store.clearAll()
    expect(store.tickets).toEqual([])
    expect(store.sharedTombstones).toEqual([])
    expect(await getLotteryAttachment(buildLotteryAttachmentId('t-clear'))).toBeNull()
    expect(await getTickets()).toEqual([])
    expect(await getSharedTombstones()).toEqual([])
  })

  it('normalizes multi-date tickets, filters across any draw date, and aggregates per-draw verification outcomes', async () => {
    const store = useLotteryStore()
    const saved = await store.saveTicket(buildTicket({
      id: 't-multi-euro',
      game: 'euromillones',
      gameName: 'Euromillones',
      date: '2026-12-27',
      drawDate: '2027-01-01',
      drawDates: ['2027-01-01', '2026-12-29', '2026-12-29'],
      cost: 5
    }))

    expect(saved.ticket.drawDate).toBe('2026-12-29')
    expect(saved.ticket.drawDates).toEqual(['2026-12-29', '2027-01-01'])

    // Matches December 2026 AND January 2027 period filters
    expect(store.getFilteredTickets({ period: { type: 'month', year: 2026, month: 12 } }).map(t => t.id)).toEqual(['t-multi-euro'])
    expect(store.getFilteredTickets({ period: { type: 'month', year: 2027, month: 1 } }).map(t => t.id)).toEqual(['t-multi-euro'])

    // Confirming first draw keeps ticket pending while recording prize
    await store.applyVerificationResult('t-multi-euro', 'won', 12.5, {
      markVerified: true,
      drawDate: '2026-12-29'
    })
    expect(store.tickets[0]?.status).toBe('pending')
    expect(store.tickets[0]?.prize).toBe(12.5)
    expect(store.tickets[0]?.verified).toBe(true)
    expect(store.tickets[0]?.drawResults?.['2026-12-29']?.status).toBe('won')

    // Confirming second draw finalizes ticket status and aggregates prizes
    await store.applyVerificationResult('t-multi-euro', 'lost', 0, {
      drawDate: '2027-01-01'
    })
    expect(store.tickets[0]?.status).toBe('won')
    expect(store.tickets[0]?.prize).toBe(12.5)
    expect(store.tickets[0]?.drawResults?.['2027-01-01']?.status).toBe('lost')

    // Resetting to pending clears per-draw verification results
    await store.updatePrizeStatus('t-multi-euro', 'pending')
    expect(store.tickets[0]?.drawResults).toBeUndefined()
  })
})
