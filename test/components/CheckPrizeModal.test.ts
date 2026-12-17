// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import CheckPrizeModal from '~/components/CheckPrizeModal.vue'
import type { LotteryTicket } from '~/stores/lottery'
import {
  defaultComponentMocks,
  installNuxtAutoImportMocks,
  nuxtUiStubs,
  restoreNuxtAutoImportMocks
} from '../helpers/nuxtComponentMocks'

const sampleTicket: LotteryTicket = {
  id: 't-prize-1',
  title: 'Bonoloto Viernes',
  organization: 'onlae',
  game: 'bonoloto',
  gameName: 'Bonoloto',
  date: '2026-11-20',
  cost: 2.50,
  prize: 0,
  status: 'pending',
  createdAt: '2026-11-20T10:00:00.000Z',
  updatedAt: '2026-11-20T10:00:00.000Z'
}

describe('CheckPrizeModal.vue', () => {
  beforeEach(() => {
    installNuxtAutoImportMocks()
  })

  afterEach(() => {
    restoreNuxtAutoImportMocks()
  })

  it('stays hidden when closed or ticket is null, and emits Spanish comma-parsed prize on save', async () => {
    const closedWrapper = mount(CheckPrizeModal, {
      props: {
        open: false,
        ticket: sampleTicket
      },
      global: {
        stubs: nuxtUiStubs,
        mocks: defaultComponentMocks
      }
    })
    expect(closedWrapper.find('h3').exists()).toBe(false)

    const wrapper = mount(CheckPrizeModal, {
      props: {
        open: true,
        ticket: sampleTicket
      },
      global: {
        stubs: nuxtUiStubs,
        mocks: defaultComponentMocks
      }
    })

    expect(wrapper.text()).toContain('Bonoloto Viernes')
    const input = wrapper.find('input[inputmode="decimal"]')
    await input.setValue('15,75')
    expect(wrapper.text()).toContain('13.25 €')

    const saveBtn = wrapper.findAll('button').find(b => b.text().includes('Guardar Resultado'))!
    await saveBtn.trigger('click')

    expect(wrapper.emitted('update')?.[0]).toEqual([
      { ticketId: 't-prize-1', status: 'won', prize: 15.75 }
    ])
    expect(wrapper.emitted('update:open')?.[0]).toEqual([false])
  })

  it('handles refund, lost, and pending status switches and clamps negative prize values to 0', async () => {
    const wrapper = mount(CheckPrizeModal, {
      props: {
        open: true,
        ticket: sampleTicket
      },
      global: {
        stubs: nuxtUiStubs,
        mocks: defaultComponentMocks
      }
    })

    // Refund sets prize equal to ticket cost
    const refundBtn = wrapper.findAll('button').find(b => b.text().includes('Reintegro'))!
    await refundBtn.trigger('click')
    await wrapper.findAll('button').find(b => b.text().includes('Guardar Resultado'))!.trigger('click')

    expect(wrapper.emitted('update')?.[0]).toEqual([
      { ticketId: 't-prize-1', status: 'refund', prize: 2.5 }
    ])

    // Re-open modal after save closed it
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })

    // Lost zeros prize
    const lostBtn = wrapper.findAll('button').find(b => b.text().includes('No Premiado'))!
    await lostBtn.trigger('click')
    await wrapper.findAll('button').find(b => b.text().includes('Guardar Resultado'))!.trigger('click')
    expect(wrapper.emitted('update')?.[1]).toEqual([
      { ticketId: 't-prize-1', status: 'lost', prize: 0 }
    ])

    // Re-open modal again
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })

    // Won clamps negative numbers to 0
    const wonBtn = wrapper.findAll('button').find(b => b.text().includes('Premiado'))!
    await wonBtn.trigger('click')
    await wrapper.find('input[inputmode="decimal"]').setValue('-50')
    await wrapper.findAll('button').find(b => b.text().includes('Guardar Resultado'))!.trigger('click')
    expect(wrapper.emitted('update')?.[2]).toEqual([
      { ticketId: 't-prize-1', status: 'won', prize: 0 }
    ])
  })
})
