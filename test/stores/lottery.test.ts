import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import {
  removeLegacySampleTickets,
  useLotteryStore,
  type LotteryTicket
} from '~/stores/lottery'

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

  it('calculates total cost, total prizes, and net balance correctly', () => {
    const store = useLotteryStore()

    const ticket1: LotteryTicket = {
      id: '1',
      title: 'Bonoloto',
      organization: 'onlae',
      game: 'bonoloto',
      gameName: 'Bonoloto',
      date: '2026-11-20',
      drawDate: '2026-11-20',
      cost: 2.00,
      prize: 0,
      status: 'lost',
      createdAt: '2026-11-20T10:00:00Z',
      updatedAt: '2026-11-20T10:00:00Z'
    }

    const ticket2: LotteryTicket = {
      id: '2',
      title: 'Cuponazo',
      organization: 'once',
      game: 'cuponazo',
      gameName: 'Cuponazo',
      date: '2026-11-21',
      drawDate: '2026-11-21',
      cost: 3.00,
      prize: 25.00,
      status: 'won',
      createdAt: '2026-11-21T10:00:00Z',
      updatedAt: '2026-11-21T10:00:00Z'
    }

    store.tickets = [ticket1, ticket2]

    expect(store.allTotalCost).toBe(5.00)
    expect(store.allTotalPrizes).toBe(25.00)
    expect(store.allNetBalance).toBe(20.00)

    const metrics = store.calculateMetrics(store.tickets)
    expect(metrics.totalCost).toBe(5.00)
    expect(metrics.totalPrizes).toBe(25.00)
    expect(metrics.netBalance).toBe(20.00)
    expect(metrics.roi).toBe(500) // 25 / 5 * 100 = 500%
    expect(metrics.wonCount).toBe(1)
    expect(metrics.lostCount).toBe(1)
  })

  it('filters tickets by organization and status correctly', () => {
    const store = useLotteryStore()

    store.tickets = [
      {
        id: '1',
        title: 'Euromillones',
        organization: 'onlae',
        game: 'euromillones',
        gameName: 'Euromillones',
        date: '2026-11-20',
        cost: 2.50,
        prize: 0,
        status: 'pending',
        createdAt: '2026-11-20T10:00:00Z',
        updatedAt: '2026-11-20T10:00:00Z'
      },
      {
        id: '2',
        title: 'Cuponazo ONCE',
        organization: 'once',
        game: 'cuponazo',
        gameName: 'Cuponazo',
        date: '2026-11-21',
        cost: 3.00,
        prize: 50.00,
        status: 'won',
        createdAt: '2026-11-21T10:00:00Z',
        updatedAt: '2026-11-21T10:00:00Z'
      }
    ]

    const onlaeTickets = store.getFilteredTickets({ organization: 'onlae' })
    expect(onlaeTickets).toHaveLength(1)
    expect(onlaeTickets[0]?.organization).toBe('onlae')

    const onceTickets = store.getFilteredTickets({ organization: 'once' })
    expect(onceTickets).toHaveLength(1)
    expect(onceTickets[0]?.organization).toBe('once')

    const wonTickets = store.getFilteredTickets({ status: 'won' })
    expect(wonTickets).toHaveLength(1)
    expect(wonTickets[0]?.status).toBe('won')
  })

  it('finds tickets by scanned barcode in search filter', () => {
    const store = useLotteryStore()

    store.tickets = [
      {
        id: '1',
        title: 'Décimo Lotería Nacional',
        organization: 'onlae',
        game: 'nacional',
        gameName: 'Lotería Nacional',
        date: '2026-11-21',
        barcode: '84123456789012345678',
        barcodeFormat: 'code_128',
        cost: 6.00,
        prize: 0,
        status: 'pending',
        createdAt: '2026-11-21T10:00:00Z',
        updatedAt: '2026-11-21T10:00:00Z'
      }
    ]

    const matches = store.getFilteredTickets({ search: '841234567' })
    expect(matches).toHaveLength(1)
    expect(matches[0]?.id).toBe('1')
  })
})
