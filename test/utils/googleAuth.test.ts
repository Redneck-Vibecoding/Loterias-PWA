// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  GOOGLE_DRIVE_OAUTH_SCOPES,
  GOOGLE_SESSION_STORAGE_KEY,
  clearLegacyGoogleSessionStorage,
  fetchGoogleUserProfile,
  isGoogleSessionValid,
  requestGoogleAccessToken,
  revokeGoogleAccessToken
} from '~/utils/googleAuth'

interface MockTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string, hint?: string }) => void
}

interface MockOAuth2 {
  initTokenClient: (config: {
    client_id: string
    scope: string
    prompt?: string
    hint?: string
    callback: (response: {
      access_token?: string
      expires_in?: number | string
      error?: string
      error_description?: string
    }) => void
    error_callback?: (error: { type?: string, message?: string }) => void
  }) => MockTokenClient
  revoke: (accessToken: string, done?: () => void) => void
}

const setWindowGoogleOAuth2 = (oauth2: MockOAuth2 | undefined) => {
  const win = window as unknown as {
    google?: { accounts?: { oauth2?: MockOAuth2 } }
  }
  if (!oauth2) {
    delete win.google
    return
  }
  win.google = { accounts: { oauth2 } }
}

describe('googleAuth utilities', () => {
  beforeEach(() => {
    sessionStorage.clear()
    document.head.innerHTML = ''
    setWindowGoogleOAuth2(undefined)
    Object.defineProperty(navigator, 'onLine', {
      value: true,
      configurable: true
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    setWindowGoogleOAuth2(undefined)
    sessionStorage.clear()
    document.head.innerHTML = ''
  })

  describe('GOOGLE_DRIVE_OAUTH_SCOPES', () => {
    it('requests least-privilege drive.file scope and avoids full drive access', () => {
      const scopes = GOOGLE_DRIVE_OAUTH_SCOPES.split(/\s+/).filter(Boolean)
      expect(scopes).toContain('https://www.googleapis.com/auth/drive.file')
      expect(scopes).not.toContain('https://www.googleapis.com/auth/drive')
      expect(scopes).not.toContain('https://www.googleapis.com/auth/drive.readonly')
    })
  })

  describe('isGoogleSessionValid', () => {
    it('validates token presence, finite expiry, and the 60-second safety buffer', () => {
      const now = 1_700_000_000_000
      expect(isGoogleSessionValid(null, now)).toBe(false)
      expect(isGoogleSessionValid({ accessToken: '   ', expiresAt: now + 120_000 }, now)).toBe(false)
      expect(isGoogleSessionValid({ accessToken: 'tok', expiresAt: Number.NaN }, now)).toBe(false)
      expect(isGoogleSessionValid({ accessToken: 'tok', expiresAt: now + 60_000 }, now)).toBe(false)
      expect(isGoogleSessionValid({ accessToken: 'tok', expiresAt: now + 60_001 }, now)).toBe(true)
    })
  })

  describe('clearLegacyGoogleSessionStorage', () => {
    it('removes any legacy OAuth session from sessionStorage and ignores storage errors', () => {
      sessionStorage.setItem(GOOGLE_SESSION_STORAGE_KEY, JSON.stringify({ accessToken: 'legacy', expiresAt: 999 }))
      clearLegacyGoogleSessionStorage()
      expect(sessionStorage.getItem(GOOGLE_SESSION_STORAGE_KEY)).toBeNull()

      const removeSpy = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
        throw new Error('SecurityError')
      })
      expect(() => clearLegacyGoogleSessionStorage()).not.toThrow()
      removeSpy.mockRestore()
    })
  })

  describe('loadGoogleIdentityScript', () => {
    it('rejects when offline and resolves immediately when oauth2 is already loaded', async () => {
      vi.resetModules()
      const mod = await import('~/utils/googleAuth')

      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
      await expect(mod.loadGoogleIdentityScript()).rejects.toThrow('Sin conexión')

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
      setWindowGoogleOAuth2({
        initTokenClient: vi.fn(),
        revoke: vi.fn()
      })
      await expect(mod.loadGoogleIdentityScript()).resolves.toBeUndefined()
    })

    it('injects the GSI script, deduplicates concurrent calls, and handles incomplete loads or errors', async () => {
      let appendedScript: HTMLScriptElement | null = null
      const appendSpy = vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
        appendedScript = node as HTMLScriptElement
        return node
      })
      const querySpy = vi.spyOn(document, 'querySelector').mockImplementation(() => appendedScript)

      vi.resetModules()
      const mod1 = await import('~/utils/googleAuth')

      const p1 = mod1.loadGoogleIdentityScript()
      const p2 = mod1.loadGoogleIdentityScript()
      expect(p1).toBe(p2)
      expect(appendSpy).toHaveBeenCalledTimes(1)
      expect(appendedScript).not.toBeNull()
      expect(appendedScript!.src).toBe('https://accounts.google.com/gsi/client')

      setWindowGoogleOAuth2({ initTokenClient: vi.fn(), revoke: vi.fn() })
      appendedScript!.dispatchEvent(new Event('load'))
      await expect(p1).resolves.toBeUndefined()

      // Incomplete load (load fires without window.google.accounts.oauth2)
      appendedScript = null
      vi.resetModules()
      setWindowGoogleOAuth2(undefined)
      const mod2 = await import('~/utils/googleAuth')
      const incompletePromise = mod2.loadGoogleIdentityScript()
      appendedScript!.dispatchEvent(new Event('load'))
      await expect(incompletePromise).rejects.toThrow('forma incompleta')

      // Existing script tag reuse & error rejection
      const existingTag = document.createElement('script')
      existingTag.src = 'https://accounts.google.com/gsi/client'
      appendedScript = existingTag
      querySpy.mockReturnValue(existingTag)

      vi.resetModules()
      const mod3 = await import('~/utils/googleAuth')
      const errorPromise = mod3.loadGoogleIdentityScript()
      existingTag.dispatchEvent(new Event('error'))
      await expect(errorPromise).rejects.toThrow('No se pudo cargar')
    })
  })

  describe('requestGoogleAccessToken', () => {
    it('rejects when clientId is blank', async () => {
      await expect(requestGoogleAccessToken({ clientId: '   ' })).rejects.toThrow('Client ID')
    })

    it('returns access token and expiresAt with explicit TTL and 3600s fallback', async () => {
      const oauth2: MockOAuth2 = {
        initTokenClient: config => ({
          requestAccessToken: () => {
            config.callback({ access_token: 'tok-abc', expires_in: 1800 })
          }
        }),
        revoke: vi.fn()
      }
      setWindowGoogleOAuth2(oauth2)

      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
      const token = await requestGoogleAccessToken({
        clientId: 'client-1.apps.googleusercontent.com',
        prompt: 'select_account',
        loginHint: 'user@example.com'
      })
      expect(token).toEqual({
        accessToken: 'tok-abc',
        expiresAt: 1_000_000 + 1800 * 1000
      })

      setWindowGoogleOAuth2({
        initTokenClient: config => ({
          requestAccessToken: () => {
            config.callback({ access_token: 'tok-default', expires_in: 'invalid' })
          }
        }),
        revoke: vi.fn()
      })
      const fallbackToken = await requestGoogleAccessToken({ clientId: 'client-1' })
      expect(fallbackToken.expiresAt).toBe(1_000_000 + 3600 * 1000)

      // Synchronous fast-path: invokes initTokenClient/requestAccessToken before any await/microtask yield
      let calledSync = false
      setWindowGoogleOAuth2({
        initTokenClient: config => ({
          requestAccessToken: () => {
            calledSync = true
            config.callback({ access_token: 'tok-sync', expires_in: 600 })
          }
        }),
        revoke: vi.fn()
      })
      const syncPromise = requestGoogleAccessToken({ clientId: 'client-1' })
      expect(calledSync).toBe(true)
      await expect(syncPromise).resolves.toEqual({
        accessToken: 'tok-sync',
        expiresAt: 1_000_000 + 600 * 1000
      })

      nowSpy.mockRestore()
    })

    it('maps OAuth response errors, missing token, error_callback, and synchronous throws', async () => {
      const errorCases: Array<[string, string | undefined, string]> = [
        ['access_denied', undefined, 'Acceso denegado'],
        ['interaction_required', undefined, 'volver a iniciar sesión'],
        ['login_required', undefined, 'volver a iniciar sesión'],
        ['consent_required', undefined, 'volver a iniciar sesión'],
        ['popup_closed', undefined, 'Se cerró la ventana'],
        ['popup_failed_to_open', undefined, 'bloqueó la ventana emergente'],
        ['server_error', 'Custom failure', 'Custom failure']
      ]

      for (const [code, description, expectedFragment] of errorCases) {
        setWindowGoogleOAuth2({
          initTokenClient: config => ({
            requestAccessToken: () => {
              config.callback({ error: code, error_description: description })
            }
          }),
          revoke: vi.fn()
        })
        await expect(requestGoogleAccessToken({ clientId: 'client-1' })).rejects.toThrow(expectedFragment)
      }

      setWindowGoogleOAuth2({
        initTokenClient: config => ({
          requestAccessToken: () => {
            config.callback({})
          }
        }),
        revoke: vi.fn()
      })
      await expect(requestGoogleAccessToken({ clientId: 'client-1' })).rejects.toThrow('token de acceso válido')

      setWindowGoogleOAuth2({
        initTokenClient: config => ({
          requestAccessToken: () => {
            config.error_callback?.({ type: 'popup_closed' })
          }
        }),
        revoke: vi.fn()
      })
      await expect(requestGoogleAccessToken({ clientId: 'client-1' })).rejects.toThrow('Se cerró la ventana')

      setWindowGoogleOAuth2({
        initTokenClient: () => {
          throw new Error('GSI init failure')
        },
        revoke: vi.fn()
      })
      await expect(requestGoogleAccessToken({ clientId: 'client-1' })).rejects.toThrow('GSI init failure')
    })
  })

  describe('fetchGoogleUserProfile', () => {
    it('fetches profile details or returns an empty object on invalid/error responses', async () => {
      const fetchMock = vi.fn<typeof fetch>()
      expect(await fetchGoogleUserProfile('   ', fetchMock)).toEqual({})
      expect(fetchMock).not.toHaveBeenCalled()

      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ email: 'player@example.com', name: 'Player' })
      } as Response)
      expect(await fetchGoogleUserProfile('valid-token', fetchMock)).toEqual({
        email: 'player@example.com',
        name: 'Player'
      })

      fetchMock.mockResolvedValueOnce({ ok: false, status: 401 } as Response)
      expect(await fetchGoogleUserProfile('expired', fetchMock)).toEqual({})

      fetchMock.mockRejectedValueOnce(new Error('Network down'))
      expect(await fetchGoogleUserProfile('valid-token', fetchMock)).toEqual({})
    })
  })

  describe('revokeGoogleAccessToken', () => {
    it('clears legacy stored session and calls revoke or resolves cleanly on timeout/errors', async () => {
      sessionStorage.setItem(GOOGLE_SESSION_STORAGE_KEY, JSON.stringify({ accessToken: 'tok-1', expiresAt: Date.now() + 300_000 }))
      const revokeMock = vi.fn((_token: string, done?: () => void) => done?.())
      setWindowGoogleOAuth2({ initTokenClient: vi.fn(), revoke: revokeMock })

      await revokeGoogleAccessToken('tok-1')
      expect(sessionStorage.getItem(GOOGLE_SESSION_STORAGE_KEY)).toBeNull()
      expect(revokeMock).toHaveBeenCalledWith('tok-1', expect.any(Function))

      // Timeout path when revoke never invokes callback
      vi.useFakeTimers()
      setWindowGoogleOAuth2({
        initTokenClient: vi.fn(),
        revoke: () => {}
      })
      const pending = revokeGoogleAccessToken('tok-hang')
      await vi.advanceTimersByTimeAsync(2_100)
      await expect(pending).resolves.toBeUndefined()

      // Synchronous throw inside revoke
      setWindowGoogleOAuth2({
        initTokenClient: vi.fn(),
        revoke: () => {
          throw new Error('revoke error')
        }
      })
      await expect(revokeGoogleAccessToken('tok-throw')).resolves.toBeUndefined()
    })
  })
})
