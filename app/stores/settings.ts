import { defineStore } from 'pinia'
import {
  setSettings as persistSettings,
  type AppSettingsSnapshot,
  type GoogleDriveSyncSettings
} from '~/utils/appDatabase'
import type { LotteryOrganization } from '~/utils/lotteryGames'

export const DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS: GoogleDriveSyncSettings = {
  enabled: false,
  clientId: '',
  apiKey: '',
  fileId: '',
  fileName: 'lotocontrol-compartidos.json',
  includePhotos: true
}

export const normalizeGoogleDriveSyncSettings = (raw?: unknown): GoogleDriveSyncSettings => {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS }
  }

  const source = raw as Partial<GoogleDriveSyncSettings>
  return {
    ...DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS,
    enabled: typeof source.enabled === 'boolean' ? source.enabled : DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS.enabled,
    clientId: typeof source.clientId === 'string' ? source.clientId : DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS.clientId,
    apiKey: typeof source.apiKey === 'string' ? source.apiKey : DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS.apiKey,
    fileId: typeof source.fileId === 'string' ? source.fileId : DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS.fileId,
    fileName: typeof source.fileName === 'string' && source.fileName.trim()
      ? source.fileName
      : DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS.fileName,
    includePhotos: typeof source.includePhotos === 'boolean'
      ? source.includePhotos
      : DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS.includePhotos,
    ...(typeof source.userEmail === 'string' && source.userEmail ? { userEmail: source.userEmail } : {}),
    ...(typeof source.userName === 'string' && source.userName ? { userName: source.userName } : {}),
    ...(typeof source.lastSyncedAt === 'string' && source.lastSyncedAt ? { lastSyncedAt: source.lastSyncedAt } : {}),
    ...(typeof source.lastRemoteVersion === 'string' && source.lastRemoteVersion ? { lastRemoteVersion: source.lastRemoteVersion } : {})
  }
}

export interface SettingsState {
  monthlyBudget: number
  defaultOrganization: LotteryOrganization
  currency: string
  googleDriveSync: GoogleDriveSyncSettings
}

const VALID_ORGANIZATIONS = new Set<LotteryOrganization>(['onlae', 'once', 'otros'])

const toPlainSettingsSnapshot = (state: SettingsState): AppSettingsSnapshot => ({
  monthlyBudget: state.monthlyBudget,
  defaultOrganization: state.defaultOrganization,
  currency: state.currency,
  googleDriveSync: { ...state.googleDriveSync }
})

export const useSettingsStore = defineStore('settings', {
  state: (): SettingsState => ({
    monthlyBudget: 50,
    defaultOrganization: 'onlae',
    currency: '€',
    googleDriveSync: { ...DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS }
  }),
  actions: {
    async updateMonthlyBudget(budget: number) {
      this.monthlyBudget = budget
      await persistSettings(toPlainSettingsSnapshot(this.$state))
    },
    async updateDefaultOrganization(org: LotteryOrganization) {
      this.defaultOrganization = org
      await persistSettings(toPlainSettingsSnapshot(this.$state))
    },
    async updateGoogleDriveSync(patch: Partial<GoogleDriveSyncSettings>) {
      const merged: GoogleDriveSyncSettings = {
        ...this.googleDriveSync,
        ...patch
      }
      if (!merged.userEmail) delete merged.userEmail
      if (!merged.userName) delete merged.userName
      if (!merged.lastSyncedAt) delete merged.lastSyncedAt
      if (!merged.lastRemoteVersion) delete merged.lastRemoteVersion
      this.googleDriveSync = merged
      await persistSettings(toPlainSettingsSnapshot(this.$state))
    },
    async loadSettings(settings: Partial<SettingsState> & Record<string, unknown>) {
      if (typeof settings.monthlyBudget === 'number' && Number.isFinite(settings.monthlyBudget) && settings.monthlyBudget > 0) {
        this.monthlyBudget = settings.monthlyBudget
      }
      if (typeof settings.defaultOrganization === 'string' && VALID_ORGANIZATIONS.has(settings.defaultOrganization as LotteryOrganization)) {
        this.defaultOrganization = settings.defaultOrganization as LotteryOrganization
      }
      if (typeof settings.currency === 'string' && settings.currency.trim()) {
        this.currency = settings.currency.trim()
      }
      if (settings.googleDriveSync && typeof settings.googleDriveSync === 'object') {
        this.googleDriveSync = normalizeGoogleDriveSyncSettings(settings.googleDriveSync)
      }
      await persistSettings(toPlainSettingsSnapshot(this.$state))
    }
  }
})
