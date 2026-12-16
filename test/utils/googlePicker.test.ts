// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  GOOGLE_API_KEY_RE,
  extractGoogleAppIdFromClientId,
  isValidGoogleApiKey,
  loadGooglePickerApi,
  openGoogleDriveFilePicker
} from '~/utils/googlePicker'

const VALID_API_KEY = 'AIzaSyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5_6-'
const VALID_CLIENT_ID = '123456789012-abc123def456.apps.googleusercontent.com'
const GOOGLE_API_SCRIPT_SRC = 'https://apis.google.com/js/api.js'

interface MockDocsViewRecord {
  viewId?: string
  includeFolders?: boolean
  mimeTypes?: string
  ownedByMe?: boolean
  mode?: string
}

interface MockPickerHarness {
  docsViews: MockDocsViewRecord[]
  builderCalls: {
    setOAuthToken: ReturnType<typeof vi.fn>
    setDeveloperKey: ReturnType<typeof vi.fn>
    setAppId: ReturnType<typeof vi.fn>
    setOrigin: ReturnType<typeof vi.fn>
    setLocale: ReturnType<typeof vi.fn>
    setTitle: ReturnType<typeof vi.fn>
    addView: ReturnType<typeof vi.fn>
    setCallback: ReturnType<typeof vi.fn>
    build: ReturnType<typeof vi.fn>
    setVisible: ReturnType<typeof vi.fn>
  }
  triggerCallback: (data: Record<string, unknown>) => void
  pickerNamespace: Record<string, unknown>
}

const createMockPickerHarness = (): MockPickerHarness => {
  const docsViews: MockDocsViewRecord[] = []
  let registeredCallback: ((data: Record<string, unknown>) => void) | null = null

  const setVisible = vi.fn()
  const setOAuthToken = vi.fn()
  const setDeveloperKey = vi.fn()
  const setAppId = vi.fn()
  const setOrigin = vi.fn()
  const setLocale = vi.fn()
  const setTitle = vi.fn()
  const addView = vi.fn()
  const setCallback = vi.fn()
  const build = vi.fn()

  class MockDocsView {
    record: MockDocsViewRecord

    constructor(viewId?: string) {
      this.record = { viewId }
      docsViews.push(this.record)
    }

    setIncludeFolders(included: boolean) {
      this.record.includeFolders = included
      return this
    }

    setMimeTypes(mimeTypes: string) {
      this.record.mimeTypes = mimeTypes
      return this
    }

    setOwnedByMe(ownedByMe: boolean) {
      this.record.ownedByMe = ownedByMe
      return this
    }

    setMode(mode: string) {
      this.record.mode = mode
      return this
    }
  }

  class MockPickerBuilder {
    setOAuthToken(token: string) {
      setOAuthToken(token)
      return this
    }

    setDeveloperKey(key: string) {
      setDeveloperKey(key)
      return this
    }

    setAppId(appId: string) {
      setAppId(appId)
      return this
    }

    setOrigin(origin: string) {
      setOrigin(origin)
      return this
    }

    setLocale(locale: string) {
      setLocale(locale)
      return this
    }

    setTitle(title: string) {
      setTitle(title)
      return this
    }

    addView(view: MockDocsView) {
      addView(view)
      return this
    }

    setCallback(cb: (data: Record<string, unknown>) => void) {
      registeredCallback = cb
      setCallback(cb)
      return this
    }

    build() {
      build()
      return { setVisible }
    }
  }

  const pickerNamespace = {
    PickerBuilder: MockPickerBuilder,
    DocsView: MockDocsView,
    ViewId: {
      DOCS: 'docs'
    },
    DocsViewMode: {
      LIST: 'list'
    },
    Action: {
      LOADED: 'loaded',
      PICKED: 'picked',
      CANCEL: 'cancel'
    },
    Response: {
      ACTION: 'action',
      DOCUMENTS: 'docs'
    },
    Document: {
      ID: 'id',
      NAME: 'name',
      MIME_TYPE: 'mimeType'
    }
  }

  return {
    docsViews,
    builderCalls: {
      setOAuthToken,
      setDeveloperKey,
      setAppId,
      setOrigin,
      setLocale,
      setTitle,
      addView,
      setCallback,
      build,
      setVisible
    },
    triggerCallback: (data: Record<string, unknown>) => {
      if (!registeredCallback) {
        throw new Error('Picker callback was not registered')
      }
      registeredCallback(data)
    },
    pickerNamespace
  }
}

const resetPickerGlobals = () => {
  const win = window as unknown as Record<string, unknown>
  delete win.gapi
  delete win.google
  document.querySelectorAll(`script[src="${GOOGLE_API_SCRIPT_SRC}"]`).forEach(el => el.remove())
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: true
  })
}

