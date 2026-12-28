// @vitest-environment happy-dom
import { IDBFactory } from 'fake-indexeddb'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  useSharedDriveSync,
  type GoogleAuthAdapter,
  type GooglePickerAdapter
} from '~/composables/useSharedDriveSync'
import { useDriveSyncStore } from '~/stores/driveSync'
import { useLotteryStore, type LotteryTicket } from '~/stores/lottery'
import { useSettingsStore } from '~/stores/settings'
import {
  getTickets as getPersistedTickets,
  resetAppDatabaseConnection
} from '~/utils/appDatabase'
import {
  GOOGLE_DRIVE_OAUTH_SCOPES,
  GOOGLE_SESSION_STORAGE_KEY,
  clearLegacyGoogleSessionStorage
} from '~/utils/googleAuth'
import {
  SHARED_SYNC_FILE_NAME,
  type DriveCollaborator
} from '~/utils/googleDriveSync'
import {
  buildLotteryAttachmentId,
  getLotteryAttachment
} from '~/utils/lotteryAttachments'

interface MockDriveFileRecord {
  id: string
  name: string
  version: number
  modifiedTime: string
  trashed: boolean
  content: string
  ownerEmail: string
  ownerName: string
  permissions: DriveCollaborator[]
}

class MockGoogleDriveBackend {
  files = new Map<string, MockDriveFileRecord>()
  validTokens = new Map<string, { email: string, name: string }>()
  authorizedFilesByEmail = new Map<string, Set<string>>()
  enforceDriveFileScope = false
  driveFileDeniedStatus: 404 | 403 = 404
  onBeforeVersionCheck?: (fileId: string, token: string) => void
  private nextFileSeq = 1
  private nextPermSeq = 1

  registerUser(token: string, email: string, name: string) {
    this.validTokens.set(token, { email, name })
  }

  expireToken(token: string) {
    this.validTokens.delete(token)
  }

  authorizeFileForUser(email: string, fileId: string) {
    const key = email.toLowerCase()
    const set = this.authorizedFilesByEmail.get(key) ?? new Set<string>()
    set.add(fileId)
    this.authorizedFilesByEmail.set(key, set)
  }

  private isFileAuthorizedForApp(email: string, fileId: string): boolean {
    if (!this.enforceDriveFileScope) return true
    return this.authorizedFilesByEmail.get(email.toLowerCase())?.has(fileId) ?? false
  }

  private createResponse(body: unknown, status = 200): Response {
    const textBody = typeof body === 'string' ? body : JSON.stringify(body)
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
      text: async () => textBody
    } as unknown as Response
  }

  private getUserForHeader(headers?: HeadersInit): { email: string, name: string } | null {
    const authHeader = headers instanceof Headers
      ? headers.get('Authorization')
      : Array.isArray(headers)
        ? headers.find(([k]) => k.toLowerCase() === 'authorization')?.[1]
        : (headers as Record<string, string> | undefined)?.Authorization
    const token = authHeader?.replace(/^Bearer\s+/i, '').trim()
    if (!token) return null
    return this.validTokens.get(token) ?? null
  }

  createFetch(): typeof fetch {
    return (async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const urlString = String(input)
      const url = new URL(urlString)
      const method = (init.method || 'GET').toUpperCase()
      const user = this.getUserForHeader(init.headers)

      if (!user) {
        return this.createResponse({ error: { message: 'Invalid Credentials' } }, 401)
      }

      const authHeader = (init.headers as Record<string, string> | undefined)?.Authorization || ''
      const rawToken = authHeader.replace(/^Bearer\s+/i, '').trim()

      // POST /upload/drive/v3/files?uploadType=multipart
      if (method === 'POST' && url.pathname.endsWith('/upload/drive/v3/files')) {
        const bodyText = String(init.body || '')
        const parts = bodyText.split(/--lotocontrol_drive_boundary(?:--)?\r?\n/).filter(Boolean)
        const extractJsonPart = (part: string) => {
          const splitIndex = part.indexOf('\r\n\r\n')
          return splitIndex === -1 ? part.trim() : part.slice(splitIndex + 4).trim()
        }
        const metaPart = JSON.parse(extractJsonPart(parts[0] || '{}')) as { name?: string }
        const contentPart = extractJsonPart(parts[1] || '{}')

        const id = `mockDriveFileId000${this.nextFileSeq++}`
        const record: MockDriveFileRecord = {
          id,
          name: metaPart.name || SHARED_SYNC_FILE_NAME,
          version: 1,
          modifiedTime: new Date().toISOString(),
          trashed: false,
          content: contentPart,
          ownerEmail: user.email,
          ownerName: user.name,
          permissions: [
            {
              id: `perm-${this.nextPermSeq++}`,
              emailAddress: user.email,
              displayName: user.name,
              role: 'owner',
              type: 'user'
            }
          ]
        }
        this.files.set(id, record)
        this.authorizeFileForUser(user.email, id)
        return this.createResponse({
          id: record.id,
          name: record.name,
          version: String(record.version),
          modifiedTime: record.modifiedTime,
          webViewLink: `https://drive.google.com/file/d/${record.id}/view`,
          capabilities: { canEdit: true }
        })
      }

      // GET /drive/v3/files (list)
      if (method === 'GET' && url.pathname === '/drive/v3/files') {
        const accessible = Array.from(this.files.values()).filter(file =>
          !file.trashed
          && file.permissions.some(p => p.emailAddress?.toLowerCase() === user.email.toLowerCase())
          && this.isFileAuthorizedForApp(user.email, file.id)
        )
        return this.createResponse({
          files: accessible.map(file => ({
            id: file.id,
            name: file.name,
            modifiedTime: file.modifiedTime,
            version: String(file.version),
            shared: file.permissions.length > 1,
            owners: [{ displayName: file.ownerName, emailAddress: file.ownerEmail }],
            capabilities: {
              canEdit: file.permissions.some(
                p => p.emailAddress?.toLowerCase() === user.email.toLowerCase() && (p.role === 'owner' || p.role === 'writer')
              )
            }
          }))
        })
      }

      // POST /drive/v3/files/:id/permissions
      const permMatch = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)\/permissions$/)
      if (method === 'POST' && permMatch?.[1]) {
        const file = this.files.get(decodeURIComponent(permMatch[1]))
        if (!file) return this.createResponse({ error: { message: 'File not found' } }, 404)

        const payload = JSON.parse(String(init.body || '{}')) as {
          emailAddress: string
          role?: string
          type?: string
        }
        const permission: DriveCollaborator = {
          id: `perm-${this.nextPermSeq++}`,
          emailAddress: payload.emailAddress,
          role: payload.role || 'writer',
          type: payload.type || 'user'
        }
        file.permissions.push(permission)
        return this.createResponse(permission)
      }

      // PATCH /upload/drive/v3/files/:id?uploadType=media
      const patchMatch = url.pathname.match(/^\/upload\/drive\/v3\/files\/([^/]+)$/)
      if (method === 'PATCH' && patchMatch?.[1]) {
        const file = this.files.get(decodeURIComponent(patchMatch[1]))
        if (!file) return this.createResponse({ error: { message: 'File not found' } }, 404)
        if (!this.isFileAuthorizedForApp(user.email, file.id)) {
          return this.createResponse({ error: { message: 'App not authorized for file' } }, this.driveFileDeniedStatus)
        }

        const canEdit = file.permissions.some(
          p => p.emailAddress?.toLowerCase() === user.email.toLowerCase() && (p.role === 'owner' || p.role === 'writer')
        )
        if (!canEdit) return this.createResponse({ error: { message: 'Forbidden' } }, 403)

        file.content = String(init.body || '')
        file.version += 1
        file.modifiedTime = new Date().toISOString()

        return this.createResponse({
          id: file.id,
          name: file.name,
          version: String(file.version),
          modifiedTime: file.modifiedTime,
          webViewLink: `https://drive.google.com/file/d/${file.id}/view`,
          capabilities: { canEdit: true }
        })
      }

      // GET /drive/v3/files/:id (metadata or alt=media)
      const getMatch = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/)
      if (method === 'GET' && getMatch?.[1]) {
        const fileId = decodeURIComponent(getMatch[1])
        const file = this.files.get(fileId)
        if (!file) return this.createResponse({ error: { message: 'File not found' } }, 404)

        const hasAccess = file.permissions.some(
          p => p.emailAddress?.toLowerCase() === user.email.toLowerCase()
        )
        if (!hasAccess) return this.createResponse({ error: { message: 'Forbidden' } }, 403)
        if (!this.isFileAuthorizedForApp(user.email, file.id)) {
          return this.createResponse(
            { error: { message: 'File not authorized for app under drive.file' } },
            this.driveFileDeniedStatus
          )
        }

        if (url.searchParams.get('alt') === 'media') {
          return this.createResponse(file.content)
        }

        // Hook for simulating concurrent writes between download and pre-write check
        this.onBeforeVersionCheck?.(fileId, rawToken)

        const canEdit = file.permissions.some(
          p => p.emailAddress?.toLowerCase() === user.email.toLowerCase() && (p.role === 'owner' || p.role === 'writer')
        )

        return this.createResponse({
          id: file.id,
          name: file.name,
          version: String(file.version),
          modifiedTime: file.modifiedTime,
          trashed: file.trashed,
          webViewLink: `https://drive.google.com/file/d/${file.id}/view`,
          capabilities: { canEdit },
          permissions: file.permissions
        })
      }

      return this.createResponse({ error: { message: `Unhandled route ${method} ${urlString}` } }, 404)
    }) as typeof fetch
  }
}

