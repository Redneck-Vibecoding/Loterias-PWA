<script setup lang="ts">
import { useSharedDriveSync } from '~/composables/useSharedDriveSync'
import { formatSharedSyncSummary } from '~/utils/googleDriveSync'
import { DEFAULT_GITHUB_PAGES_URL, getAppShareUrl, shareApp } from '~/utils/shareApp'

const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const toast = useToast()

const {
  isAuthorizing,
  isSyncing,
  isDiscovering,
  isInviting,
  isPickingFile,
  needsReconnect,
  needsPickerAuthorization,
  hasPendingLocalChanges,
  startupReconnectPromptEnabled,
  lastError,
  lastSummary,
  discoveredFiles,
  collaborators,
  pendingInvite,
  isConnected,
  syncSettings,
  builtInClientId,
  builtInApiKey,
  isConfigured,
  isPickerConfigured,
  isLinked,
  sharedTicketCount,
  driveFileWebUrl,
  restoreSession,
  loadStartupReconnectPromptPreference,
  setStartupReconnectPromptEnabled,
  saveClientId,
  saveApiKey,
  setIncludePhotos,
  connectGoogle,
  disconnectGoogle,
  createAndLinkSharedFile,
  pickAndLinkSharedFile,
  discoverSharedFiles,
  linkSharedFile,
  unlinkSharedFile,
  refreshCollaborators,
  inviteCollaborator,
  syncNow,
  getInviteUrl,
  inspectInviteFromQuery,
  confirmPendingInvite,
  dismissPendingInvite
} = useSharedDriveSync()

// Local UI form and interaction state
const clientIdInput = ref('')
const showCustomClientId = ref(false)
const apiKeyInput = ref('')
const showCustomApiKey = ref(false)
const manualFileInput = ref('')
const inviteEmailInput = ref('')
const isCreatingFile = ref(false)
const linkingFileId = ref<string | null>(null)
const isLinkingManual = ref(false)
const isSharingInvite = ref(false)
const isRefreshingCollaborators = ref(false)
const isConfirmingInvite = ref(false)
const hasDiscoveredOnce = ref(false)
const inviteBannerVisible = ref(false)

watch(
  () => syncSettings.value.clientId,
  (nextClientId) => {
    clientIdInput.value = nextClientId || ''
  },
  { immediate: true }
)

watch(
  () => syncSettings.value.apiKey,
  (nextApiKey) => {
    apiKeyInput.value = nextApiKey || ''
  },
  { immediate: true }
)

const connectionBadge = computed(() => {
  if (isConnected.value) {
    return { label: 'Conectado', color: 'success' as const }
  }
  if (needsReconnect.value) {
    return { label: 'Sesión caducada', color: 'warning' as const }
  }
  return { label: 'Sin conectar', color: 'neutral' as const }
})

const sharedCountLabel = computed(() => {
  const count = sharedTicketCount.value
  return count === 1 ? '1 boleto compartido' : `${count} boletos compartidos`
})

const shortFileId = computed(() => {
  const id = syncSettings.value.fileId
  if (!id) return ''
  if (id.length <= 18) return id
  return `${id.slice(0, 8)}…${id.slice(-6)}`
})

const formatSyncTimestamp = (iso?: string): string => {
  if (!iso) return 'Nunca'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Nunca'
  return new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'short',
    timeStyle: 'short'
  }).format(date)
}

const formatCollaboratorRole = (role: string): string => {
  switch (role) {
    case 'owner':
      return 'Propietario'
    case 'writer':
      return 'Editor'
    case 'commenter':
      return 'Comentarista'
    case 'reader':
      return 'Lector'
    default:
      return role
  }
}

const formatSyncSummaryDescription = formatSharedSyncSummary

onMounted(async () => {
  restoreSession()
  void loadStartupReconnectPromptPreference()

  const { found } = inspectInviteFromQuery(route.query as Record<string, unknown>)
  if (found) {
    // Strip invite query params immediately without applying settings automatically
    await navigateTo('/settings', { replace: true })
  }

  if (isConnected.value && isLinked.value) {
    void refreshCollaborators()
  }
})

const handleConfirmPendingInvite = async () => {
  if (isConfirmingInvite.value || !pendingInvite.value) return
  isConfirmingInvite.value = true
  try {
    const result = await confirmPendingInvite()
    if (!result.applied) return

    clientIdInput.value = syncSettings.value.clientId || ''
    inviteBannerVisible.value = !isConnected.value && Boolean(result.fileId)

    toast.add({
      title: 'Invitación aplicada',
      description: result.fileId
        ? (isConnected.value
            ? 'Archivo vinculado. Sincronizando los boletos compartidos…'
            : 'Archivo vinculado. Pulsa «Conectar con Google» para completar la sincronización.')
        : 'Configuración de Google OAuth actualizada correctamente.',
      color: 'success',
      icon: 'i-heroicons-check-circle'
    })

    if (isConnected.value && isLinked.value) {
      await handleSyncNow(false)
      void refreshCollaborators()
    }
  } finally {
    isConfirmingInvite.value = false
  }
}

const handleDismissPendingInvite = () => {
  dismissPendingInvite()
  toast.add({
    title: 'Invitación descartada',
    description: 'No se ha modificado tu configuración actual de Google Drive.',
    color: 'neutral',
    icon: 'i-heroicons-information-circle'
  })
}

const handleSaveClientId = async () => {
  const trimmed = clientIdInput.value.trim()
  const ok = await saveClientId(trimmed)
  if (!ok) {
    toast.add({
      title: 'Client ID no válido',
      description: lastError.value || 'El Client ID de Google OAuth no tiene un formato válido.',
      color: 'error',
      icon: 'i-heroicons-exclamation-triangle'
    })
    return
  }

  toast.add({
    title: trimmed ? 'Client ID guardado' : 'Client ID borrado',
    description: trimmed
      ? 'Ya puedes conectar tu cuenta de Google para sincronizar boletos compartidos.'
      : 'Se usará la configuración predeterminada de la aplicación.',
    color: 'success',
    icon: 'i-heroicons-check-circle'
  })
}

