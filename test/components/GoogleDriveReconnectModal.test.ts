// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'
import GoogleDriveReconnectModal from '~/components/GoogleDriveReconnectModal.vue'
import GoogleDriveSyncCard from '~/components/GoogleDriveSyncCard.vue'
import { DRIVE_STARTUP_RECONNECT_PROMPT_PREF_KEY } from '~/composables/useSharedDriveSync'
import { useDriveSyncStore } from '~/stores/driveSync'
import { useLotteryStore } from '~/stores/lottery'
import { useSettingsStore } from '~/stores/settings'
import { getUiPreference, setUiPreference } from '~/utils/appDatabase'
import { resetTopLayerSupportCache } from '~/utils/topLayerDialog'
import {
  defaultComponentMocks,
  installNuxtAutoImportMocks,
  nuxtUiStubs,
  restoreNuxtAutoImportMocks,
  type NuxtAutoImportMocks
} from '../helpers/nuxtComponentMocks'

const TEST_CLIENT_ID = '123456789012-modaltest.apps.googleusercontent.com'
const TEST_FILE_ID = '1ModalTestSharedFileId001'

describe('GoogleDriveReconnectModal.vue & GoogleDriveSyncCard toggle', () => {
  const globalScope = globalThis as Record<string, unknown>
  let mocks: NuxtAutoImportMocks
  let routeState: { query: Record<string, unknown> }
  let savedUseRoute: { existed: boolean, value: unknown }
  let savedFetch: typeof globalThis.fetch
  let showModalSpy: ReturnType<typeof vi.fn>
  let closeSpy: ReturnType<typeof vi.fn>
  let origShowModal: PropertyDescriptor | undefined
  let origClose: PropertyDescriptor | undefined
  let origClosedBy: PropertyDescriptor | undefined
  let origCss: typeof window.CSS

  const setMockGoogleOAuth2 = (
    handler: (config: {
      callback: (res: { access_token?: string, expires_in?: number, error?: string, error_description?: string }) => void
      error_callback?: (err: { type?: string, message?: string }) => void
    }) => void
  ) => {
    ;(window as unknown as {
      google?: {
        accounts?: {
          oauth2?: {
            initTokenClient: (config: {
              callback: (res: { access_token?: string, expires_in?: number, error?: string, error_description?: string }) => void
              error_callback?: (err: { type?: string, message?: string }) => void
            }) => { requestAccessToken: () => void }
            revoke: (token: string, done?: () => void) => void
          }
        }
      }
    }).google = {
      accounts: {
        oauth2: {
          initTokenClient: config => ({
            requestAccessToken: () => handler(config)
          }),
          revoke: (_token, done) => done?.()
        }
      }
    }
  }

  let fetchDownloadStatus: number | undefined

  const createDriveFetch = (): typeof fetch => {
    return vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.hostname === 'www.googleapis.com' && url.pathname === '/oauth2/v3/userinfo') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ email: 'alice@example.com', name: 'Alice' }),
          text: async () => JSON.stringify({ email: 'alice@example.com', name: 'Alice' })
        } as Response
      }
      if (fetchDownloadStatus && fetchDownloadStatus >= 400) {
        return {
          ok: false,
          status: fetchDownloadStatus,
          json: async () => ({ error: { message: 'Access denied' } }),
          text: async () => JSON.stringify({ error: { message: 'Access denied' } })
        } as Response
      }
      if (url.searchParams.get('alt') === 'media') {
        const doc = {
          app: 'LotoControl',
          schemaVersion: 1,
          updatedAt: '2026-12-28T10:00:00.000Z',
          revision: 1,
          tickets: [],
          tombstones: []
        }
        return {
          ok: true,
          status: 200,
          json: async () => doc,
          text: async () => JSON.stringify(doc)
        } as Response
      }
      const meta = {
        id: TEST_FILE_ID,
        name: 'peña-navidad.json',
        version: '1',
        modifiedTime: '2026-12-28T10:00:00.000Z',
        capabilities: { canEdit: true },
        permissions: [{ id: 'p1', emailAddress: 'alice@example.com', role: 'owner', type: 'user' }]
      }
      return {
        ok: true,
        status: 200,
        json: async () => meta,
        text: async () => JSON.stringify(meta)
      } as Response
    }) as unknown as typeof fetch
  }

  const seedReadyState = async (overrides: {
    linked?: boolean
    enabled?: boolean
    needsReconnect?: boolean
    online?: boolean
    prefEnabled?: boolean | null
    inviteQuery?: Record<string, unknown>
    pendingInvite?: boolean
    connected?: boolean
  } = {}) => {
    const lotteryStore = useLotteryStore()
    const settingsStore = useSettingsStore()
    const driveSyncStore = useDriveSyncStore()

    lotteryStore.isLoaded = true
    await settingsStore.updateGoogleDriveSync({
      enabled: overrides.enabled ?? true,
      clientId: TEST_CLIENT_ID,
      fileId: (overrides.linked ?? true) ? TEST_FILE_ID : '',
      fileName: 'peña-navidad.json',
      userEmail: 'alice@example.com'
    })
    driveSyncStore.needsReconnect = overrides.needsReconnect ?? true
    if (overrides.connected) {
      driveSyncStore.setSession({
        accessToken: 'live-token',
        expiresAt: Date.now() + 3600_000
      })
    }
    if (overrides.pendingInvite) {
      driveSyncStore.pendingInvite = {
        fileId: '1OtherFileId0000000000',
        clientId: null,
        clientIdIgnoredBecauseBuiltIn: false,
        replacesExistingFile: true,
        replacesExistingClientId: false
      }
    }
    if (overrides.prefEnabled !== undefined && overrides.prefEnabled !== null) {
      await setUiPreference(DRIVE_STARTUP_RECONNECT_PROMPT_PREF_KEY, overrides.prefEnabled)
    }
    Object.defineProperty(navigator, 'onLine', {
      value: overrides.online ?? true,
      configurable: true
    })
    routeState.query = overrides.inviteQuery ?? {}
  }

  const flushAsync = async () => {
    await new Promise(resolve => setTimeout(resolve, 0))
    await nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
    await nextTick()
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    mocks = installNuxtAutoImportMocks({
      runtimeConfig: {
        public: {
          googleClientId: '',
          googleApiKey: ''
        }
      }
    })
    routeState = reactive({ query: {} })
    savedUseRoute = {
      existed: Object.hasOwn(globalScope, 'useRoute'),
      value: globalScope.useRoute
    }
    globalScope.useRoute = () => routeState

    savedFetch = globalThis.fetch
    fetchDownloadStatus = undefined
    globalThis.fetch = createDriveFetch()

    setMockGoogleOAuth2(config => config.callback({ access_token: 'tok-fresh', expires_in: 3600 }))

    origShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
    origClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')
    origClosedBy = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'closedBy')
    origCss = window.CSS

    showModalSpy = vi.fn(function (this: HTMLDialogElement) {
      this.open = true
    })
    closeSpy = vi.fn(function (this: HTMLDialogElement) {
      if (!this.open) return
      this.open = false
      this.dispatchEvent(new Event('close'))
    })

    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      writable: true,
      value: showModalSpy
    })
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      writable: true,
      value: closeSpy
    })
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  })

  afterEach(() => {
    resetTopLayerSupportCache()
    restoreNuxtAutoImportMocks()
    if (savedUseRoute.existed) {
      globalScope.useRoute = savedUseRoute.value
    } else {
      Reflect.deleteProperty(globalScope, 'useRoute')
    }
    globalThis.fetch = savedFetch
    delete (window as unknown as { google?: unknown }).google
    vi.restoreAllMocks()

    if (origShowModal) {
      Object.defineProperty(HTMLDialogElement.prototype, 'showModal', origShowModal)
    } else {
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
    }
    if (origClose) {
      Object.defineProperty(HTMLDialogElement.prototype, 'close', origClose)
    } else {
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
    }
    if (origClosedBy) {
      Object.defineProperty(HTMLDialogElement.prototype, 'closedBy', origClosedBy)
    } else {
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'closedBy')
    }
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: origCss
    })
  })

  it('auto-opens natively with proper accessibility attributes and displays linked file info', async () => {
    await seedReadyState()

    const wrapper = mount(GoogleDriveReconnectModal, {
      global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
    })
    await flushAsync()

    expect(showModalSpy).toHaveBeenCalledTimes(1)
    const dialog = wrapper.find('dialog').element as HTMLDialogElement
    const title = wrapper.find('h1')
    expect(dialog.getAttribute('closedby')).toBe('any')
    expect(dialog.getAttribute('aria-labelledby')).toBe(title.attributes('id'))
    expect(dialog.hasAttribute('role')).toBe(false)
    expect(dialog.hasAttribute('aria-modal')).toBe(false)
    expect(wrapper.text()).toContain('peña-navidad.json')
    expect(wrapper.text()).toContain('alice@example.com')

    const connectBtn = wrapper.findAll('button').find(btn => btn.text().includes('Conectar y sincronizar'))
    expect(connectBtn).toBeDefined()
    expect(connectBtn!.attributes('autofocus')).toBeDefined()
  })

  it('does not auto-open when disabled by preference, offline, unlinked, connected, or handling an invite', async () => {
    const scenarios: Array<Parameters<typeof seedReadyState>[0]> = [
      { prefEnabled: false },
      { online: false },
      { linked: false },
      { connected: true },
      { pendingInvite: true },
      { inviteQuery: { driveFileId: '1InviteId000000000' } }
    ]

    for (const scenario of scenarios) {
      setActivePinia(createPinia())
      showModalSpy.mockClear()
      await seedReadyState(scenario)

      const wrapper = mount(GoogleDriveReconnectModal, {
        global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
      })
      await flushAsync()
      expect(showModalSpy).not.toHaveBeenCalled()
      wrapper.unmount()
    }
  })

  it('connects and syncs synchronously on click, shows success toast, closes dialog, and persists opt-out checkbox after sync', async () => {
    await seedReadyState()

    let oauthInvokedSynchronously = false
    setMockGoogleOAuth2((config) => {
      oauthInvokedSynchronously = true
      config.callback({ access_token: 'tok-fresh', expires_in: 3600 })
    })

    const wrapper = mount(GoogleDriveReconnectModal, {
      global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
    })
    await flushAsync()

    const checkbox = wrapper.find('input[type="checkbox"]')
    await checkbox.setValue(true)

    const connectBtn = wrapper.findAll('button').find(btn => btn.text().includes('Conectar y sincronizar'))!
    await connectBtn.trigger('click')
    expect(oauthInvokedSynchronously).toBe(true)

    await vi.waitFor(() => {
      expect(closeSpy).toHaveBeenCalledTimes(1)
    })

    expect(mocks.toastAdd).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Todo al día',
      color: 'success'
    }))
    expect(await getUiPreference<boolean>(DRIVE_STARTUP_RECONNECT_PROMPT_PREF_KEY)).toBe(false)
  })

  it('keeps dialog open on auth error and shows Picker notice with Settings navigation on 404 drive.file error', async () => {
    await seedReadyState()
    setMockGoogleOAuth2(config => config.error_callback?.({ type: 'popup_closed' }))

    const wrapper = mount(GoogleDriveReconnectModal, {
      global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
    })
    await flushAsync()

    const connectBtn = wrapper.findAll('button').find(btn => btn.text().includes('Conectar y sincronizar'))!
    await connectBtn.trigger('click')
    await flushAsync()

    expect(closeSpy).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Se cerró la ventana')

    // Now return valid token but HTTP 404 from Drive -> needsPickerAuthorization callout
    setMockGoogleOAuth2(config => config.callback({ access_token: 'tok-picker', expires_in: 3600 }))
    fetchDownloadStatus = 404
    await connectBtn.trigger('click')
    await flushAsync()

    expect(wrapper.text()).toContain('Google Picker en Ajustes')
    const settingsBtn = wrapper.findAll('button').find(btn => btn.text().includes('Ir a Ajustes'))!
    await settingsBtn.trigger('click')
    await flushAsync()

    expect(mocks.navigateTo).toHaveBeenCalledWith('/settings')
    expect(closeSpy).toHaveBeenCalledTimes(1)
  })

  it('dismisses for session only when clicking "Ahora no", and persists opt-out when checked', async () => {
    await seedReadyState()

    const wrapper = mount(GoogleDriveReconnectModal, {
      global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
    })
    await flushAsync()

    const laterBtn = wrapper.findAll('button').find(btn => btn.text() === 'Ahora no')!
    await laterBtn.trigger('click')
    await vi.waitFor(() => {
      expect(closeSpy).toHaveBeenCalledTimes(1)
    })

    const driveStore = useDriveSyncStore()
    expect(driveStore.startupReconnectPromptDismissed).toBe(true)
    expect(await getUiPreference<boolean>(DRIVE_STARTUP_RECONNECT_PROMPT_PREF_KEY)).toBeNull()
  })

  it('handles cancel fallback and closedBy outside pointerdown+pointerup fallback', async () => {
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: { supports: vi.fn(() => false) }
    })
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'closedBy')
    await seedReadyState()

    const wrapper = mount(GoogleDriveReconnectModal, {
      global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
    })
    await flushAsync()

    const dialogWrapper = wrapper.find('dialog')
    const dialog = dialogWrapper.element as HTMLDialogElement
    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      right: 500,
      top: 100,
      bottom: 400,
      width: 400,
      height: 300,
      x: 100,
      y: 100,
      toJSON: () => ({})
    })

    // Drag from inside to outside must NOT close
    await dialogWrapper.trigger('pointerdown', { clientX: 200, clientY: 200 })
    await dialogWrapper.trigger('pointerup', { clientX: 20, clientY: 20 })
    expect(closeSpy).not.toHaveBeenCalled()

    // Cancel event prevented for animated close fallback
    const cancelEvent = new Event('cancel', { cancelable: true })
    dialog.dispatchEvent(cancelEvent)
    expect(cancelEvent.defaultPrevented).toBe(true)
    await vi.waitFor(() => {
      expect(closeSpy).toHaveBeenCalledTimes(1)
    })

    // Reopen and press+release outside => MUST close
    showModalSpy.call(dialog)
    closeSpy.mockClear()
    await dialogWrapper.trigger('pointerdown', { clientX: 20, clientY: 20 })
    await dialogWrapper.trigger('pointerup', { clientX: 20, clientY: 20 })
    await vi.waitFor(() => {
      expect(closeSpy).toHaveBeenCalledTimes(1)
    })
  })

  it('toggles and persists the startup reconnect prompt switch inside GoogleDriveSyncCard.vue', async () => {
    await seedReadyState()

    const wrapper = mount(GoogleDriveSyncCard, {
      global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
    })
    await flushAsync()

    const switchBtn = wrapper.find('button[aria-label="Aviso de reconexión al iniciar la app"]')
    expect(switchBtn.exists()).toBe(true)
    expect(switchBtn.attributes('aria-checked')).toBe('true')

    await switchBtn.trigger('click')
    await flushAsync()

    expect(switchBtn.attributes('aria-checked')).toBe('false')
    expect(await getUiPreference<boolean>(DRIVE_STARTUP_RECONNECT_PROMPT_PREF_KEY)).toBe(false)

    await switchBtn.trigger('click')
    await flushAsync()

    expect(switchBtn.attributes('aria-checked')).toBe('true')
    expect(await getUiPreference<boolean>(DRIVE_STARTUP_RECONNECT_PROMPT_PREF_KEY)).toBe(true)
  })
})