const TEST_ALICE_CLIENT_ID = '1234567890-alice.apps.googleusercontent.com'
const TEST_BUILTIN_CLIENT_ID = '1234567890-builtin.apps.googleusercontent.com'
const TEST_CUSTOM_CLIENT_ID = '1234567890-custom.apps.googleusercontent.com'
const TEST_OTHER_CLIENT_ID = '9876543210-other.apps.googleusercontent.com'
const TEST_BUILTIN_API_KEY = 'AIzaSyBuiltIn1234567890abcdefghijkLMNOP'
const TEST_CUSTOM_API_KEY = 'AIzaSyCustom9876543210zyxwvutsrqpoLMNOP'

interface SimulatedUserDevice {
  name: string
  email: string
  token: string
  pinia: Pinia
  idb: IDBFactory
  run: <T>(fn: () => Promise<T> | T) => Promise<T>
}

const createSimulatedDevice = (
  backend: MockGoogleDriveBackend,
  params: { name: string, email: string, token: string }
): SimulatedUserDevice => {
  backend.registerUser(params.token, params.email, params.name)
  const device: SimulatedUserDevice = {
    name: params.name,
    email: params.email,
    token: params.token,
    pinia: createPinia(),
    idb: new IDBFactory(),
    async run<T>(fn: () => Promise<T> | T): Promise<T> {
      setActivePinia(device.pinia)
      vi.stubGlobal('indexedDB', device.idb)
      resetAppDatabaseConnection()
      return await fn()
    }
  }
  return device
}

const createDeviceSync = (
  backend: MockGoogleDriveBackend,
  device: SimulatedUserDevice,
  overrides?: {
    builtInClientIdOverride?: string
    builtInApiKeyOverride?: string
    pickerAdapter?: Partial<GooglePickerAdapter>
  }
) => {
  const authAdapter: GoogleAuthAdapter = {
    clearLegacyGoogleSessionStorage: () => {
      clearLegacyGoogleSessionStorage()
    },
    loadGoogleIdentityScript: async () => {},
    requestGoogleAccessToken: async () => ({
      accessToken: device.token,
      expiresAt: Date.now() + 3600_000
    }),
    fetchGoogleUserProfile: async () => ({
      email: device.email,
      name: device.name
    }),
    revokeGoogleAccessToken: async () => {
      clearLegacyGoogleSessionStorage()
    }
  }

  return useSharedDriveSync({
    fetchImpl: backend.createFetch(),
    authAdapter,
    pickerAdapter: overrides?.pickerAdapter,
    builtInClientIdOverride: overrides?.builtInClientIdOverride ?? '',
    builtInApiKeyOverride: overrides?.builtInApiKeyOverride ?? ''
  })
}

const buildTicket = (overrides: Partial<LotteryTicket> = {}): LotteryTicket => ({
  id: `t-${Math.random().toString(36).slice(2, 8)}`,
  title: 'Décimo Navidad',
  organization: 'onlae',
  game: 'nacional',
  gameName: 'Lotería Nacional',
  date: '2026-12-10',
  drawDate: '2026-12-22',
  numbers: '79241',
  betsCount: 1,
  cost: 20,
  status: 'pending',
  prize: 0,
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-10T10:00:00.000Z',
  ...overrides
})

