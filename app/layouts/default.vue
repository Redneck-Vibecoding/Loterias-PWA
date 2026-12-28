<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { APP_NAV_TABS, getTabIndex } from '~/utils/navigationTabs'

const links = [...APP_NAV_TABS]
const route = useRoute()

const isMobileViewport = ref(false)
const pagerRef = ref<{ scrollToPath: (path: string, behavior?: ScrollBehavior) => void } | null>(null)
const pendingTabIndex = ref<number | null>(null)
const pagerScrollProgress = ref<number | null>(null)

let mediaQuery: MediaQueryList | null = null

const updateViewport = (): void => {
  isMobileViewport.value = Boolean(mediaQuery?.matches)
}

onMounted(() => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
  mediaQuery = window.matchMedia('(max-width: 767px)')
  updateViewport()
  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', updateViewport)
  }
})

onBeforeUnmount(() => {
  if (mediaQuery && typeof mediaQuery.removeEventListener === 'function') {
    mediaQuery.removeEventListener('change', updateViewport)
  }
  mediaQuery = null
})

const currentTabIndex = computed(() => getTabIndex(route.path, APP_NAV_TABS))
const isMobilePagerActive = computed(() => isMobileViewport.value && currentTabIndex.value !== -1)

watch(isMobilePagerActive, (active) => {
  if (!active) {
    pendingTabIndex.value = null
    pagerScrollProgress.value = null
  }
})

const handleBottomNavClick = (to: string): void => {
  if (isMobilePagerActive.value && pagerRef.value) {
    pagerRef.value.scrollToPath(to)
    return
  }
  void navigateTo(to)
}

const { public: { appVersion, appReleaseDate } } = useRuntimeConfig()
const isChangelogOpen = ref(false)
</script>

<template>
  <div
    class="w-full max-w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors"
    :class="isMobilePagerActive ? 'h-dvh overflow-hidden' : 'min-h-dvh overflow-x-clip'"
  >
    <!-- Header -->
    <AppHeader />

    <!-- Main Content: native horizontal CSS Scroll Snap pager on mobile primary tabs -->
    <MobileTabPager
      v-if="isMobilePagerActive"
      ref="pagerRef"
      class="flex-1 min-h-0"
      @update:pending-index="pendingTabIndex = $event"
      @update:scroll-progress="pagerScrollProgress = $event"
    />
    <main v-else class="flex-1 w-full min-w-0 container mx-auto px-3 sm:px-4 py-5 sm:py-6 mb-20 md:mb-8 max-w-6xl">
      <slot />
    </main>

    <!-- Bottom Nav (Mobile) -->
    <AppBottomNav
      class="md:hidden"
      :links="links"
      :active-index="isMobilePagerActive ? (pendingTabIndex ?? currentTabIndex) : null"
      :scroll-progress="isMobilePagerActive ? pagerScrollProgress : null"
      :on-navigate="handleBottomNavClick"
    />

    <!-- Footer (Desktop) -->
    <footer class="hidden md:block border-t border-slate-200 dark:border-slate-800 py-6 text-center text-xs text-slate-500">
      <p>
        &copy; {{ new Date().getFullYear() }} LotoControl PWA · Control de Loterías del ONLAE, ONCE y Otros
        <button
          type="button"
          class="ml-2 inline-flex items-center gap-1 opacity-75 hover:opacity-100 hover:text-brand-600 dark:hover:text-brand-400 underline decoration-dotted underline-offset-2 cursor-pointer transition"
          :aria-label="$t('settings.changelog.open_aria', { version: appVersion })"
          :title="$t('settings.changelog.open_tooltip')"
          @click="isChangelogOpen = true"
        >
          <span>v{{ appVersion }}</span>
          <template v-if="appReleaseDate">
            <span>·</span>
            <span>{{ appReleaseDate }}</span>
          </template>
        </button>
      </p>
    </footer>

    <ChangelogModal v-model:open="isChangelogOpen" />
  </div>
</template>
