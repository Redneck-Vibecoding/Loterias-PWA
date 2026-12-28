// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ChangelogModal from '~/components/ChangelogModal.vue'
import DefaultLayout from '~/layouts/default.vue'
import AboutPage from '~/pages/help/about.vue'
import type { ChangelogRelease } from '~/utils/changelog'
import { resetTopLayerSupportCache } from '~/utils/topLayerDialog'
import {
  defaultComponentMocks,
  installNuxtAutoImportMocks,
  nuxtUiStubs,
  restoreNuxtAutoImportMocks
} from '../helpers/nuxtComponentMocks'

const TEST_CHANGELOG: ChangelogRelease[] = [
  {
    version: '1.6.2',
    date: '2026-12-17',
    commits: [
      {
        hash: '817d21b2577dc849924c8443d5083a5d5896302d',
        shortHash: '817d21b',
        date: '2026-12-17',
        type: 'fix',
        scope: 'forms',
        description: 'normalize numeric prize input parsing'
      }
    ]
  }
]

describe('Version badge changelog trigger', () => {
  let showModalSpy: ReturnType<typeof vi.fn>
  let closeSpy: ReturnType<typeof vi.fn>
  let origShowModal: PropertyDescriptor | undefined
  let origClose: PropertyDescriptor | undefined

  beforeEach(() => {
    installNuxtAutoImportMocks({
      runtimeConfig: {
        public: {
          appVersion: '1.6.2',
          appReleaseDate: '2026-12-17',
          appChangelog: TEST_CHANGELOG
        }
      }
    })

    origShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
    origClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')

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
  })

  afterEach(() => {
    resetTopLayerSupportCache()
    restoreNuxtAutoImportMocks()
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
  })

  it('opens ChangelogModal when clicking the desktop footer version badge in default layout', async () => {
    const wrapper = mount(DefaultLayout, {
      global: {
        components: { ChangelogModal },
        stubs: {
          ...nuxtUiStubs,
          AppHeader: true,
          AppBottomNav: true,
          MobileTabPager: true
        },
        mocks: defaultComponentMocks
      }
    })

    expect(showModalSpy).not.toHaveBeenCalled()

    const badgeButton = wrapper.find('footer button[type="button"]')
    expect(badgeButton.exists()).toBe(true)
    expect(badgeButton.text()).toContain('v1.6.2')
    expect(badgeButton.text()).toContain('2026-12-17')

    await badgeButton.trigger('click')

    expect(showModalSpy).toHaveBeenCalledTimes(1)
    expect(wrapper.find('dialog').text()).toContain('normalize numeric prize input parsing')
  })

  it('opens ChangelogModal when clicking the version badge in help/about page', async () => {
    const wrapper = mount(AboutPage, {
      global: {
        components: { ChangelogModal },
        stubs: {
          ...nuxtUiStubs,
          UBreadcrumb: true,
          UCard: { template: '<div><slot name="header" /><slot /></div>' }
        },
        mocks: defaultComponentMocks
      }
    })

    const versionBtn = wrapper.findAll('button').find(btn => btn.text().includes('v1.6.2'))
    expect(versionBtn).toBeDefined()

    await versionBtn!.trigger('click')

    expect(showModalSpy).toHaveBeenCalledTimes(1)
    expect(wrapper.find('dialog').text()).toContain('normalize numeric prize input parsing')
  })
})
