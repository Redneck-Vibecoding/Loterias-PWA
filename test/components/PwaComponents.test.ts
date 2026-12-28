// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PwaInstallBanner from '~/components/PwaInstallBanner.vue'
import PwaUpdateManager from '~/components/PwaUpdateManager.vue'
import { getUiPreference, setUiPreference } from '~/utils/appDatabase'
import {
  defaultComponentMocks,
  installNuxtAutoImportMocks,
  nuxtUiStubs,
  restoreNuxtAutoImportMocks
} from '../helpers/nuxtComponentMocks'

describe('PWA components', () => {
  const originalMatchMedia = window.matchMedia
  const mountedWrappers: Array<ReturnType<typeof mount>> = []

  const trackMount = <T extends ReturnType<typeof mount>>(wrapper: T): T => {
    mountedWrappers.push(wrapper)
    return wrapper
  }

  beforeEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
      })),
      configurable: true
    })
  })

  afterEach(() => {
    for (const wrapper of mountedWrappers.splice(0)) {
      wrapper.unmount()
    }
    Object.defineProperty(window, 'matchMedia', {
      value: originalMatchMedia,
      configurable: true
    })
    restoreNuxtAutoImportMocks()
    vi.restoreAllMocks()
  })

  describe('PwaInstallBanner.vue', () => {
    it('stays hidden when already dismissed or running in standalone mode', async () => {
      installNuxtAutoImportMocks()
      await setUiPreference('lotocontrol-install-banner-dismissed', true)

      const dismissedWrapper = trackMount(mount(PwaInstallBanner, {
        global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
      }))
      await flushPromises()
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(dismissedWrapper.find('.u-alert').exists()).toBe(false)

      await setUiPreference('lotocontrol-install-banner-dismissed', false)
      Object.defineProperty(window, 'matchMedia', {
        value: vi.fn().mockReturnValue({ matches: true }),
        configurable: true
      })

      const standaloneWrapper = trackMount(mount(PwaInstallBanner, {
        global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
      }))
      await flushPromises()
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(standaloneWrapper.find('.u-alert').exists()).toBe(false)
    })

    it('renders in browser mode, calls $pwa.install or navigates to /help/pwa, and persists dismissal', async () => {
      const mocks = installNuxtAutoImportMocks({
        pwa: { showInstallPrompt: true }
      })

      const wrapper = trackMount(mount(PwaInstallBanner, {
        global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
      }))

      await vi.waitFor(() => {
        expect(wrapper.find('.u-alert').exists()).toBe(true)
      })

      const actionButtons = wrapper.findAll('.u-alert-action')
      await actionButtons[0]!.trigger('click')
      expect(mocks.pwa.install).toHaveBeenCalledTimes(1)
      wrapper.unmount()

      // When showInstallPrompt is false, fallback navigates to /help/pwa
      restoreNuxtAutoImportMocks()
      const fallbackMocks = installNuxtAutoImportMocks({
        pwa: { showInstallPrompt: false }
      })
      const wrapperFallback = trackMount(mount(PwaInstallBanner, {
        global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
      }))
      await vi.waitFor(() => {
        expect(wrapperFallback.find('.u-alert').exists()).toBe(true)
      })
      await wrapperFallback.findAll('.u-alert-action')[0]!.trigger('click')
      expect(fallbackMocks.navigateTo).toHaveBeenCalledWith('/help/pwa')

      // Dismiss hides banner and persists preference
      await wrapperFallback.findAll('.u-alert-action')[1]!.trigger('click')
      expect(wrapperFallback.find('.u-alert').exists()).toBe(false)
      await vi.waitFor(async () => {
        expect(await getUiPreference<boolean>('lotocontrol-install-banner-dismissed')).toBe(true)
      })
    })
  })

  describe('PwaUpdateManager.vue', () => {
    it('shows offline-ready and deduplicated update-available toasts from needRefresh and swUpdateAvailable', async () => {
      const mocks = installNuxtAutoImportMocks()
      const reactivePwa = reactive({
        showInstallPrompt: false,
        offlineReady: false,
        needRefresh: false,
        install: mocks.pwa.install,
        updateServiceWorker: mocks.pwa.updateServiceWorker
      })
      const stateMap = new Map<string, { value: unknown }>()
      const globalScope = globalThis as Record<string, unknown>
      const origUseState = globalScope.useState
      globalScope.useState = (key: string, init: () => unknown) => {
        if (!stateMap.has(key)) {
          stateMap.set(key, reactive({ value: init() }))
        }
        return stateMap.get(key)!
      }

      try {
        globalScope.useNuxtApp = () => ({ $pwa: reactivePwa })

        trackMount(mount(PwaUpdateManager, {
          global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
        }))

        reactivePwa.offlineReady = true
        await flushPromises()
        expect(mocks.toastAdd).toHaveBeenCalledWith(
          expect.objectContaining({
            title: 'App disponible sin conexión',
            color: 'success'
          })
        )

        reactivePwa.needRefresh = true
        await flushPromises()
        stateMap.get('swUpdateAvailable')!.value = true
        await flushPromises()

        const updateCalls = mocks.toastAdd.mock.calls.filter(
          ([arg]) => arg.title === 'components.pwa.update_available'
        )
        expect(updateCalls).toHaveLength(1)
        updateCalls[0]![0].actions?.[0]?.onClick?.()
        expect(mocks.pwa.updateServiceWorker).toHaveBeenCalledTimes(1)
      } finally {
        if (origUseState !== undefined) {
          globalScope.useState = origUseState
        } else {
          Reflect.deleteProperty(globalScope, 'useState')
        }
      }
    })
  })
})
