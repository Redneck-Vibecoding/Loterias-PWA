import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS,
  normalizeGoogleDriveSyncSettings,
  useSettingsStore
} from '~/stores/settings'
import { getSettings as getPersistedSettings } from '~/utils/appDatabase'

describe('useSettingsStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  describe('normalizeGoogleDriveSyncSettings', () => {
    it('returns defaults for nullish or non-object input and normalizes partial objects', () => {
      expect(normalizeGoogleDriveSyncSettings()).toEqual(DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS)
      expect(normalizeGoogleDriveSyncSettings(null)).toEqual(DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS)
      expect(normalizeGoogleDriveSyncSettings('invalid')).toEqual(DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS)

      const normalized = normalizeGoogleDriveSyncSettings({
        enabled: true,
        clientId: 'client-123',
        apiKey: 'AIzaSyDummyKeyForNormalizationCheck12',
        fileId: 'file-abc',
        fileName: '   ',
        includePhotos: false,
        userEmail: 'alice@example.com',
        userName: 'Alice',
        lastSyncedAt: '2026-11-21T10:00:00.000Z',
        lastRemoteVersion: '42'
      })

      expect(normalized).toEqual({
        enabled: true,
        clientId: 'client-123',
        apiKey: 'AIzaSyDummyKeyForNormalizationCheck12',
        fileId: 'file-abc',
        fileName: DEFAULT_GOOGLE_DRIVE_SYNC_SETTINGS.fileName,
        includePhotos: false,
        userEmail: 'alice@example.com',
        userName: 'Alice',
        lastSyncedAt: '2026-11-21T10:00:00.000Z',
        lastRemoteVersion: '42'
      })
    })
  })

  it('updates and persists budget, default organization, Google Drive sync settings, and bulk loadSettings', async () => {
    const store = useSettingsStore()

    expect(store.monthlyBudget).toBe(50)
    expect(store.defaultOrganization).toBe('onlae')
    expect(store.currency).toBe('€')

    await store.updateMonthlyBudget(120)
    await store.updateDefaultOrganization('once')
    await store.updateGoogleDriveSync({
      enabled: true,
      clientId: 'my-client',
      fileId: 'drive-file-1',
      userEmail: 'player@example.com',
      userName: 'Player',
      lastSyncedAt: '2026-11-21T12:00:00.000Z',
      lastRemoteVersion: '7'
    })

    expect(store.monthlyBudget).toBe(120)
    expect(store.defaultOrganization).toBe('once')
    expect(store.googleDriveSync.userEmail).toBe('player@example.com')

    // Clearing optional metadata removes keys cleanly
    await store.updateGoogleDriveSync({
      userEmail: '',
      userName: undefined,
      lastSyncedAt: '',
      lastRemoteVersion: undefined
    })
    expect('userEmail' in store.googleDriveSync).toBe(false)
    expect('userName' in store.googleDriveSync).toBe(false)
    expect('lastSyncedAt' in store.googleDriveSync).toBe(false)
    expect('lastRemoteVersion' in store.googleDriveSync).toBe(false)

    await store.loadSettings({
      monthlyBudget: 80,
      defaultOrganization: 'otros',
      currency: '$',
      openAiApiKey: 'sk-test',
      googleDriveSync: {
        enabled: true,
        clientId: 'loaded-client',
        apiKey: '',
        fileId: 'loaded-file',
        fileName: 'shared.json',
        includePhotos: false
      }
    })

    expect(store.monthlyBudget).toBe(80)
    expect(store.defaultOrganization).toBe('otros')
    expect(store.currency).toBe('$')
    expect('openAiApiKey' in (store as unknown as Record<string, unknown>)).toBe(false)
    expect(store.googleDriveSync.fileName).toBe('shared.json')

    const persisted = await getPersistedSettings()
    expect(persisted).toMatchObject({
      monthlyBudget: 80,
      defaultOrganization: 'otros',
      currency: '$'
    })
    expect('openAiApiKey' in (persisted as unknown as Record<string, unknown>)).toBe(false)
  })
})
