// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import {
  deleteAppStateValue,
  getAppStateValue,
  getDatabaseUsageStats,
  getSettings,
  getSharedTombstones,
  getTickets,
  getUiPreference,
  setAppStateValue,
  setSettings,
  setSharedTombstones,
  setTickets,
  setUiPreference
} from '../../app/utils/appDatabase'
import { saveLotteryAttachment } from '../../app/utils/lotteryAttachments'

describe('appDatabase storage', () => {
  it('stores and retrieves lottery tickets in IndexedDB', async () => {
    const mockTicket = {
      id: 'ticket-1',
      title: 'Bonoloto',
      organization: 'onlae' as const,
      game: 'bonoloto',
      gameName: 'Bonoloto',
      date: '2026-11-20',
      cost: 1.00,
      prize: 0,
      status: 'pending' as const,
      createdAt: '2026-11-20T10:00:00Z',
      updatedAt: '2026-11-20T10:00:00Z'
    }

    await setTickets([mockTicket])
    const loaded = await getTickets()
    expect(loaded).toEqual([mockTicket])
  })

  it('stores and retrieves settings', async () => {
    const settings = {
      monthlyBudget: 60,
      defaultOrganization: 'once' as const,
      currency: '€'
    }

    await setSettings(settings)
    const loaded = await getSettings()
    expect(loaded).toMatchObject(settings)
  })

  it('stores, reads, and deletes shared tombstones, UI preferences, and arbitrary state keys', async () => {
    expect(await getSharedTombstones()).toEqual([])

    const tombstones = [
      { id: 't-shared-1', deletedAt: '2026-11-21T10:00:00.000Z', deletedBy: 'user@example.com' }
    ]
    await setSharedTombstones(tombstones)
    expect(await getSharedTombstones()).toEqual(tombstones)

    expect(await getUiPreference('missing-pref')).toBeNull()
    await setUiPreference('install-banner-dismissed', true)
    await setUiPreference('selected-tab', 'proposals')
    expect(await getUiPreference<boolean>('install-banner-dismissed')).toBe(true)
    expect(await getUiPreference<string>('selected-tab')).toBe('proposals')

    await setAppStateValue('customKey', { hello: 'world' })
    expect(await getAppStateValue<{ hello: string }>('customKey')).toEqual({ hello: 'world' })
    await deleteAppStateValue('customKey')
    expect(await getAppStateValue('customKey')).toBeNull()
  })

  it('computes database usage statistics across appState, attachments, and navigator.storage.estimate', async () => {
    await setSettings({ monthlyBudget: 100, defaultOrganization: 'onlae', currency: '€' })
    await saveLotteryAttachment({
      id: 'ticket_photo:t-1',
      dataUrl: 'data:image/jpeg;base64,SGVsbG8h'
    })

    const originalStorage = navigator.storage
    Object.defineProperty(navigator, 'storage', {
      value: {
        estimate: vi.fn().mockResolvedValue({ usage: 2048, quota: 102400 })
      },
      configurable: true
    })

    try {
      const stats = await getDatabaseUsageStats()
      expect(stats.appStateBytes).toBeGreaterThan(0)
      expect(stats.attachmentCount).toBe(1)
      expect(stats.attachmentBytes).toBe(6)
      expect(stats.totalBytes).toBe(stats.appStateBytes + stats.attachmentBytes)
      expect(stats.browserUsageBytes).toBe(2048)
      expect(stats.browserQuotaBytes).toBe(102400)
    } finally {
      Object.defineProperty(navigator, 'storage', {
        value: originalStorage,
        configurable: true
      })
    }
  })

  it('returns safe fallbacks when IndexedDB is unavailable', async () => {
    const originalIndexedDb = globalThis.indexedDB
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true
    })

    try {
      expect(await getTickets()).toBeNull()
      expect(await getSharedTombstones()).toEqual([])
      await expect(setTickets([])).resolves.toBeUndefined()
      await expect(deleteAppStateValue('tickets')).resolves.toBeUndefined()
      const stats = await getDatabaseUsageStats()
      expect(stats.appStateBytes).toBe(0)
      expect(stats.attachmentBytes).toBe(0)
      expect(stats.attachmentCount).toBe(0)
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', {
        value: originalIndexedDb,
        configurable: true,
        writable: true
      })
    }
  })
})