const handleClearCustomClientId = async () => {
  clientIdInput.value = ''
  await saveClientId('')
  showCustomClientId.value = false
  toast.add({
    title: 'Client ID restablecido',
    description: 'Se vuelve a usar el OAuth configurado en la aplicación.',
    color: 'info'
  })
}

const handleSaveApiKey = async () => {
  const trimmed = apiKeyInput.value.trim()
  const ok = await saveApiKey(trimmed)
  if (!ok) {
    toast.add({
      title: 'API Key no válida',
      description: lastError.value || 'La API Key de Google Picker no tiene un formato válido.',
      color: 'error',
      icon: 'i-heroicons-exclamation-triangle'
    })
    return
  }

  toast.add({
    title: trimmed ? 'API Key guardada' : 'API Key borrada',
    description: trimmed
      ? 'Google Picker está listo para seleccionar y autorizar archivos compartidos.'
      : (builtInApiKey.value
          ? 'Se usará la Google Picker API Key configurada en la aplicación.'
          : 'Se ha eliminado la API Key de Google Picker de este dispositivo.'),
    color: 'success',
    icon: 'i-heroicons-check-circle'
  })
}

const handleClearCustomApiKey = async () => {
  apiKeyInput.value = ''
  await saveApiKey('')
  showCustomApiKey.value = false
  toast.add({
    title: 'API Key restablecida',
    description: 'Se vuelve a usar la Google Picker API Key configurada en la aplicación.',
    color: 'info'
  })
}

const handleSyncNow = async (interactiveAuth = true) => {
  const summary = await syncNow({ interactiveAuth })
  if (!summary) {
    toast.add({
      title: needsPickerAuthorization.value
        ? 'Autorización necesaria con Google Picker'
        : 'Error al sincronizar',
      description: lastError.value || 'No se pudo sincronizar con Google Drive.',
      color: needsPickerAuthorization.value ? 'warning' : 'error',
      icon: needsPickerAuthorization.value ? 'i-heroicons-folder-open' : 'i-heroicons-exclamation-triangle'
    })
    return
  }

  inviteBannerVisible.value = false
  const formatted = formatSyncSummaryDescription(summary)
  toast.add({
    title: formatted.title,
    description: formatted.description,
    color: 'success',
    icon: 'i-heroicons-check-circle'
  })

  if (isConnected.value && collaborators.value.length === 0) {
    void refreshCollaborators()
  }
}

const handleConnectGoogle = async () => {
  const connected = await connectGoogle()
  if (!connected) {
    if (lastError.value) {
      toast.add({
        title: 'No se pudo conectar',
        description: lastError.value,
        color: 'error',
        icon: 'i-heroicons-exclamation-triangle'
      })
    }
    return
  }

  toast.add({
    title: 'Conectado con Google',
    description: syncSettings.value.userEmail || 'Sesión iniciada correctamente.',
    color: 'success',
    icon: 'i-heroicons-check-circle'
  })

  if (isLinked.value) {
    void refreshCollaborators()
    if (inviteBannerVisible.value || !syncSettings.value.lastSyncedAt) {
      await handleSyncNow(false)
    }
  }
}

const handleDisconnectGoogle = async () => {
  await disconnectGoogle()
  toast.add({
    title: 'Sesión cerrada',
    description: 'Se ha desconectado tu cuenta de Google en este dispositivo.',
    color: 'info'
  })
}

const handleCreateSharedFile = async () => {
  if (isCreatingFile.value) return
  isCreatingFile.value = true
  try {
    const metadata = await createAndLinkSharedFile('lotocontrol-compartidos.json')
    if (!metadata) {
      toast.add({
        title: 'No se pudo crear el archivo',
        description: lastError.value || 'Error al crear el archivo en Google Drive.',
        color: 'error',
        icon: 'i-heroicons-exclamation-triangle'
      })
      return
    }

    void refreshCollaborators()
    toast.add({
      title: 'Archivo compartido creado',
      description: `Se ha creado y vinculado «${metadata.name}» en tu Google Drive.`,
      color: 'success',
      icon: 'i-heroicons-check-circle'
    })
  } finally {
    isCreatingFile.value = false
  }
}

const handlePickSharedFile = async () => {
  if (isPickingFile.value) return
  const linked = await pickAndLinkSharedFile()
  if (!linked) {
    if (lastError.value) {
      toast.add({
        title: 'No se pudo vincular el archivo',
        description: lastError.value,
        color: 'error',
        icon: 'i-heroicons-exclamation-triangle'
      })
    }
    return
  }

  inviteBannerVisible.value = false
  const syncSummary = lastSummary.value
  const formatted = syncSummary ? formatSyncSummaryDescription(syncSummary) : null
  toast.add({
    title: 'Archivo autorizado y vinculado',
    description: formatted ? formatted.description : 'Archivo compartido vinculado y sincronizado correctamente.',
    color: 'success',
    icon: 'i-heroicons-check-circle'
  })

  void refreshCollaborators()
}

const handleDiscoverFiles = async () => {
  hasDiscoveredOnce.value = true
  const files = await discoverSharedFiles()
  if (lastError.value) {
    toast.add({
      title: 'Error al buscar archivos',
      description: lastError.value,
      color: 'error',
      icon: 'i-heroicons-exclamation-triangle'
    })
    return
  }

  if (files.length === 0) {
    toast.add({
      title: 'Sin archivos ya autorizados',
      description: 'No se encontraron archivos de LotoControl ya autorizados. Usa Google Picker para elegir un archivo compartido contigo.',
      color: 'neutral'
    })
  }
}

const handleLinkDiscoveredFile = async (fileId: string) => {
  linkingFileId.value = fileId
  try {
    const linked = await linkSharedFile(fileId)
    if (!linked) {
      toast.add({
        title: 'No se pudo vincular',
        description: lastError.value || 'Comprueba que tienes acceso al archivo en Google Drive.',
        color: 'error',
        icon: 'i-heroicons-exclamation-triangle'
      })
      return
    }

    const syncSummary = lastSummary.value
    const formatted = syncSummary ? formatSyncSummaryDescription(syncSummary) : null
    toast.add({
      title: 'Archivo vinculado',
      description: formatted ? formatted.description : 'Archivo compartido vinculado correctamente.',
      color: 'success',
      icon: 'i-heroicons-check-circle'
    })

    void refreshCollaborators()
  } finally {
    linkingFileId.value = null
  }
}

