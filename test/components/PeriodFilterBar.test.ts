// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PeriodFilterBar from '~/components/PeriodFilterBar.vue'
import type { PeriodFilter } from '~/utils/lotteryPeriods'
import {
  defaultComponentMocks,
  installNuxtAutoImportMocks,
  nuxtUiStubs,
  restoreNuxtAutoImportMocks
} from '../helpers/nuxtComponentMocks'

describe('PeriodFilterBar.vue', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-20T12:00:00Z'))
    installNuxtAutoImportMocks()
  })

  afterEach(() => {
    restoreNuxtAutoImportMocks()
    vi.useRealTimers()
  })

  it('switches between week, month, year, all, and custom period filters and renders matching sub-controls', async () => {
    const model = {
      type: 'week' as const,
      week: '2026-W47'
    }

    const wrapper = mount(PeriodFilterBar, {
      props: {
        ticketDates: ['2026-01-10'],
        modelValue: model
      },
      global: {
        stubs: nuxtUiStubs,
        mocks: defaultComponentMocks
      }
    })

    expect(wrapper.text()).toContain('Semana:')
    expect(wrapper.findAll('option').some(opt => opt.attributes('value') === '2026-W02')).toBe(true)

    const clickTab = async (label: string) => {
      const btn = wrapper.findAll('button').find(b => b.text().includes(label))!
      await btn.trigger('click')
    }

    await clickTab('Mensual')
    let updates = wrapper.emitted('update:modelValue') as Array<[PeriodFilter]>
    expect(updates.at(-1)?.[0]).toEqual({ type: 'month', year: 2026, month: 11 })
    await wrapper.setProps({ modelValue: updates.at(-1)?.[0] })
    expect(wrapper.text()).toContain('Todo el año')

    await clickTab('Anual')
    updates = wrapper.emitted('update:modelValue') as Array<[PeriodFilter]>
    expect(updates.at(-1)?.[0]).toEqual({ type: 'year', year: 2026 })
    await wrapper.setProps({ modelValue: updates.at(-1)?.[0] })
    expect(wrapper.text()).toContain('Año:')

    await clickTab('Todo el Histórico')
    updates = wrapper.emitted('update:modelValue') as Array<[PeriodFilter]>
    expect(updates.at(-1)?.[0]).toEqual({ type: 'all' })
    await wrapper.setProps({ modelValue: updates.at(-1)?.[0] })
    expect(wrapper.text()).toContain('Mostrando todas las apuestas')

    await clickTab('Rango')
    updates = wrapper.emitted('update:modelValue') as Array<[PeriodFilter]>
    expect(updates.at(-1)?.[0]).toEqual({
      type: 'custom',
      startDate: '2026-11-20',
      endDate: '2026-11-20'
    })
    await wrapper.setProps({ modelValue: updates.at(-1)?.[0] })
    const dateInputs = wrapper.findAll('input[type="date"]')
    expect(dateInputs).toHaveLength(2)
    for (const input of dateInputs) {
      expect(input.classes()).toContain('w-full')
      expect(input.classes()).toContain('min-w-0')
      expect(input.classes()).toContain('max-w-full')
    }
  })
})