describe('googlePicker utilities', () => {
  beforeEach(() => {
    resetPickerGlobals()
  })

  afterEach(() => {
    resetPickerGlobals()
    vi.restoreAllMocks()
  })

  describe('isValidGoogleApiKey', () => {
    it('accepts valid 39-character AIza Google API keys (including trimmed whitespace)', () => {
      const validKeys = [
        VALID_API_KEY,
        `  ${VALID_API_KEY}  `,
        `AIza${'0'.repeat(35)}`,
        `AIza${'aZ09_-'.repeat(5)}ABCDE`
      ]

      for (const key of validKeys) {
        expect(isValidGoogleApiKey(key)).toBe(true)
        expect(GOOGLE_API_KEY_RE.test(key.trim())).toBe(true)
      }
    })

    it('rejects null, undefined, wrong prefix, wrong length, or illegal characters', () => {
      const invalidKeys: Array<string | null | undefined> = [
        null,
        undefined,
        '',
        '   ',
        `BIza${'a'.repeat(35)}`,
        `AIza${'a'.repeat(34)}`,
        `AIza${'a'.repeat(36)}`,
        `AIza${'a'.repeat(34)}$`,
        `AIza${'a'.repeat(34)} `,
        `AIza${'a'.repeat(17)} ${'a'.repeat(17)}`,
        'https://apis.google.com/js/api.js'
      ]

      for (const key of invalidKeys) {
        expect(isValidGoogleApiKey(key)).toBe(false)
      }
    })
  })

  describe('extractGoogleAppIdFromClientId', () => {
    it('extracts the numeric project number from valid Google OAuth Client IDs', () => {
      expect(extractGoogleAppIdFromClientId(VALID_CLIENT_ID)).toBe('123456789012')
      expect(extractGoogleAppIdFromClientId('  42-demo-app.apps.googleusercontent.com  ')).toBe('42')
      expect(extractGoogleAppIdFromClientId('9876543210-UPPER.APPS.GOOGLEUSERCONTENT.COM')).toBe('9876543210')
    })

    it('returns null for invalid or malformed Client IDs', () => {
      const invalidClientIds: Array<string | null | undefined> = [
        null,
        undefined,
        '',
        '   ',
        'abc-123.apps.googleusercontent.com',
        '1234567890.apps.googleusercontent.com',
        '1234567890-evil.apps.googleusercontent.com.attacker.test',
        'https://1234567890-alice.apps.googleusercontent.com'
      ]

      for (const clientId of invalidClientIds) {
        expect(extractGoogleAppIdFromClientId(clientId)).toBeNull()
      }
    })
  })

  describe('loadGooglePickerApi', () => {
    it('resolves immediately when google.picker.PickerBuilder is already loaded', async () => {
      const harness = createMockPickerHarness()
      ;(window as unknown as Record<string, unknown>).google = { picker: harness.pickerNamespace }

      await expect(loadGooglePickerApi()).resolves.toBeUndefined()
      expect(document.querySelector(`script[src="${GOOGLE_API_SCRIPT_SRC}"]`)).toBeNull()
    })

    it('rejects when browser is offline and Picker is not yet loaded', async () => {
      Object.defineProperty(navigator, 'onLine', {
        configurable: true,
        value: false
      })

      await expect(loadGooglePickerApi()).rejects.toThrow(/conexión/i)
    })

    it('injects api.js once for concurrent calls, loads picker via gapi.load, and retries after failures', async () => {
      const appendedScripts: HTMLScriptElement[] = []
      vi.spyOn(document.head, 'appendChild').mockImplementation((node: Node) => {
        appendedScripts.push(node as HTMLScriptElement)
        return node
      })

      // First attempt: script fails to load -> singleton promise resets so retry works
      const firstAttempt = loadGooglePickerApi()
      const secondConcurrent = loadGooglePickerApi()
      expect(secondConcurrent).toBe(firstAttempt)
      expect(appendedScripts).toHaveLength(1)
      expect(appendedScripts[0]?.src).toBe(GOOGLE_API_SCRIPT_SRC)
      expect(appendedScripts[0]?.async).toBe(true)
      expect(appendedScripts[0]?.defer).toBe(true)

      appendedScripts[0]!.dispatchEvent(new Event('error'))
      await expect(firstAttempt).rejects.toThrow(/Google Picker/i)

      // Second attempt: script loads, gapi.load calls ontimeout -> singleton resets
      const gapiLoad = vi.fn()
      const retryAttempt = loadGooglePickerApi()
      expect(appendedScripts).toHaveLength(2)

      ;(window as unknown as Record<string, unknown>).gapi = { load: gapiLoad }
      gapiLoad.mockImplementationOnce((_name: string, opts: { timeout?: number, ontimeout?: () => void }) => {
        expect(opts.timeout).toBe(10_000)
        opts.ontimeout?.()
      })
      appendedScripts[1]!.dispatchEvent(new Event('load'))

      await expect(retryAttempt).rejects.toThrow(/tiempo de espera/i)

      // Third attempt: gapi is now present, gapi.load calls onerror -> singleton resets
      gapiLoad.mockImplementationOnce((_name: string, opts: { onerror?: () => void }) => {
        opts.onerror?.()
      })
      await expect(loadGooglePickerApi()).rejects.toThrow(/Google Picker/i)

      // Fourth attempt: gapi.load succeeds and attaches google.picker
      const harness = createMockPickerHarness()
      gapiLoad.mockImplementationOnce((name: string, opts: { callback: () => void, timeout?: number }) => {
        expect(name).toBe('picker')
        expect(opts.timeout).toBe(10_000)
        ;(window as unknown as Record<string, unknown>).google = { picker: harness.pickerNamespace }
        opts.callback()
      })

      await expect(loadGooglePickerApi()).resolves.toBeUndefined()
      expect(gapiLoad).toHaveBeenCalledTimes(3)
    })
  })

  describe('openGoogleDriveFilePicker', () => {
    it('throws clear Spanish validation errors for invalid accessToken, apiKey, or appId', async () => {
      await expect(
        openGoogleDriveFilePicker({
          accessToken: '   ',
          apiKey: VALID_API_KEY,
          appId: '1234567890'
        })
      ).rejects.toThrow(/iniciar sesión/i)

      await expect(
        openGoogleDriveFilePicker({
          accessToken: 'token-123',
          apiKey: 'bad-key',
          appId: '1234567890'
        })
      ).rejects.toThrow(/API Key.*AIza/i)

      await expect(
        openGoogleDriveFilePicker({
          accessToken: 'token-123',
          apiKey: VALID_API_KEY,
          appId: 'not-numeric'
        })
      ).rejects.toThrow(/App ID/i)
    })

    it('configures PickerBuilder with OAuth token, API key, App ID, origin, views, and resolves picked file', async () => {
      const harness = createMockPickerHarness()
      const gapiLoad = vi.fn((_apiName: string, opts: { callback: () => void }) => {
        ;(window as unknown as Record<string, unknown>).google = { picker: harness.pickerNamespace }
        opts.callback()
      })
      ;(window as unknown as Record<string, unknown>).gapi = { load: gapiLoad }

      const pickerPromise = openGoogleDriveFilePicker({
        accessToken: '  oauth-token-xyz  ',
        apiKey: `  ${VALID_API_KEY}  `,
        appId: '  123456789012  '
      })

      // Flush microtasks for loadGooglePickerApi
      await Promise.resolve()
      await Promise.resolve()

      expect(gapiLoad).toHaveBeenCalledWith('picker', expect.objectContaining({ timeout: 10_000 }))
      expect(harness.builderCalls.setOAuthToken).toHaveBeenCalledWith('oauth-token-xyz')
      expect(harness.builderCalls.setDeveloperKey).toHaveBeenCalledWith(VALID_API_KEY)
      expect(harness.builderCalls.setAppId).toHaveBeenCalledWith('123456789012')
      expect(harness.builderCalls.setOrigin).toHaveBeenCalledWith(window.location.origin)
      expect(harness.builderCalls.setLocale).toHaveBeenCalledWith('es')
      expect(harness.builderCalls.setTitle).toHaveBeenCalledWith(
        'Selecciona el archivo compartido de LotoControl'
      )
      expect(harness.builderCalls.addView).toHaveBeenCalledTimes(2)
      expect(harness.docsViews).toEqual([
        {
          viewId: 'docs',
          includeFolders: false,
          mimeTypes: 'application/json',
          ownedByMe: false,
          mode: 'list'
        },
        {
          viewId: 'docs',
          includeFolders: false,
          mimeTypes: 'application/json',
          mode: 'list'
        }
      ])
      expect(harness.builderCalls.build).toHaveBeenCalledTimes(1)
      expect(harness.builderCalls.setVisible).toHaveBeenCalledWith(true)

      // Intermediate LOADED callback must not settle the promise
      harness.triggerCallback({ action: 'loaded' })

      // PICKED callback resolves with file metadata
      harness.triggerCallback({
        action: 'picked',
        docs: [
          {
            id: '1PickedSharedFileId12345',
            name: 'lotocontrol-compartidos.json',
            mimeType: 'application/json'
          }
        ]
      })

      await expect(pickerPromise).resolves.toEqual({
        id: '1PickedSharedFileId12345',
        name: 'lotocontrol-compartidos.json',
        mimeType: 'application/json'
      })
    })

    it('resolves with null when user cancels Google Picker', async () => {
      const harness = createMockPickerHarness()
      ;(window as unknown as Record<string, unknown>).google = { picker: harness.pickerNamespace }

      const pickerPromise = openGoogleDriveFilePicker({
        accessToken: 'oauth-token-xyz',
        apiKey: VALID_API_KEY,
        appId: '123456789012'
      })

      await Promise.resolve()
      await Promise.resolve()

      harness.triggerCallback({ action: 'cancel' })

      await expect(pickerPromise).resolves.toBeNull()
    })
  })
})
