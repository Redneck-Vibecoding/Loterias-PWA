import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { Ref } from 'vue'
import { getTabIndex, normalizeNavPath, type AppNavTab } from '~/utils/navigationTabs'

export interface UseScrollSnapTabsOptions {
  containerRef: Ref<HTMLElement | null>
  tabs: readonly AppNavTab[]
  getCurrentPath: () => string
  onTabSettled: (path: string) => unknown
  settleDebounceMs?: number
}

interface ScrollSnapEvent extends Event {
  snapTargetInline?: Element | null
}

const LOCK_SELECTOR = 'dialog[open], [data-swipe-lock="true"]'
const PROGRAMMATIC_SAFETY_TIMEOUT_MS = 450

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function supportsScrollSnapEvents(): boolean {
  return typeof HTMLElement !== 'undefined' && 'onscrollsnapchange' in HTMLElement.prototype
}

export function useScrollSnapTabs(options: UseScrollSnapTabsOptions): {
  activeIndex: Ref<number>
  pendingIndex: Ref<number>
  scrollProgress: Ref<number>
  mountedIndices: Ref<Set<number>>
  isScrollLocked: Ref<boolean>
  scrollToIndex: (index: number, behavior?: ScrollBehavior) => void
  syncScrollToCurrentRoute: (behavior?: ScrollBehavior) => void
  bindContainer: () => void
  cleanup: () => void
} {
  const {
    containerRef,
    tabs,
    getCurrentPath,
    onTabSettled,
    settleDebounceMs = 120
  } = options

  const maxIndex = Math.max(0, tabs.length - 1)
  const initialIndex = clamp(getTabIndex(getCurrentPath(), tabs), 0, maxIndex)

  const buildNeighborSet = (center: number, existing?: Set<number>): Set<number> => {
    const next = new Set(existing)
    for (const candidate of [center - 1, center, center + 1]) {
      if (candidate >= 0 && candidate < tabs.length) {
        next.add(candidate)
      }
    }
    return next
  }

  const activeIndex = ref<number>(initialIndex)
  const pendingIndex = ref<number>(initialIndex)
  const scrollProgress = ref<number>(initialIndex)
  const mountedIndices = ref<Set<number>>(buildNeighborSet(initialIndex))
  const isScrollLocked = ref<boolean>(false)

  let programmaticTargetIndex: number | null = null
  let rafId: number | null = null
  let settleTimer: ReturnType<typeof setTimeout> | null = null
  let programmaticSafetyTimer: ReturnType<typeof setTimeout> | null = null
  let lastContainerWidth = 0
  let boundContainer: HTMLElement | null = null
  let resizeObserver: ResizeObserver | null = null
  let lockObserver: MutationObserver | null = null
  let usingNativeSnapEvents = false

  const clearSettleTimer = (): void => {
    if (settleTimer !== null) {
      clearTimeout(settleTimer)
      settleTimer = null
    }
  }

  const clearProgrammaticSafetyTimer = (): void => {
    if (programmaticSafetyTimer !== null) {
      clearTimeout(programmaticSafetyTimer)
      programmaticSafetyTimer = null
    }
  }

  const ensureNeighborsMounted = (center: number): void => {
    const current = mountedIndices.value
    let added = false
    for (const candidate of [center - 1, center, center + 1]) {
      if (candidate >= 0 && candidate < tabs.length && !current.has(candidate)) {
        added = true
        break
      }
    }
    if (added) {
      mountedIndices.value = buildNeighborSet(center, current)
    }
  }

  const updateScrollLock = (): void => {
    if (typeof document === 'undefined') {
      isScrollLocked.value = false
      return
    }
    isScrollLocked.value = Boolean(document.querySelector(LOCK_SELECTOR))
  }

  const getClosestIndex = (): number => {
    const container = containerRef.value
    if (!container || container.clientWidth <= 0) {
      return activeIndex.value
    }
    return clamp(Math.round(container.scrollLeft / container.clientWidth), 0, maxIndex)
  }

  const extractSnapIndex = (event: Event): number | null => {
    const target = (event as ScrollSnapEvent).snapTargetInline
    if (!target) return null
    const raw = target.getAttribute('data-tab-index')
    if (raw === null) return null
    const parsed = Number.parseInt(raw, 10)
    if (Number.isNaN(parsed) || parsed < 0 || parsed >= tabs.length) {
      return null
    }
    return parsed
  }

  const finalizeSnap = (rawIndex: number): void => {
    clearSettleTimer()
    clearProgrammaticSafetyTimer()

    const index = clamp(rawIndex, 0, maxIndex)
    if (programmaticTargetIndex !== null && index !== programmaticTargetIndex) {
      return
    }

    programmaticTargetIndex = null
    activeIndex.value = index
    pendingIndex.value = index
    scrollProgress.value = index
    ensureNeighborsMounted(index)

    const targetTab = tabs[index]
    if (targetTab && normalizeNavPath(getCurrentPath()) !== normalizeNavPath(targetTab.to)) {
      void onTabSettled(targetTab.to)
    }
  }

  const updateScrollProgressFromContainer = (): void => {
    const container = containerRef.value
    if (!container || container.clientWidth <= 0) return

    const progress = clamp(container.scrollLeft / container.clientWidth, 0, maxIndex)
    scrollProgress.value = progress

    if (programmaticTargetIndex === null && !usingNativeSnapEvents) {
      const closest = clamp(Math.round(progress), 0, maxIndex)
      if (pendingIndex.value !== closest) {
        pendingIndex.value = closest
      }
      ensureNeighborsMounted(closest)
    }
  }

  const handleScroll = (): void => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(() => {
          rafId = null
          updateScrollProgressFromContainer()
        })
      }
    } else {
      updateScrollProgressFromContainer()
    }

    if (!usingNativeSnapEvents) {
      clearSettleTimer()
      settleTimer = setTimeout(() => {
        finalizeSnap(getClosestIndex())
      }, settleDebounceMs)
    }
  }

  const handleScrollEnd = (): void => {
    finalizeSnap(getClosestIndex())
  }

  const handleScrollSnapChanging = (event: Event): void => {
    if (programmaticTargetIndex !== null) return
    const nextIndex = extractSnapIndex(event) ?? getClosestIndex()
    if (pendingIndex.value !== nextIndex) {
      pendingIndex.value = nextIndex
    }
    ensureNeighborsMounted(nextIndex)
  }

  const handleScrollSnapChange = (event: Event): void => {
    const snappedIndex = extractSnapIndex(event) ?? getClosestIndex()
    finalizeSnap(snappedIndex)
  }

  const realignToActiveIndex = (): void => {
    const container = containerRef.value
    if (!container) return
    const width = container.clientWidth
    if (width <= 0 || width === lastContainerWidth) return
    lastContainerWidth = width
    container.scrollLeft = activeIndex.value * width
    scrollProgress.value = activeIndex.value
  }

  const scrollToActiveSlideTop = (index: number, behavior: ScrollBehavior): void => {
    const container = containerRef.value
    if (!container) return
    const slide = container.querySelector<HTMLElement>(`[data-tab-index="${index}"]`)
    if (!slide) return
    if (typeof slide.scrollTo === 'function') {
      slide.scrollTo({ top: 0, behavior })
    } else {
      slide.scrollTop = 0
    }
  }

  const scrollToIndex = (rawIndex: number, behavior?: ScrollBehavior): void => {
    const index = clamp(rawIndex, 0, maxIndex)
    ensureNeighborsMounted(index)

    const effectiveBehavior: ScrollBehavior = behavior ?? (prefersReducedMotion() ? 'instant' : 'smooth')

    if (index === activeIndex.value && programmaticTargetIndex === null) {
      scrollToActiveSlideTop(index, effectiveBehavior)
    }

    pendingIndex.value = index
    programmaticTargetIndex = index
    clearSettleTimer()
    clearProgrammaticSafetyTimer()

    const container = containerRef.value
    if (!container || container.clientWidth <= 0) {
      activeIndex.value = index
      scrollProgress.value = index
      programmaticTargetIndex = null
      return
    }

    const targetLeft = index * container.clientWidth

    if (typeof container.scrollTo === 'function') {
      container.scrollTo({ left: targetLeft, behavior: effectiveBehavior })
    } else {
      container.scrollLeft = targetLeft
    }

    if (effectiveBehavior === 'instant' || Math.abs(container.scrollLeft - targetLeft) <= 1) {
      container.scrollLeft = targetLeft
      activeIndex.value = index
      scrollProgress.value = index
      programmaticTargetIndex = null
      return
    }

    programmaticSafetyTimer = setTimeout(() => {
      if (programmaticTargetIndex === index) {
        finalizeSnap(index)
      }
    }, PROGRAMMATIC_SAFETY_TIMEOUT_MS)
  }

  const syncScrollToCurrentRoute = (behavior: ScrollBehavior = 'instant'): void => {
    const routeIndex = getTabIndex(getCurrentPath(), tabs)
    if (routeIndex === -1) return
    scrollToIndex(routeIndex, behavior)
  }

  const cleanup = (): void => {
    clearSettleTimer()
    clearProgrammaticSafetyTimer()

    if (rafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }

    if (boundContainer) {
      boundContainer.removeEventListener('scroll', handleScroll)
      boundContainer.removeEventListener('scrollend', handleScrollEnd)
      boundContainer.removeEventListener('scrollsnapchanging', handleScrollSnapChanging)
      boundContainer.removeEventListener('scrollsnapchange', handleScrollSnapChange)
      boundContainer = null
    }

    if (resizeObserver) {
      resizeObserver.disconnect()
      resizeObserver = null
    }

    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', realignToActiveIndex)
    }

    if (lockObserver) {
      lockObserver.disconnect()
      lockObserver = null
    }
  }

  const bindContainer = (): void => {
    cleanup()

    const container = containerRef.value
    if (!container) return

    boundContainer = container
    usingNativeSnapEvents = supportsScrollSnapEvents()
    lastContainerWidth = container.clientWidth

    const routeIndex = getTabIndex(getCurrentPath(), tabs)
    if (routeIndex !== -1) {
      activeIndex.value = routeIndex
      pendingIndex.value = routeIndex
      scrollProgress.value = routeIndex
      ensureNeighborsMounted(routeIndex)
      if (container.clientWidth > 0) {
        container.scrollLeft = routeIndex * container.clientWidth
      }
    }

    container.addEventListener('scroll', handleScroll, { passive: true })

    if (usingNativeSnapEvents) {
      container.addEventListener('scrollsnapchanging', handleScrollSnapChanging)
      container.addEventListener('scrollsnapchange', handleScrollSnapChange)
    } else {
      container.addEventListener('scrollend', handleScrollEnd)
    }

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        realignToActiveIndex()
      })
      resizeObserver.observe(container)
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', realignToActiveIndex)
    }

    updateScrollLock()
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.body) {
      lockObserver = new MutationObserver(updateScrollLock)
      lockObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['open', 'data-swipe-lock']
      })
    }
  }

  onMounted(() => {
    bindContainer()
  })

  onBeforeUnmount(() => {
    cleanup()
  })

  return {
    activeIndex,
    pendingIndex,
    scrollProgress,
    mountedIndices,
    isScrollLocked,
    scrollToIndex,
    syncScrollToCurrentRoute,
    bindContainer,
    cleanup
  }
}
