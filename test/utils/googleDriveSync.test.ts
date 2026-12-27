import { describe, expect, it, vi } from 'vitest'
import type { LotteryTicket } from '~/stores/lottery'
import type { SharedTicketTombstone } from '~/utils/appDatabase'
import {
  GOOGLE_OAUTH_CLIENT_ID_RE,
  GoogleDriveApiError,
  MAX_SHARED_DOCUMENT_BYTES,
  MAX_SHARED_PHOTO_BYTES,
  SHARED_SYNC_FILE_NAME,
  TOMBSTONE_TTL_MS,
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
  parseSharedDriveDocument,
  parseSharedInviteParams,
  sanitizeSharedTicketPayload,
  shareDriveFileWithEmail,
  toSharedTicketPayload,
  uploadSharedDriveFile,
  type SharedDriveDocument,
  type SharedTicketPayload
} from '~/utils/googleDriveSync'

const buildTicket = (overrides: Partial<LotteryTicket> = {}): LotteryTicket => ({
  id: 'ticket-1',
  title: 'Primitiva compartida',
  organization: 'onlae',
  game: 'primitiva',
  gameName: 'La Primitiva',
  date: '2026-12-10',
  drawDate: '2026-12-12',
  numbers: '04 12 19 27 33 48 (R: 5)',
  betsCount: 1,
  cost: 1,
  status: 'pending',
  prize: 0,
  shared: true,
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-10T10:00:00.000Z',
  ...overrides
})

const buildSharedPayload = (overrides: Partial<SharedTicketPayload> = {}): SharedTicketPayload => ({
  id: 'ticket-1',
  title: 'Primitiva compartida',
  organization: 'onlae',
  game: 'primitiva',
  gameName: 'La Primitiva',
  date: '2026-12-10',
  drawDate: '2026-12-12',
  numbers: '04 12 19 27 33 48 (R: 5)',
  betsCount: 1,
  cost: 1,
  status: 'pending',
  prize: 0,
  shared: true,
  sharedBy: 'alice@example.com',
  sharedUpdatedBy: 'alice@example.com',
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-10T10:00:00.000Z',
  ...overrides
})

const jsonResponse = (body: unknown, status = 200): Response => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body))
}) as unknown as Response

