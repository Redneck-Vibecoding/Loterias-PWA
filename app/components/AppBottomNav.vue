<script setup lang="ts">
import { computed } from 'vue'
import type { AppNavTab } from '~/utils/navigationTabs'

const props = defineProps<{
  links: readonly AppNavTab[]
  activeIndex?: number | null
  scrollProgress?: number | null
  onNavigate?: (to: string) => unknown
}>()

const hasSlidingIndicator = computed(() => (
  props.links.length > 0 &&
  typeof props.scrollProgress === 'number' &&
  Number.isFinite(props.scrollProgress)
))

const indicatorStyle = computed(() => {
  if (!hasSlidingIndicator.value) return {}
  const maxIdx = Math.max(0, props.links.length - 1)
  const clamped = Math.min(maxIdx, Math.max(0, props.scrollProgress as number))
  return {
    width: `${100 / props.links.length}%`,
    transform: `translateX(${clamped * 100}%)`
  }
})

const handleLinkClick = (event: MouseEvent, to: string): void => {
  if (!props.onNavigate) return
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
    return
  }
  event.preventDefault()
  void props.onNavigate(to)
}
</script>

<template>
  <nav
    aria-label="Navegación principal"
    class="fixed bottom-0 left-0 right-0 w-full max-w-full bg-white/95 dark:bg-gray-900/95 backdrop-blur-md border-t border-gray-200 dark:border-gray-800 z-50 pb-safe"
  >
    <div
      v-if="hasSlidingIndicator"
      data-testid="bottom-nav-indicator"
      class="pointer-events-none absolute top-0 left-0 h-0.5 bg-brand-600 dark:bg-brand-400 transition-none"
      :style="indicatorStyle"
      aria-hidden="true"
    />
    <div class="flex justify-around items-center h-16 w-full max-w-full">
      <NuxtLink
        v-for="(link, index) in links"
        :key="link.to"
        :to="link.to"
        class="flex flex-col items-center justify-center flex-1 min-w-0 px-1 h-full text-center transition-colors"
        :class="activeIndex != null
          ? (index === activeIndex
            ? 'text-brand-600 dark:text-brand-400 font-bold'
            : 'text-gray-500 dark:text-gray-400 hover:text-brand-600 dark:hover:text-brand-400')
          : 'text-gray-500 dark:text-gray-400 hover:text-brand-600 dark:hover:text-brand-400'"
        :active-class="activeIndex == null ? 'text-brand-600 dark:text-brand-400 font-bold' : ''"
        :aria-current="activeIndex != null && index === activeIndex ? 'page' : undefined"
        @click="handleLinkClick($event, link.to)"
      >
        <UIcon :name="link.icon" class="size-5 mb-1 shrink-0" />
        <span class="text-[11px] font-semibold truncate max-w-full">{{ link.label }}</span>
      </NuxtLink>
    </div>
  </nav>
</template>

<style scoped>
.pb-safe {
  padding-bottom: env(safe-area-inset-bottom);
}
</style>
