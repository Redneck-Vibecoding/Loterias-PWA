<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useSharedDriveSync } from '~/composables/useSharedDriveSync'
import { useLotteryStore } from '~/stores/lottery'
import { formatSharedSyncSummary } from '~/utils/googleDriveSync'
import {
  closeTopLayerDialog,
  isPointerOutsideDialog,
  supportsDialogClosedBy,
  supportsTopLayerExit
} from '~/utils/topLayerDialog'

const lotteryStore = useLotteryStore()
const toast = useToast()
const route = typeof useRoute === 'function' ? useRoute() : null

const {
  isAuthorizing,
  isSyncing,
  needsReconnect,
  needsPickerAuthorization,
  startupReconnectPromptEnabled,
  startupReconnectPromptLoaded,
  startupReconnectPromptDismissed,
  lastError,
  pendingInvite,
  isConnected,
  syncSettings,
  isConfigured,
  isLinked,
  loadStartupReconnectPromptPreference,
  setStartupReconnectPromptEnabled,
  dismissStartupReconnectPrompt,
  preloadGoogleAuth,
  syncNow
} = useSharedDriveSync()

const dialogRef = ref<HTMLDialogElement | null>(null)
const titleId = useId()
const isOnline = ref(typeof navigator === 'undefined' ? true : navigator.onLine !== false)
const isConnectingAndSyncing = ref(false)
const dontShowOnStartup = ref(false)
let pressedOutside = false

const hasInviteQuery = computed(() => {
  const query = route?.query
  if (!query) return false
  return Boolean(query.driveFileId || query.driveClientId)
})

const shouldAutoOpen = computed(() =>
  lotteryStore.isLoaded
  && startupReconnectPromptLoaded.value
  && startupReconnectPromptEnabled.value
  && !startupReconnectPromptDismissed.value
  && isLinked.value
  && syncSettings.value.enabled
  && isConfigured.value
  && needsReconnect.value
  && !isConnected.value
  && !pendingInvite.value
  && !hasInviteQuery.value
  && isOnline.value
)

const displayFileName = computed(() =>
  syncSettings.value.fileName?.trim() || 'lotocontrol-compartidos.json'
)

const persistDontShowIfChecked = () => {
  if (!dontShowOnStartup.value) return
  dontShowOnStartup.value = false
  void setStartupReconnectPromptEnabled(false)
}

const openDialog = () => {
  const dialog = dialogRef.value
  if (!dialog || dialog.open) return

  dontShowOnStartup.value = false
  dialog.removeAttribute('data-closing')
  if (typeof dialog.showModal === 'function') {
    dialog.showModal()
  }
  void preloadGoogleAuth()
}

const handleOnlineStatusChange = () => {
  isOnline.value = typeof navigator === 'undefined' ? true : navigator.onLine !== false
}

onMounted(() => {
  void loadStartupReconnectPromptPreference()
  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleOnlineStatusChange)
    window.addEventListener('offline', handleOnlineStatusChange)
  }
  if (shouldAutoOpen.value) {
    openDialog()
  }
})

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('online', handleOnlineStatusChange)
    window.removeEventListener('offline', handleOnlineStatusChange)
  }
})

watch(shouldAutoOpen, (open) => {
  if (open) {
    openDialog()
  }
})

watch([isConnected, isLinked], ([connected, linked]) => {
  const dialog = dialogRef.value
  if ((connected || !linked) && !isConnectingAndSyncing.value && dialog?.open) {
    void closeTopLayerDialog(dialog)
  }
})

const handleConnectAndSync = async () => {
  if (isConnectingAndSyncing.value || isSyncing.value || isAuthorizing.value) return
  isConnectingAndSyncing.value = true
  try {
    // Launch auth/sync immediately within the click gesture so Safari/iOS keeps transient activation
    const summary = await syncNow({ interactiveAuth: true })
    if (!summary) return

    persistDontShowIfChecked()
    dismissStartupReconnectPrompt()

    const formatted = formatSharedSyncSummary(summary)
    toast.add({
      title: formatted.title,
      description: formatted.description,
      color: 'success',
      icon: 'i-heroicons-check-circle'
    })

    const dialog = dialogRef.value
    if (dialog?.open) {
      void closeTopLayerDialog(dialog)
    }
  } finally {
    isConnectingAndSyncing.value = false
  }
}

const handleOpenSettings = () => {
  persistDontShowIfChecked()
  dismissStartupReconnectPrompt()
  const dialog = dialogRef.value
  if (dialog?.open) {
    void closeTopLayerDialog(dialog)
  }
  void navigateTo('/settings')
}

const handleCloseClick = () => {
  const dialog = dialogRef.value
  if (!dialog || !dialog.open) {
    persistDontShowIfChecked()
    dismissStartupReconnectPrompt()
    return
  }
  void closeTopLayerDialog(dialog)
}

const handleCancel = (event: Event) => {
  const dialog = dialogRef.value
  if (!dialog) return
  if (!supportsTopLayerExit()) {
    event.preventDefault()
    void closeTopLayerDialog(dialog)
  }
}

const handleClose = () => {
  const dialog = dialogRef.value
  if (dialog) {
    dialog.returnValue = ''
  }
  pressedOutside = false
  persistDontShowIfChecked()
  dismissStartupReconnectPrompt()
}

