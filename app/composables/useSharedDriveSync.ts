import { computed, nextTick } from 'vue'
import { storeToRefs } from 'pinia'
import { useDriveSyncStore } from '~/stores/driveSync'
import { useLotteryStore } from '~/stores/lottery'
import { useSettingsStore } from '~/stores/settings'
import {
  getUiPreference,
  setUiPreference,
  type GoogleDriveSyncSettings
} from '~/utils/appDatabase'
import {
  clearLegacyGoogleSessionStorage,
  fetchGoogleUserProfile,
  isGoogleSessionValid,
  loadGoogleIdentityScript,
  requestGoogleAccessToken,
  revokeGoogleAccessToken,
  type GoogleAuthSession
} from '~/utils/googleAuth'
import {
  SHARED_SYNC_FILE_NAME,
  GoogleDriveApiError,
  buildSharedInviteUrl,
  createEmptySharedDocument,
  createSharedDriveFile,
  downloadSharedDriveFile,
  extractGoogleDriveFileId,
  fromSharedTicketPayload,
  getDriveFileMetadata,
  isValidGoogleClientId,
  listSharedDriveFiles,
  mergeSharedDocuments,
  parseSharedInviteParams,
  shareDriveFileWithEmail,
  toSharedTicketPayload,
  uploadSharedDriveFile,
  type DriveCollaborator,
  type DriveFileMetadata,
  type DriveFileSummary,
  type SharedDriveDocument,
  type SharedSyncSummary,
  type SharedTicketPayload
} from '~/utils/googleDriveSync'
import {
  extractGoogleAppIdFromClientId,
  isValidGoogleApiKey,
  openGoogleDriveFilePicker,
  type PickedGoogleDriveFile
} from '~/utils/googlePicker'
import { getLotteryAttachment } from '~/utils/lotteryAttachments'

export interface PendingDriveInvite {
  fileId: string | null
  clientId: string | null
  clientIdIgnoredBecauseBuiltIn: boolean
  replacesExistingFile: boolean
  replacesExistingClientId: boolean
}

export const DEFAULT_DRIVE_AUTO_SYNC_INTERVAL_MS = 2 * 60 * 1000
export const DRIVE_STARTUP_RECONNECT_PROMPT_PREF_KEY = 'lotocontrol-drive-startup-reconnect-prompt'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DRIVE_FILE_PICKER_AUTH_ERROR =
  'Con el permiso seguro de solo archivos autorizados (drive.file), selecciona este archivo una vez con Google Picker para conceder acceso a LotoControl.'

export interface GoogleAuthAdapter {
  clearLegacyGoogleSessionStorage: typeof clearLegacyGoogleSessionStorage
  loadGoogleIdentityScript: typeof loadGoogleIdentityScript
  requestGoogleAccessToken: typeof requestGoogleAccessToken
  fetchGoogleUserProfile: typeof fetchGoogleUserProfile
  revokeGoogleAccessToken: typeof revokeGoogleAccessToken
}

export interface GooglePickerAdapter {
  openGoogleDriveFilePicker: typeof openGoogleDriveFilePicker
}

export interface SharedDriveSyncOptions {
  fetchImpl?: typeof fetch
  authAdapter?: Partial<GoogleAuthAdapter>
  pickerAdapter?: Partial<GooglePickerAdapter>
  builtInClientIdOverride?: string
  builtInApiKeyOverride?: string
}

const getErrorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message.trim()) {
    return error.message
  }
  return fallback
}

const isPickerAuthorizationError = (error: unknown): boolean =>
  error instanceof GoogleDriveApiError
  && (error.status === 404 || error.status === 403)
  && error.code !== 'trashed'
  && error.code !== 'cannotEdit'

const resolveRuntimeGoogleClientId = (override?: string): string => {
  if (override !== undefined) {
    return override.trim()
  }
  try {
    const config = useRuntimeConfig()
    const raw = (config?.public as Record<string, unknown> | undefined)?.googleClientId
    return typeof raw === 'string' ? raw.trim() : ''
  } catch {
    return ''
  }
}

