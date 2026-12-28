<script setup lang="ts">
import { APP_NAV_TABS } from '~/utils/navigationTabs'
import { useTabSwipeNavigation } from '~/composables/useTabSwipeNavigation'

const links = [...APP_NAV_TABS]
const route = useRoute()

const {
  swipePreview,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
  navigateWithTransition
} = useTabSwipeNavigation({
  tabs: APP_NAV_TABS,
  getCurrentPath: () => route.path,
  navigate: to => navigateTo(to)
})

const { public: { appVersion, appReleaseDate } } = useRuntimeConfig()
const isChangelogOpen = ref(false)
</script>

<template>
  <div
    class="min-h-dvh w-full max-w-full overflow-x-clip bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors"
    @touchstart.passive="onTouchStart"
    @touchmove.passive="onTouchMove"
    @touchend.passive="onTouchEnd"
    @touchcancel.passive="onTouchCancel"
  >
    <!-- Header -->
    <AppHeader class="app-shell-header" />

    <!-- Main Content -->
    <main class="app-shell-main flex-1 w-full min-w-0 container mx-auto px-3 sm:px-4 py-5 sm:py-6 mb-20 md:mb-8 max-w-6xl">
      <slot />
    </main>

    <!-- Live Swipe Target Preview (Mobile) -->
    <div
      v-if="swipePreview"
      class="md:hidden pointer-events-none fixed left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-full bg-brand-700/95 dark:bg-brand-600/95 text-white shadow-xl border border-white/20 backdrop-blur-xs flex items-center gap-2 text-xs font-bold transition-transform duration-75"
      :style="{
        bottom: 'calc(env(safe-area-inset-bottom) + 4.75rem)',
        opacity: Math.max(0.45, swipePreview.progress)
      }"
      aria-hidden="true"
    >
      <UIcon
        v-if="swipePreview.direction === 'prev'"
        name="i-heroicons-chevron-left"
        class="size-4 shrink-0"
      />
      <UIcon :name="swipePreview.targetTab.icon" class="size-4 shrink-0" />
      <span>{{ swipePreview.targetTab.label }}</span>
      <UIcon
        v-if="swipePreview.direction === 'next'"
        name="i-heroicons-chevron-right"
        class="size-4 shrink-0"
      />
    </div>

    <!-- Bottom Nav (Mobile) -->
    <AppBottomNav
      class="app-shell-bottom-nav md:hidden"
      :links="links"
      :on-navigate="to => navigateWithTransition(to)"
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
