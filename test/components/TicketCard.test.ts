// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TicketCard from '~/components/TicketCard.vue'
import type { LotteryTicket } from '~/stores/lottery'
import { saveLotteryAttachment } from '~/utils/lotteryAttachments'
import { defaultComponentMocks, nuxtUiStubs } from '../helpers/nuxtComponentMocks'

const buildTicket = (overrides: Partial<LotteryTicket> = {}): LotteryTicket => ({
  id: 'ticket-card-1',
  title: 'Primitiva Jueves',
  organization: 'onlae',
  game: 'primitiva',
  gameName: 'La Primitiva',
  date: '2026-11-21',
  drawDate: '2026-11-21',
  numbers: '04 15 23 38 42 49 (R: 5)',
  betsCount: 2,
  barcode: '84123456789012345678',
  barcodeFormat: 'code_128',
  cost: 4.00,
  prize: 12.50,
  status: 'won',
  notes: 'Boleto compartido con peña',
  shared: true,
  sharedBy: 'alice@example.com',
  createdAt: '2026-11-21T10:00:00.000Z',
  updatedAt: '2026-11-21T10:00:00.000Z',
  ...overrides
})

describe('TicketCard.vue', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders ticket metadata, barcode label, shared tooltip, financial balance, and emits actions', async () => {
    const wrapper = mount(TicketCard, {
      props: {
        ticket: buildTicket({
          ticketPhoto: 'data:image/jpeg;base64,SGVsbG8h'
        })
      },
      global: {
        stubs: nuxtUiStubs,
        mocks: defaultComponentMocks
      }
    })

    const text = wrapper.text()
    expect(text).toContain('ONLAE / SELAE')
    expect(text).toContain('Primitiva Jueves')
    expect(text).toContain('(2 apuestas)')
    expect(text).toContain('04 15 23 38 42 49 (R: 5)')
    expect(text).toContain('Code 128')
    expect(text).toContain('Compartido')
    expect(text).toContain('4.00 €')
    expect(text).toContain('12.50 €')
    expect(text).toContain('+8.50 €')
    expect(text).toContain('Premio')
    expect(text).toContain('Límite cobro aprox.:')

    const sharedBadge = wrapper.find('[title*="alice@example.com"]')
    expect(sharedBadge.exists()).toBe(true)

    await wrapper.find('button[title="Ver foto del boleto"]').trigger('click')
    expect(wrapper.emitted('viewPhoto')?.[0]).toEqual([
      'data:image/jpeg;base64,SGVsbG8h',
      'Primitiva Jueves'
    ])

    await wrapper.find('button[title="Asignar premio o resultado"]').trigger('click')
    expect(wrapper.emitted('checkPrize')).toHaveLength(1)

    const dropdownItems = wrapper.findAll('.u-dropdown-item')
    await dropdownItems.find(b => b.text() === 'Editar boleto')!.trigger('click')
    await dropdownItems.find(b => b.text() === 'Eliminar')!.trigger('click')
    expect(wrapper.emitted('edit')).toHaveLength(1)
    expect(wrapper.emitted('delete')?.[0]).toEqual(['ticket-card-1'])

    const claimBtn = wrapper.findAll('button').find(b => b.text().includes('Marcar cobrado'))!
    await claimBtn.trigger('click')
    expect(wrapper.emitted('toggleCollected')?.[0]).toEqual(['ticket-card-1', true])
  })

  it('loads photo from IndexedDB when ticketPhotoId is set, handles collected state, and hides balance when pending', async () => {
    await saveLotteryAttachment({
      id: 'ticket_photo:t-idb',
      dataUrl: 'data:image/jpeg;base64,SUROQg=='
    })

    const wonCollected = mount(TicketCard, {
      props: {
        ticket: buildTicket({
          id: 't-idb',
          ticketPhoto: undefined,
          ticketPhotoId: 'ticket_photo:t-idb',
          collected: true,
          status: 'refund',
          prize: 4.00
        })
      },
      global: {
        stubs: nuxtUiStubs,
        mocks: defaultComponentMocks
      }
    })

    await vi.waitFor(() => {
      expect(wonCollected.find('img').exists()).toBe(true)
    })
    expect(wonCollected.find('img').attributes('src')).toBe('data:image/jpeg;base64,SUROQg==')
    expect(wonCollected.text()).toContain('Premio cobrado')
    expect(wonCollected.text()).toContain('0.00 €')

    const unmarkBtn = wonCollected.findAll('button').find(b => b.text().includes('Desmarcar'))!
    await unmarkBtn.trigger('click')
    expect(wonCollected.emitted('toggleCollected')?.[0]).toEqual(['t-idb', false])

    const pendingWrapper = mount(TicketCard, {
      props: {
        ticket: buildTicket({
          status: 'pending',
          prize: 0
        })
      },
      global: {
        stubs: nuxtUiStubs,
        mocks: defaultComponentMocks
      }
    })
    expect(pendingWrapper.text()).not.toContain('Balance')
  })

  it('renders multiple draw date chips, overflow counter, and checked draw progress', () => {
    const wrapper = mount(TicketCard, {
      props: {
        ticket: buildTicket({
          id: 't-multi-card',
          game: 'bonoloto',
          gameName: 'Bonoloto',
          status: 'pending',
          prize: 0,
          drawDate: '2026-12-28',
          drawDates: [
            '2026-12-28',
            '2026-12-29',
            '2026-12-30',
            '2026-12-31',
            '2027-01-01',
            '2027-01-02'
          ],
          drawResults: {
            '2026-12-28': { status: 'lost', prize: 0, checkedAt: '2026-12-29T08:00:00.000Z' }
          }
        })
      },
      global: {
        stubs: nuxtUiStubs,
        mocks: defaultComponentMocks
      }
    })

    const text = wrapper.text()
    expect(text).toContain('Sorteos (6):')
    expect(text).toContain('Lun 28/12')
    expect(text).toContain('+2')
    expect(text).toContain('1/6 comprobados')
  })
})
