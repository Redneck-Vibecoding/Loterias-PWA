<script setup lang="ts">
import { ref, watch } from 'vue'
import { useScrollSnapTabs } from '~/composables/useScrollSnapTabs'
import IndexPage from '~/pages/index.vue'
import SettingsPage from '~/pages/settings.vue'
import SorteosPage from '~/pages/sorteos.vue'
import StatisticsPage from '~/pages/statistics.vue'
import TicketsPage from '~/pages/tickets.vue'
import { APP_NAV_TABS, getTabIndex, normalizeNavPath } from '~/utils/navigationTabs'

const TAB_COMPONENTS = [
  IndexPage,
  TicketsPage,
  SorteosPage,
  StatisticsPage,
  SettingsPage
] as const

const emit = defineEmits<{
  (e: 'update:pendingIndex' | 'update:scrollProgress', value: number): void
}>()

const route = useRoute()
const router = useRouter()
const containerRef = ref<HTMLElement | null>(null)

const {
  activeIndex,
  pendingIndex,
  scrollProgress,
  mountedIndices,
  isScrollLocked,
  scrollToIndex
} = useScrollSnapTabs({
  containerRef,
  tabs: APP_NAV_TABS,
  getCurrentPath: () => route.path,
  onTabSettled: (path) => {
    if (normalizeNavPath(route.path) !== normalizeNavPath(path)) {
      return router.replace(path)
    }
  }
})

watch(
  pendingIndex,
  value => emit('update:pendingIndex', value),
  { immediate: true }
)

watch(
  scrollProgress,
  value => emit('update:scrollProgress', value),
  { immediate: true }
)

watch(
  () => route.path,
  (newPath) => {
    const nextIdx = getTabIndex(newPath, APP_NAV_TABS)
    if (nextIdx !== -1 && nextIdx !== activeIndex.value) {
      scrollToIndex(nextIdx)
    }
  }
)

const scrollToPath = (path: string, behavior?: ScrollBehavior): void => {
  const idx = getTabIndex(path, APP_NAV_TABS)
  if (idx === -1) return
  scrollToIndex(idx, behavior)
  if (normalizeNavPath(route.path) !== normalizeNavPath(path)) {
    void router.push(path)
  }
}

defineExpose({
  scrollToPath
})
</script>

<template>
  <div
    ref="containerRef"
    role="region"
    aria-label="Vistas principales"
    tabindex="0"
    class="mobile-tab-pager"
    :class="{ 'is-scroll-locked': isScrollLocked }"
  >
    <section
      v-for="(tab, index) in APP_NAV_TABS"
      :key="tab.to"
      :data-tab-index="index"
      :data-tab-path="tab.to"
      class="mobile-tab-slide"
      :aria-label="tab.label"
      :aria-hidden="index !== activeIndex ? 'true' : undefined"
      :inert="index !== activeIndex"
    >
      <div class="w-full min-w-0 container mx-auto px-3 sm:px-4 pt-5 pb-[calc(5.5rem+env(safe-area-inset-bottom))] max-w-6xl">
        <component :is="TAB_COMPONENTS[index]" v-if="mountedIndices.has(index)" />
      </div>
    </section>
  </div>
</template>