const resolveRuntimeGoogleApiKey = (override?: string): string => {
  if (override !== undefined) {
    return override.trim()
  }
  try {
    const config = useRuntimeConfig()
    const raw = (config?.public as Record<string, unknown> | undefined)?.googleApiKey
    return typeof raw === 'string' ? raw.trim() : ''
  } catch {
    return ''
  }
}

export function useSharedDriveSync(options: SharedDriveSyncOptions = {}) {
  const driveSyncStore = useDriveSyncStore()
  const lotteryStore = useLotteryStore()
  const settingsStore = useSettingsStore()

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
    startupReconnectPromptLoaded,
    startupReconnectPromptDismissed,
    lastError,
    lastSummary,
    discoveredFiles,
    collaborators,
    pendingInvite,
    isConnected
  } = storeToRefs(driveSyncStore)

  const fetchImpl = options.fetchImpl ?? fetch
  const auth: GoogleAuthAdapter = {
    clearLegacyGoogleSessionStorage: options.authAdapter?.clearLegacyGoogleSessionStorage ?? clearLegacyGoogleSessionStorage,
    loadGoogleIdentityScript: options.authAdapter?.loadGoogleIdentityScript ?? loadGoogleIdentityScript,
    requestGoogleAccessToken: options.authAdapter?.requestGoogleAccessToken ?? requestGoogleAccessToken,
    fetchGoogleUserProfile: options.authAdapter?.fetchGoogleUserProfile ?? fetchGoogleUserProfile,
    revokeGoogleAccessToken: options.authAdapter?.revokeGoogleAccessToken ?? revokeGoogleAccessToken
  }
  const picker: GooglePickerAdapter = {
    openGoogleDriveFilePicker: options.pickerAdapter?.openGoogleDriveFilePicker ?? openGoogleDriveFilePicker
  }

  const syncSettings = computed<GoogleDriveSyncSettings>(() => settingsStore.googleDriveSync)
  const builtInClientId = computed<string>(() => resolveRuntimeGoogleClientId(options.builtInClientIdOverride))
  const effectiveClientId = computed<string>(() =>
    syncSettings.value.clientId.trim() || builtInClientId.value
  )
  const builtInApiKey = computed<string>(() => resolveRuntimeGoogleApiKey(options.builtInApiKeyOverride))
  const effectiveApiKey = computed<string>(() =>
    syncSettings.value.apiKey.trim() || builtInApiKey.value
  )
  const isConfigured = computed<boolean>(() => Boolean(effectiveClientId.value))
  const isPickerConfigured = computed<boolean>(() =>
    Boolean(isValidGoogleApiKey(effectiveApiKey.value) && extractGoogleAppIdFromClientId(effectiveClientId.value))
  )
  const isLinked = computed<boolean>(() => Boolean(syncSettings.value.fileId.trim()))
  const sharedTicketCount = computed<number>(() => lotteryStore.sharedTicketsCount)
  const driveFileWebUrl = computed<string | null>(() =>
    isLinked.value
      ? `https://drive.google.com/file/d/${encodeURIComponent(syncSettings.value.fileId.trim())}/view`
      : null
  )

  const handleDriveError = (error: unknown, fallbackMessage: string): void => {
    if (error instanceof GoogleDriveApiError && error.status === 401) {
      auth.clearLegacyGoogleSessionStorage()
      driveSyncStore.setSession(null)
      needsReconnect.value = true
      lastError.value = 'Tu sesión de Google ha caducado. Pulsa "Conectar con Google" para volver a sincronizar.'
      return
    }
    lastError.value = getErrorMessage(error, fallbackMessage)
  }

  const restoreSession = (): boolean => {
    auth.clearLegacyGoogleSessionStorage()

    const currentSession: GoogleAuthSession | null = driveSyncStore.accessToken
      ? {
          accessToken: driveSyncStore.accessToken,
          expiresAt: driveSyncStore.tokenExpiresAt
        }
      : null

    if (isGoogleSessionValid(currentSession)) {
      return true
    }

    driveSyncStore.setSession(null)
    if (isLinked.value && syncSettings.value.enabled) {
      needsReconnect.value = true
    }
    return false
  }

  const saveClientId = async (clientId: string): Promise<boolean> => {
    driveSyncStore.clearError()
    const trimmed = clientId.trim()
    if (!trimmed) {
      await settingsStore.updateGoogleDriveSync({
        clientId: ''
      })
      return true
    }

    if (!isValidGoogleClientId(trimmed)) {
      lastError.value = 'El Client ID de Google OAuth no es válido. Debe terminar en .apps.googleusercontent.com.'
      return false
    }

    await settingsStore.updateGoogleDriveSync({
      clientId: trimmed
    })
    return true
  }

  const saveApiKey = async (apiKey: string): Promise<boolean> => {
    driveSyncStore.clearError()
    const trimmed = apiKey.trim()
    if (!trimmed) {
      await settingsStore.updateGoogleDriveSync({
        apiKey: ''
      })
      return true
    }

    if (!isValidGoogleApiKey(trimmed)) {
      lastError.value = 'La API Key de Google Picker no es válida. Debe empezar por AIza.'
      return false
    }

    await settingsStore.updateGoogleDriveSync({
      apiKey: trimmed
    })
    return true
  }

  const setIncludePhotos = async (includePhotos: boolean): Promise<void> => {
    await settingsStore.updateGoogleDriveSync({ includePhotos })
  }

  const connectGoogle = async (
    connectOptions?: { prompt?: '' | 'consent' | 'select_account' }
  ): Promise<boolean> => {
    driveSyncStore.clearError()

    if (!effectiveClientId.value) {
      lastError.value = 'Configura primero un Google OAuth Client ID.'
      return false
    }

    if (!isValidGoogleClientId(effectiveClientId.value)) {
      lastError.value = 'El Client ID de Google OAuth no es válido. Debe terminar en .apps.googleusercontent.com.'
      return false
    }

    isAuthorizing.value = true
    try {
      const token = await auth.requestGoogleAccessToken({
        clientId: effectiveClientId.value,
        prompt: connectOptions?.prompt ?? '',
        loginHint: syncSettings.value.userEmail
      })

      const profile = await auth.fetchGoogleUserProfile(token.accessToken, fetchImpl)
      const session: GoogleAuthSession = {
        accessToken: token.accessToken,
        expiresAt: token.expiresAt,
        email: profile.email ?? syncSettings.value.userEmail,
        name: profile.name ?? syncSettings.value.userName
      }

      auth.clearLegacyGoogleSessionStorage()
      driveSyncStore.setSession(session)

      await settingsStore.updateGoogleDriveSync({
        ...(session.email ? { userEmail: session.email } : {}),
        ...(session.name ? { userName: session.name } : {})
      })

      return true
    } catch (error) {
      lastError.value = getErrorMessage(error, 'No se pudo conectar con Google.')
      return false
    } finally {
      isAuthorizing.value = false
    }
  }

  const loadStartupReconnectPromptPreference = async (): Promise<boolean> => {
    if (startupReconnectPromptLoaded.value) {
      return startupReconnectPromptEnabled.value
    }
    const stored = await getUiPreference<boolean>(DRIVE_STARTUP_RECONNECT_PROMPT_PREF_KEY)
    const enabled = typeof stored === 'boolean' ? stored : true
    startupReconnectPromptEnabled.value = enabled
    startupReconnectPromptLoaded.value = true
    return enabled
  }

  const setStartupReconnectPromptEnabled = async (enabled: boolean): Promise<void> => {
    startupReconnectPromptEnabled.value = enabled
    startupReconnectPromptLoaded.value = true
    await setUiPreference(DRIVE_STARTUP_RECONNECT_PROMPT_PREF_KEY, enabled)
  }

  const dismissStartupReconnectPrompt = (): void => {
    startupReconnectPromptDismissed.value = true
  }

  const preloadGoogleAuth = async (): Promise<void> => {
    if (typeof window === 'undefined') return
    if (!isConfigured.value) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    try {
      await auth.loadGoogleIdentityScript()
    } catch {
      // Ignore background preload failures; interactive connect will surface errors
    }
  }

  const disconnectGoogle = async (): Promise<void> => {
    const currentToken = driveSyncStore.accessToken
    if (currentToken) {
      await auth.revokeGoogleAccessToken(currentToken)
    } else {
      auth.clearLegacyGoogleSessionStorage()
    }

    driveSyncStore.setSession(null)
    needsReconnect.value = false
    needsPickerAuthorization.value = false
    startupReconnectPromptDismissed.value = true
    discoveredFiles.value = []
    collaborators.value = []
    driveSyncStore.clearError()

    await settingsStore.updateGoogleDriveSync({
      userEmail: undefined,
      userName: undefined
    })
  }

  const ensureAccessToken = async (interactiveAuth: boolean): Promise<string | null> => {
    if (
      driveSyncStore.accessToken
      && isGoogleSessionValid({
        accessToken: driveSyncStore.accessToken,
        expiresAt: driveSyncStore.tokenExpiresAt
      })
    ) {
      return driveSyncStore.accessToken
    }

    if (restoreSession() && driveSyncStore.accessToken) {
      return driveSyncStore.accessToken
    }

    if (interactiveAuth) {
      const connected = await connectGoogle()
      if (connected && driveSyncStore.accessToken) {
        return driveSyncStore.accessToken
      }
      return null
    }

    if (isLinked.value && syncSettings.value.enabled) {
      needsReconnect.value = true
    }
    return null
  }

  const buildLocalSharedPayloads = async (): Promise<{
    payloads: SharedTicketPayload[]
    skippedLargePhotos: number
  }> => {
    if (!lotteryStore.isLoaded) {
      await lotteryStore.loadTickets()
    }

    const includePhotos = syncSettings.value.includePhotos !== false
    const actor = syncSettings.value.userEmail || syncSettings.value.userName
    const sharedTickets = lotteryStore.tickets.filter(ticket => Boolean(ticket.shared))

    const payloads: SharedTicketPayload[] = []
    let skippedLargePhotos = 0

    for (const ticket of sharedTickets) {
      let photoDataUrl = ticket.ticketPhoto
      if (includePhotos && !photoDataUrl && ticket.ticketPhotoId) {
        const attachment = await getLotteryAttachment(ticket.ticketPhotoId)
        photoDataUrl = attachment?.dataUrl
      }

      const { payload, skippedLargePhoto } = toSharedTicketPayload(ticket, {
        photoDataUrl,
        actor,
        includePhotos
      })

      if (skippedLargePhoto) {
        skippedLargePhotos++
      }
      payloads.push(payload)
    }

    return { payloads, skippedLargePhotos }
  }

  const syncNow = async (
    syncOptions?: { interactiveAuth?: boolean }
  ): Promise<SharedSyncSummary | null> => {
    if (isSyncing.value) return null

    if (!isLinked.value) {
      lastError.value = 'No hay ningún archivo compartido vinculado.'
      return null
    }

    const token = await ensureAccessToken(Boolean(syncOptions?.interactiveAuth))
    if (!token) return null

    driveSyncStore.clearError()
    isSyncing.value = true
    driveSyncStore.lastAutoSyncAttemptAt = Date.now()

    try {
      const fileId = syncSettings.value.fileId.trim()

      for (let attempt = 0; attempt < 2; attempt++) {
        let remoteMeta: DriveFileMetadata
        let remoteDoc: SharedDriveDocument
        try {
          const downloaded = await downloadSharedDriveFile(
            token,
            fileId,
            { fetchImpl }
          )
          remoteMeta = downloaded.metadata
          remoteDoc = downloaded.document
        } catch (downloadError) {
          if (isPickerAuthorizationError(downloadError)) {
            needsPickerAuthorization.value = true
            lastError.value = DRIVE_FILE_PICKER_AUTH_ERROR
            return null
          }
          throw downloadError
        }

        if (remoteMeta.permissions) {
          collaborators.value = remoteMeta.permissions
        }

        const { payloads: localSharedTickets, skippedLargePhotos } = await buildLocalSharedPayloads()
        const nowIso = new Date().toISOString()

        const mergeResult = mergeSharedDocuments({
          localSharedTickets,
          localTombstones: lotteryStore.sharedTombstones,
          remoteDoc,
          actorEmail: syncSettings.value.userEmail,
          nowIso
        })

        let finalVersion = remoteMeta.version
        let finalFileName = remoteMeta.name || syncSettings.value.fileName || SHARED_SYNC_FILE_NAME

        if (mergeResult.remoteChanged) {
          if (!remoteMeta.canEdit) {
            throw new GoogleDriveApiError(
              'Solo tienes permiso de lectura en este archivo. Pide al propietario acceso de editor.',
              403,
              'cannotEdit'
            )
          }

          const uploadResult = await uploadSharedDriveFile(token, fileId, mergeResult.mergedDoc, {
            expectedVersion: remoteMeta.version,
            fetchImpl
          })

          if (uploadResult.conflict) {
            if (attempt === 0) {
              continue
            }
            throw new Error('Otro usuario actualizó el archivo compartido al mismo tiempo. Inténtalo de nuevo.')
          }

          finalVersion = uploadResult.metadata.version ?? finalVersion
          finalFileName = uploadResult.metadata.name || finalFileName
        }

        if (mergeResult.localChanged) {
          await lotteryStore.applySharedSyncResult({
            upserted: mergeResult.localUpserts.map(fromSharedTicketPayload),
            removedIds: mergeResult.localRemovedIds,
            tombstones: mergeResult.mergedTombstones
          })
          await nextTick()
        }

        await settingsStore.updateGoogleDriveSync({
          enabled: true,
          fileName: finalFileName,
          lastSyncedAt: nowIso,
          lastRemoteVersion: finalVersion
        })

        const summary: SharedSyncSummary = {
          syncedAt: nowIso,
          pulledCount: mergeResult.summary.pulledCount,
          pushedCount: mergeResult.summary.pushedCount,
          deletedLocalCount: mergeResult.summary.deletedLocalCount,
          deletedRemoteCount: mergeResult.summary.deletedRemoteCount,
          skippedLargePhotos,
          remoteUpdated: mergeResult.remoteChanged,
          revision: mergeResult.summary.revision
        }

        lastSummary.value = summary
        hasPendingLocalChanges.value = false
        needsReconnect.value = false
        needsPickerAuthorization.value = false
        return summary
      }

      return null
    } catch (error) {
      handleDriveError(error, 'No se pudo sincronizar con Google Drive.')
      return null
    } finally {
      isSyncing.value = false
    }
  }

  const createAndLinkSharedFile = async (fileName?: string): Promise<DriveFileMetadata | null> => {
    driveSyncStore.clearError()

    const token = await ensureAccessToken(true)
    if (!token) return null

    try {
      const initialDoc = createEmptySharedDocument(syncSettings.value.userEmail)
      const metadata = await createSharedDriveFile(token, initialDoc, {
        fileName: fileName?.trim() || syncSettings.value.fileName || SHARED_SYNC_FILE_NAME,
        fetchImpl
      })

      await settingsStore.updateGoogleDriveSync({
        enabled: true,
        fileId: metadata.id,
        fileName: metadata.name || SHARED_SYNC_FILE_NAME,
        lastRemoteVersion: metadata.version
      })

      await syncNow({ interactiveAuth: false })
      return metadata
    } catch (error) {
      handleDriveError(error, 'No se pudo crear el archivo compartido en Google Drive.')
      return null
    }
  }

  const discoverSharedFiles = async (): Promise<DriveFileSummary[]> => {
    driveSyncStore.clearError()

    const token = await ensureAccessToken(true)
    if (!token) return []

    isDiscovering.value = true
    try {
      const files = await listSharedDriveFiles(token, { fetchImpl })
      discoveredFiles.value = files
      return files
    } catch (error) {
      handleDriveError(error, 'No se pudieron buscar archivos compartidos en Google Drive.')
      return []
    } finally {
      isDiscovering.value = false
    }
  }

  const linkSharedFile = async (fileIdOrUrl: string): Promise<boolean> => {
    driveSyncStore.clearError()

    const fileId = extractGoogleDriveFileId(fileIdOrUrl)
    if (!fileId) {
      lastError.value = 'El enlace o ID de archivo de Google Drive no es válido.'
      return false
    }

    const token = await ensureAccessToken(true)
    if (!token) return false

    try {
      const { metadata } = await downloadSharedDriveFile(token, fileId, { fetchImpl })
      if (!metadata.canEdit) {
        lastError.value = 'Solo tienes permiso de lectura en este archivo. Pide al propietario acceso de editor.'
        return false
      }

      await settingsStore.updateGoogleDriveSync({
        enabled: true,
        fileId: metadata.id || fileId,
        fileName: metadata.name || SHARED_SYNC_FILE_NAME,
        lastRemoteVersion: metadata.version
      })

      collaborators.value = metadata.permissions ?? []
      needsPickerAuthorization.value = false
      const summary = await syncNow({ interactiveAuth: false })
      return Boolean(summary)
    } catch (error) {
      if (isPickerAuthorizationError(error)) {
        needsPickerAuthorization.value = true
        lastError.value = DRIVE_FILE_PICKER_AUTH_ERROR
        return false
      }
      handleDriveError(error, 'No se pudo vincular el archivo compartido de Google Drive.')
      return false
    }
  }

  const pickAndLinkSharedFile = async (): Promise<boolean> => {
    if (isPickingFile.value) return false
    driveSyncStore.clearError()

    if (!isValidGoogleApiKey(effectiveApiKey.value)) {
      lastError.value = 'Configura una API Key válida de Google Picker antes de seleccionar un archivo.'
      return false
    }

    const appId = extractGoogleAppIdFromClientId(effectiveClientId.value)
    if (!appId) {
      lastError.value = 'Configura un Google OAuth Client ID válido para usar Google Picker.'
      return false
    }

    const token = await ensureAccessToken(true)
    if (!token) return false

    isPickingFile.value = true
    let picked: PickedGoogleDriveFile | null
    try {
      picked = await picker.openGoogleDriveFilePicker({
        accessToken: token,
        apiKey: effectiveApiKey.value,
        appId
      })
    } catch (error) {
      handleDriveError(error, 'No se pudo abrir Google Picker para seleccionar el archivo compartido.')
      return false
    } finally {
      isPickingFile.value = false
    }

    if (!picked) {
      return false
    }

    needsPickerAuthorization.value = false
    return await linkSharedFile(picked.id)
  }

  const unlinkSharedFile = async (): Promise<void> => {
    await settingsStore.updateGoogleDriveSync({
      enabled: false,
      fileId: '',
      lastRemoteVersion: undefined,
      lastSyncedAt: undefined
    })

    collaborators.value = []
    lastSummary.value = null
    hasPendingLocalChanges.value = false
    needsReconnect.value = false
    needsPickerAuthorization.value = false
    driveSyncStore.clearError()
  }

  const refreshCollaborators = async (): Promise<DriveCollaborator[]> => {
    if (!isLinked.value) return []

    const token = await ensureAccessToken(false)
    if (!token) return collaborators.value

    try {
      const metadata = await getDriveFileMetadata(token, syncSettings.value.fileId.trim(), { fetchImpl })
      collaborators.value = metadata.permissions ?? []
      return collaborators.value
    } catch (error) {
      handleDriveError(error, 'No se pudo cargar la lista de colaboradores del archivo.')
      return []
    }
  }

  const inviteCollaborator = async (email: string): Promise<boolean> => {
    driveSyncStore.clearError()

    const cleanEmail = email.trim()
    if (!EMAIL_RE.test(cleanEmail)) {
      lastError.value = 'Introduce una dirección de correo electrónico válida.'
      return false
    }

    if (!isLinked.value) {
      lastError.value = 'Vincula primero un archivo compartido de Google Drive.'
      return false
    }

    const token = await ensureAccessToken(true)
    if (!token) return false

    isInviting.value = true
    try {
      const createdPermission = await shareDriveFileWithEmail(
        token,
        syncSettings.value.fileId.trim(),
        cleanEmail,
        { fetchImpl }
      )

      const updated = await refreshCollaborators()
      if (
        updated.length === 0
        && !collaborators.value.some(c => c.emailAddress?.toLowerCase() === cleanEmail.toLowerCase())
      ) {
        collaborators.value = [...collaborators.value, createdPermission]
      }
      return true
    } catch (error) {
      handleDriveError(error, 'No se pudo compartir el archivo con este usuario.')
      return false
    } finally {
      isInviting.value = false
    }
  }

  const syncIfReady = async (
    readyOptions?: { minIntervalMs?: number }
  ): Promise<boolean> => {
    if (!syncSettings.value.enabled || !isLinked.value) return false
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false
    if (isSyncing.value) return false

    if (!isConnected.value && !restoreSession()) {
      return false
    }

    const minIntervalMs = readyOptions?.minIntervalMs ?? DEFAULT_DRIVE_AUTO_SYNC_INTERVAL_MS
    if (minIntervalMs > 0 && Date.now() - driveSyncStore.lastAutoSyncAttemptAt < minIntervalMs) {
      return false
    }

    const summary = await syncNow({ interactiveAuth: false })
    return Boolean(summary)
  }

  const getInviteUrl = (baseUrl: string): string | null => {
    if (!isLinked.value) return null
    return buildSharedInviteUrl(baseUrl, {
      fileId: syncSettings.value.fileId.trim(),
      clientId: syncSettings.value.clientId.trim() || undefined
    })
  }

  const inspectInviteFromQuery = (
    query: Record<string, unknown>
  ): { found: boolean, invite: PendingDriveInvite | null } => {
    const parsed = parseSharedInviteParams(query)
    const hasBuiltInClientId = Boolean(builtInClientId.value)
    const effectiveInviteClientId = hasBuiltInClientId ? null : parsed.clientId
    const clientIdIgnoredBecauseBuiltIn = hasBuiltInClientId && Boolean(parsed.clientId)

    if (!parsed.fileId && !effectiveInviteClientId) {
      return { found: false, invite: null }
    }

    const existingFileId = syncSettings.value.fileId.trim()
    const existingClientId = syncSettings.value.clientId.trim()

    const invite: PendingDriveInvite = {
      fileId: parsed.fileId,
      clientId: effectiveInviteClientId,
      clientIdIgnoredBecauseBuiltIn,
      replacesExistingFile: Boolean(parsed.fileId && existingFileId && existingFileId !== parsed.fileId),
      replacesExistingClientId: Boolean(
        effectiveInviteClientId && existingClientId && existingClientId !== effectiveInviteClientId
      )
    }

    pendingInvite.value = invite
    return {
      found: true,
      invite
    }
  }

  const confirmPendingInvite = async (): Promise<{ applied: boolean, fileId: string | null }> => {
    const invite = pendingInvite.value
    if (!invite) {
      return { applied: false, fileId: null }
    }

    const patch: Partial<GoogleDriveSyncSettings> = {}
    if (invite.clientId && !builtInClientId.value && isValidGoogleClientId(invite.clientId)) {
      patch.clientId = invite.clientId
    }
    if (invite.fileId) {
      patch.fileId = invite.fileId
      patch.enabled = true
      if (invite.fileId !== syncSettings.value.fileId.trim()) {
        patch.lastRemoteVersion = undefined
        patch.lastSyncedAt = undefined
      }
    }

    const applied = Object.keys(patch).length > 0
    if (applied) {
      await settingsStore.updateGoogleDriveSync(patch)
    }

    pendingInvite.value = null
    return {
      applied,
      fileId: invite.fileId
    }
  }

  const dismissPendingInvite = (): void => {
    pendingInvite.value = null
  }

  return {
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
    isConnected,
    syncSettings,
    builtInClientId,
    effectiveClientId,
    builtInApiKey,
    effectiveApiKey,
    isConfigured,
    isPickerConfigured,
    isLinked,
    sharedTicketCount,
    driveFileWebUrl,
    restoreSession,
    loadStartupReconnectPromptPreference,
    setStartupReconnectPromptEnabled,
    dismissStartupReconnectPrompt,
    preloadGoogleAuth,
    saveClientId,
    saveApiKey,
    setIncludePhotos,
    connectGoogle,
    disconnectGoogle,
    createAndLinkSharedFile,
    discoverSharedFiles,
    linkSharedFile,
    pickAndLinkSharedFile,
    unlinkSharedFile,
    refreshCollaborators,
    inviteCollaborator,
    syncNow,
    syncIfReady,
    getInviteUrl,
    inspectInviteFromQuery,
    confirmPendingInvite,
    dismissPendingInvite
  }
}
