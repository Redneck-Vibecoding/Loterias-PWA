// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTabSwipeNavigation } from '~/composables/useTabSwipeNavigation'
import { APP_NAV_TABS, getTabIndex, normalizeNavPath } from '~/utils/navigationTabs'

function createTouchEvent(
  type: 'touchstart' | 'touchmove' | 'touchend',
  clientX: number,
  clientY: number,
  options: { target?: EventTarget, touchCount?: number } = {}
): TouchEvent {
  const count = options.touchCount ?? 1
  const touches = Array.from({ length: count }, () => ({
    clientX,
    clientY
  })) as unknown as Touch[]

  const event = new Event(type, { bubbles: true, cancelable: true }) as unknown as TouchEvent
  Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : touches })
  Object.defineProperty(event, 'changedTouches', { value: touches })
  if (options.target) {
    Object.defineProperty(event, 'target', { value: options.target })
  }
  return event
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

describe('useTabSwipeNavigation', () => {
  const originalMatchMedia = window.matchMedia
  const originalStartViewTransition = (document as unknown as Record<string, unknown>).startViewTransition

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-28T12:00:00Z'))
    document.body.innerHTML = ''
    Object.defineProperty(window, 'matchMedia', {
      value: vi.fn().mockReturnValue({ matches: false }),
      configurable: true,
      writable: true
    })
    delete (document as unknown as Record<string, unknown>).startViewTransition
  })

  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
    Object.defineProperty(window, 'matchMedia', {
      value: originalMatchMedia,
      configurable: true,
      writable: true
    })
    if (originalStartViewTransition === undefined) {
      delete (document as unknown as Record<string, unknown>).startViewTransition
    } else {
      Object.defineProperty(document, 'startViewTransition', {
        value: originalStartViewTransition,
        configurable: true,
        writable: true
      })
    }
  })

  it('swipes right-to-left forward through all 5 tabs and stops at the last tab', async () => {
    let currentPath = '/'
    const navigate = vi.fn((path: string) => {
      currentPath = path
    })

    const swipe = useTabSwipeNavigation({
      tabs: APP_NAV_TABS,
      getCurrentPath: () => currentPath,
      navigate
    })

    const expectedSequence = ['/tickets', '/sorteos', '/statistics', '/settings']
    for (const expected of expectedSequence) {
      swipe.onTouchStart(createTouchEvent('touchstart', 300, 300))
      vi.advanceTimersByTime(120)
      swipe.onTouchMove(createTouchEvent('touchmove', 220, 305))
      expect(swipe.swipePreview.value?.targetTab.to).toBe(expected)
      expect(swipe.swipePreview.value?.direction).toBe('next')
      swipe.onTouchEnd(createTouchEvent('touchend', 180, 305))
      expect(swipe.swipePreview.value).toBeNull()
      expect(currentPath).toBe(expected)
    }

    // Swiping further past Ajustes does not navigate
    swipe.onTouchStart(createTouchEvent('touchstart', 300, 300))
    vi.advanceTimersByTime(120)
    swipe.onTouchMove(createTouchEvent('touchmove', 200, 300))
    expect(swipe.swipePreview.value).toBeNull()
    swipe.onTouchEnd(createTouchEvent('touchend', 160, 300))
    expect(navigate).toHaveBeenCalledTimes(4)
  })

  it('swipes left-to-right backward and stops at the first tab', () => {
    let currentPath = '/tickets'
    const navigate = vi.fn((path: string) => {
      currentPath = path
    })

    const swipe = useTabSwipeNavigation({
      tabs: APP_NAV_TABS,
      getCurrentPath: () => currentPath,
      navigate
    })

    swipe.onTouchStart(createTouchEvent('touchstart', 100, 250))
    vi.advanceTimersByTime(120)
    swipe.onTouchMove(createTouchEvent('touchmove', 170, 255))
    expect(swipe.swipePreview.value?.targetTab.to).toBe('/')
    expect(swipe.swipePreview.value?.direction).toBe('prev')
    swipe.onTouchEnd(createTouchEvent('touchend', 210, 255))
    expect(currentPath).toBe('/')
    expect(swipe.swipePreview.value).toBeNull()

    // Swiping left-to-right at Inicio does nothing
    swipe.onTouchStart(createTouchEvent('touchstart', 100, 250))
    vi.advanceTimersByTime(120)
    swipe.onTouchMove(createTouchEvent('touchmove', 190, 250))
    expect(swipe.swipePreview.value).toBeNull()
    swipe.onTouchEnd(createTouchEvent('touchend', 220, 250))
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it('ignores vertical scrolling, short drags, multi-touch, and touchcancel', () => {
    const navigate = vi.fn()
    const swipe = useTabSwipeNavigation({
      tabs: APP_NAV_TABS,
      getCurrentPath: () => '/tickets',
      navigate
    })

    // Vertical scroll
    swipe.onTouchStart(createTouchEvent('touchstart', 200, 400))
    swipe.onTouchMove(createTouchEvent('touchmove', 190, 280))
    swipe.onTouchEnd(createTouchEvent('touchend', 120, 200))
    expect(navigate).not.toHaveBeenCalled()

    // Short horizontal drag (< 56px)
    swipe.onTouchStart(createTouchEvent('touchstart', 200, 300))
    swipe.onTouchMove(createTouchEvent('touchmove', 165, 300))
    swipe.onTouchEnd(createTouchEvent('touchend', 155, 300))
    expect(navigate).not.toHaveBeenCalled()

    // Multi-touch during move cancels gesture
    swipe.onTouchStart(createTouchEvent('touchstart', 250, 300))
    swipe.onTouchMove(createTouchEvent('touchmove', 160, 300, { touchCount: 2 }))
    expect(swipe.swipePreview.value).toBeNull()
    swipe.onTouchEnd(createTouchEvent('touchend', 120, 300))
    expect(navigate).not.toHaveBeenCalled()

    // Multi-touch start ignored
    swipe.onTouchStart(createTouchEvent('touchstart', 250, 300, { touchCount: 2 }))
    swipe.onTouchEnd(createTouchEvent('touchend', 100, 300))
    expect(navigate).not.toHaveBeenCalled()

    // Touch cancel clears preview and prevents navigation
    swipe.onTouchStart(createTouchEvent('touchstart', 250, 300))
    swipe.onTouchMove(createTouchEvent('touchmove', 180, 300))
    expect(swipe.swipePreview.value).not.toBeNull()
    swipe.onTouchCancel()
    expect(swipe.swipePreview.value).toBeNull()
    swipe.onTouchEnd(createTouchEvent('touchend', 120, 300))
    expect(navigate).not.toHaveBeenCalled()
  })

  it('ignores non-tab routes, open dialogs, swipe-locked modals, editable controls, and scrollableX regions', () => {
    const navigate = vi.fn()
    let currentPath = '/privacy'
    const swipe = useTabSwipeNavigation({
      tabs: APP_NAV_TABS,
      getCurrentPath: () => currentPath,
      navigate
    })

    // Non-tab route
    swipe.onTouchStart(createTouchEvent('touchstart', 300, 300))
    swipe.onTouchEnd(createTouchEvent('touchend', 150, 300))
    expect(navigate).not.toHaveBeenCalled()

    currentPath = '/tickets'

    // Open native dialog
    const dialog = document.createElement('dialog')
    dialog.setAttribute('open', '')
    document.body.appendChild(dialog)
    swipe.onTouchStart(createTouchEvent('touchstart', 300, 300))
    swipe.onTouchEnd(createTouchEvent('touchend', 150, 300))
    expect(navigate).not.toHaveBeenCalled()
    dialog.remove()

    // Open teleported modal with data-swipe-lock="true"
    const modal = document.createElement('div')
    modal.setAttribute('data-swipe-lock', 'true')
    document.body.appendChild(modal)
    swipe.onTouchStart(createTouchEvent('touchstart', 300, 300))
    swipe.onTouchEnd(createTouchEvent('touchend', 150, 300))
    expect(navigate).not.toHaveBeenCalled()
    modal.remove()

    // Editable controls
    for (const tag of ['input', 'select', 'textarea']) {
      const el = document.createElement(tag)
      document.body.appendChild(el)
      swipe.onTouchStart(createTouchEvent('touchstart', 300, 300, { target: el }))
      swipe.onTouchEnd(createTouchEvent('touchend', 150, 300, { target: el }))
      expect(navigate).not.toHaveBeenCalled()
      el.remove()
    }

    // Horizontally scrollable element
    const scroller = document.createElement('div')
    scroller.style.overflowX = 'auto'
    Object.defineProperty(scroller, 'scrollWidth', { value: 600, configurable: true })
    Object.defineProperty(scroller, 'clientWidth', { value: 300, configurable: true })
    const inner = document.createElement('span')
    scroller.appendChild(inner)
    document.body.appendChild(scroller)

    swipe.onTouchStart(createTouchEvent('touchstart', 300, 300, { target: inner }))
    swipe.onTouchEnd(createTouchEvent('touchend', 150, 300, { target: inner }))
    expect(navigate).not.toHaveBeenCalled()
  })

  it('uses directional View Transitions when supported and gracefully falls back otherwise', async () => {
    const navigate = vi.fn()
    const startViewTransition = vi.fn(async (opts: { update: () => Promise<void>, types?: string[] }) => {
      await opts.update()
    })
    Object.defineProperty(document, 'startViewTransition', {
      value: startViewTransition,
      configurable: true,
      writable: true
    })

    const swipe = useTabSwipeNavigation({
      tabs: APP_NAV_TABS,
      getCurrentPath: () => '/tickets',
      navigate
    })

    await swipe.navigateWithTransition('/sorteos')
    expect(startViewTransition).toHaveBeenCalledTimes(1)
    expect(startViewTransition.mock.calls[0]?.[0].types).toEqual(['forward'])
    expect(navigate).toHaveBeenCalledWith('/sorteos')

    await swipe.navigateWithTransition('/')
    expect(startViewTransition).toHaveBeenCalledTimes(2)
    expect(startViewTransition.mock.calls[1]?.[0].types).toEqual(['backward'])
    expect(navigate).toHaveBeenCalledWith('/')

    // Reduced motion skips view transition
    Object.defineProperty(window, 'matchMedia', {
      value: vi.fn().mockReturnValue({ matches: true }),
      configurable: true,
      writable: true
    })
    await swipe.navigateWithTransition('/settings')
    expect(startViewTransition).toHaveBeenCalledTimes(2)
    expect(navigate).toHaveBeenCalledWith('/settings')

    // Thrown error falls back cleanly
    Object.defineProperty(window, 'matchMedia', {
      value: vi.fn().mockReturnValue({ matches: false }),
      configurable: true,
      writable: true
    })
    startViewTransition.mockImplementationOnce(() => {
      throw new Error('Unsupported options object')
    })
    await swipe.navigateWithTransition('/statistics')
    expect(navigate).toHaveBeenCalledWith('/statistics')
  })
})
