<script setup lang="ts">
const links = [
  {
    label: 'Inicio',
    icon: 'i-heroicons-home',
    to: '/'
  },
  {
    label: 'Boletos',
    icon: 'i-heroicons-ticket',
    to: '/tickets'
  },
  {
    label: 'Sorteos',
    icon: 'i-heroicons-clipboard-document-check',
    to: '/sorteos'
  },
  {
    label: 'Estadísticas',
    icon: 'i-heroicons-chart-bar',
    to: '/statistics'
  },
  {
    label: 'Ajustes',
    icon: 'i-heroicons-cog-6-tooth',
    to: '/settings'
  }
]

const { public: { appVersion, appReleaseDate } } = useRuntimeConfig()
const isChangelogOpen = ref(false)
</script>

<template>
  <div class="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors">
    <!-- Header -->
    <AppHeader />

    <!-- Main Content -->
    <main class="flex-1 container mx-auto px-4 py-6 mb-20 md:mb-8 max-w-6xl">
      <slot />
    </main>

    <!-- Bottom Nav (Mobile) -->
    <AppBottomNav class="md:hidden" :links="links" />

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
