import { describe, expect, it } from 'vitest'
import {
  ensureUtc,
  isNaiveLocalDateTime,
  localDateKey,
  localInputToUtc,
  utcToLocalInput
} from '~/utils/datetime'

describe('datetime helpers', () => {
  describe('utcToLocalInput', () => {
    it('returns an empty string for nullish, empty, or invalid inputs', () => {
      expect(utcToLocalInput(null)).toBe('')
      expect(utcToLocalInput(undefined)).toBe('')
      expect(utcToLocalInput('')).toBe('')
      expect(utcToLocalInput('not-a-date')).toBe('')
    })

    it('converts UTC ISO strings to Europe/Madrid local datetime-local values across DST', () => {
      // Winter time in Spain (CET, UTC+1)
      expect(utcToLocalInput('2026-01-15T10:30:00.000Z')).toBe('2026-01-15T11:30')
      // Summer time in Spain (CEST, UTC+2)
      expect(utcToLocalInput('2026-06-15T10:30:00.000Z')).toBe('2026-06-15T12:30')
    })
  })

  describe('localInputToUtc', () => {
    it('returns an empty string for nullish, empty, or invalid inputs', () => {
      expect(localInputToUtc(null)).toBe('')
      expect(localInputToUtc(undefined)).toBe('')
      expect(localInputToUtc('')).toBe('')
      expect(localInputToUtc('invalid-local')).toBe('')
    })

    it('interprets naive local datetime strings in Europe/Madrid and outputs UTC ISO', () => {
      expect(localInputToUtc('2026-01-15T11:30')).toBe('2026-01-15T10:30:00.000Z')
      expect(localInputToUtc('2026-06-15T12:30')).toBe('2026-06-15T10:30:00.000Z')
    })
  })

  describe('localDateKey', () => {
    it('extracts the local calendar day even when UTC crosses midnight', () => {
      // 22:30 UTC in June is 00:30 the next day in CEST (UTC+2)
      expect(localDateKey('2026-06-13T22:30:00.000Z')).toBe('2026-06-14')
      expect(localDateKey('2026-06-13T09:00')).toBe('2026-06-13')
      expect(localDateKey('invalid')).toBe('')
      expect(localDateKey(null)).toBe('')
    })
  })

  describe('isNaiveLocalDateTime', () => {
    it('identifies naive local datetime formats without timezone offsets', () => {
      expect(isNaiveLocalDateTime('2026-06-13T09:00')).toBe(true)
      expect(isNaiveLocalDateTime('2026-06-13T09:00:15')).toBe(true)
      expect(isNaiveLocalDateTime('2026-06-13T09:00:15.123')).toBe(true)
    })

    it('rejects UTC, offset, date-only, empty, and nullish strings', () => {
      expect(isNaiveLocalDateTime('2026-06-13T09:00:00Z')).toBe(false)
      expect(isNaiveLocalDateTime('2026-06-13T09:00:00+02:00')).toBe(false)
      expect(isNaiveLocalDateTime('2026-06-13')).toBe(false)
      expect(isNaiveLocalDateTime('')).toBe(false)
      expect(isNaiveLocalDateTime(null)).toBe(false)
      expect(isNaiveLocalDateTime(undefined)).toBe(false)
    })
  })

  describe('ensureUtc', () => {
    it('normalizes naive local datetimes to UTC and stays idempotent on UTC strings', () => {
      const first = ensureUtc('2026-06-13T09:00')
      expect(first).toBe('2026-06-13T07:00:00.000Z')
      expect(ensureUtc(first)).toBe(first)

      const offsetIso = '2026-06-13T09:00:00+02:00'
      expect(ensureUtc(offsetIso)).toBe(offsetIso)

      expect(ensureUtc('')).toBe('')
      expect(ensureUtc(null)).toBe('')
      expect(ensureUtc(undefined)).toBe('')
    })
  })
})
