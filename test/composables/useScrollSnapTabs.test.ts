// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, ref } from 'vue'
import { useScrollSnapTabs } from '~/composables/useScrollSnapTabs'
import { APP_NAV_TABS, getTabIndex, normalizeNavPath } from '~/utils/navigationTabs'

interface MockScrollerOptions {
  width?: number
  initialScrollLeft?: number
}

function createMockContainer(options: MockScrollerOptions = {}) {
  const width = options.width ?? 400
  const el = document.createElement('div')
  let currentScrollLeft = options.initialScrollLeft ?? 0
  let currentWidth = width

  Object.defineProperty(el, 'clientWidth', {
    get: () => currentWidth,
    configurable: true
  })
  Object.defineProperty(el, 'scrollLeft', {
    get: () => currentScrollLeft,
    set: (value: number) => {
      currentScrollLeft = value
    },
    configurable: true
  })

  const scrollToSpy = vi.fn((opts: ScrollToOptions | number) => {
    if (typeof opts === 'number') {
      currentScrollLeft = opts
    } else if (typeof opts.left === 'number') {
      currentScrollLeft = opts.left
    }
  })
  Object.defineProperty(el, 'scrollTo', {
    value: scrollToSpy,
    configurable: true,
    writable: true
  })

  // Create slide children matching data-tab-index
  const slideScrollToSpies: ReturnType<typeof vi.fn>[] = []
  APP_NAV_TABS.forEach((tab, idx) => {
    const slide = document.createElement('section')
    slide.setAttribute('data-tab-index', String(idx))
    slide.setAttribute('data-tab-path', tab.to)
    const slideScrollTo = vi.fn()
    Object.defineProperty(slide, 'scrollTo', {
      value: slideScrollTo,
      configurable: true,
      writable: true
    })
    slideScrollToSpies.push(slideScrollTo)
    el.appendChild(slide)
  })

  document.body.appendChild(el)

  return {
    el,
    scrollToSpy,
    slideScrollToSpies,
    setWidth: (nextWidth: number) => {
      currentWidth = nextWidth
    }
  }
}

function mountComposable(options: {
  initialPath?: string
  onTabSettled?: (path: string) => unknown
  settleDebounceMs?: number
  containerEl: HTMLElement
}) {
  const currentPath = ref(options.initialPath ?? '/')
  const onTabSettled = options.onTabSettled ?? vi.fn((path: string) => {
    currentPath.value = path
  })

  let result!: ReturnType<typeof useScrollSnapTabs>

  const Wrapper = defineComponent({
    setup() {
      const containerRef = ref<HTMLElement | null>(options.containerEl)
      result = useScrollSnapTabs({
        containerRef,
        tabs: APP_NAV_TABS,
        getCurrentPath: () => currentPath.value,
        onTabSettled,
        settleDebounceMs: options.settleDebounceMs
      })
      return () => null
    }
  })

  const wrapper = mount(Wrapper)
  return { wrapper, result, currentPath, onTabSettled }
}

describe('navigationTabs utilities', () => {
  it('normalizes paths and resolves tab indices', () => {
    expect(normalizeNavPath('/tickets/')).toBe('/tickets')
    expect(normalizeNavPath('/tickets?status=won')).toBe('/tickets')
    expect(normalizeNavPath('/')).toBe('/')
    expect(getTabIndex('/')).toBe(0)
    expect(getTabIndex('/tickets/')).toBe(1)
    expect(getTabIndex('/sorteos')).toBe(2)
    expect(getTabIndex('/statistics')).toBe(3)
    expect(getTabIndex('/settings')).toBe(4)
    expect(getTabIndex('/privacy')).toBe(-1)
  })
})