describe('useSharedDriveSync two-user E2E sync', () => {
  let backend: MockGoogleDriveBackend
  let alice: SimulatedUserDevice
  let bob: SimulatedUserDevice

  beforeEach(() => {
    sessionStorage.clear()
    backend = new MockGoogleDriveBackend()
    alice = createSimulatedDevice(backend, {
      name: 'Alice',
      email: 'alice@example.com',
      token: 'token-alice'
    })
    bob = createSimulatedDevice(backend, {
      name: 'Bob',
      email: 'bob@example.com',
      token: 'token-bob'
    })
  })

  afterEach(() => {
    sessionStorage.clear()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('syncs shared tickets with IndexedDB photos between User A and User B while keeping private tickets isolated', async () => {
    const samplePhoto = `data:image/jpeg;base64,${'A'.repeat(240)}`
    let createdFileId = ''

    // User A sets up clientId, connects, creates private & shared tickets, creates file and invites User B
    await alice.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const sync = createDeviceSync(backend, alice)

      expect(await sync.saveClientId(TEST_ALICE_CLIENT_ID)).toBe(true)
      expect(sync.isConfigured.value).toBe(true)
      expect(await sync.connectGoogle()).toBe(true)

      await lotteryStore.saveTicket(buildTicket({
        id: 'private-alice-1',
        title: 'Boleto secreto de Alice',
        shared: false
      }))

      await lotteryStore.saveTicket(buildTicket({
        id: 'shared-1',
        title: 'Décimo compartido Navidad',
        shared: true,
        ticketPhoto: samplePhoto,
        ticketPhotoName: 'navidad.jpg',
        ticketPhotoType: 'image/jpeg'
      }))

      expect(lotteryStore.sharedTicketsCount).toBe(1)
      expect(lotteryStore.getFilteredTickets({ visibility: 'shared' }).map(t => t.id)).toEqual(['shared-1'])
      expect(lotteryStore.getFilteredTickets({ visibility: 'private' }).map(t => t.id)).toEqual(['private-alice-1'])

      const meta = await sync.createAndLinkSharedFile()
      expect(meta).not.toBeNull()
      createdFileId = meta!.id
      expect(sync.isLinked.value).toBe(true)
      expect(sync.lastSummary.value?.pushedCount).toBe(1)

      const invited = await sync.inviteCollaborator('bob@example.com')
      expect(invited).toBe(true)
      expect(sync.collaborators.value.some(c => c.emailAddress === 'bob@example.com')).toBe(true)
    })

    // User B discovers the file shared with him, links it, and receives shared ticket + photo in IndexedDB
    await bob.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const sync = createDeviceSync(backend, bob, {
        builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID
      })

      await lotteryStore.saveTicket(buildTicket({
        id: 'private-bob-1',
        title: 'Boleto privado de Bob',
        shared: false
      }))

      expect(await sync.connectGoogle()).toBe(true)
      const discovered = await sync.discoverSharedFiles()
      expect(discovered).toHaveLength(1)
      expect(discovered[0]?.id).toBe(createdFileId)

      const linked = await sync.linkSharedFile(createdFileId)
      expect(linked).toBe(true)
      expect(sync.lastSummary.value?.pulledCount).toBe(1)

      // Bob has his own private ticket + the shared ticket, NEVER Alice's private ticket
      expect(lotteryStore.tickets.map(t => t.id).sort()).toEqual(['private-bob-1', 'shared-1'])

      const syncedTicket = lotteryStore.tickets.find(t => t.id === 'shared-1')
      expect(syncedTicket?.shared).toBe(true)
      expect(syncedTicket?.ticketPhoto).toBeUndefined()
      expect(syncedTicket?.ticketPhotoId).toBe('ticket_photo:shared-1')

      // Photo is stored in Bob's IndexedDB attachment store, and appState does not contain raw data URL
      const storedAttachment = await getLotteryAttachment(syncedTicket!.ticketPhotoId!)
      expect(storedAttachment?.dataUrl).toBe(samplePhoto)

      const persistedTickets = await getPersistedTickets()
      const persistedShared = persistedTickets?.find(t => t.id === 'shared-1')
      expect(persistedShared?.ticketPhoto).toBeUndefined()
    })
  })

  it('propagates status, prize, collected updates, deletions, unsharing, and re-sharing across users while keeping clearAll safe', async () => {
    let fileId = ''

    // Setup shared file with two shared tickets on Alice
    await alice.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const sync = createDeviceSync(backend, alice, { builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID })
      await sync.connectGoogle()

      await lotteryStore.saveTicket(buildTicket({ id: 'shared-a', title: 'Boleto A', shared: true }))
      await lotteryStore.saveTicket(buildTicket({ id: 'shared-b', title: 'Boleto B', shared: true }))

      const meta = await sync.createAndLinkSharedFile()
      fileId = meta!.id
      await sync.inviteCollaborator('bob@example.com')
    })

    // Bob links and receives both tickets, then updates status/prize/collected on shared-a and unshares shared-b
    await bob.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const sync = createDeviceSync(backend, bob, { builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID })
      await sync.connectGoogle()
      await sync.linkSharedFile(fileId)

      expect(lotteryStore.tickets.map(t => t.id).sort()).toEqual(['shared-a', 'shared-b'])

      // Ensure timestamp advances strictly beyond initial creation
      await new Promise(resolve => setTimeout(resolve, 10))
      await lotteryStore.updatePrizeStatus('shared-a', 'won', 120)
      await lotteryStore.setPrizeCollected('shared-a', true)
      await lotteryStore.toggleTicketShared('shared-b', false, 'bob@example.com')

      const summary = await sync.syncNow()
      expect(summary?.pushedCount).toBe(1)
      expect(summary?.deletedRemoteCount).toBe(1)
      // Bob keeps shared-b locally as private!
      expect(lotteryStore.tickets.find(t => t.id === 'shared-b')?.shared).toBe(false)
    })

    // Alice syncs: receives won/collected on shared-a, loses unshared shared-b, then deletes shared-a
    await alice.run(async () => {
      const lotteryStore = useLotteryStore()
      const sync = createDeviceSync(backend, alice, { builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID })

      const summary = await sync.syncNow()
      expect(summary?.pulledCount).toBe(1)
      expect(summary?.deletedLocalCount).toBe(1)

      const updatedA = lotteryStore.tickets.find(t => t.id === 'shared-a')
      expect(updatedA?.status).toBe('won')
      expect(updatedA?.prize).toBe(120)
      expect(updatedA?.collected).toBe(true)
      expect(lotteryStore.tickets.find(t => t.id === 'shared-b')).toBeUndefined()

      // Alice deletes shared-a
      await new Promise(resolve => setTimeout(resolve, 10))
      await lotteryStore.deleteTicket('shared-a')
      const delSummary = await sync.syncNow()
      expect(delSummary?.deletedRemoteCount).toBe(1)
    })

    // Bob syncs: shared-a is deleted locally; then Bob re-shares shared-b to revive it
    await bob.run(async () => {
      const lotteryStore = useLotteryStore()
      const sync = createDeviceSync(backend, bob, { builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID })

      const summary = await sync.syncNow()
      expect(summary?.deletedLocalCount).toBe(1)
      expect(lotteryStore.tickets.find(t => t.id === 'shared-a')).toBeUndefined()

      await new Promise(resolve => setTimeout(resolve, 10))
      await lotteryStore.toggleTicketShared('shared-b', true, 'bob@example.com')
      const reviveSummary = await sync.syncNow()
      expect(reviveSummary?.pushedCount).toBe(1)
    })

    // Alice clears local data (clearAll must NOT create tombstones!) and syncs -> pulls revived shared-b safely
    await alice.run(async () => {
      const lotteryStore = useLotteryStore()
      const sync = createDeviceSync(backend, alice, { builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID })

      await lotteryStore.clearAll()
      expect(lotteryStore.tickets).toHaveLength(0)
      expect(lotteryStore.sharedTombstones).toHaveLength(0)

      const summary = await sync.syncNow()
      expect(summary?.pulledCount).toBe(1)
      expect(summary?.deletedRemoteCount).toBe(0)
      expect(lotteryStore.tickets.map(t => t.id)).toEqual(['shared-b'])
    })
  })

  it('auto-retries without data loss when a concurrent write bumps remote file version before upload', async () => {
    let fileId = ''

    await alice.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const sync = createDeviceSync(backend, alice, { builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID })
      await sync.connectGoogle()
      const meta = await sync.createAndLinkSharedFile()
      fileId = meta!.id
      await sync.inviteCollaborator('bob@example.com')
    })

    await bob.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const sync = createDeviceSync(backend, bob, { builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID })
      await sync.connectGoogle()
      await sync.linkSharedFile(fileId)
    })

    // Bob saves concurrent-bob locally before the concurrent Drive write completes
    let bobSavedTicket: LotteryTicket | undefined
    await bob.run(async () => {
      const lotteryStore = useLotteryStore()
      const saved = await lotteryStore.saveTicket(buildTicket({
        id: 'concurrent-bob',
        title: 'Ticket concurrente de Bob',
        shared: true,
        sharedBy: 'bob@example.com',
        sharedUpdatedBy: 'bob@example.com'
      }))
      bobSavedTicket = saved.ticket
    })

    // Alice adds a new shared ticket locally. Right before Alice's pre-write version check,
    // simulate Bob concurrently writing his ticket to Drive!
    await alice.run(async () => {
      const lotteryStore = useLotteryStore()
      const sync = createDeviceSync(backend, alice, { builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID })

      await lotteryStore.saveTicket(buildTicket({
        id: 'concurrent-alice',
        title: 'Ticket concurrente de Alice',
        shared: true
      }))

      let aliceMetaCalls = 0
      backend.onBeforeVersionCheck = (checkedFileId, token) => {
        if (checkedFileId !== fileId || token !== alice.token) return
        aliceMetaCalls++
        // Call 1 is downloadSharedDriveFile's metadata fetch; Call 2 is uploadSharedDriveFile's pre-write version check
        if (aliceMetaCalls === 2) {
          const record = backend.files.get(fileId)!
          const currentDoc = JSON.parse(record.content)
          currentDoc.revision += 1
          currentDoc.tickets.push({
            ...bobSavedTicket,
            shared: true,
            sharedBy: 'bob@example.com',
            sharedUpdatedBy: 'bob@example.com'
          })
          record.content = JSON.stringify(currentDoc)
          record.version += 1
        }
      }

      const summary = await sync.syncNow()
      backend.onBeforeVersionCheck = undefined

      expect(summary).not.toBeNull()
      expect(summary?.remoteUpdated).toBe(true)
      expect(summary?.pulledCount).toBe(1)
      expect(summary?.pushedCount).toBe(1)
      expect(lotteryStore.tickets.map(t => t.id).sort()).toEqual([
        'concurrent-alice',
        'concurrent-bob'
      ])
    })

    // Bob syncs and pulls only Alice's concurrent ticket, keeping both intact
    await bob.run(async () => {
      const lotteryStore = useLotteryStore()
      const sync = createDeviceSync(backend, bob, { builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID })
      const summary = await sync.syncNow()
      expect(summary?.pulledCount).toBe(1)
      expect(summary?.pushedCount).toBe(0)
      expect(lotteryStore.tickets.map(t => t.id).sort()).toEqual([
        'concurrent-alice',
        'concurrent-bob'
      ])
    })
  })

  it('transitions to needsReconnect and clears in-memory session when Drive returns HTTP 401', async () => {
    await alice.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const driveSyncStore = useDriveSyncStore()
      const sync = createDeviceSync(backend, alice, { builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID })
      await sync.connectGoogle()
      await sync.createAndLinkSharedFile()

      expect(sync.isConnected.value).toBe(true)

      // Expire Alice's token on the backend
      backend.expireToken(alice.token)

      const summary = await sync.syncNow({ interactiveAuth: false })
      expect(summary).toBeNull()
      expect(sync.isConnected.value).toBe(false)
      expect(sync.needsReconnect.value).toBe(true)
      expect(driveSyncStore.accessToken).toBeNull()
      expect(sync.lastError.value).toContain('caducado')
    })
  })

  it('requires explicit confirmation for invite query params and supports unlink, disconnect, and syncIfReady throttling', async () => {
    let inviteUrl = ''
    let createdFileId = ''

    await alice.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const sync = createDeviceSync(backend, alice)

      expect(await sync.saveClientId(TEST_CUSTOM_CLIENT_ID)).toBe(true)
      await sync.connectGoogle()
      await lotteryStore.saveTicket(buildTicket({ id: 'from-invite', title: 'Invitado', shared: true }))

      const meta = await sync.createAndLinkSharedFile()
      createdFileId = meta!.id
      await sync.inviteCollaborator('bob@example.com')

      inviteUrl = sync.getInviteUrl('https://redneck-vibecoding.github.io/Loterias-PWA/') || ''
      expect(inviteUrl).toContain(`driveFileId=${createdFileId}`)
      expect(inviteUrl).toContain(`driveClientId=${TEST_CUSTOM_CLIENT_ID}`)
    })

    await bob.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const settingsStore = useSettingsStore()
      const sync = createDeviceSync(backend, bob)

      const parsedUrl = new URL(inviteUrl)
      const queryObj = Object.fromEntries(parsedUrl.searchParams.entries())

      // Inspecting invite MUST NOT mutate settingsStore until explicitly confirmed
      const inspected = sync.inspectInviteFromQuery(queryObj)
      expect(inspected.found).toBe(true)
      expect(inspected.invite).toEqual({
        fileId: createdFileId,
        clientId: TEST_CUSTOM_CLIENT_ID,
        clientIdIgnoredBecauseBuiltIn: false,
        replacesExistingFile: false,
        replacesExistingClientId: false
      })
      expect(sync.pendingInvite.value).toEqual(inspected.invite)
      expect(settingsStore.googleDriveSync.fileId).toBe('')
      expect(settingsStore.googleDriveSync.clientId).toBe('')
      expect(settingsStore.googleDriveSync.enabled).toBe(false)

      // Confirming applies the invite and clears pendingInvite
      const confirmed = await sync.confirmPendingInvite()
      expect(confirmed).toEqual({ applied: true, fileId: createdFileId })
      expect(sync.pendingInvite.value).toBeNull()
      expect(settingsStore.googleDriveSync.fileId).toBe(createdFileId)
      expect(settingsStore.googleDriveSync.clientId).toBe(TEST_CUSTOM_CLIENT_ID)
      expect(settingsStore.googleDriveSync.enabled).toBe(true)

      // Now Bob connects and syncs
      expect(await sync.connectGoogle()).toBe(true)
      expect(await sync.syncIfReady({ minIntervalMs: 0 })).toBe(true)
      expect(lotteryStore.tickets.map(t => t.id)).toEqual(['from-invite'])

      // Immediate second syncIfReady with default interval is throttled
      expect(await sync.syncIfReady()).toBe(false)

      // Unlink preserves local tickets
      await sync.unlinkSharedFile()
      expect(sync.isLinked.value).toBe(false)
      expect(lotteryStore.tickets.map(t => t.id)).toEqual(['from-invite'])

      // Disconnect clears session while preserving clientId
      await sync.disconnectGoogle()
      expect(sync.isConnected.value).toBe(false)
      expect(settingsStore.googleDriveSync.clientId).toBe(TEST_CUSTOM_CLIENT_ID)
    })
  })

  it('protects existing settings on invite inspection, ignores driveClientId when builtInClientId is set, and supports dismissPendingInvite', async () => {
    await bob.run(async () => {
      const settingsStore = useSettingsStore()
      await settingsStore.updateGoogleDriveSync({
        enabled: true,
        fileId: '1ExistingSharedFileId12345',
        clientId: TEST_CUSTOM_CLIENT_ID,
        lastRemoteVersion: '7',
        lastSyncedAt: '2026-12-10T10:00:00.000Z'
      })

      // Without builtInClientId: flags replacement without mutating existing settings
      const syncCustom = createDeviceSync(backend, bob)
      const incomingFileId = '1IncomingSharedFileId99999'

      const inspected = syncCustom.inspectInviteFromQuery({
        driveFileId: incomingFileId,
        driveClientId: TEST_OTHER_CLIENT_ID
      })
      expect(inspected.found).toBe(true)
      expect(inspected.invite).toEqual({
        fileId: incomingFileId,
        clientId: TEST_OTHER_CLIENT_ID,
        clientIdIgnoredBecauseBuiltIn: false,
        replacesExistingFile: true,
        replacesExistingClientId: true
      })
      expect(settingsStore.googleDriveSync.fileId).toBe('1ExistingSharedFileId12345')
      expect(settingsStore.googleDriveSync.clientId).toBe(TEST_CUSTOM_CLIENT_ID)

      // Dismissing leaves existing settings completely untouched
      syncCustom.dismissPendingInvite()
      expect(syncCustom.pendingInvite.value).toBeNull()
      expect(settingsStore.googleDriveSync.fileId).toBe('1ExistingSharedFileId12345')
      expect(settingsStore.googleDriveSync.clientId).toBe(TEST_CUSTOM_CLIENT_ID)
      expect(settingsStore.googleDriveSync.lastRemoteVersion).toBe('7')

      // With builtInClientId: incoming driveClientId is ignored
      const syncBuiltIn = createDeviceSync(backend, bob, {
        builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID
      })

      // Only driveClientId with built-in Client ID -> ignored completely
      expect(syncBuiltIn.inspectInviteFromQuery({
        driveClientId: TEST_OTHER_CLIENT_ID
      })).toEqual({ found: false, invite: null })
      expect(syncBuiltIn.pendingInvite.value).toBeNull()

      // driveFileId + driveClientId with built-in Client ID -> keeps fileId, ignores clientId
      const builtInInspected = syncBuiltIn.inspectInviteFromQuery({
        driveFileId: incomingFileId,
        driveClientId: TEST_OTHER_CLIENT_ID
      })
      expect(builtInInspected.found).toBe(true)
      expect(builtInInspected.invite).toEqual({
        fileId: incomingFileId,
        clientId: null,
        clientIdIgnoredBecauseBuiltIn: true,
        replacesExistingFile: true,
        replacesExistingClientId: false
      })

      const confirmed = await syncBuiltIn.confirmPendingInvite()
      expect(confirmed).toEqual({ applied: true, fileId: incomingFileId })
      expect(settingsStore.googleDriveSync.fileId).toBe(incomingFileId)
      expect(settingsStore.googleDriveSync.clientId).toBe(TEST_CUSTOM_CLIENT_ID)
      expect(settingsStore.googleDriveSync.lastRemoteVersion).toBeUndefined()
      expect(settingsStore.googleDriveSync.lastSyncedAt).toBeUndefined()
    })
  })

  it('validates Client ID format in saveClientId with Spanish error message', async () => {
    await alice.run(async () => {
      const settingsStore = useSettingsStore()
      const sync = createDeviceSync(backend, alice)

      expect(await sync.saveClientId('not-a-valid-client-id')).toBe(false)
      expect(sync.lastError.value).toBe(
        'El Client ID de Google OAuth no es válido. Debe terminar en .apps.googleusercontent.com.'
      )
      expect(settingsStore.googleDriveSync.clientId).toBe('')

      expect(await sync.saveClientId('  ' + TEST_ALICE_CLIENT_ID + '  ')).toBe(true)
      expect(sync.lastError.value).toBeNull()
      expect(settingsStore.googleDriveSync.clientId).toBe(TEST_ALICE_CLIENT_ID)

      // Empty string clears stored clientId cleanly
      expect(await sync.saveClientId('   ')).toBe(true)
      expect(settingsStore.googleDriveSync.clientId).toBe('')
    })
  })

  it('keeps OAuth tokens strictly in memory, never writes to sessionStorage, and cleans up legacy storage', async () => {
    await alice.run(async () => {
      const settingsStore = useSettingsStore()
      const driveSyncStore = useDriveSyncStore()
      const sync = createDeviceSync(backend, alice, { builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID })

      // Seed legacy sessionStorage entry as if created by an older version
      sessionStorage.setItem(
        GOOGLE_SESSION_STORAGE_KEY,
        JSON.stringify({
          accessToken: 'legacy-token',
          expiresAt: Date.now() + 600_000,
          email: alice.email
        })
      )

      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')

      // Old backup without googleDriveSync field keeps valid defaults
      await settingsStore.loadSettings({
        monthlyBudget: 80,
        defaultOrganization: 'once',
        currency: '€'
      })
      expect(settingsStore.monthlyBudget).toBe(80)
      expect(settingsStore.googleDriveSync).toMatchObject({
        enabled: false,
        clientId: '',
        fileId: '',
        fileName: SHARED_SYNC_FILE_NAME,
        includePhotos: true
      })

      // Partial googleDriveSync backup merges safely with defaults
      await settingsStore.loadSettings({
        googleDriveSync: {
          enabled: true,
          fileId: '1PartialBackupFileId123'
        } as unknown as typeof settingsStore.googleDriveSync
      })
      expect(settingsStore.googleDriveSync).toMatchObject({
        enabled: true,
        fileId: '1PartialBackupFileId123',
        fileName: SHARED_SYNC_FILE_NAME,
        includePhotos: true
      })

      // restoreSession deletes legacy sessionStorage key and does NOT trust it
      expect(sync.restoreSession()).toBe(false)
      expect(sessionStorage.getItem(GOOGLE_SESSION_STORAGE_KEY)).toBeNull()
      expect(sync.isConnected.value).toBe(false)
      expect(sync.needsReconnect.value).toBe(true)

      // Connecting with Google keeps token strictly in memory and NEVER writes to sessionStorage
      expect(await sync.connectGoogle()).toBe(true)
      expect(sync.isConnected.value).toBe(true)
      expect(sync.needsReconnect.value).toBe(false)
      expect(setItemSpy).not.toHaveBeenCalled()
      expect(sessionStorage.getItem(GOOGLE_SESSION_STORAGE_KEY)).toBeNull()

      // Valid in-memory session restores cleanly
      expect(sync.restoreSession()).toBe(true)
      expect(sync.isConnected.value).toBe(true)

      // Expired in-memory session is cleared and flags needsReconnect when linked & enabled
      driveSyncStore.tokenExpiresAt = Date.now() - 5_000
      expect(sync.restoreSession()).toBe(false)
      expect(sync.isConnected.value).toBe(false)
      expect(sync.needsReconnect.value).toBe(true)
      expect(driveSyncStore.accessToken).toBeNull()
    })
  })

  it('strips unsafe photo URLs in lotteryStore.applySharedSyncResult and saveTicket without writing IndexedDB attachments', async () => {
    await bob.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true

      const unsafeUrls = [
        'javascript:alert(1)',
        'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
        'https://evil.test/track.png'
      ]

      await lotteryStore.applySharedSyncResult({
        upserted: unsafeUrls.map((unsafeUrl, index) =>
          buildTicket({
            id: `unsafe-sync-${index}`,
            shared: true,
            ticketPhoto: unsafeUrl,
            ticketPhotoName: 'evil.svg',
            ticketPhotoType: 'image/svg+xml'
          })
        ),
        removedIds: [],
        tombstones: []
      })

      for (let index = 0; index < unsafeUrls.length; index++) {
        const id = `unsafe-sync-${index}`
        const ticket = lotteryStore.tickets.find(t => t.id === id)
        expect(ticket).toBeDefined()
        expect(ticket?.ticketPhoto).toBeUndefined()
        expect(ticket?.ticketPhotoId).toBeUndefined()
        expect(await getLotteryAttachment(buildLotteryAttachmentId(id))).toBeNull()
      }

      // Local saveTicket also strips unsafe ticketPhoto URLs
      const saved = await lotteryStore.saveTicket(buildTicket({
        id: 'unsafe-local-1',
        ticketPhoto: 'data:image/svg+xml;base64,PHN2Zz4=',
        ticketPhotoName: 'evil.svg',
        ticketPhotoType: 'image/svg+xml'
      }))
      expect(saved.ticket.ticketPhoto).toBeUndefined()
      expect(saved.ticket.ticketPhotoId).toBeUndefined()
      expect(await getLotteryAttachment(buildLotteryAttachmentId('unsafe-local-1'))).toBeNull()
    })
  })

  it('requests least-privilege drive.file OAuth scope rather than full drive access', () => {
    const scopes = GOOGLE_DRIVE_OAUTH_SCOPES.split(/\s+/)
    expect(scopes).toContain('https://www.googleapis.com/auth/drive.file')
    expect(scopes).not.toContain('https://www.googleapis.com/auth/drive')
  })

  it('validates API key in saveApiKey, applies builtInApiKey precedence, and computes isPickerConfigured', async () => {
    await alice.run(async () => {
      const settingsStore = useSettingsStore()
      const sync = createDeviceSync(backend, alice, {
        builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID,
        builtInApiKeyOverride: TEST_BUILTIN_API_KEY
      })

      expect(sync.builtInApiKey.value).toBe(TEST_BUILTIN_API_KEY)
      expect(sync.effectiveApiKey.value).toBe(TEST_BUILTIN_API_KEY)
      expect(sync.isPickerConfigured.value).toBe(true)

      // Invalid API key is rejected with Spanish error and leaves saved apiKey untouched
      expect(await sync.saveApiKey('invalid-key')).toBe(false)
      expect(sync.lastError.value).toBe(
        'La API Key de Google Picker no es válida. Debe empezar por AIza.'
      )
      expect(settingsStore.googleDriveSync.apiKey).toBe('')
      expect(sync.effectiveApiKey.value).toBe(TEST_BUILTIN_API_KEY)

      // Custom valid API key overrides built-in API key
      expect(await sync.saveApiKey(`  ${TEST_CUSTOM_API_KEY}  `)).toBe(true)
      expect(sync.lastError.value).toBeNull()
      expect(settingsStore.googleDriveSync.apiKey).toBe(TEST_CUSTOM_API_KEY)
      expect(sync.effectiveApiKey.value).toBe(TEST_CUSTOM_API_KEY)
      expect(sync.isPickerConfigured.value).toBe(true)

      // Clearing custom API key falls back to built-in API key
      expect(await sync.saveApiKey('   ')).toBe(true)
      expect(settingsStore.googleDriveSync.apiKey).toBe('')
      expect(sync.effectiveApiKey.value).toBe(TEST_BUILTIN_API_KEY)

      // Without built-in API key or valid Client ID, isPickerConfigured is false
      const unconfiguredSync = createDeviceSync(backend, alice, {
        builtInClientIdOverride: '',
        builtInApiKeyOverride: ''
      })
      expect(unconfiguredSync.isPickerConfigured.value).toBe(false)
      expect(await unconfiguredSync.pickAndLinkSharedFile()).toBe(false)
      expect(unconfiguredSync.lastError.value).toContain('API Key')

      expect(await unconfiguredSync.saveApiKey(TEST_CUSTOM_API_KEY)).toBe(true)
      expect(unconfiguredSync.isPickerConfigured.value).toBe(false)
      expect(await unconfiguredSync.pickAndLinkSharedFile()).toBe(false)
      expect(unconfiguredSync.lastError.value).toContain('Client ID')

      expect(await unconfiguredSync.saveClientId(TEST_ALICE_CLIENT_ID)).toBe(true)
      expect(unconfiguredSync.isPickerConfigured.value).toBe(true)
    })
  })

  it('picks and links User A shared file via Google Picker under drive.file scope and handles Picker cancel cleanly', async () => {
    backend.enforceDriveFileScope = true
    let createdFileId = ''

    await alice.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const sync = createDeviceSync(backend, alice, {
        builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID,
        builtInApiKeyOverride: TEST_BUILTIN_API_KEY
      })

      await sync.connectGoogle()
      await lotteryStore.saveTicket(buildTicket({
        id: 'picked-shared-1',
        title: 'Boleto autorizado con Picker',
        shared: true
      }))

      const meta = await sync.createAndLinkSharedFile()
      expect(meta).not.toBeNull()
      createdFileId = meta!.id
      expect(await sync.inviteCollaborator('bob@example.com')).toBe(true)
    })

    await bob.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true

      const openPickerMock = vi.fn<GooglePickerAdapter['openGoogleDriveFilePicker']>()
      const sync = createDeviceSync(backend, bob, {
        builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID,
        builtInApiKeyOverride: TEST_BUILTIN_API_KEY,
        pickerAdapter: {
          openGoogleDriveFilePicker: openPickerMock
        }
      })

      // Under drive.file, discoverSharedFiles does not list files Bob has not picked yet
      expect(await sync.connectGoogle()).toBe(true)
      expect(await sync.discoverSharedFiles()).toEqual([])

      // Cancelling Picker returns false with NO error
      openPickerMock.mockResolvedValueOnce(null)
      expect(await sync.pickAndLinkSharedFile()).toBe(false)
      expect(sync.isPickingFile.value).toBe(false)
      expect(sync.lastError.value).toBeNull()
      expect(sync.isLinked.value).toBe(false)

      // Picking Alice's file adds it to Bob's drive.file allowlist and syncs shared tickets
      openPickerMock.mockImplementationOnce(async (opts) => {
        expect(opts).toEqual({
          accessToken: bob.token,
          apiKey: TEST_BUILTIN_API_KEY,
          appId: '1234567890'
        })
        backend.authorizeFileForUser(bob.email, createdFileId)
        return {
          id: createdFileId,
          name: SHARED_SYNC_FILE_NAME,
          mimeType: 'application/json'
        }
      })

      expect(await sync.pickAndLinkSharedFile()).toBe(true)
      expect(sync.isPickingFile.value).toBe(false)
      expect(sync.needsPickerAuthorization.value).toBe(false)
      expect(sync.isLinked.value).toBe(true)
      expect(sync.lastError.value).toBeNull()
      expect(lotteryStore.tickets.map(t => t.id)).toEqual(['picked-shared-1'])
    })
  })

  it('sets needsPickerAuthorization on drive.file 404/403 from invite link, ignores trashed/cannotEdit, and recovers via pickAndLinkSharedFile', async () => {
    backend.enforceDriveFileScope = true
    let inviteUrl = ''
    let createdFileId = ''

    await alice.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const sync = createDeviceSync(backend, alice, {
        builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID,
        builtInApiKeyOverride: TEST_BUILTIN_API_KEY
      })

      await sync.connectGoogle()
      await lotteryStore.saveTicket(buildTicket({
        id: 'invite-drive-file-1',
        title: 'Décimo por invitación drive.file',
        shared: true
      }))

      const meta = await sync.createAndLinkSharedFile()
      createdFileId = meta!.id
      await sync.inviteCollaborator('bob@example.com')
      inviteUrl = sync.getInviteUrl('https://redneck-vibecoding.github.io/Loterias-PWA/') || ''
    })

    await bob.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true

      const openPickerMock = vi.fn<GooglePickerAdapter['openGoogleDriveFilePicker']>(async () => {
        backend.authorizeFileForUser(bob.email, createdFileId)
        return {
          id: createdFileId,
          name: SHARED_SYNC_FILE_NAME,
          mimeType: 'application/json'
        }
      })

      const sync = createDeviceSync(backend, bob, {
        builtInClientIdOverride: TEST_BUILTIN_CLIENT_ID,
        builtInApiKeyOverride: TEST_BUILTIN_API_KEY,
        pickerAdapter: {
          openGoogleDriveFilePicker: openPickerMock
        }
      })

      // Bob receives and confirms the invite link (?driveFileId=...)
      const parsedUrl = new URL(inviteUrl)
      const queryObj = Object.fromEntries(parsedUrl.searchParams.entries())
      expect(sync.inspectInviteFromQuery(queryObj).found).toBe(true)
      expect((await sync.confirmPendingInvite()).applied).toBe(true)

      await sync.connectGoogle()

      // First sync fails with HTTP 404 under drive.file -> triggers needsPickerAuthorization
      backend.driveFileDeniedStatus = 404
      expect(await sync.syncNow({ interactiveAuth: false })).toBeNull()
      expect(sync.needsPickerAuthorization.value).toBe(true)
      expect(sync.lastError.value).toBe(
        'Con el permiso seguro de solo archivos autorizados (drive.file), selecciona este archivo una vez con Google Picker para conceder acceso a LotoControl.'
      )

      // Disconnecting clears needsPickerAuthorization
      await sync.disconnectGoogle()
      expect(sync.needsPickerAuthorization.value).toBe(false)

      // Reconnect and test HTTP 403 on linkSharedFile -> also triggers needsPickerAuthorization
      await sync.connectGoogle()
      backend.driveFileDeniedStatus = 403
      expect(await sync.linkSharedFile(createdFileId)).toBe(false)
      expect(sync.needsPickerAuthorization.value).toBe(true)
      expect(sync.lastError.value).toContain('drive.file')

      // Running pickAndLinkSharedFile authorizes the file, resets needsPickerAuthorization, and syncs!
      expect(await sync.pickAndLinkSharedFile()).toBe(true)
      expect(sync.needsPickerAuthorization.value).toBe(false)
      expect(sync.lastError.value).toBeNull()
      expect(lotteryStore.tickets.map(t => t.id)).toEqual(['invite-drive-file-1'])

      // Trashed file (HTTP 404 with code 'trashed') must NOT set needsPickerAuthorization
      const fileRecord = backend.files.get(createdFileId)!
      fileRecord.trashed = true
      expect(await sync.syncNow({ interactiveAuth: false })).toBeNull()
      expect(sync.needsPickerAuthorization.value).toBe(false)
      expect(sync.lastError.value).toContain('papelera')
      fileRecord.trashed = false

      // Read-only collaborator (HTTP 403 with code 'cannotEdit') must NOT set needsPickerAuthorization
      const bobPerm = fileRecord.permissions.find(p => p.emailAddress === bob.email)!
      bobPerm.role = 'reader'
      await lotteryStore.saveTicket(buildTicket({
        id: 'bob-local-shared-write',
        title: 'Intento de escritura sin permiso',
        shared: true
      }))
      expect(await sync.syncNow({ interactiveAuth: false })).toBeNull()
      expect(sync.needsPickerAuthorization.value).toBe(false)
      expect(sync.lastError.value).toContain('lectura')

      // Unlinking also resets needsPickerAuthorization cleanly
      bobPerm.role = 'writer'
      backend.authorizedFilesByEmail.get(bob.email)?.delete(createdFileId)
      expect(await sync.syncNow({ interactiveAuth: false })).toBeNull()
      expect(sync.needsPickerAuthorization.value).toBe(true)
      await sync.unlinkSharedFile()
      expect(sync.needsPickerAuthorization.value).toBe(false)
    })
  })

  it('validates clientId, file IDs, invite emails, discoverSharedFiles, includePhotos, and unlinked/read-only guards', async () => {
    await alice.run(async () => {
      const sync = createDeviceSync(backend, alice)

      // Connecting without clientId sets lastError and returns false
      expect(await sync.connectGoogle()).toBe(false)
      expect(sync.lastError.value).toContain('Client ID')

      // Unlinked sync / invite / getInviteUrl / refreshCollaborators guards
      expect(await sync.syncNow({ interactiveAuth: false })).toBeNull()
      expect(sync.lastError.value).toContain('archivo compartido vinculado')
      expect(sync.getInviteUrl('https://example.com')).toBeNull()
      expect(await sync.refreshCollaborators()).toEqual([])
      expect(await sync.inviteCollaborator('invalid-email')).toBe(false)
      expect(sync.lastError.value).toContain('correo electrónico válida')
      expect(await sync.inviteCollaborator('bob@example.com')).toBe(false)
      expect(sync.lastError.value).toContain('Vincula primero')

      // Invalid Drive link/ID guard
      expect(await sync.linkSharedFile('   ')).toBe(false)
      expect(sync.lastError.value).toContain('no es válido')

      // Empty invite query is a no-op
      expect(sync.inspectInviteFromQuery({})).toEqual({ found: false, invite: null })

      // Reject invalid Client ID, accept valid Client ID, toggle includePhotos, connect, create & discover files
      expect(await sync.saveClientId('cid-test')).toBe(false)
      expect(sync.lastError.value).toContain('Client ID')
      expect(await sync.saveClientId(TEST_CUSTOM_CLIENT_ID)).toBe(true)
      await sync.setIncludePhotos(false)
      expect(sync.syncSettings.value.includePhotos).toBe(false)
      expect(await sync.connectGoogle()).toBe(true)

      const created = await sync.createAndLinkSharedFile('grupo-test.json')
      expect(created?.name).toBe('grupo-test.json')
      expect(sync.driveFileWebUrl.value).toContain(created!.id)

      const discovered = await sync.discoverSharedFiles()
      expect(discovered.some(f => f.id === created!.id)).toBe(true)
    })
  })

  it('persists startup reconnect prompt preference, preloads GIS safely, and dismisses prompt on disconnect', async () => {
    const {
      DRIVE_STARTUP_RECONNECT_PROMPT_PREF_KEY
    } = await import('~/composables/useSharedDriveSync')
    const { getUiPreference, setUiPreference } = await import('~/utils/appDatabase')

    await alice.run(async () => {
      const loadScriptMock = vi.fn(async () => {})
      const sync = useSharedDriveSync({
        fetchImpl: backend.createFetch(),
        authAdapter: {
          clearLegacyGoogleSessionStorage,
          loadGoogleIdentityScript: loadScriptMock,
          requestGoogleAccessToken: async () => ({
            accessToken: alice.token,
            expiresAt: Date.now() + 3600_000
          }),
          fetchGoogleUserProfile: async () => ({
            email: alice.email,
            name: alice.name
          }),
          revokeGoogleAccessToken: async () => {
            clearLegacyGoogleSessionStorage()
          }
        },
        builtInClientIdOverride: ''
      })

      // Defaults to true when nothing persisted
      expect(await sync.loadStartupReconnectPromptPreference()).toBe(true)
      expect(sync.startupReconnectPromptLoaded.value).toBe(true)
      expect(sync.startupReconnectPromptEnabled.value).toBe(true)

      // Preload does nothing when unconfigured
      await sync.preloadGoogleAuth()
      expect(loadScriptMock).not.toHaveBeenCalled()

      // Configure Client ID, verify offline guard, online load, and error swallowing
      expect(await sync.saveClientId(TEST_ALICE_CLIENT_ID)).toBe(true)
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
      await sync.preloadGoogleAuth()
      expect(loadScriptMock).not.toHaveBeenCalled()

      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
      await sync.preloadGoogleAuth()
      expect(loadScriptMock).toHaveBeenCalledTimes(1)

      loadScriptMock.mockRejectedValueOnce(new Error('network error'))
      await expect(sync.preloadGoogleAuth()).resolves.toBeUndefined()

      // Persists preference updates to IndexedDB
      await sync.setStartupReconnectPromptEnabled(false)
      expect(sync.startupReconnectPromptEnabled.value).toBe(false)
      expect(await getUiPreference<boolean>(DRIVE_STARTUP_RECONNECT_PROMPT_PREF_KEY)).toBe(false)

      // Subsequent loadStartupReconnectPromptPreference returns cached value without re-reading stale storage
      await setUiPreference(DRIVE_STARTUP_RECONNECT_PROMPT_PREF_KEY, true)
      expect(await sync.loadStartupReconnectPromptPreference()).toBe(false)

      // Re-enable and confirm disconnectGoogle sets dismissed = true
      const driveStore = useDriveSyncStore()
      driveStore.startupReconnectPromptDismissed = false
      await sync.disconnectGoogle()
      expect(sync.startupReconnectPromptDismissed.value).toBe(true)

      // dismissStartupReconnectPrompt sets dismissed = true directly
      driveStore.startupReconnectPromptDismissed = false
      sync.dismissStartupReconnectPrompt()
      expect(sync.startupReconnectPromptDismissed.value).toBe(true)
    })
  })
})
