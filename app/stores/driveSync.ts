import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { PendingDriveInvite } from '~/composables/useSharedDriveSync'
import { isGoogleSessionValid, type GoogleAuthSession } from '~/utils/googleAuth'
import type {
  DriveCollaborator,
  DriveFileSummary,
  SharedSyncSummary
} from '~/utils/googleDriveSync'

export const useDriveSyncStore = defineStore('driveSync', () => {
  const accessToken = ref<string | null>(null)
  const tokenExpiresAt = ref<number>(0)
  const isAuthorizing = ref<boolean>(false)
  const isSyncing = ref<boolean>(false)
  const isDiscovering = ref<boolean>(false)
  const isInviting = ref<boolean>(false)
  const isPickingFile = ref<boolean>(false)
  const needsReconnect = ref<boolean>(false)
  const needsPickerAuthorization = ref<boolean>(false)
  const hasPendingLocalChanges = ref<boolean>(false)
  const startupReconnectPromptEnabled = ref<boolean>(true)
  const startupReconnectPromptLoaded = ref<boolean>(false)
  const startupReconnectPromptDismissed = ref<boolean>(false)
  const lastError = ref<string | null>(null)
  const lastSummary = ref<SharedSyncSummary | null>(null)
  const discoveredFiles = ref<DriveFileSummary[]>([])
  const collaborators = ref<DriveCollaborator[]>([])
  const pendingInvite = ref<PendingDriveInvite | null>(null)
  const lastAutoSyncAttemptAt = ref<number>(0)

  const isConnected = computed(() =>
    Boolean(accessToken.value) && tokenExpiresAt.value > Date.now() + 60_000
  )

  const setSession = (session: GoogleAuthSession | null): void => {
    if (session && isGoogleSessionValid(session)) {
      accessToken.value = session.accessToken
      tokenExpiresAt.value = session.expiresAt
      needsReconnect.value = false
      startupReconnectPromptDismissed.value = true
      return
    }
    accessToken.value = null
    tokenExpiresAt.value = 0
  }

  const clearError = (): void => {
    lastError.value = null
  }

  return {
    accessToken,
    tokenExpiresAt,
    isAuthorizing,
    isSyncing,
    isDiscovering,
    isInviting,
    isPickingFile,
    needsReconnect,
    needsPickerAuthorization,
    hasPendingLocalChanges,
    startupReconnectPromptEnabled,
    startupReconnectPromptLoaded,
    startupReconnectPromptDismissed,
    lastError,
    lastSummary,
    discoveredFiles,
    collaborators,
    pendingInvite,
    lastAutoSyncAttemptAt,
    isConnected,
    setSession,
    clearError
  }
})
