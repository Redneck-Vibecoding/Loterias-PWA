import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDriveSyncStore } from '~/stores/driveSync'

describe('useDriveSyncStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('tracks session validity, expiry buffer, needsReconnect reset, and error clearing', () => {
    const store = useDriveSyncStore()
    expect(store.isConnected).toBe(false)
    expect(store.startupReconnectPromptEnabled).toBe(true)
    expect(store.startupReconnectPromptLoaded).toBe(false)
    expect(store.startupReconnectPromptDismissed).toBe(false)

    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)

    store.needsReconnect = true
    store.setSession({
      accessToken: 'valid-token',
      expiresAt: 1_700_000_120_000
    })

    expect(store.accessToken).toBe('valid-token')
    expect(store.tokenExpiresAt).toBe(1_700_000_120_000)
    expect(store.needsReconnect).toBe(false)
    expect(store.startupReconnectPromptDismissed).toBe(true)
    expect(store.isConnected).toBe(true)

    // Within 60s expiry buffer => updating reactive tokenExpiresAt triggers recompute
    store.tokenExpiresAt = 1_700_000_060_000
    expect(store.isConnected).toBe(false)

    // Setting an expired or null session clears accessToken
    store.setSession({
      accessToken: 'expired-token',
      expiresAt: 1_700_000_050_000
    })
    expect(store.accessToken).toBeNull()
    expect(store.tokenExpiresAt).toBe(0)

    store.lastError = 'Sync error'
    store.clearError()
    expect(store.lastError).toBeNull()
  })
})
