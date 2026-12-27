import { describe, expect, it } from 'vitest'
import {
  addCalendarDays,
  expandDrawDateRange,
  extractIsoDate,
  formatShortDrawDate,
  getIsoWeekday,
  getTicketDrawDates,
  getTicketLastDrawDate,
  getTicketPrimaryDrawDate,
  getUpcomingDrawDates,
  getWeekDrawDatesForGame,
  isValidIsoDate,
  normalizeDrawDates
} from '~/utils/ticketDates'

describe('ticketDates', () => {
  it('validates and extracts ISO calendar dates cleanly', () => {
    expect(isValidIsoDate('2026-12-29')).toBe(true)
    expect(isValidIsoDate('2026-02-29')).toBe(false)
    expect(isValidIsoDate('29/12/2026')).toBe(false)

    expect(extractIsoDate('2026-12-29T20:15:00.000Z')).toBe('2026-12-29')
    expect(extractIsoDate('2026-12-29')).toBe('2026-12-29')
    expect(extractIsoDate('invalid')).toBe('')
  })

  it('normalizes, deduplicates, and sorts draw dates with fallbacks', () => {
    expect(normalizeDrawDates(['2027-01-01', '2026-12-29', '2026-12-29', 'bad'], '2026-12-30')).toEqual([
      '2026-12-29',
      '2026-12-30',
      '2027-01-01'
    ])
    expect(normalizeDrawDates(undefined, undefined, '2026-12-22')).toEqual(['2026-12-22'])

    const ticket = {
      drawDate: '2026-12-29',
      drawDates: ['2027-01-01', '2026-12-29'],
      date: '2026-12-27'
    }
    expect(getTicketDrawDates(ticket)).toEqual(['2026-12-29', '2027-01-01'])
    expect(getTicketPrimaryDrawDate(ticket)).toBe('2026-12-29')
    expect(getTicketLastDrawDate(ticket)).toBe('2027-01-01')
  })

  it('performs UTC calendar arithmetic and formats short Spanish labels', () => {
    expect(addCalendarDays('2026-12-29', 3)).toBe('2027-01-01')
    expect(getIsoWeekday('2026-12-29')).toBe(2) // Tuesday
    expect(formatShortDrawDate('2026-12-29')).toBe('Mar 29/12')
    expect(formatShortDrawDate('2027-01-01', true)).toBe('Vie 01/01/2027')
  })

  it('computes upcoming draw dates and weekly schedules for SELAE games', () => {
    // 2026-12-28 is Monday
    expect(getUpcomingDrawDates('euromillones', '2026-12-28', 4)).toEqual([
      '2026-12-29',
      '2027-01-01',
      '2027-01-05',
      '2027-01-08'
    ])
    expect(getUpcomingDrawDates('primitiva', '2026-12-28', 3)).toEqual([
      '2026-12-28',
      '2026-12-31',
      '2027-01-02'
    ])
    expect(getUpcomingDrawDates('bonoloto', '2026-12-28', 7)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03'
    ])

    expect(getWeekDrawDatesForGame('euromillones', '2026-12-30')).toEqual([
      '2026-12-29',
      '2027-01-01'
    ])
    expect(getWeekDrawDatesForGame('euromillones', '2026-12-30', { fromAnchorOnly: true })).toEqual([
      '2027-01-01'
    ])
    expect(getWeekDrawDatesForGame('primitiva', '2026-12-31')).toEqual([
      '2026-12-28',
      '2026-12-31',
      '2027-01-02'
    ])
  })

  it('expands date ranges filtered by game schedule and respects maxDays cap', () => {
    expect(expandDrawDateRange('2026-12-28', '2027-01-03', 'euromillones')).toEqual([
      '2026-12-29',
      '2027-01-01'
    ])
    expect(expandDrawDateRange('2026-12-28', '2027-01-03', 'primitiva')).toEqual([
      '2026-12-28',
      '2026-12-31',
      '2027-01-02'
    ])
    expect(expandDrawDateRange('2026-12-29', '2026-12-29', 'euromillones')).toEqual(['2026-12-29'])
    // Fallback to all dates when range contains no scheduled weekday
    expect(expandDrawDateRange('2026-12-30', '2026-12-30', 'euromillones')).toEqual(['2026-12-30'])
    expect(expandDrawDateRange('2026-12-01', '2027-02-01', undefined, 5)).toHaveLength(5)
  })
})
