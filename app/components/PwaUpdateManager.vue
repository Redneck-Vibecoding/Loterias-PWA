<script setup lang="ts">
const { $pwa } = useNuxtApp()
const toast = useToast()
const { t } = useI18n()
const swUpdateAvailable = useState<boolean>('swUpdateAvailable', () => false)
const swUpdateTrigger = useState<(() => void) | null>('swUpdateTrigger', () => null)

let hasNotifiedUpdate = false

const refreshApp = () => {
  if ($pwa?.updateServiceWorker) {
    $pwa.updateServiceWorker()
    return
  }
  swUpdateTrigger.value?.()
}

const notifyUpdateAvailable = () => {
  if (hasNotifiedUpdate) return
  hasNotifiedUpdate = true
  toast.add({
    title: t('components.pwa.update_available'),
    description: t('components.pwa.new_version', { version: '' }),
    icon: 'i-heroicons-arrow-path',
    color: 'primary',
    duration: 0,
    actions: [{
      label: t('components.pwa.update_now'),
      icon: 'i-lucide-refresh-cw',
      onClick: refreshApp
    }]
  } as any) // eslint-disable-line @typescript-eslint/no-explicit-any
}

onMounted(() => {
  if ($pwa) {
    // Watch for offline ready state
    watch(() => $pwa.offlineReady, (ready) => {
      if (ready) {
        toast.add({
          title: 'App disponible sin conexión',
          description: 'La aplicación se ha descargado y ya puedes usarla sin internet.',
          icon: 'i-heroicons-check-circle',
          color: 'success',
          duration: 5000
        } as any) // eslint-disable-line @typescript-eslint/no-explicit-any
      }
    }, { immediate: true })

    // Watch for update available from @vite-pwa/nuxt
    watch(() => Boolean($pwa.needRefresh), (needRefresh) => {
      if (needRefresh) {
        notifyUpdateAvailable()
      }
    }, { immediate: true })
  }

  // Watch for update available detected by pwa-update.client.ts
  watch(swUpdateAvailable, (available) => {
    if (available) {
      notifyUpdateAvailable()
    }
  }, { immediate: true })
})
</script>

<template>
  <div />
</template>
