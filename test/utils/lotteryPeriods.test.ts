import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  formatWeekLabel,
  generateRecentWeeks,
  getIsoWeekBounds,
  getIsoWeekString,
  getPeriodSummaryLabel,
  isDateInPeriod,
  type PeriodFilter
} from '~/utils/lotteryPeriods'

describe('lotteryPeriods', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('computes ISO week string for dates and handles invalid dates', () => {
    // 2026-11-21 is Saturday in week 47 of 2026
    expect(getIsoWeekString('2026-11-21')).toBe('2026-W47')
    expect(getIsoWeekString('not-a-date')).toBe('')
  })

  it('determines week bounds correctly (Monday to Sunday) and handles malformed weeks', () => {
    const { start, end } = getIsoWeekBounds('2026-W47')
    expect(start.getDay()).toBe(1) // Monday
    expect(end.getDay()).toBe(0) // Sunday

    const fallback = getIsoWeekBounds('invalid-week')
    expect(fallback.start).toBeInstanceOf(Date)
    expect(fallback.end).toBeInstanceOf(Date)
  })

  it('formats same-month, cross-month, and invalid week labels', () => {
    const sameMonth = formatWeekLabel('2026-W47')
    expect(sameMonth).toContain('Semana 47')
    expect(sameMonth).toContain('Nov 2026')

    // 2026-W44 spans Oct 26 - Nov 1
    const crossMonth = formatWeekLabel('2026-W44')
    expect(crossMonth).toContain('Oct')
    expect(crossMonth).toContain('Nov')

    expect(formatWeekLabel('raw-label')).toBe('raw-label')
  })

  it('generates recent weeks including ticket dates sorted newest-first', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-20T12:00:00Z'))

    const weeks = generateRecentWeeks(['2026-01-10', 'invalid-date'], 3)
    expect(weeks[0]?.value).toBe('2026-W47')
    expect(weeks[0]?.label).toContain('Esta semana')
    expect(weeks[1]?.value).toBe('2026-W46')
    expect(weeks[1]?.label).toContain('Semana pasada')
    expect(weeks.some(w => w.value === '2026-W02')).toBe(true)
  })

  it('filters dates by weekly, monthly, yearly, custom, and all periods', () => {
    expect(isDateInPeriod('invalid', { type: 'all' })).toBe(true)
    expect(isDateInPeriod('invalid', { type: 'year', year: 2026 })).toBe(false)

    const weekFilter = { type: 'week' as const, week: '2026-W47' }
    expect(isDateInPeriod('2026-11-21', weekFilter)).toBe(true)
    expect(isDateInPeriod('2026-11-10', weekFilter)).toBe(false)
    expect(isDateInPeriod('2026-11-10', { type: 'week' })).toBe(true)

    const monthFilter = { type: 'month' as const, year: 2026, month: 11 }
    expect(isDateInPeriod('2026-11-15', monthFilter)).toBe(true)
    expect(isDateInPeriod('2026-10-15', monthFilter)).toBe(false)
    expect(isDateInPeriod('2025-11-15', monthFilter)).toBe(false)
    expect(isDateInPeriod('2026-02-10', { type: 'month', year: 2026, month: 0 })).toBe(true)

    const yearFilter = { type: 'year' as const, year: 2026 }
    expect(isDateInPeriod('2026-05-10', yearFilter)).toBe(true)
    expect(isDateInPeriod('2025-12-31', yearFilter)).toBe(false)
    expect(isDateInPeriod('2025-12-31', { type: 'year' })).toBe(true)

    const customFilter = { type: 'custom' as const, startDate: '2026-11-10', endDate: '2026-11-20' }
    expect(isDateInPeriod('2026-11-15T12:00:00', customFilter)).toBe(true)
    expect(isDateInPeriod('2026-11-09T12:00:00', customFilter)).toBe(false)
    expect(isDateInPeriod('2026-11-21T12:00:00', customFilter)).toBe(false)
  })

  it('produces readable summary labels for every period filter type', () => {
    expect(getPeriodSummaryLabel({ type: 'all' })).toBe('Todo el histórico')
    expect(getPeriodSummaryLabel({ type: 'week', week: '2026-W47' })).toContain('Semana 47')
    expect(getPeriodSummaryLabel({ type: 'week' })).toBe('Semana seleccionada')
    expect(getPeriodSummaryLabel({ type: 'month', month: 11, year: 2026 })).toBe('Noviembre 2026')
    expect(getPeriodSummaryLabel({ type: 'month', month: 0, year: 2026 })).toBe('Todos los meses 2026')
    expect(getPeriodSummaryLabel({ type: 'year', year: 2026 })).toBe('Año 2026')
    expect(getPeriodSummaryLabel({ type: 'custom', startDate: '2026-01-01', endDate: '2026-01-31' })).toBe('2026-01-01 a 2026-01-31')
    expect(getPeriodSummaryLabel({ type: 'unknown' } as unknown as PeriodFilter)).toBe('Periodo')
  })
})
