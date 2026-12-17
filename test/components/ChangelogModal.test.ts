// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ChangelogModal from '~/components/ChangelogModal.vue'
import type { ChangelogRelease } from '~/utils/changelog'
import { resetTopLayerSupportCache } from '~/utils/topLayerDialog'
import {
  defaultComponentMocks,
  installNuxtAutoImportMocks,
  nuxtUiStubs,
  restoreNuxtAutoImportMocks
} from '../helpers/nuxtComponentMocks'

const SAMPLE_RELEASES: ChangelogRelease[] = [
  {
    version: 'unreleased',
    date: '2026-12-17',
    isUnreleased: true,
    commits: [
      {
        hash: 'a6ae9ef5e2fe8592c764e92c7fcd75083bf9b6c0',
        shortHash: 'a6ae9ef',
        date: '2026-12-17',
        type: 'docs',
        scope: 'agents',
        description: 'add automatic commit and push rule for main'
      }
    ]
  },
  {
    version: '1.6.2',
    date: '2026-12-17',
    commits: [
      {
        hash: '817d21b2577dc849924c8443d5083a5d5896302d',
        shortHash: '817d21b',
        date: '2026-12-17',
        type: 'fix',
        description: 'install modern-web-guidance and expand test coverage'
      }
    ]
  },
  {
    version: '1.6.0',
    date: '2026-12-15',
    commits: [
      {
        hash: '6c592ecb07c64df8ed84c1d784199f006cf20cf2',
        shortHash: '6c592ec',
        date: '2026-12-15',
        type: 'feat',
        scope: 'sync',
        description: 'add shared lottery ticket synchronization via Google Drive'
      }
    ]
  }
]

describe('ChangelogModal.vue', () => {
  let showModalSpy: ReturnType<typeof vi.fn>
  let closeSpy: ReturnType<typeof vi.fn>
  let origShowModal: PropertyDescriptor | undefined
  let origClose: PropertyDescriptor | undefined
  let origClosedBy: PropertyDescriptor | undefined
  let origCss: typeof window.CSS

  beforeEach(() => {
    installNuxtAutoImportMocks({
      runtimeConfig: {
        public: {
          appVersion: '1.6.2',
          appReleaseDate: '2026-12-17',
          appChangelog: SAMPLE_RELEASES
        }
      }
    })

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

  it('opens natively via showModal(), exposes proper accessibility attributes, and renders commits', () => {
    const wrapper = mount(ChangelogModal, {
      props: { open: true },
      global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
    })

    expect(showModalSpy).toHaveBeenCalledTimes(1)

    const dialog = wrapper.find('dialog').element as HTMLDialogElement
    const title = wrapper.find('h1')
    expect(dialog.getAttribute('closedby')).toBe('any')
    expect(dialog.getAttribute('aria-labelledby')).toBe(title.attributes('id'))
    expect(dialog.hasAttribute('role')).toBe(false)
    expect(dialog.hasAttribute('aria-modal')).toBe(false)

    const text = wrapper.text()
    expect(text).toContain('v1.6.2')
    expect(text).toContain('settings.changelog.current_badge')
    expect(text).toContain('settings.changelog.unreleased')
    expect(text).toContain('add shared lottery ticket synchronization via Google Drive')
    expect(text).toContain('install modern-web-guidance and expand test coverage')

    const commitLinks = wrapper.findAll('a')
    expect(commitLinks[0]?.attributes('href')).toBe(
      'https://github.com/Redneck-Vibecoding/Loterias-PWA/commit/a6ae9ef5e2fe8592c764e92c7fcd75083bf9b6c0'
    )
  })

  it('filters releases by commit type and displays empty state when nothing matches', async () => {
    const wrapper = mount(ChangelogModal, {
      props: {
        open: true,
        releases: [SAMPLE_RELEASES[0]!, SAMPLE_RELEASES[1]!]
      },
      global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
    })

    const filterButtons = wrapper.findAll('button[aria-pressed]')
    expect(filterButtons).toHaveLength(3)

    // Filter to fixes only: releases without fixes are hidden
    await filterButtons[2]!.trigger('click')
    expect(filterButtons[2]!.attributes('aria-pressed')).toBe('true')
    expect(wrapper.findAll('section')).toHaveLength(1)
    expect(wrapper.text()).toContain('install modern-web-guidance and expand test coverage')
    expect(wrapper.text()).not.toContain('add automatic commit and push rule for main')

    // Filter to features only: 0 features -> shows empty state
    await filterButtons[1]!.trigger('click')
    expect(wrapper.findAll('section')).toHaveLength(0)
    expect(wrapper.text()).toContain('settings.changelog.empty')
  })

  it('resets returnValue and emits update:open false when closed via close button', async () => {
    const wrapper = mount(ChangelogModal, {
      props: { open: true, releases: SAMPLE_RELEASES },
      global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
    })

    const dialog = wrapper.find('dialog').element as HTMLDialogElement
    dialog.returnValue = 'stale-value'

    const closeBtn = wrapper.findAll('button').find(btn => btn.text() === 'settings.changelog.close')
    expect(closeBtn).toBeDefined()
    await closeBtn!.trigger('click')

    await vi.waitFor(() => {
      expect(closeSpy).toHaveBeenCalledTimes(1)
    })

    expect(dialog.returnValue).toBe('')
    expect(wrapper.emitted('update:open')?.[0]).toEqual([false])
  })

  it('intercepts cancel event for animated fallback close when top-layer exit is unsupported', async () => {
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: { supports: vi.fn(() => false) }
    })

    const wrapper = mount(ChangelogModal, {
      props: { open: true, releases: SAMPLE_RELEASES },
      global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
    })

    const dialog = wrapper.find('dialog').element as HTMLDialogElement
    const cancelEvent = new Event('cancel', { cancelable: true })
    dialog.dispatchEvent(cancelEvent)

    expect(cancelEvent.defaultPrevented).toBe(true)
    await vi.waitFor(() => {
      expect(closeSpy).toHaveBeenCalledTimes(1)
    })
    expect(wrapper.emitted('update:open')?.[0]).toEqual([false])
  })

  it('supports closedBy fallback only when both pointerdown and pointerup occur outside the dialog box', async () => {
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'closedBy')

    const wrapper = mount(ChangelogModal, {
      props: { open: true, releases: SAMPLE_RELEASES },
      global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
    })

    const dialogWrapper = wrapper.find('dialog')
    const dialog = dialogWrapper.element as HTMLDialogElement
    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      right: 500,
      top: 100,
      bottom: 500,
      width: 400,
      height: 400,
      x: 100,
      y: 100,
      toJSON: () => ({})
    })

    // Drag from inside (250, 250) to backdrop (40, 40) must NOT dismiss
    await dialogWrapper.trigger('pointerdown', { clientX: 250, clientY: 250 })
    await dialogWrapper.trigger('pointerup', { clientX: 40, clientY: 40 })
    expect(closeSpy).not.toHaveBeenCalled()

    // Press and release outside (40, 40) MUST dismiss
    await dialogWrapper.trigger('pointerdown', { clientX: 40, clientY: 40 })
    await dialogWrapper.trigger('pointerup', { clientX: 40, clientY: 40 })
    await vi.waitFor(() => {
      expect(closeSpy).toHaveBeenCalledTimes(1)
    })
  })
})
