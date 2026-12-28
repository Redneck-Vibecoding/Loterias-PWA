// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { effectScope, nextTick, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLotteryStore, type LotteryTicket } from '~/stores/lottery'

const buildTicket = (overrides: Partial<LotteryTicket> = {}): LotteryTicket => ({
  id: 't-shared-1',
  title: 'Shared ticket',
  organization: 'onlae',
  game: 'primitiva',
  gameName: 'La Primitiva',
  date: '2026-11-21',
  cost: 1,
  prize: 0,
  status: 'pending',
  shared: true,
  createdAt: '2026-11-21T10:00:00.000Z',
  updatedAt: '2026-11-21T10:00:00.000Z',
  ...overrides
})

describe('02.drive-autosync.client plugin', () => {
  const globalScope = globalThis as Record<string, unknown>
  const registeredDocListeners: Array<{ type: string, listener: EventListenerOrEventListenerObject }> = []
  const registeredWinListeners: Array<{ type: string, listener: EventListenerOrEventListenerObject }> = []
  let scope: ReturnType<typeof effectScope> | null = null

  const isConnected = ref(true)
  const isConfigured = ref(true)
  const isLinked = ref(true)
  const isSyncing = ref(false)
  const hasPendingLocalChanges = ref(false)
  const syncSettings = ref({ enabled: true })
  const restoreSession = vi.fn(() => true)
  const loadStartupReconnectPromptPreference = vi.fn(async () => true)
  const preloadGoogleAuth = vi.fn(async () => {})
  const syncNow = vi.fn(async () => null)
  const syncIfReady = vi.fn(async () => true)

  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    isConnected.value = true
    isConfigured.value = true
    isLinked.value = true
    isSyncing.value = false
    hasPendingLocalChanges.value = false
    syncSettings.value = { enabled: true }
    restoreSession.mockReset().mockReturnValue(true)
    loadStartupReconnectPromptPreference.mockReset().mockResolvedValue(true)
    preloadGoogleAuth.mockReset().mockResolvedValue(undefined)
    syncNow.mockReset().mockResolvedValue(null)
    syncIfReady.mockReset().mockResolvedValue(true)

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
    globalScope.watch = watch
    globalScope.useLotteryStore = useLotteryStore
    globalScope.useSharedDriveSync = () => ({
      isConnected,
      isConfigured,
      isLinked,
      isSyncing,
      hasPendingLocalChanges,
      syncSettings,
      restoreSession,
      loadStartupReconnectPromptPreference,
      preloadGoogleAuth,
      syncNow,
      syncIfReady
    })
  })

  afterEach(() => {
    scope?.stop()
    scope = null
    for (const entry of registeredDocListeners.splice(0)) {
      document.removeEventListener(entry.type, entry.listener)
    }
    for (const entry of registeredWinListeners.splice(0)) {
      window.removeEventListener(entry.type, entry.listener)
    }
    delete globalScope.defineNuxtPlugin
    delete globalScope.watch
    delete globalScope.useLotteryStore
    delete globalScope.useSharedDriveSync
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('restores session on boot, debounces sync on shared ticket/tombstone changes, and syncs on visibility/online', async () => {
    const lotteryStore = useLotteryStore()
    lotteryStore.isLoaded = true
    lotteryStore.sharedTombstones = [{ id: 'z-1', deletedAt: '2026-11-20T00:00:00.000Z' }]

    const pluginModule = await import('~/plugins/02.drive-autosync.client')
    const plugin = pluginModule.default as unknown as (nuxtApp: { runWithContext: <T>(fn: () => T) => T }) => void

    scope = effectScope()
    scope.run(() => plugin({ runWithContext: fn => fn() }))

    expect(restoreSession).toHaveBeenCalledTimes(1)
    expect(loadStartupReconnectPromptPreference).toHaveBeenCalledTimes(1)
    expect(preloadGoogleAuth).not.toHaveBeenCalled()
    expect(syncIfReady).toHaveBeenCalledWith({ minIntervalMs: 0 })

    // Private ticket changes do not alter shared fingerprint or mark pending changes
    lotteryStore.tickets.push(buildTicket({ id: 'private-1', shared: false }))
    await nextTick()
    expect(hasPendingLocalChanges.value).toBe(false)

    // Shared ticket + additional tombstone alter fingerprint (exercising .toSorted()) and trigger debounced sync
    lotteryStore.tickets.push(buildTicket({ id: 'shared-1', shared: true }))
    lotteryStore.sharedTombstones.push({ id: 'a-1', deletedAt: '2026-11-21T00:00:00.000Z' })
    await nextTick()
    expect(hasPendingLocalChanges.value).toBe(true)

    await vi.advanceTimersByTimeAsync(3_999)
    expect(syncNow).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(syncNow).toHaveBeenCalledWith({ interactiveAuth: false })

    // Visibility visible and online events trigger syncIfReady
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('online'))
    expect(syncIfReady).toHaveBeenCalledTimes(3)
  })

  it('loads startup reconnect preference and preloads Google Auth without syncing when disconnected on boot', async () => {
    isConnected.value = false
    restoreSession.mockReturnValue(false)

    const pluginModule = await import('~/plugins/02.drive-autosync.client')
    const plugin = pluginModule.default as unknown as (nuxtApp: { runWithContext: <T>(fn: () => T) => T }) => void

    scope = effectScope()
    scope.run(() => plugin({ runWithContext: fn => fn() }))

    expect(restoreSession).toHaveBeenCalledTimes(1)
    expect(loadStartupReconnectPromptPreference).toHaveBeenCalledTimes(1)
    expect(preloadGoogleAuth).toHaveBeenCalledTimes(1)
    expect(syncIfReady).not.toHaveBeenCalled()
  })
})
