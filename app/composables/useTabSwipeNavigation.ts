import { nextTick, ref } from 'vue'
import type { Ref } from 'vue'
import { getTabIndex, type AppNavTab } from '~/utils/navigationTabs'

export interface SwipePreviewState {
  direction: 'next' | 'prev'
  targetTab: AppNavTab
  progress: number
}

export interface TabSwipeOptions {
  tabs: readonly AppNavTab[]
  getCurrentPath: () => string
  navigate: (path: string) => unknown
  minDistance?: number
  maxDuration?: number
  longSwipeDistance?: number
  longSwipeMaxDuration?: number
  directionRatio?: number
}

interface ViewTransitionDocument {
  startViewTransition?: (
    options: {
      update: () => void | Promise<void>
      types?: string[]
    }
  ) => unknown
}

const IGNORED_TARGET_SELECTOR = 'input, textarea, select, [contenteditable="true"], [data-swipe-ignore="true"], .vue-advanced-cropper'
const LOCK_SELECTOR = 'dialog[open], [data-swipe-lock="true"]'

function isInsideScrollableX(node: EventTarget | null): boolean {
  if (!(node instanceof HTMLElement)) return false
  let current: HTMLElement | null = node
  while (current && current !== document.body && current !== document.documentElement) {
    if (current.scrollWidth > current.clientWidth + 1) {
      const style = window.getComputedStyle(current)
      if (style.overflowX === 'auto' || style.overflowX === 'scroll') {
        return true
      }
    }
    current = current.parentElement
  }
  return false
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function useTabSwipeNavigation(options: TabSwipeOptions): {
  swipePreview: Ref<SwipePreviewState | null>
  onTouchStart: (event: TouchEvent) => void
  onTouchMove: (event: TouchEvent) => void
  onTouchEnd: (event: TouchEvent) => void
  onTouchCancel: () => void
  navigateWithTransition: (targetPath: string, fromPath?: string) => Promise<void>
} {
  const {
    tabs,
    getCurrentPath,
    navigate,
    minDistance = 56,
    maxDuration = 700,
    longSwipeDistance = 100,
    longSwipeMaxDuration = 1200,
    directionRatio = 1.35
  } = options

  const swipePreview = ref<SwipePreviewState | null>(null)

  let active = false
  let canceled = false
  let lockedAxis: 'none' | 'horizontal' | 'vertical' = 'none'
  let startX = 0
  let startY = 0
  let startTime = 0
  let currentIndex = -1

  const reset = (): void => {
    active = false
    canceled = false
    lockedAxis = 'none'
    startX = 0
    startY = 0
    startTime = 0
    currentIndex = -1
    swipePreview.value = null
  }

  const navigateWithTransition = async (targetPath: string, fromPath?: string): Promise<void> => {
    const sourcePath = fromPath ?? getCurrentPath()
    const fromIdx = getTabIndex(sourcePath, tabs)
    const targetIdx = getTabIndex(targetPath, tabs)

    if (fromIdx !== -1 && fromIdx === targetIdx) {
      return
    }

    const direction = (fromIdx !== -1 && targetIdx !== -1)
      ? (targetIdx > fromIdx ? 'forward' : 'backward')
      : null

    const doc = typeof document !== 'undefined' ? (document as unknown as ViewTransitionDocument) : null

    if (direction && doc && typeof doc.startViewTransition === 'function' && !prefersReducedMotion()) {
      try {
        doc.startViewTransition({
          update: async () => {
            await navigate(targetPath)
            await nextTick()
          },
          types: [direction]
        })
        return
      } catch {
        // Fallback when the browser rejects the object-form startViewTransition signature.
      }
    }

    await navigate(targetPath)
  }

  const onTouchStart = (event: TouchEvent): void => {
    reset()

    if (event.touches.length !== 1) return

    const tabIndex = getTabIndex(getCurrentPath(), tabs)
    if (tabIndex === -1) return

    if (typeof document !== 'undefined' && document.querySelector(LOCK_SELECTOR)) {
      return
    }

    const target = event.target
    if (target instanceof HTMLElement && target.closest(IGNORED_TARGET_SELECTOR)) {
      return
    }

    if (typeof window !== 'undefined' && isInsideScrollableX(target)) {
      return
    }

    const touch = event.touches[0]
    if (!touch) return

    active = true
    currentIndex = tabIndex
    startX = touch.clientX
    startY = touch.clientY
    startTime = Date.now()
  }

  const onTouchMove = (event: TouchEvent): void => {
    if (!active || canceled) return

    if (event.touches.length > 1) {
      canceled = true
      swipePreview.value = null
      return
    }

    const touch = event.touches[0]
    if (!touch) return

    const dx = touch.clientX - startX
    const dy = touch.clientY - startY
    const absDx = Math.abs(dx)
    const absDy = Math.abs(dy)

    if (lockedAxis === 'none' && (absDx > 10 || absDy > 10)) {
      if (absDy > absDx * 1.1) {
        lockedAxis = 'vertical'
        swipePreview.value = null
        return
      }
      if (absDx >= 12 && absDx > absDy * 1.25) {
        lockedAxis = 'horizontal'
      }
    }

    if (lockedAxis === 'horizontal') {
      const nextIndex = dx < 0 ? currentIndex + 1 : currentIndex - 1
      const targetTab = tabs[nextIndex]
      if (targetTab) {
        swipePreview.value = {
          direction: dx < 0 ? 'next' : 'prev',
          targetTab,
          progress: Math.min(1, absDx / minDistance)
        }
      } else {
        swipePreview.value = null
      }
    }
  }

  const onTouchEnd = (event: TouchEvent): void => {
    const wasActive = active
    const wasCanceled = canceled
    const axis = lockedAxis
    const originX = startX
    const originY = startY
    const originTime = startTime
    const originIndex = currentIndex

    reset()

    if (!wasActive || wasCanceled || axis === 'vertical') return

    const touch = event.changedTouches[0]
    if (!touch) return

    const dx = touch.clientX - originX
    const dy = touch.clientY - originY
    const absDx = Math.abs(dx)
    const absDy = Math.abs(dy)
    const dt = Date.now() - originTime

    const passesDistance = absDx >= minDistance
    const passesDirection = absDx > absDy * directionRatio
    const passesTiming = dt <= maxDuration || (absDx >= longSwipeDistance && dt <= longSwipeMaxDuration)

    if (!passesDistance || !passesDirection || !passesTiming) return

    const nextIndex = dx < 0 ? originIndex + 1 : originIndex - 1
    const targetTab = tabs[nextIndex]
    if (!targetTab) return

    void navigateWithTransition(targetTab.to, getCurrentPath())
  }

  const onTouchCancel = (): void => {
    reset()
  }

  return {
    swipePreview,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    navigateWithTransition
  }
}