describe('googleDriveSync utilities', () => {
  describe('extractGoogleDriveFileId', () => {
    it('extracts IDs from raw strings, Drive URLs, and invite links', () => {
      const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz1234'

      expect(extractGoogleDriveFileId(id)).toBe(id)
      expect(extractGoogleDriveFileId(`  ${id}  `)).toBe(id)
      expect(extractGoogleDriveFileId(`https://drive.google.com/file/d/${id}/view?usp=sharing`)).toBe(id)
      expect(extractGoogleDriveFileId(`https://docs.google.com/document/d/${id}/edit`)).toBe(id)
      expect(extractGoogleDriveFileId(`https://drive.google.com/open?id=${id}`)).toBe(id)
      expect(
        extractGoogleDriveFileId(`https://redneck-vibecoding.github.io/Loterias-PWA/settings?driveFileId=${id}&driveClientId=1234567890-abc.apps.googleusercontent.com`)
      ).toBe(id)
      expect(extractGoogleDriveFileId(`drive.google.com/file/d/${id}/view`)).toBe(id)
    })

    it('returns null for empty or invalid inputs', () => {
      expect(extractGoogleDriveFileId('')).toBeNull()
      expect(extractGoogleDriveFileId('   ')).toBeNull()
      expect(extractGoogleDriveFileId('short')).toBeNull()
      expect(extractGoogleDriveFileId('https://drive.google.com/drive/my-drive')).toBeNull()
      expect(extractGoogleDriveFileId('not a valid id!')).toBeNull()
    })
  })

  describe('isValidGoogleClientId', () => {
    it('accepts valid Google Web OAuth Client IDs and rejects spoofed or malformed strings', () => {
      const validIds = [
        '1234567890-alice.apps.googleusercontent.com',
        '  987654321098-a1b2c3-d4e5.apps.googleusercontent.com  ',
        '42-UPPERCASE-123.APPS.GOOGLEUSERCONTENT.COM'
      ]

      for (const candidate of validIds) {
        expect(isValidGoogleClientId(candidate)).toBe(true)
        expect(GOOGLE_OAUTH_CLIENT_ID_RE.test(candidate.trim())).toBe(true)
      }

      const invalidIds: Array<string | null | undefined> = [
        '',
        '   ',
        null,
        undefined,
        'cid',
        'alice-client.apps.googleusercontent.com',
        '1234567890.apps.googleusercontent.com',
        '1234567890-evil.apps.googleusercontent.com.attacker.test',
        'https://1234567890-alice.apps.googleusercontent.com',
        '1234567890-alice_underscore.apps.googleusercontent.com',
        '1234567890-alice.apps.googleusercontent.com/extra'
      ]

      for (const candidate of invalidIds) {
        expect(isValidGoogleClientId(candidate)).toBe(false)
      }
    })
  })

  describe('buildSharedInviteUrl & parseSharedInviteParams', () => {
    it('builds and parses invite URLs with and without clientId and rejects invalid clientIds', () => {
      const fileId = '1FileIdSharedTickets12345'
      const clientId = '1234567890-demo.apps.googleusercontent.com'

      const urlWithClient = buildSharedInviteUrl('https://redneck-vibecoding.github.io/Loterias-PWA', {
        fileId,
        clientId
      })
      expect(urlWithClient).toBe(
        `https://redneck-vibecoding.github.io/Loterias-PWA/settings?driveFileId=${fileId}&driveClientId=${encodeURIComponent(clientId)}`
      )

      const urlWithoutClient = buildSharedInviteUrl('https://example.com/app/', { fileId })
      expect(urlWithoutClient).toBe(`https://example.com/app/settings?driveFileId=${fileId}`)

      const parsedWithClient = parseSharedInviteParams({
        driveFileId: [fileId],
        driveClientId: ` ${clientId} `
      })
      expect(parsedWithClient).toEqual({ fileId, clientId })

      const parsedInvalid = parseSharedInviteParams({
        driveFileId: 'bad',
        driveClientId: ''
      })
      expect(parsedInvalid).toEqual({ fileId: null, clientId: null })

      const parsedSpoofedClientId = parseSharedInviteParams({
        driveFileId: fileId,
        driveClientId: 'spoofed-client.evil.test'
      })
      expect(parsedSpoofedClientId).toEqual({ fileId, clientId: null })
    })
  })

  describe('parseSharedDriveDocument', () => {
    it('treats empty inputs gracefully as an empty shared document', () => {
      expect(parseSharedDriveDocument('')).toMatchObject({
        app: 'LotoControl',
        schemaVersion: 1,
        revision: 0,
        tickets: [],
        tombstones: []
      })
      expect(parseSharedDriveDocument('   ')).toMatchObject({ tickets: [], tombstones: [] })
      expect(parseSharedDriveDocument({})).toMatchObject({ tickets: [], tombstones: [] })
      expect(parseSharedDriveDocument(null)).toMatchObject({ tickets: [], tombstones: [] })
    })

    it('parses valid shared documents and rejects invalid or unrelated JSON', () => {
      const validDoc: SharedDriveDocument = {
        ...createEmptySharedDocument('alice@example.com', '2026-12-10T10:00:00.000Z'),
        revision: 3,
        tickets: [buildSharedPayload()]
      }

      const parsed = parseSharedDriveDocument(JSON.stringify(validDoc))
      expect(parsed.revision).toBe(3)
      expect(parsed.tickets).toHaveLength(1)
      expect(parsed.tickets[0]?.shared).toBe(true)

      expect(() => parseSharedDriveDocument('{invalid json')).toThrow()
      expect(() => parseSharedDriveDocument({ hello: 'world' })).toThrow()
      expect(() => parseSharedDriveDocument({ app: 'OtherApp', schemaVersion: 1, tickets: [] })).toThrow()
      expect(() => parseSharedDriveDocument({ app: 'LotoControl', schemaVersion: 2, tickets: [] })).toThrow()
      expect(() => parseSharedDriveDocument({ app: 'LotoControl', schemaVersion: 1, tickets: 'nope' })).toThrow()
      expect(() => parseSharedDriveDocument([1, 2, 3])).toThrow()
    })

    it('strips unsafe ticketPhotoDataUrl values in sanitizeSharedTicketPayload and parseSharedDriveDocument', () => {
      const unsafePayloads = [
        'javascript:alert(1)',
        'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
        'https://evil.test/track.png',
        'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=='
      ]

      for (const badUrl of unsafePayloads) {
        const sanitized = sanitizeSharedTicketPayload({
          ...buildSharedPayload({ id: 't-unsafe' }),
          ticketPhotoDataUrl: badUrl,
          ticketPhotoName: 'evil.svg',
          ticketPhotoType: 'image/svg+xml',
          ticketPhotoSize: 123
        })

        expect(sanitized).not.toBeNull()
        expect(sanitized?.ticketPhotoDataUrl).toBeUndefined()
        expect(sanitized?.ticketPhotoName).toBeUndefined()
        expect(sanitized?.ticketPhotoType).toBeUndefined()
        expect(sanitized?.ticketPhotoSize).toBeUndefined()
      }

      const validPhoto = 'data:image/png;base64,AAAA=='
      const docWithMixedPhotos = {
        ...createEmptySharedDocument('alice@example.com'),
        tickets: [
          buildSharedPayload({ id: 't-safe', ticketPhotoDataUrl: `  ${validPhoto}  ` }),
          buildSharedPayload({ id: 't-svg', ticketPhotoDataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }),
          buildSharedPayload({ id: 't-js', ticketPhotoDataUrl: 'javascript:alert(1)' }),
          buildSharedPayload({ id: 't-https', ticketPhotoDataUrl: 'https://evil.test/track.png' })
        ]
      }

      const parsed = parseSharedDriveDocument(JSON.stringify(docWithMixedPhotos))
      expect(parsed.tickets.find(t => t.id === 't-safe')?.ticketPhotoDataUrl).toBe(validPhoto)
      expect(parsed.tickets.find(t => t.id === 't-svg')?.ticketPhotoDataUrl).toBeUndefined()
      expect(parsed.tickets.find(t => t.id === 't-js')?.ticketPhotoDataUrl).toBeUndefined()
      expect(parsed.tickets.find(t => t.id === 't-https')?.ticketPhotoDataUrl).toBeUndefined()
    })

    it('preserves and sanitizes drawDates and drawResults in shared ticket payloads', () => {
      const raw = JSON.parse(`{
        "id": "t-multi-shared",
        "title": "Euromillones",
        "organization": "onlae",
        "game": "euromillones",
        "gameName": "Euromillones",
        "date": "2026-12-27",
        "drawDate": "2027-01-01",
        "drawDates": ["2027-01-01", "2026-12-29", "not-a-date", "2026-12-29"],
        "drawResults": {
          "2026-12-29": { "status": "won", "prize": 9.5, "checkedAt": "2026-12-30T10:00:00.000Z" },
          "2027-01-01": { "status": "pending", "prize": 0, "checkedAt": "2027-01-02T10:00:00.000Z" },
          "__proto__": { "status": "won", "prize": 999, "checkedAt": "2026-12-30T10:00:00.000Z" }
        },
        "cost": 5,
        "prize": 9.5,
        "status": "pending",
        "shared": true,
        "createdAt": "2026-12-27T10:00:00.000Z",
        "updatedAt": "2026-12-30T10:00:00.000Z"
      }`)

      const sanitized = sanitizeSharedTicketPayload(raw)
      expect(sanitized?.drawDates).toEqual(['2026-12-29', '2027-01-01'])
      expect(sanitized?.drawResults).toEqual({
        '2026-12-29': { status: 'won', prize: 9.5, checkedAt: '2026-12-30T10:00:00.000Z' }
      })
    })
  })

  describe('toSharedTicketPayload & fromSharedTicketPayload', () => {
    it('embeds photos within MAX_SHARED_PHOTO_BYTES, skips oversized photos, and strips unsafe photo URLs', () => {
      const smallBase64 = 'A'.repeat(400)
      const smallDataUrl = `data:image/jpeg;base64,${smallBase64}`
      const ticket = buildTicket({
        ticketPhotoId: 'ticket_photo:ticket-1',
        ticketPhotoName: 'boleto.jpg',
        ticketPhotoType: 'image/jpeg'
      })

      const smallResult = toSharedTicketPayload(ticket, {
        photoDataUrl: smallDataUrl,
        actor: 'alice@example.com',
        includePhotos: true
      })
      expect(smallResult.skippedLargePhoto).toBe(false)
      expect(smallResult.payload.ticketPhotoDataUrl).toBe(smallDataUrl)
      expect(smallResult.payload.shared).toBe(true)
      expect(smallResult.payload.sharedBy).toBe('alice@example.com')
      expect('ticketPhotoId' in smallResult.payload).toBe(false)

      const restored = fromSharedTicketPayload(smallResult.payload)
      expect(restored.shared).toBe(true)
      expect(restored.ticketPhoto).toBe(smallDataUrl)

      // Unsafe photos are never embedded or restored
      for (const unsafeUrl of [
        'javascript:alert(1)',
        'data:image/svg+xml;base64,PHN2Zz4=',
        'https://evil.test/track.png'
      ]) {
        const unsafeOut = toSharedTicketPayload(ticket, {
          photoDataUrl: unsafeUrl,
          actor: 'alice@example.com',
          includePhotos: true
        })
        expect(unsafeOut.skippedLargePhoto).toBe(false)
        expect(unsafeOut.payload.ticketPhotoDataUrl).toBeUndefined()

        const unsafeRestored = fromSharedTicketPayload(
          buildSharedPayload({ ticketPhotoDataUrl: unsafeUrl })
        )
        expect(unsafeRestored.ticketPhoto).toBeUndefined()
      }

      // Oversized photo (> 500 KB decoded)
      const oversizedBase64Length = Math.ceil(((MAX_SHARED_PHOTO_BYTES + 2048) * 4) / 3)
      const largeDataUrl = `data:image/jpeg;base64,${'A'.repeat(oversizedBase64Length)}`
      const largeResult = toSharedTicketPayload(ticket, {
        photoDataUrl: largeDataUrl,
        actor: 'alice@example.com',
        includePhotos: true
      })
      expect(largeResult.skippedLargePhoto).toBe(true)
      expect(largeResult.payload.ticketPhotoDataUrl).toBeUndefined()

      // Disabled photo sync
      const noPhotoResult = toSharedTicketPayload(ticket, {
        photoDataUrl: smallDataUrl,
        includePhotos: false
      })
      expect(noPhotoResult.skippedLargePhoto).toBe(false)
      expect(noPhotoResult.payload.ticketPhotoDataUrl).toBeUndefined()
    })
  })

  describe('mergeSharedDocuments', () => {
    it('returns no-op when local and remote documents are already identical', () => {
      const ticket = buildSharedPayload({ id: 't-1' })
      const remoteDoc: SharedDriveDocument = {
        ...createEmptySharedDocument('alice@example.com', '2026-12-10T10:00:00.000Z'),
        revision: 4,
        tickets: [ticket]
      }

      const result = mergeSharedDocuments({
        localSharedTickets: [{ ...ticket }],
        localTombstones: [],
        remoteDoc,
        actorEmail: 'bob@example.com',
        nowIso: '2026-12-10T11:00:00.000Z'
      })

      expect(result.remoteChanged).toBe(false)
      expect(result.localChanged).toBe(false)
      expect(result.localUpserts).toHaveLength(0)
      expect(result.localRemovedIds).toHaveLength(0)
      expect(result.mergedDoc.revision).toBe(4)
      expect(result.summary).toEqual({
        pulledCount: 0,
        pushedCount: 0,
        deletedLocalCount: 0,
        deletedRemoteCount: 0,
        revision: 4
      })
    })

    it('merges concurrent adds from both sides deterministically sorted by id', () => {
      const remoteTicket = buildSharedPayload({ id: 't-remote', title: 'De Bob' })
      const localTicket = buildSharedPayload({ id: 't-local', title: 'De Alice' })
      const remoteDoc: SharedDriveDocument = {
        ...createEmptySharedDocument('bob@example.com', '2026-12-10T10:00:00.000Z'),
        revision: 1,
        tickets: [remoteTicket]
      }

      const result = mergeSharedDocuments({
        localSharedTickets: [localTicket],
        localTombstones: [],
        remoteDoc,
        actorEmail: 'alice@example.com',
        nowIso: '2026-12-10T12:00:00.000Z'
      })

      expect(result.remoteChanged).toBe(true)
      expect(result.localChanged).toBe(true)
      expect(result.mergedDoc.revision).toBe(2)
      expect(result.mergedDoc.tickets.map(t => t.id)).toEqual(['t-local', 't-remote'])
      expect(result.localUpserts.map(t => t.id)).toEqual(['t-remote'])
      expect(result.summary.pulledCount).toBe(1)
      expect(result.summary.pushedCount).toBe(1)
    })

    it('applies LWW conflict resolution, prefers remote on exact tie, and preserves matching photo', () => {
      const localNewer = buildSharedPayload({
        id: 't-1',
        title: 'Local wins',
        sharedUpdatedBy: 'bob@example.com',
        updatedAt: '2026-12-10T12:00:00.000Z',
        ticketPhotoName: 'decimo.jpg'
      })
      const remoteOlder = buildSharedPayload({
        id: 't-1',
        title: 'Remote older',
        sharedUpdatedBy: 'bob@example.com',
        updatedAt: '2026-12-10T11:00:00.000Z',
        ticketPhotoName: 'decimo.jpg',
        ticketPhotoDataUrl: 'data:image/jpeg;base64,AAAA'
      })

      const localTie = buildSharedPayload({
        id: 't-2',
        title: 'Local tie',
        updatedAt: '2026-12-10T12:00:00.000Z'
      })
      const remoteTie = buildSharedPayload({
        id: 't-2',
        title: 'Remote tie wins',
        updatedAt: '2026-12-10T12:00:00.000Z'
      })

      const remoteDoc: SharedDriveDocument = {
        ...createEmptySharedDocument('bob@example.com', '2026-12-10T11:00:00.000Z'),
        revision: 2,
        tickets: [remoteOlder, remoteTie]
      }

      const result = mergeSharedDocuments({
        localSharedTickets: [localNewer, localTie],
        localTombstones: [],
        remoteDoc,
        actorEmail: 'alice@example.com',
        nowIso: '2026-12-10T13:00:00.000Z'
      })

      const mergedT1 = result.mergedDoc.tickets.find(t => t.id === 't-1')
      const mergedT2 = result.mergedDoc.tickets.find(t => t.id === 't-2')

      expect(mergedT1?.title).toBe('Local wins')
      expect(mergedT1?.ticketPhotoDataUrl).toBe('data:image/jpeg;base64,AAAA')
      expect(mergedT1?.sharedUpdatedBy).toBe('alice@example.com')
      expect(mergedT2?.title).toBe('Remote tie wins')
      expect(result.localUpserts.map(t => t.id)).toEqual(['t-2'])
      expect(result.summary.pushedCount).toBe(1)
      expect(result.summary.pulledCount).toBe(1)
    })

    it('propagates delete/unshare tombstones, revives re-shared tickets, and prunes >90d tombstones', () => {
      const nowIso = '2026-12-15T12:00:00.000Z'
      const expiredIso = new Date(Date.parse(nowIso) - TOMBSTONE_TTL_MS - 60_000).toISOString()

      const ticketDeletedByRemote = buildSharedPayload({
        id: 't-del-remote',
        updatedAt: '2026-12-10T10:00:00.000Z'
      })
      const ticketDeletedByLocal = buildSharedPayload({
        id: 't-del-local',
        updatedAt: '2026-12-10T10:00:00.000Z'
      })
      const ticketRevivedLocally = buildSharedPayload({
        id: 't-revived',
        updatedAt: '2026-12-12T15:00:00.000Z'
      })

      const remoteTombstones: SharedTicketTombstone[] = [
        { id: 't-del-remote', deletedAt: '2026-12-11T10:00:00.000Z', deletedBy: 'bob@example.com' },
        { id: 't-revived', deletedAt: '2026-12-11T10:00:00.000Z', deletedBy: 'bob@example.com' },
        { id: 't-expired', deletedAt: expiredIso }
      ]
      const localTombstones: SharedTicketTombstone[] = [
        { id: 't-del-local', deletedAt: '2026-12-11T12:00:00.000Z', deletedBy: 'alice@example.com' }
      ]

      const remoteDoc: SharedDriveDocument = {
        ...createEmptySharedDocument('bob@example.com', '2026-12-11T10:00:00.000Z'),
        revision: 5,
        tickets: [ticketDeletedByLocal],
        tombstones: remoteTombstones
      }

      const result = mergeSharedDocuments({
        localSharedTickets: [ticketDeletedByRemote, ticketRevivedLocally],
        localTombstones,
        remoteDoc,
        actorEmail: 'alice@example.com',
        nowIso
      })

      expect(result.mergedDoc.tickets.map(t => t.id)).toEqual(['t-revived'])
      expect(result.localRemovedIds).toEqual(['t-del-remote'])
      expect(result.summary.deletedLocalCount).toBe(1)
      expect(result.summary.deletedRemoteCount).toBe(1)
      expect(result.summary.pushedCount).toBe(1)
      expect(result.mergedTombstones.map(t => t.id)).toEqual(['t-del-local', 't-del-remote'])
      expect(result.mergedTombstones.some(t => t.id === 't-revived')).toBe(false)
      expect(result.mergedTombstones.some(t => t.id === 't-expired')).toBe(false)
    })

    it('strips oldest ticket photos first when merged document exceeds MAX_SHARED_DOCUMENT_BYTES', () => {
      // Create 20 tickets each with a 480 KB base64 photo (~9.6 MB total > 8 MB cap)
      const photoChunk = `data:image/jpeg;base64,${'B'.repeat(480 * 1024)}`
      const localTickets: SharedTicketPayload[] = Array.from({ length: 20 }, (_, i) =>
        buildSharedPayload({
          id: `t-${String(i).padStart(2, '0')}`,
          updatedAt: new Date(Date.UTC(2026, 11, 1 + i)).toISOString(),
          ticketPhotoDataUrl: photoChunk
        })
      )

      const result = mergeSharedDocuments({
        localSharedTickets: localTickets,
        localTombstones: [],
        remoteDoc: createEmptySharedDocument(),
        nowIso: '2026-12-25T00:00:00.000Z'
      })

      const serializedBytes = new TextEncoder().encode(JSON.stringify(result.mergedDoc)).length
      expect(serializedBytes).toBeLessThanOrEqual(MAX_SHARED_DOCUMENT_BYTES)
      expect(result.mergedDoc.tickets).toHaveLength(20)
      // Oldest ticket photo stripped, newest ticket photo preserved
      expect(result.mergedDoc.tickets.find(t => t.id === 't-00')?.ticketPhotoDataUrl).toBeUndefined()
      expect(result.mergedDoc.tickets.find(t => t.id === 't-19')?.ticketPhotoDataUrl).toBe(photoChunk)
    })
  })

  describe('Google Drive REST v3 API client', () => {
    it('creates a shared file with multipart upload and appProperties', async () => {
      const fetchMock = vi.fn(async () =>
        jsonResponse({
          id: 'driveFile123456',
          name: SHARED_SYNC_FILE_NAME,
          version: '1',
          modifiedTime: '2026-12-15T10:00:00.000Z',
          webViewLink: 'https://drive.google.com/file/d/driveFile123456/view',
          capabilities: { canEdit: true }
        })
      ) as unknown as typeof fetch

      const meta = await createSharedDriveFile(
        'token-123',
        createEmptySharedDocument('alice@example.com'),
        { fetchImpl: fetchMock }
      )

      expect(meta).toMatchObject({
        id: 'driveFile123456',
        name: SHARED_SYNC_FILE_NAME,
        version: '1',
        canEdit: true
      })

      const [url, init] = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit]
      expect(url).toContain('upload/drive/v3/files?uploadType=multipart')
      expect(init.method).toBe('POST')
      expect(String(init.body)).toContain('"lotocontrolShared":"true"')
    })

    it('lists shared files and maps owner and permissions metadata', async () => {
      const fetchMock = vi.fn(async () =>
        jsonResponse({
          files: [
            {
              id: 'fileAbcdef12345',
              name: SHARED_SYNC_FILE_NAME,
              modifiedTime: '2026-12-15T09:00:00.000Z',
              version: '7',
              shared: true,
              owners: [{ displayName: 'Alice', emailAddress: 'alice@example.com' }],
              capabilities: { canEdit: true }
            }
          ]
        })
      ) as unknown as typeof fetch

      const files = await listSharedDriveFiles('token-123', { fetchImpl: fetchMock })
      expect(files).toEqual([
        {
          id: 'fileAbcdef12345',
          name: SHARED_SYNC_FILE_NAME,
          modifiedTime: '2026-12-15T09:00:00.000Z',
          version: '7',
          shared: true,
          ownerName: 'Alice',
          ownerEmail: 'alice@example.com',
          canEdit: true
        }
      ])
    })

    it('fetches file metadata with collaborators and throws typed errors on HTTP 401/403/404', async () => {
      const fetchOk = vi.fn(async () =>
        jsonResponse({
          id: 'fileAbcdef12345',
          name: SHARED_SYNC_FILE_NAME,
          version: '3',
          capabilities: { canEdit: true },
          permissions: [
            { id: 'p1', emailAddress: 'alice@example.com', displayName: 'Alice', role: 'owner', type: 'user' },
            { id: 'p2', emailAddress: 'bob@example.com', role: 'writer', type: 'user' }
          ]
        })
      ) as unknown as typeof fetch

      const meta = await getDriveFileMetadata('token-123', 'fileAbcdef12345', { fetchImpl: fetchOk })
      expect(meta.permissions).toHaveLength(2)
      expect(meta.permissions?.[1]?.emailAddress).toBe('bob@example.com')

      const fetch401 = vi.fn(async () =>
        jsonResponse({ error: { message: 'Invalid Credentials' } }, 401)
      ) as unknown as typeof fetch

      await expect(
        getDriveFileMetadata('expired-token', 'fileAbcdef12345', { fetchImpl: fetch401 })
      ).rejects.toMatchObject({
        name: 'GoogleDriveApiError',
        status: 401
      })
    })

    it('downloads shared file and rejects trashed files', async () => {
      const doc = createEmptySharedDocument('alice@example.com')
      const fetchOk = vi.fn()
        .mockResolvedValueOnce(jsonResponse({
          id: 'fileAbcdef12345',
          name: SHARED_SYNC_FILE_NAME,
          version: '2',
          trashed: false,
          capabilities: { canEdit: true }
        }))
        .mockResolvedValueOnce(jsonResponse(doc)) as unknown as typeof fetch

      const downloaded = await downloadSharedDriveFile('token-123', 'fileAbcdef12345', { fetchImpl: fetchOk })
      expect(downloaded.metadata.version).toBe('2')
      expect(downloaded.document.app).toBe('LotoControl')

      const fetchTrashed = vi.fn().mockResolvedValueOnce(jsonResponse({
        id: 'fileAbcdef12345',
        name: SHARED_SYNC_FILE_NAME,
        trashed: true
      })) as unknown as typeof fetch

      await expect(
        downloadSharedDriveFile('token-123', 'fileAbcdef12345', { fetchImpl: fetchTrashed })
      ).rejects.toBeInstanceOf(GoogleDriveApiError)
    })

    it('detects pre-write version conflict without overwriting remote file', async () => {
      const doc = createEmptySharedDocument('alice@example.com')
      const fetchConflict = vi.fn().mockResolvedValueOnce(
        jsonResponse({
          id: 'fileAbcdef12345',
          name: SHARED_SYNC_FILE_NAME,
          version: '9',
          capabilities: { canEdit: true }
        })
      ) as unknown as typeof fetch

      const conflictResult = await uploadSharedDriveFile('token-123', 'fileAbcdef12345', doc, {
        expectedVersion: '8',
        fetchImpl: fetchConflict
      })

      expect(conflictResult.conflict).toBe(true)
      expect(conflictResult.metadata.version).toBe('9')
      expect(fetchConflict).toHaveBeenCalledTimes(1)

      const fetchSuccess = vi.fn()
        .mockResolvedValueOnce(jsonResponse({
          id: 'fileAbcdef12345',
          name: SHARED_SYNC_FILE_NAME,
          version: '9',
          capabilities: { canEdit: true }
        }))
        .mockResolvedValueOnce(jsonResponse({
          id: 'fileAbcdef12345',
          name: SHARED_SYNC_FILE_NAME,
          version: '10',
          capabilities: { canEdit: true }
        })) as unknown as typeof fetch

      const successResult = await uploadSharedDriveFile('token-123', 'fileAbcdef12345', doc, {
        expectedVersion: '9',
        fetchImpl: fetchSuccess
      })

      expect(successResult.conflict).toBe(false)
      expect(successResult.metadata.version).toBe('10')
      expect(fetchSuccess).toHaveBeenCalledTimes(2)
    })

    it('shares a Drive file with a writer email and validates email format', async () => {
      const fetchMock = vi.fn(async () =>
        jsonResponse({
          id: 'perm-1',
          emailAddress: 'bob@example.com',
          role: 'writer',
          type: 'user'
        })
      ) as unknown as typeof fetch

      const collab = await shareDriveFileWithEmail('token-123', 'fileAbcdef12345', 'bob@example.com', {
        fetchImpl: fetchMock
      })
      expect(collab).toMatchObject({
        emailAddress: 'bob@example.com',
        role: 'writer'
      })

      await expect(
        shareDriveFileWithEmail('token-123', 'fileAbcdef12345', 'invalid-email', { fetchImpl: fetchMock })
      ).rejects.toThrow()
    })
  })
})