describe('useScrollSnapTabs', () => {
  const originalMatchMedia = window.matchMedia
  const originalRaf = window.requestAnimationFrame
  const originalCancelRaf = window.cancelAnimationFrame
  const originalOnScrollSnapChangeDescriptor = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'onscrollsnapchange'
  )

  beforeEach(() => {
    vi.useFakeTimers()
    document.body.innerHTML = ''
    Object.defineProperty(window, 'matchMedia', {
      value: vi.fn().mockReturnValue({ matches: false }),
      configurable: true,
      writable: true
    })
    // Run rAF synchronously in tests so scroll updates are immediate
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0)
      return 1
    }) as typeof window.requestAnimationFrame
    window.cancelAnimationFrame = vi.fn()
    Reflect.deleteProperty(HTMLElement.prototype, 'onscrollsnapchange')
  })

  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
    Object.defineProperty(window, 'matchMedia', {
      value: originalMatchMedia,
      configurable: true,
      writable: true
    })
    window.requestAnimationFrame = originalRaf
    window.cancelAnimationFrame = originalCancelRaf
    if (originalOnScrollSnapChangeDescriptor) {
      Object.defineProperty(HTMLElement.prototype, 'onscrollsnapchange', originalOnScrollSnapChangeDescriptor)
    } else {
      Reflect.deleteProperty(HTMLElement.prototype, 'onscrollsnapchange')
    }
  })

  it('lazy-mounts only the active tab and its immediate neighbors', () => {
    const homeContainer = createMockContainer()
    const home = mountComposable({ initialPath: '/', containerEl: homeContainer.el })
    expect([...home.result.mountedIndices.value].sort()).toEqual([0, 1])
    home.wrapper.unmount()

    const middleContainer = createMockContainer()
    const middle = mountComposable({ initialPath: '/sorteos', containerEl: middleContainer.el })
    expect(middle.result.activeIndex.value).toBe(2)
    expect([...middle.result.mountedIndices.value].sort()).toEqual([1, 2, 3])
    expect(middleContainer.el.scrollLeft).toBe(800)
    middle.wrapper.unmount()
  })

  it('syncs real-time progress, pending tab, neighbors, and settled route via scroll + scrollend fallback', () => {
    const container = createMockContainer({ width: 400 })
    const { wrapper, result, onTabSettled } = mountComposable({
      initialPath: '/',
      containerEl: container.el
    })

    // Drag halfway between Inicio (0) and Boletos (1)
    container.el.scrollLeft = 240
    container.el.dispatchEvent(new Event('scroll'))
    expect(result.scrollProgress.value).toBeCloseTo(0.6)
    expect(result.pendingIndex.value).toBe(1)
    expect([...result.mountedIndices.value].sort()).toEqual([0, 1, 2])

    // Snap completes via scrollend
    container.el.scrollLeft = 400
    container.el.dispatchEvent(new Event('scrollend'))
    expect(result.activeIndex.value).toBe(1)
    expect(result.pendingIndex.value).toBe(1)
    expect(result.scrollProgress.value).toBe(1)
    expect(onTabSettled).toHaveBeenCalledWith('/tickets')

    wrapper.unmount()
  })

  it('settles via scroll debounce when scrollend is not fired', () => {
    const container = createMockContainer({ width: 400 })
    const { wrapper, result, onTabSettled } = mountComposable({
      initialPath: '/tickets',
      containerEl: container.el,
      settleDebounceMs: 120
    })

    container.el.scrollLeft = 800
    container.el.dispatchEvent(new Event('scroll'))
    expect(onTabSettled).not.toHaveBeenCalled()

    vi.advanceTimersByTime(130)
    expect(result.activeIndex.value).toBe(2)
    expect(onTabSettled).toHaveBeenCalledWith('/sorteos')

    wrapper.unmount()
  })

  it('uses native scrollsnapchanging and scrollsnapchange events when supported', () => {
    Object.defineProperty(HTMLElement.prototype, 'onscrollsnapchange', {
      value: null,
      configurable: true,
      writable: true
    })

    const container = createMockContainer({ width: 400 })
    const { wrapper, result, onTabSettled } = mountComposable({
      initialPath: '/',
      containerEl: container.el
    })

    const changingEvent = new Event('scrollsnapchanging')
    Object.defineProperty(changingEvent, 'snapTargetInline', {
      value: container.el.querySelector('[data-tab-index="1"]')
    })
    container.el.dispatchEvent(changingEvent)
    expect(result.pendingIndex.value).toBe(1)
    expect(result.activeIndex.value).toBe(0)
    expect(result.mountedIndices.value.has(2)).toBe(true)

    const changeEvent = new Event('scrollsnapchange')
    Object.defineProperty(changeEvent, 'snapTargetInline', {
      value: container.el.querySelector('[data-tab-index="1"]')
    })
    container.el.dispatchEvent(changeEvent)
    expect(result.activeIndex.value).toBe(1)
    expect(result.scrollProgress.value).toBe(1)
    expect(onTabSettled).toHaveBeenCalledWith('/tickets')

    wrapper.unmount()
  })

  it('scrolls smoothly on programmatic jumps, ignores intermediate settles, respects reduced motion, and scrolls active slide to top', () => {
    const container = createMockContainer({ width: 400 })
    const { wrapper, result, onTabSettled } = mountComposable({
      initialPath: '/',
      containerEl: container.el
    })

    // Simulate multi-tab jump from 0 -> 4
    // Override scrollTo to NOT immediately jump scrollLeft so we can test intermediate events
    container.scrollToSpy.mockImplementationOnce(() => {})
    result.scrollToIndex(4)
    expect(container.scrollToSpy).toHaveBeenCalledWith({ left: 1600, behavior: 'smooth' })
    expect(result.pendingIndex.value).toBe(4)
    expect(result.mountedIndices.value.has(3)).toBe(true)
    expect(result.mountedIndices.value.has(4)).toBe(true)

    // Intermediate scroll at slide 2 must NOT settle early
    container.el.scrollLeft = 800
    container.el.dispatchEvent(new Event('scrollend'))
    expect(result.activeIndex.value).toBe(0)
    expect(onTabSettled).not.toHaveBeenCalled()

    // Final settle at slide 4 works
    container.el.scrollLeft = 1600
    container.el.dispatchEvent(new Event('scrollend'))
    expect(result.activeIndex.value).toBe(4)
    expect(onTabSettled).toHaveBeenCalledWith('/settings')

    // Re-tapping active tab scrolls it back to top
    result.scrollToIndex(4)
    expect(container.slideScrollToSpies[4]).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })

    // Reduced motion forces instant scrolling
    Object.defineProperty(window, 'matchMedia', {
      value: vi.fn().mockReturnValue({ matches: true }),
      configurable: true,
      writable: true
    })
    result.scrollToIndex(1)
    expect(container.scrollToSpy).toHaveBeenLastCalledWith({ left: 400, behavior: 'instant' })
    expect(result.activeIndex.value).toBe(1)

    wrapper.unmount()
  })

  it('locks horizontal scrolling while a dialog or swipe-locked modal is open', async () => {
    const container = createMockContainer({ width: 400 })
    const { wrapper, result } = mountComposable({
      initialPath: '/',
      containerEl: container.el
    })

    expect(result.isScrollLocked.value).toBe(false)

    const modal = document.createElement('div')
    modal.setAttribute('data-swipe-lock', 'true')
    document.body.appendChild(modal)
    await Promise.resolve()
    expect(result.isScrollLocked.value).toBe(true)

    modal.remove()
    await Promise.resolve()
    expect(result.isScrollLocked.value).toBe(false)

    const dialog = document.createElement('dialog')
    document.body.appendChild(dialog)
    dialog.setAttribute('open', '')
    await Promise.resolve()
    expect(result.isScrollLocked.value).toBe(true)

    dialog.removeAttribute('open')
    await Promise.resolve()
    expect(result.isScrollLocked.value).toBe(false)

    wrapper.unmount()
  })

  it('re-aligns scrollLeft to the active slide on window resize', () => {
    const container = createMockContainer({ width: 400 })
    const { wrapper } = mountComposable({
      initialPath: '/sorteos',
      containerEl: container.el
    })

    expect(container.el.scrollLeft).toBe(800)

    container.setWidth(360)
    window.dispatchEvent(new Event('resize'))
    expect(container.el.scrollLeft).toBe(720)

    wrapper.unmount()
  })
})