const handlePointerDown = (event: PointerEvent) => {
  const dialog = dialogRef.value
  if (!dialog || !dialog.open || supportsDialogClosedBy()) {
    pressedOutside = false
    return
  }
  pressedOutside = isPointerOutsideDialog(event, dialog)
}

const handlePointerUp = (event: PointerEvent) => {
  const dialog = dialogRef.value
  const startedOutside = pressedOutside
  pressedOutside = false
  if (!dialog || !dialog.open || supportsDialogClosedBy()) return
  if (startedOutside && isPointerOutsideDialog(event, dialog)) {
    void closeTopLayerDialog(dialog)
  }
}
</script>

<template>
  <dialog
    ref="dialogRef"
    class="drive-reconnect-dialog"
    closedby="any"
    :aria-labelledby="titleId"
    @cancel="handleCancel"
    @close="handleClose"
    @pointerdown="handlePointerDown"
    @pointerup="handlePointerUp"
  >
    <div class="rounded-3xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[min(85dvh,44rem)] overflow-hidden">
      <!-- Header -->
      <div class="bg-gradient-to-r from-brand-700 via-brand-600 to-brand-800 text-white px-5 py-4 flex items-start justify-between gap-3 shrink-0">
        <div class="flex items-start gap-3 min-w-0">
          <div class="size-10 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
            <UIcon name="i-heroicons-cloud" class="size-5 text-white" aria-hidden="true" />
          </div>
          <div class="min-w-0">
            <h1 :id="titleId" class="text-base sm:text-lg font-black tracking-tight leading-snug">
              Reconectar Google Drive
            </h1>
            <p class="text-xs text-blue-100 mt-0.5 truncate">
              Sincroniza tus boletos compartidos en un toque
            </p>
          </div>
        </div>
        <button
          type="button"
          class="size-8 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 flex items-center justify-center text-white shrink-0 cursor-pointer transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          aria-label="Cerrar"
          title="Cerrar"
          @click="handleCloseClick"
        >
          <UIcon name="i-heroicons-x-mark" class="size-4" aria-hidden="true" />
        </button>
      </div>

      <!-- Body -->
      <div class="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
        <div class="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 p-3.5 space-y-1.5 text-xs">
          <div class="flex items-center gap-2 text-slate-900 dark:text-white font-bold min-w-0">
            <UIcon name="i-heroicons-cloud" class="size-4 text-brand-600 dark:text-brand-400 shrink-0" aria-hidden="true" />
            <span class="truncate">{{ displayFileName }}</span>
          </div>
          <p v-if="syncSettings.userEmail" class="text-slate-600 dark:text-slate-300 truncate pl-6">
            Cuenta habitual: <strong class="font-semibold">{{ syncSettings.userEmail }}</strong>
          </p>
        </div>

        <div class="flex items-start gap-2 p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/60 text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
          <UIcon name="i-heroicons-shield-check" class="size-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Por seguridad, la sesión de Google solo permanece en memoria mientras la app está abierta (alcance mínimo <code class="font-mono text-[11px]">drive.file</code>).
          </span>
        </div>

        <!-- One-time Google Picker Authorization Notice -->
        <div
          v-if="needsPickerAuthorization"
          class="p-3.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/80 space-y-2.5"
        >
          <div class="flex items-start gap-2">
            <UIcon name="i-heroicons-folder-open" class="size-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
            <p class="text-xs text-amber-950 dark:text-amber-100 leading-relaxed">
              Este dispositivo necesita autorizar el archivo una única vez mediante Google Picker en Ajustes.
            </p>
          </div>
          <UButton
            color="warning"
            variant="solid"
            size="sm"
            icon="i-heroicons-cog-6-tooth"
            label="Ir a Ajustes"
            class="font-bold"
            @click="handleOpenSettings"
          />
        </div>

        <!-- Sync Error Alert -->
        <UAlert
          v-else-if="lastError"
          color="error"
          variant="soft"
          icon="i-heroicons-exclamation-triangle"
          title="No se pudo conectar o sincronizar"
          :description="lastError"
        />

        <!-- Per-device Opt-out Checkbox -->
        <label class="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none pt-1">
          <input
            v-model="dontShowOnStartup"
            type="checkbox"
            class="mt-0.5 size-4 rounded border-slate-300 dark:border-slate-600 text-brand-600 accent-brand-600 cursor-pointer"
          >
          <span>No mostrar automáticamente al iniciar en este dispositivo</span>
        </label>
      </div>

      <!-- Footer -->
      <div class="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 shrink-0">
        <UButton
          color="neutral"
          variant="outline"
          size="md"
          label="Ahora no"
          :disabled="isConnectingAndSyncing"
          @click="handleCloseClick"
        />
        <UButton
          color="primary"
          variant="solid"
          size="md"
          autofocus
          icon="i-logos-google-icon"
          label="Conectar y sincronizar"
          :loading="isConnectingAndSyncing || isSyncing || isAuthorizing"
          :disabled="!isConfigured"
          class="font-bold justify-center"
          @click="handleConnectAndSync"
        />
      </div>
    </div>
  </dialog>
</template>
