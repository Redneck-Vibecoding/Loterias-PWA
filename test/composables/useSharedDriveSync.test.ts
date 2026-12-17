// @vitest-environment happy-dom
import { IDBFactory } from 'fake-indexeddb'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  useSharedDriveSync,
  type GoogleAuthAdapter
} from '~/composables/useSharedDriveSync'
import { useLotteryStore, type LotteryTicket } from '~/stores/lottery'
import { useSettingsStore } from '~/stores/settings'
import {
  getTickets as getPersistedTickets,
  resetAppDatabaseConnection
} from '~/utils/appDatabase'
import type { GoogleAuthSession } from '~/utils/googleAuth'
import {
  SHARED_SYNC_FILE_NAME,
  type DriveCollaborator
} from '~/utils/googleDriveSync'
import { getLotteryAttachment } from '~/utils/lotteryAttachments'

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
  onBeforeVersionCheck?: (fileId: string, token: string) => void
  private nextFileSeq = 1
  private nextPermSeq = 1

  registerUser(token: string, email: string, name: string) {
    this.validTokens.set(token, { email, name })
  }

  expireToken(token: string) {
    this.validTokens.delete(token)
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

interface SimulatedUserDevice {
  name: string
  email: string
  token: string
  pinia: Pinia
  idb: IDBFactory
  storedSession: GoogleAuthSession | null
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
    storedSession: null,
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
  overrides?: { builtInClientIdOverride?: string }
) => {
  const authAdapter: GoogleAuthAdapter = {
    getStoredGoogleSession: () => device.storedSession,
    saveStoredGoogleSession: (session) => {
      device.storedSession = session
    },
    requestGoogleAccessToken: async () => ({
      accessToken: device.token,
      expiresAt: Date.now() + 3600_000
    }),
    fetchGoogleUserProfile: async () => ({
      email: device.email,
      name: device.name
    }),
    revokeGoogleAccessToken: async () => {
      device.storedSession = null
    }
  }

  return useSharedDriveSync({
    fetchImpl: backend.createFetch(),
    authAdapter,
    builtInClientIdOverride: overrides?.builtInClientIdOverride ?? ''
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

      await sync.saveClientId('alice-client.apps.googleusercontent.com')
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
        builtInClientIdOverride: 'builtin-client.apps.googleusercontent.com'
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
      const sync = createDeviceSync(backend, alice, { builtInClientIdOverride: 'cid' })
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
      const sync = createDeviceSync(backend, bob, { builtInClientIdOverride: 'cid' })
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
      const sync = createDeviceSync(backend, alice, { builtInClientIdOverride: 'cid' })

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
      const sync = createDeviceSync(backend, bob, { builtInClientIdOverride: 'cid' })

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
      const sync = createDeviceSync(backend, alice, { builtInClientIdOverride: 'cid' })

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
      const sync = createDeviceSync(backend, alice, { builtInClientIdOverride: 'cid' })
      await sync.connectGoogle()
      const meta = await sync.createAndLinkSharedFile()
      fileId = meta!.id
      await sync.inviteCollaborator('bob@example.com')
    })

    await bob.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const sync = createDeviceSync(backend, bob, { builtInClientIdOverride: 'cid' })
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
      const sync = createDeviceSync(backend, alice, { builtInClientIdOverride: 'cid' })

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
      const sync = createDeviceSync(backend, bob, { builtInClientIdOverride: 'cid' })
      const summary = await sync.syncNow()
      expect(summary?.pulledCount).toBe(1)
      expect(summary?.pushedCount).toBe(0)
      expect(lotteryStore.tickets.map(t => t.id).sort()).toEqual([
        'concurrent-alice',
        'concurrent-bob'
      ])
    })
  })

  it('transitions to needsReconnect and clears session when Drive returns HTTP 401', async () => {
    await alice.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const sync = createDeviceSync(backend, alice, { builtInClientIdOverride: 'cid' })
      await sync.connectGoogle()
      await sync.createAndLinkSharedFile()

      expect(sync.isConnected.value).toBe(true)

      // Expire Alice's token on the backend
      backend.expireToken(alice.token)

      const summary = await sync.syncNow({ interactiveAuth: false })
      expect(summary).toBeNull()
      expect(sync.isConnected.value).toBe(false)
      expect(sync.needsReconnect.value).toBe(true)
      expect(alice.storedSession).toBeNull()
      expect(sync.lastError.value).toContain('caducado')
    })
  })

  it('applies invite link query params on User B and supports unlink, disconnect, and syncIfReady throttling', async () => {
    let inviteUrl = ''
    let createdFileId = ''

    await alice.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const sync = createDeviceSync(backend, alice)

      await sync.saveClientId('custom-shared-client.apps.googleusercontent.com')
      await sync.connectGoogle()
      await lotteryStore.saveTicket(buildTicket({ id: 'from-invite', title: 'Invitado', shared: true }))

      const meta = await sync.createAndLinkSharedFile()
      createdFileId = meta!.id
      await sync.inviteCollaborator('bob@example.com')

      inviteUrl = sync.getInviteUrl('https://redneck-vibecoding.github.io/Loterias-PWA/') || ''
      expect(inviteUrl).toContain(`driveFileId=${createdFileId}`)
      expect(inviteUrl).toContain('driveClientId=custom-shared-client.apps.googleusercontent.com')
    })

    await bob.run(async () => {
      const lotteryStore = useLotteryStore()
      lotteryStore.isLoaded = true
      const settingsStore = useSettingsStore()
      const sync = createDeviceSync(backend, bob)

      const parsedUrl = new URL(inviteUrl)
      const queryObj = Object.fromEntries(parsedUrl.searchParams.entries())

      const result = await sync.applyInviteFromQuery(queryObj)
      expect(result).toEqual({ applied: true, fileId: createdFileId })
      expect(settingsStore.googleDriveSync.fileId).toBe(createdFileId)
      expect(settingsStore.googleDriveSync.clientId).toBe('custom-shared-client.apps.googleusercontent.com')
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
      expect(settingsStore.googleDriveSync.clientId).toBe('custom-shared-client.apps.googleusercontent.com')
    })
  })

  it('restores valid sessions, flags expired sessions, and keeps old settings backups compatible', async () => {
    await alice.run(async () => {
      const settingsStore = useSettingsStore()
      const sync = createDeviceSync(backend, alice)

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

      // Valid stored session restores cleanly
      alice.storedSession = {
        accessToken: alice.token,
        expiresAt: Date.now() + 10 * 60_000,
        email: alice.email
      }
      expect(sync.restoreSession()).toBe(true)
      expect(sync.isConnected.value).toBe(true)

      // Expired stored session is cleared and sets needsReconnect when linked & enabled
      alice.storedSession = {
        accessToken: alice.token,
        expiresAt: Date.now() - 5_000,
        email: alice.email
      }
      expect(sync.restoreSession()).toBe(false)
      expect(sync.isConnected.value).toBe(false)
      expect(sync.needsReconnect.value).toBe(true)
      expect(alice.storedSession).toBeNull()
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
      expect(await sync.applyInviteFromQuery({})).toEqual({ applied: false, fileId: null })

      // Configure clientId, toggle includePhotos, connect, create & discover files
      await sync.saveClientId('cid-test')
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
})
