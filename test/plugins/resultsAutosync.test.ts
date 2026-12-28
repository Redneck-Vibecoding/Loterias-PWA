// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDriveSyncStore } from '~/stores/driveSync'

describe('01.results-autosync.client plugin', () => {
  const globalScope = globalThis as Record<string, unknown>
  const registeredDocListeners: Array<{ type: string, listener: EventListenerOrEventListenerObject }> = []
  const registeredWinListeners: Array<{ type: string, listener: EventListenerOrEventListenerObject }> = []

  const isOfflineMode = ref(false)
  const syncOfficialResults = vi.fn<() => Promise<void>>()
  const syncOfficialResultsIfStale = vi.fn<() => Promise<boolean>>()
  const applyAutomaticVerification = vi.fn<() => Promise<void>>()

  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    isOfflineMode.value = false
    syncOfficialResults.mockReset().mockResolvedValue(undefined)
    syncOfficialResultsIfStale.mockReset().mockResolvedValue(true)
    applyAutomaticVerification.mockReset().mockResolvedValue(undefined)

    const origDocAdd = document.addEventListener.bind(document)
    vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
      registeredDocListeners.push({ type, listener })
      return origDocAdd(type, listener, options)
    })

    const origWinAdd = window.addEventListener.bind(window)
    vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
      registeredWinListeners.push({ type, listener })
      return origWinAdd(type, listener, options)
    })

    globalScope.defineNuxtPlugin = <T>(fn: T) => fn
    globalScope.useTicketVerification = () => ({
      isOfflineMode,
      syncOfficialResults,
      syncOfficialResultsIfStale,
      applyAutomaticVerification
    })
  })

  afterEach(() => {
    for (const entry of registeredDocListeners.splice(0)) {
      document.removeEventListener(entry.type, entry.listener)
    }
    for (const entry of registeredWinListeners.splice(0)) {
      window.removeEventListener(entry.type, entry.listener)
    }
    delete globalScope.defineNuxtPlugin
    delete globalScope.useTicketVerification
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('triggers stale sync and auto-verification on boot, visibilitychange, hourly interval, online, and Drive sync', async () => {
    const pluginModule = await import('~/plugins/01.results-autosync.client')
    const plugin = pluginModule.default as unknown as (nuxtApp: { runWithContext: <T>(fn: () => T) => T }) => void

    plugin({ runWithContext: fn => fn() })
    await Promise.resolve()
    expect(syncOfficialResultsIfStale).toHaveBeenCalledTimes(1)
    expect(applyAutomaticVerification).toHaveBeenCalledTimes(1)

    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    await Promise.resolve()
    expect(syncOfficialResultsIfStale).toHaveBeenCalledTimes(1)

    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    await Promise.resolve()
    expect(syncOfficialResultsIfStale).toHaveBeenCalledTimes(2)
    expect(applyAutomaticVerification).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
    await Promise.resolve()
    expect(syncOfficialResultsIfStale).toHaveBeenCalledTimes(3)
    expect(applyAutomaticVerification).toHaveBeenCalledTimes(3)

    window.dispatchEvent(new Event('offline'))
    expect(isOfflineMode.value).toBe(true)

    window.dispatchEvent(new Event('online'))
    await Promise.resolve()
    expect(isOfflineMode.value).toBe(false)
    expect(syncOfficialResults).toHaveBeenCalledTimes(1)
    expect(applyAutomaticVerification).toHaveBeenCalledTimes(4)

    const driveSyncStore = useDriveSyncStore()
    driveSyncStore.lastSummary = {
      syncedAt: '2026-12-28T15:00:00.000Z',
      pulledCount: 1,
      pushedCount: 0,
      deletedLocalCount: 0,
      deletedRemoteCount: 0,
      skippedLargePhotos: 0,
      remoteUpdated: false,
      revision: 2
    }
    await nextTick()
    await Promise.resolve()
    await Promise.resolve()
    expect(syncOfficialResultsIfStale).toHaveBeenCalledTimes(4)
    expect(applyAutomaticVerification).toHaveBeenCalledTimes(5)
  })
})