const handleLinkManualFile = async () => {
  const input = manualFileInput.value.trim()
  if (!input || isLinkingManual.value) return

  isLinkingManual.value = true
  try {
    const linked = await linkSharedFile(input)
    if (!linked) {
      toast.add({
        title: 'No se pudo vincular',
        description: lastError.value || 'El enlace o ID no es válido o no tienes permisos sobre el archivo.',
        color: 'error',
        icon: 'i-heroicons-exclamation-triangle'
      })
      return
    }

    manualFileInput.value = ''
    const syncSummary = lastSummary.value
    const formatted = syncSummary ? formatSyncSummaryDescription(syncSummary) : null
    toast.add({
      title: 'Archivo vinculado',
      description: formatted ? formatted.description : 'Archivo compartido vinculado correctamente.',
      color: 'success',
      icon: 'i-heroicons-check-circle'
    })

    void refreshCollaborators()
  } finally {
    isLinkingManual.value = false
  }
}

const handleShareInviteLink = async () => {
  if (isSharingInvite.value) return
  isSharingInvite.value = true
  try {
    const baseURL = (runtimeConfig.app?.baseURL as string) || '/'
    const appBaseUrl = getAppShareUrl(baseURL, DEFAULT_GITHUB_PAGES_URL)
    const inviteUrl = getInviteUrl(appBaseUrl)

    if (!inviteUrl) {
      toast.add({
        title: 'Enlace no disponible',
        description: 'Vincula primero un archivo compartido de Google Drive.',
        color: 'warning'
      })
      return
    }

    const outcome = await shareApp({
      title: 'Boletos compartidos · LotoControl',
      text: 'Únete a nuestro grupo de boletos compartidos en LotoControl',
      url: inviteUrl
    })

    if (outcome === 'shared') {
      toast.add({
        title: 'Enlace de invitación compartido',
        color: 'success',
        icon: 'i-heroicons-check-circle'
      })
    } else if (outcome === 'copied') {
      toast.add({
        title: 'Enlace copiado al portapapeles',
        description: 'Envíaselo a los demás miembros del grupo tras invitar su Gmail.',
        color: 'success',
        icon: 'i-heroicons-check-circle'
      })
    } else if (outcome === 'failed') {
      toast.add({
        title: 'Enlace de invitación',
        description: inviteUrl,
        color: 'neutral'
      })
    }
  } finally {
    isSharingInvite.value = false
  }
}

const handleInviteCollaborator = async () => {
  const email = inviteEmailInput.value.trim()
  if (!email || !email.includes('@')) {
    toast.add({
      title: 'Correo no válido',
      description: 'Introduce una dirección de Gmail válida para enviar la invitación.',
      color: 'warning'
    })
    return
  }

  const invited = await inviteCollaborator(email)
  if (!invited) {
    toast.add({
      title: 'Error al invitar',
      description: lastError.value || 'No se pudo compartir el archivo con ese correo.',
      color: 'error',
      icon: 'i-heroicons-exclamation-triangle'
    })
    return
  }

  inviteEmailInput.value = ''
  toast.add({
    title: 'Colaborador invitado',
    description: `${email} ya tiene permiso de Editor sobre el archivo compartido.`,
    color: 'success',
    icon: 'i-heroicons-check-circle'
  })
}

const handleRefreshCollaborators = async () => {
  if (isRefreshingCollaborators.value) return
  isRefreshingCollaborators.value = true
  try {
    await refreshCollaborators()
  } finally {
    isRefreshingCollaborators.value = false
  }
}

const handleToggleIncludePhotos = async () => {
  await setIncludePhotos(!syncSettings.value.includePhotos)
}

const handleToggleStartupReconnectPrompt = async () => {
  await setStartupReconnectPromptEnabled(!startupReconnectPromptEnabled.value)
}

const handleUnlinkFile = async () => {
  if (!confirm('¿Desvincular este archivo compartido de Google Drive? Tus boletos locales NO se eliminarán de este dispositivo.')) {
    return
  }

  await unlinkSharedFile()
  inviteBannerVisible.value = false
  toast.add({
    title: 'Archivo desvinculado',
    description: 'Tus boletos locales se mantienen intactos en este dispositivo.',
    color: 'info'
  })
}
</script>

<template>
  <div class="rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-5 sm:p-6 shadow-xs space-y-5">
    <!-- Card Header -->
    <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div class="flex items-start gap-3">
        <div class="relative size-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-900/60 flex items-center justify-center shrink-0">
          <UIcon name="i-logos-google-icon" class="size-5" />
          <span class="absolute -bottom-1 -right-1 size-4 rounded-full bg-indigo-600 text-white flex items-center justify-center ring-2 ring-white dark:ring-gray-900">
            <UIcon name="i-heroicons-user-group" class="size-2.5" />
          </span>
        </div>

        <div class="min-w-0">
          <h2 class="text-base font-bold text-gray-900 dark:text-white leading-tight">
            Sincronización Compartida (Google Drive)
          </h2>
          <p class="text-xs text-gray-500 dark:text-gray-400 mt-0.5 leading-relaxed">
            Comparte boletos de peñas, familia o amigos entre 2 o más usuarios. Los boletos no marcados como compartidos permanecen siempre privados en este dispositivo.
          </p>
        </div>
      </div>

      <!-- Status & Shared Count Badges -->
      <div class="flex flex-wrap items-center gap-1.5 shrink-0">
        <UBadge
          :label="connectionBadge.label"
          :color="connectionBadge.color"
          variant="soft"
          size="sm"
          class="font-semibold"
        />
        <UBadge
          :label="sharedCountLabel"
          color="primary"
          variant="subtle"
          size="sm"
          icon="i-heroicons-user-group"
          class="font-semibold"
        />
        <UBadge
          v-if="isLinked && hasPendingLocalChanges"
          label="Cambios pendientes"
          color="warning"
          variant="outline"
          size="sm"
          class="font-semibold"
        />
      </div>
    </div>

    <!-- Pending Invite Confirmation Panel -->
    <div
      v-if="pendingInvite"
      class="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/25 border-2 border-amber-300 dark:border-amber-700/80 space-y-3"
    >
      <div class="flex items-start gap-2.5">
        <UIcon
          name="i-heroicons-user-group"
          class="size-5 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5"
        />
        <div class="min-w-0 space-y-1">
          <h3 class="text-sm font-bold text-gray-900 dark:text-white leading-tight">
            Invitación de grupo pendiente de confirmar
          </h3>
          <p class="text-xs text-gray-700 dark:text-gray-300 leading-relaxed">
            Revisa los datos del enlace recibido antes de vincular este grupo a tu cuenta de Google Drive.
          </p>
        </div>
      </div>

      <!-- Incoming Invite Parameters -->
      <div class="p-3 rounded-xl bg-white dark:bg-gray-900 border border-amber-200/80 dark:border-amber-800/60 space-y-2 text-xs">
        <div v-if="pendingInvite.fileId" class="space-y-0.5">
          <span class="block text-[11px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            ID de archivo compartido
          </span>
          <code class="block font-mono text-[11px] text-gray-900 dark:text-gray-100 break-all">
            {{ pendingInvite.fileId }}
          </code>
        </div>

        <div v-if="pendingInvite.clientId" class="space-y-0.5">
          <span class="block text-[11px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            Client ID de Google OAuth
            <span
              v-if="pendingInvite.replacesExistingClientId"
              class="normal-case font-medium text-amber-700 dark:text-amber-300"
            >
              (sustituirá tu Client ID actual)
            </span>
          </span>
          <code class="block font-mono text-[11px] text-gray-900 dark:text-gray-100 break-all">
            {{ pendingInvite.clientId }}
          </code>
        </div>
      </div>

      <!-- Explicit Security Warnings -->
      <div
        v-if="pendingInvite.replacesExistingFile"
        class="flex items-start gap-2 p-2.5 rounded-xl bg-amber-100/90 dark:bg-amber-900/40 border border-amber-300 dark:border-amber-700/70 text-xs text-amber-900 dark:text-amber-200"
      >
        <UIcon name="i-heroicons-exclamation-triangle" class="size-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" />
        <span>Ya tienes otro archivo vinculado. Si aceptas, se sustituirá por este archivo.</span>
      </div>

      <div
        v-if="pendingInvite.clientId"
        class="flex items-start gap-2 p-2.5 rounded-xl bg-amber-100/90 dark:bg-amber-900/40 border border-amber-300 dark:border-amber-700/70 text-xs text-amber-900 dark:text-amber-200"
      >
        <UIcon name="i-heroicons-exclamation-triangle" class="size-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" />
        <span>Acepta este Client ID solo si confías en la persona que te envió el enlace.</span>
      </div>

      <!-- Built-in Client ID Preserved Note -->
      <p
        v-if="pendingInvite.clientIdIgnoredBecauseBuiltIn"
        class="flex items-start gap-1.5 text-[11px] text-gray-600 dark:text-gray-400"
      >
        <UIcon name="i-heroicons-information-circle" class="size-4 shrink-0 mt-0.5 text-gray-500 dark:text-gray-400" />
        <span>El enlace incluía un Client ID personalizado, pero se mantendrá el Client ID integrado de la aplicación.</span>
      </p>

      <!-- Confirmation Actions -->
      <div class="flex flex-wrap items-center gap-2 pt-1">
        <UButton
          color="primary"
          size="sm"
          icon="i-heroicons-check"
          label="Aceptar y vincular"
          :loading="isConfirmingInvite"
          class="font-bold"
          @click="handleConfirmPendingInvite"
        />
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-x-mark"
          label="Ignorar"
          :disabled="isConfirmingInvite"
          @click="handleDismissPendingInvite"
        />
      </div>
    </div>

    <!-- Post-Acceptance Reminder Banner -->
    <UAlert
      v-if="inviteBannerVisible && !pendingInvite && !needsPickerAuthorization"
      color="info"
      variant="soft"
      icon="i-heroicons-user-group"
      title="Invitación aplicada"
      :description="isConnected
        ? 'Archivo compartido vinculado. Pulsa «Sincronizar ahora» para descargar los boletos compartidos.'
        : 'Archivo compartido vinculado. Pulsa «Conectar con Google» para completar la sincronización y descargar los boletos compartidos.'"
    />

    <!-- Global Error Alert (when not linked yet or general auth error) -->
    <UAlert
      v-if="lastError && !isLinked"
      color="error"
      variant="soft"
      icon="i-heroicons-exclamation-triangle"
      title="Aviso de Google Drive"
      :description="lastError"
    />

    <!-- 1. GOOGLE OAUTH & PICKER CONFIG -->
    <div class="p-4 rounded-2xl bg-gray-50 dark:bg-gray-800/40 border border-gray-200 dark:border-gray-800 space-y-3">
      <!-- Minimum-Privilege drive.file Shield Note -->
      <div class="flex items-start gap-2 p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/60 text-[11px] text-emerald-900 dark:text-emerald-200 leading-relaxed">
        <UIcon name="i-heroicons-shield-check" class="size-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
        <span>
          <strong>Permiso mínimo seguro (<code class="font-mono text-[10px]">drive.file</code>):</strong>
          LotoControl solo accede a los archivos creados por la app o elegidos en Google Picker; nunca al resto de tu Drive.
        </span>
      </div>

      <!-- Built-in Client ID present -->
      <template v-if="builtInClientId">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <UIcon name="i-heroicons-shield-check" class="size-4 shrink-0" />
            <span>OAuth configurado en la aplicación</span>
          </div>

          <button
            type="button"
            class="text-[11px] font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 inline-flex items-center gap-1 cursor-pointer"
            @click="showCustomClientId = !showCustomClientId"
          >
            <span>Usar Client ID propio (avanzado)</span>
            <UIcon
              :name="showCustomClientId ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
              class="size-3.5"
            />
          </button>
        </div>

        <div v-if="showCustomClientId" class="pt-2 border-t border-gray-200 dark:border-gray-700 space-y-2">
          <label class="block text-[11px] font-bold text-gray-600 dark:text-gray-300 uppercase tracking-wide">
            Google OAuth Web Client ID personalizado
          </label>
          <div class="flex flex-col sm:flex-row gap-2">
            <input
              v-model="clientIdInput"
              type="text"
              placeholder="1234567890-xxxx.apps.googleusercontent.com"
              class="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-xs font-mono text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
              @keyup.enter="handleSaveClientId"
            >
            <div class="flex items-center gap-2 shrink-0">
              <UButton
                color="primary"
                variant="subtle"
                size="sm"
                icon="i-heroicons-check"
                label="Guardar Client ID"
                @click="handleSaveClientId"
              />
              <UButton
                v-if="syncSettings.clientId"
                color="neutral"
                variant="ghost"
                size="sm"
                label="Usar el de la app"
                @click="handleClearCustomClientId"
              />
            </div>
          </div>
        </div>
      </template>

      <!-- No Built-in Client ID: manual config input -->
      <template v-else>
        <div class="space-y-1.5">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
            Google OAuth Web Client ID
          </label>
          <div class="flex flex-col sm:flex-row gap-2">
            <input
              v-model="clientIdInput"
              type="text"
              placeholder="1234567890-xxxx.apps.googleusercontent.com"
              class="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-xs font-mono text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
              @keyup.enter="handleSaveClientId"
            >
            <UButton
              color="primary"
              size="sm"
              icon="i-heroicons-check"
              label="Guardar Client ID"
              class="shrink-0"
              @click="handleSaveClientId"
            />
          </div>
          <p class="text-[11px] text-gray-500 dark:text-gray-400">
            Solo hace falta configurarlo una vez. También puedes definirlo en la variable <code class="font-mono text-[10px]">NUXT_PUBLIC_GOOGLE_CLIENT_ID</code>.
          </p>
        </div>
      </template>

      <!-- Google Picker API Key Config -->
      <div class="pt-3 border-t border-gray-200/80 dark:border-gray-700/80 space-y-2">
        <!-- Built-in API Key present -->
        <template v-if="builtInApiKey">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <UIcon name="i-heroicons-shield-check" class="size-4 shrink-0" />
              <span>Google Picker API Key configurada en la aplicación</span>
            </div>

            <button
              type="button"
              class="text-[11px] font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 inline-flex items-center gap-1 cursor-pointer"
              @click="showCustomApiKey = !showCustomApiKey"
            >
              <span>Usar API Key propia (avanzado)</span>
              <UIcon
                :name="showCustomApiKey ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
                class="size-3.5"
              />
            </button>
          </div>

          <div v-if="showCustomApiKey" class="pt-2 border-t border-gray-200 dark:border-gray-700 space-y-2">
            <label class="block text-[11px] font-bold text-gray-600 dark:text-gray-300 uppercase tracking-wide">
              Google Picker API Key personalizada
            </label>
            <div class="flex flex-col sm:flex-row gap-2">
              <input
                v-model="apiKeyInput"
                type="text"
                placeholder="AIza..."
                class="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-xs font-mono text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
                @keyup.enter="handleSaveApiKey"
              >
              <div class="flex items-center gap-2 shrink-0">
                <UButton
                  color="primary"
                  variant="subtle"
                  size="sm"
                  icon="i-heroicons-check"
                  label="Guardar API Key"
                  @click="handleSaveApiKey"
                />
                <UButton
                  v-if="syncSettings.apiKey"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  label="Usar la de la app"
                  @click="handleClearCustomApiKey"
                />
              </div>
            </div>
          </div>
        </template>

        <!-- No Built-in API Key: manual config input -->
        <template v-else>
          <div class="space-y-1.5">
            <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
              Google Picker API Key
            </label>
            <div class="flex flex-col sm:flex-row gap-2">
              <input
                v-model="apiKeyInput"
                type="text"
                placeholder="AIza..."
                class="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-xs font-mono text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
                @keyup.enter="handleSaveApiKey"
              >
              <UButton
                color="primary"
                size="sm"
                icon="i-heroicons-check"
                label="Guardar API Key"
                class="shrink-0"
                @click="handleSaveApiKey"
              />
            </div>
            <p class="text-[11px] text-gray-500 dark:text-gray-400">
              Opcional para el Usuario A (creador del archivo) y necesaria para que el Usuario B elija y autorice un archivo compartido bajo <code class="font-mono text-[10px]">drive.file</code>. También puedes definirla en la variable <code class="font-mono text-[10px]">NUXT_PUBLIC_GOOGLE_API_KEY</code>.
            </p>
          </div>
        </template>
      </div>

      <!-- Collapsible 5-Step Google Cloud Setup Guide -->
      <details class="group pt-1 border-t border-gray-200/80 dark:border-gray-700/80">
        <summary class="list-none flex items-center justify-between gap-2 text-xs font-bold text-brand-700 dark:text-brand-300 cursor-pointer py-1 select-none">
          <span class="inline-flex items-center gap-1.5">
            <UIcon name="i-heroicons-information-circle" class="size-4 shrink-0" />
            Guía rápida de configuración en Google Cloud (5 pasos)
          </span>
          <UIcon name="i-heroicons-chevron-down" class="size-4 shrink-0 transition-transform group-open:rotate-180" />
        </summary>

        <ol class="mt-2.5 space-y-2 text-xs text-gray-600 dark:text-gray-300 list-decimal list-inside leading-relaxed">
          <li>
            Crea un proyecto gratuito en <strong>Google Cloud Console</strong> y activa <strong>Google Drive API</strong> y <strong>Google Picker API</strong>.
          </li>
          <li>
            En <em>Pantalla de consentimiento OAuth</em>, elige tipo <strong>Externo</strong>, déjala en modo <strong>Pruebas (Testing)</strong> y añade los correos Gmail del grupo en <strong>Usuarios de prueba</strong> (hasta 100 cuentas, sin verificación de Google).
          </li>
          <li>
            En <em>Credenciales</em>, crea un <strong>ID de cliente de OAuth 2.0 (Aplicación web)</strong> y añade como <em>Origen de JavaScript autorizado</em> únicamente tu origen de producción:
            <code class="px-1.5 py-0.5 rounded bg-gray-200/70 dark:bg-gray-800 font-mono text-[11px]">https://redneck-vibecoding.github.io</code>.
            <strong>No añadas <code class="px-1.5 py-0.5 rounded bg-gray-200/70 dark:bg-gray-800 font-mono text-[11px]">http://localhost:3000</code> a tus credenciales de producción</strong>; si pruebas en local, usa un Client ID independiente para desarrollo.
          </li>
          <li>
            En <em>Credenciales</em>, crea una <strong>Clave de API (API Key)</strong>, restríngela por <strong>Referentes HTTP</strong> (<code class="px-1.5 py-0.5 rounded bg-gray-200/70 dark:bg-gray-800 font-mono text-[11px]">https://redneck-vibecoding.github.io/*</code>) y limita las APIs estrictamente a <strong>Google Picker API</strong>.
          </li>
          <li>
            Pega tanto el <strong>Client ID</strong> como la <strong>API Key</strong> arriba (o define <code class="px-1.5 py-0.5 rounded bg-gray-200/70 dark:bg-gray-800 font-mono text-[11px]">NUXT_PUBLIC_GOOGLE_CLIENT_ID</code> y <code class="px-1.5 py-0.5 rounded bg-gray-200/70 dark:bg-gray-800 font-mono text-[11px]">NUXT_PUBLIC_GOOGLE_API_KEY</code> en las variables del repositorio de GitHub).
          </li>
        </ol>
      </details>
    </div>

    <!-- 2. GOOGLE SESSION CONTROLS -->
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/60">
      <template v-if="!isConnected">
        <div class="space-y-0.5">
          <p class="text-xs font-bold text-gray-800 dark:text-gray-200">
            {{ needsReconnect ? 'Reconecta tu cuenta de Google' : 'Conecta tu cuenta de Google' }}
          </p>
          <p class="text-[11px] text-gray-500 dark:text-gray-400">
            {{ isConfigured
              ? 'Por seguridad, la sesión de Google solo se mantiene en memoria mientras la app está abierta y no se guarda en el navegador. Puedes reconectarla en un clic.'
              : 'Guarda primero un Client ID de Google OAuth arriba para habilitar el inicio de sesión.' }}
          </p>
        </div>

        <UButton
          color="primary"
          size="md"
          icon="i-logos-google-icon"
          label="Conectar con Google"
          :disabled="!isConfigured"
          :loading="isAuthorizing"
          class="font-bold shrink-0"
          @click="handleConnectGoogle"
        />
      </template>

      <template v-else>
        <div class="flex items-center gap-2.5 min-w-0">
          <span class="size-2.5 rounded-full bg-emerald-500 shrink-0" />
          <div class="min-w-0">
            <p class="text-xs font-bold text-gray-900 dark:text-white truncate">
              {{ syncSettings.userName || 'Cuenta de Google conectada' }}
            </p>
            <p v-if="syncSettings.userEmail" class="text-[11px] text-gray-500 dark:text-gray-400 truncate">
              {{ syncSettings.userEmail }}
            </p>
            <p class="text-[10px] text-gray-400 dark:text-gray-500">
              Por seguridad, esta sesión solo se mantiene en memoria mientras la app permanece abierta.
            </p>
          </div>
        </div>

        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-arrow-right-on-rectangle"
          label="Cerrar sesión"
          class="shrink-0"
          @click="handleDisconnectGoogle"
        />
      </template>
    </div>

    <!-- 3. FILE LINKING (CONNECTED & NOT LINKED YET) -->
    <div
      v-if="isConnected && !isLinked"
      class="p-4 rounded-2xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200/80 dark:border-indigo-900/60 space-y-4"
    >
      <div>
        <h3 class="text-xs font-bold uppercase tracking-wider text-indigo-900 dark:text-indigo-200">
          Vincular archivo compartido del grupo
        </h3>
        <p class="text-xs text-gray-600 dark:text-gray-300 mt-0.5">
          Crea un archivo nuevo en tu Drive si inicias el grupo, o selecciona con Google Picker uno que hayan compartido contigo para autorizarlo una sola vez.
        </p>
      </div>

      <!-- Primary Linking Actions -->
      <div class="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5">
        <UButton
          color="primary"
          size="sm"
          icon="i-heroicons-document-plus"
          label="Crear archivo compartido en mi Drive"
          :loading="isCreatingFile"
          @click="handleCreateSharedFile"
        />

        <UButton
          color="primary"
          variant="subtle"
          size="sm"
          icon="i-heroicons-folder-open"
          label="Seleccionar archivo con Google Picker"
          :disabled="!isPickerConfigured"
          :loading="isPickingFile"
          @click="handlePickSharedFile"
        />

        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-magnifying-glass"
          label="Buscar archivos ya autorizados"
          :loading="isDiscovering"
          @click="handleDiscoverFiles"
        />
      </div>

      <div class="space-y-1 text-[11px] text-gray-500 dark:text-gray-400">
        <p v-if="!isPickerConfigured" class="flex items-start gap-1.5 text-amber-700 dark:text-amber-300">
          <UIcon name="i-heroicons-information-circle" class="size-3.5 shrink-0 mt-0.5" />
          <span>Configura arriba la Google Picker API Key para habilitar «Seleccionar archivo con Google Picker».</span>
        </p>
        <p>
          Con <code class="font-mono text-[10px]">drive.file</code>, «Buscar archivos ya autorizados» solo muestra archivos creados por LotoControl o ya seleccionados previamente con Google Picker.
        </p>
      </div>

      <!-- Discovered Shared Files List -->
      <div v-if="discoveredFiles.length > 0" class="space-y-2">
        <p class="text-[11px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">
          Archivos autorizados encontrados en Google Drive ({{ discoveredFiles.length }})
        </p>

        <div class="space-y-2">
          <div
            v-for="file in discoveredFiles"
            :key="file.id"
            class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800"
          >
            <div class="min-w-0 space-y-0.5">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-xs font-bold text-gray-900 dark:text-white truncate">
                  {{ file.name }}
                </span>
                <UBadge
                  :label="file.canEdit ? 'Editor' : 'Solo lectura'"
                  :color="file.canEdit ? 'success' : 'warning'"
                  variant="soft"
                  size="xs"
                />
              </div>
              <p class="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                <span v-if="file.ownerEmail || file.ownerName">
                  Propietario: {{ file.ownerEmail || file.ownerName }}
                </span>
                <span v-if="file.modifiedTime">
                  <template v-if="file.ownerEmail || file.ownerName"> · </template>
                  Modificado: {{ formatSyncTimestamp(file.modifiedTime) }}
                </span>
              </p>
            </div>

            <UButton
              color="primary"
              variant="subtle"
              size="xs"
              icon="i-heroicons-link"
              label="Vincular"
              :loading="linkingFileId === file.id"
              class="shrink-0"
              @click="handleLinkDiscoveredFile(file.id)"
            />
          </div>
        </div>
      </div>

      <p
        v-else-if="hasDiscoveredOnce && !isDiscovering"
        class="text-xs text-gray-500 dark:text-gray-400 italic"
      >
        No se encontraron archivos ya autorizados. Si otro usuario compartió un archivo contigo, usa «Seleccionar archivo con Google Picker» para conceder acceso una sola vez.
      </p>

      <!-- Manual File Link / ID Input -->
      <div class="pt-2 border-t border-indigo-200/70 dark:border-indigo-900/50 space-y-1.5">
        <label class="block text-[11px] font-bold text-gray-600 dark:text-gray-300 uppercase tracking-wide">
          Enlace o ID de archivo de Google Drive
        </label>
        <div class="flex flex-col sm:flex-row gap-2">
          <input
            v-model="manualFileInput"
            type="text"
            placeholder="https://drive.google.com/file/d/... o ID del archivo"
            class="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
            @keyup.enter="handleLinkManualFile"
          >
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-link"
            label="Vincular"
            :disabled="!manualFileInput.trim()"
            :loading="isLinkingManual"
            class="shrink-0"
            @click="handleLinkManualFile"
          />
        </div>
      </div>
    </div>

    <!-- 4. LINKED GROUP MANAGEMENT -->
    <div v-if="isLinked" class="space-y-4">
      <!-- Linked File Summary Box -->
      <div class="p-4 rounded-2xl bg-indigo-50/40 dark:bg-indigo-950/20 border border-indigo-200/80 dark:border-indigo-900/60 space-y-3">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0 space-y-0.5">
            <div class="flex items-center gap-1.5">
              <UIcon name="i-heroicons-cloud" class="size-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span class="text-sm font-bold text-gray-900 dark:text-white truncate">
                {{ syncSettings.fileName || 'lotocontrol-compartidos.json' }}
              </span>
            </div>
            <p class="text-[11px] text-gray-500 dark:text-gray-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span class="font-mono" :title="syncSettings.fileId">ID: {{ shortFileId }}</span>
              <span>·</span>
              <span>Última sincronización: <strong class="text-gray-700 dark:text-gray-200">{{ formatSyncTimestamp(syncSettings.lastSyncedAt) }}</strong></span>
            </p>
            <p
              v-if="lastSummary"
              class="text-[11px] text-indigo-700 dark:text-indigo-300 font-medium"
            >
              Revisión #{{ lastSummary.revision }} · {{ formatSyncSummaryDescription(lastSummary).description }}
            </p>
          </div>

          <a
            v-if="driveFileWebUrl"
            :href="driveFileWebUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1 text-xs font-bold text-brand-600 dark:text-brand-400 hover:underline shrink-0"
          >
            <span>Abrir en Drive</span>
            <UIcon name="i-heroicons-arrow-top-right-on-square" class="size-3.5" />
          </a>
        </div>

        <!-- Collaborator Chips -->
        <div class="pt-2 border-t border-indigo-200/60 dark:border-indigo-900/50 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">
              Miembros con acceso ({{ collaborators.length }})
            </span>
            <button
              v-if="isConnected"
              type="button"
              class="text-[11px] font-semibold text-brand-600 dark:text-brand-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
              :disabled="isRefreshingCollaborators"
              @click="handleRefreshCollaborators"
            >
              <UIcon
                name="i-heroicons-arrow-path"
                class="size-3"
                :class="{ 'animate-spin': isRefreshingCollaborators }"
              />
              <span>Actualizar</span>
            </button>
          </div>

          <div v-if="collaborators.length > 0" class="flex flex-wrap gap-1.5">
            <span
              v-for="(person, index) in collaborators"
              :key="person.id || person.emailAddress || index"
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200"
            >
              <span class="font-medium truncate max-w-[200px]">
                {{ person.emailAddress || person.displayName || 'Usuario' }}
              </span>
              <span class="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200">
                {{ formatCollaboratorRole(person.role) }}
              </span>
            </span>
          </div>

          <p v-else class="text-[11px] text-gray-500 dark:text-gray-400">
            {{ isConnected
              ? 'Aún no hay otros colaboradores cargados. Invita a otro miembro con su correo Gmail abajo.'
              : 'Conecta con Google para ver los miembros con acceso al archivo.' }}
          </p>
        </div>

        <!-- One-Time Google Picker Authorization Callout (drive.file) -->
        <div
          v-if="needsPickerAuthorization"
          class="p-3.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/80 space-y-2.5"
        >
          <div class="flex items-start gap-2.5">
            <UIcon
              name="i-heroicons-shield-check"
              class="size-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5"
            />
            <div class="min-w-0 space-y-1">
              <p class="text-xs font-bold text-amber-950 dark:text-amber-100">
                Autorización única necesaria con Google Picker
              </p>
              <p class="text-[11px] text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                Con el permiso mínimo seguro <code class="font-mono text-[10px]">drive.file</code>, este dispositivo necesita una selección única en Google Picker para autorizar el acceso al archivo invitado y completar la sincronización.
              </p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <UButton
              color="primary"
              size="sm"
              icon="i-heroicons-folder-open"
              label="Autorizar archivo con Google Picker"
              :disabled="!isPickerConfigured"
              :loading="isPickingFile"
              class="font-bold"
              @click="handlePickSharedFile"
            />
            <span
              v-if="!isPickerConfigured"
              class="text-[11px] text-amber-800 dark:text-amber-300"
            >
              Configura arriba la Google Picker API Key para habilitar la autorización.
            </span>
          </div>
        </div>

        <!-- Reconnect Warning or Last Error -->
        <UAlert
          v-if="needsReconnect && !isConnected"
          color="warning"
          variant="soft"
          icon="i-heroicons-exclamation-triangle"
          title="Reconecta tu sesión de Google"
          description="Por seguridad, la sesión vive solo en memoria mientras la app está abierta. Pulsa «Sincronizar ahora» o «Conectar con Google» para reconectar en un clic."
        />

        <UAlert
          v-if="lastError && !needsPickerAuthorization"
          color="error"
          variant="soft"
          icon="i-heroicons-exclamation-triangle"
          title="Error en la última sincronización"
          :description="lastError"
        />
      </div>

      <!-- Primary Sync & Share Actions -->
      <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <UButton
          color="primary"
          size="md"
          icon="i-heroicons-arrow-path"
          label="Sincronizar ahora"
          :loading="isSyncing"
          :disabled="!isConfigured"
          class="font-bold"
          @click="handleSyncNow(true)"
        />

        <UButton
          color="neutral"
          variant="outline"
          size="md"
          icon="i-heroicons-share"
          label="Compartir enlace de invitación"
          :loading="isSharingInvite"
          @click="handleShareInviteLink"
        />
      </div>

      <!-- Collaborator Invite Form -->
      <div class="p-4 rounded-2xl bg-gray-50 dark:bg-gray-800/40 border border-gray-200 dark:border-gray-800 space-y-2">
        <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
          Invitar colaborador por Gmail
        </label>
        <div class="flex flex-col sm:flex-row gap-2">
          <input
            v-model="inviteEmailInput"
            type="email"
            placeholder="amigo@gmail.com"
            :disabled="!isConnected"
            class="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-60"
            @keyup.enter="handleInviteCollaborator"
          >
          <UButton
            color="primary"
            variant="subtle"
            size="sm"
            icon="i-heroicons-user-plus"
            label="Invitar como Editor"
            :disabled="!isConnected || !inviteEmailInput.trim()"
            :loading="isInviting"
            class="shrink-0"
            @click="handleInviteCollaborator"
          />
        </div>
        <p class="text-[11px] text-gray-500 dark:text-gray-400">
          {{ isConnected
            ? 'Le otorga permiso de Editor en Google Drive y le envía notificación. Si la app OAuth está en modo Pruebas, añádelo también en «Usuarios de prueba».'
            : 'Inicia sesión con Google para invitar a nuevos miembros.' }}
        </p>
      </div>

      <!-- Include Photos Toggle -->
      <div class="flex items-start justify-between gap-3 p-3.5 rounded-2xl bg-gray-50 dark:bg-gray-800/40 border border-gray-200 dark:border-gray-800">
        <div class="flex items-start gap-2.5 min-w-0">
          <UIcon name="i-heroicons-photo" class="size-4 text-gray-500 dark:text-gray-400 shrink-0 mt-0.5" />
          <div class="min-w-0">
            <span class="block text-xs font-bold text-gray-800 dark:text-gray-200">
              Incluir fotos de boletos compartidos (≤ 500 KB)
            </span>
            <p class="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
              Sincroniza también la imagen comprimida de cada boleto compartido. Las fotos que superen 500 KB se omiten automáticamente.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          :aria-checked="syncSettings.includePhotos"
          aria-label="Incluir fotos de boletos compartidos"
          class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 dark:focus:ring-offset-gray-900"
          :class="syncSettings.includePhotos ? 'bg-brand-600 dark:bg-brand-500' : 'bg-gray-300 dark:bg-gray-600'"
          @click="handleToggleIncludePhotos"
        >
          <span
            class="inline-block size-4 transform rounded-full bg-white shadow-xs transition-transform"
            :class="syncSettings.includePhotos ? 'translate-x-6' : 'translate-x-1'"
          />
        </button>
      </div>

      <!-- Startup Reconnect Prompt Toggle (per device) -->
      <div class="flex items-start justify-between gap-3 p-3.5 rounded-2xl bg-gray-50 dark:bg-gray-800/40 border border-gray-200 dark:border-gray-800">
        <div class="flex items-start gap-2.5 min-w-0">
          <UIcon name="i-heroicons-bolt" class="size-4 text-gray-500 dark:text-gray-400 shrink-0 mt-0.5" />
          <div class="min-w-0">
            <span class="block text-xs font-bold text-gray-800 dark:text-gray-200">
              Aviso de reconexión al iniciar la app
            </span>
            <p class="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
              Muestra una ventana rápida al abrir LotoControl en este dispositivo cuando la sesión de Google no esté activa, para reconectar y sincronizar en un toque.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          :aria-checked="startupReconnectPromptEnabled"
          aria-label="Aviso de reconexión al iniciar la app"
          class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 dark:focus:ring-offset-gray-900"
          :class="startupReconnectPromptEnabled ? 'bg-brand-600 dark:bg-brand-500' : 'bg-gray-300 dark:bg-gray-600'"
          @click="handleToggleStartupReconnectPrompt"
        >
          <span
            class="inline-block size-4 transform rounded-full bg-white shadow-xs transition-transform"
            :class="startupReconnectPromptEnabled ? 'translate-x-6' : 'translate-x-1'"
          />
        </button>
      </div>

      <!-- Secondary Unlink Action -->
      <div class="pt-1 flex justify-end">
        <UButton
          color="error"
          variant="ghost"
          size="sm"
          icon="i-heroicons-link-slash"
          label="Desvincular archivo"
          @click="handleUnlinkFile"
        />
      </div>
    </div>
  </div>
</template>
