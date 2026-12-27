import { describe, expect, it } from 'vitest'
import {
  sanitizeImportedBackup,
  sanitizeImportedSettings,
  sanitizeImportedTicket
} from '../../app/utils/backupValidation'

const VALID_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

const VALID_CLIENT_ID = '123456789012-abc123def456.apps.googleusercontent.com'
const VALID_FILE_ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz'

describe('backupValidation', () => {
  describe('sanitizeImportedTicket', () => {
    it('preserves all valid fields of a well-formed lottery ticket', () => {
      const raw = {
        id: 'ticket-001',
        title: 'Euromillones Viernes',
        organization: 'onlae',
        game: 'euromillones',
        gameName: 'Euromillones',
        date: '2026-11-20',
        drawDate: '2026-11-21',
        numbers: '04 15 23 38 42 (E: 02 09)',
        betsCount: 2,
        barcode: '12345678901234567890',
        barcodeFormat: 'code_128',
        cost: 5,
        status: 'won',
        prize: 14.2,
        ticketPhoto: VALID_PNG_DATA_URL,
        ticketPhotoId: 'photo-ticket-001',
        ticketPhotoName: 'euromillones.png',
        ticketPhotoType: 'image/png',
        ticketPhotoSize: 128,
        notes: 'Peña del trabajo',
        verified: true,
        ocrExtracted: false,
        collected: true,
        collectedAt: '2026-11-22T12:00:00.000Z',
        shared: true,
        sharedBy: 'ana@example.com',
        sharedUpdatedBy: 'luis@example.com',
        createdAt: '2026-11-20T09:00:00.000Z',
        updatedAt: '2026-11-22T12:05:00.000Z'
      }

      const result = sanitizeImportedTicket(raw)

      expect(result).toEqual(raw)
    })

    it('applies safe fallbacks for missing or invalid optional/enum/numeric fields', () => {
      const result = sanitizeImportedTicket({
        id: 'ticket-fallback',
        title: '   ',
        organization: 'invalid-org',
        game: '',
        gameName: 123,
        date: '2026-12-01',
        cost: -10,
        prize: Number.POSITIVE_INFINITY,
        status: 'hacked',
        betsCount: -3,
        verified: 'yes',
        drawDate: 'not-a-date'
      })

      expect(result).not.toBeNull()
      expect(result?.id).toBe('ticket-fallback')
      expect(result?.title).toBe('Boleto')
      expect(result?.organization).toBe('otros')
      expect(result?.game).toBe('otros')
      expect(result?.gameName).toBe('Otros')
      expect(result?.status).toBe('pending')
      expect(result?.cost).toBe(0)
      expect(result?.prize).toBe(0)
      expect(result?.betsCount).toBeUndefined()
      expect(result?.verified).toBeUndefined()
      expect(result?.drawDate).toBeUndefined()
      expect(result?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
      expect(result?.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    })

    it('rejects non-objects, arrays, and tickets missing valid id or date', () => {
      expect(sanitizeImportedTicket(null)).toBeNull()
      expect(sanitizeImportedTicket(undefined)).toBeNull()
      expect(sanitizeImportedTicket('ticket')).toBeNull()
      expect(sanitizeImportedTicket(42)).toBeNull()
      expect(sanitizeImportedTicket([])).toBeNull()
      expect(sanitizeImportedTicket({ date: '2026-12-01' })).toBeNull()
      expect(sanitizeImportedTicket({ id: '   ', date: '2026-12-01' })).toBeNull()
      expect(sanitizeImportedTicket({ id: 123, date: '2026-12-01' })).toBeNull()
      expect(sanitizeImportedTicket({ id: 't-1' })).toBeNull()
      expect(sanitizeImportedTicket({ id: 't-1', date: 'not-a-date' })).toBeNull()
      expect(sanitizeImportedTicket({ id: 't-1', date: '2026-02-31' })).toBeNull()
    })

    it('strips unsafe ticketPhoto URLs and drops untrusted photo metadata', () => {
      const unsafeUrls = [
        'javascript:alert(1)',
        'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
        'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
        'https://evil.example/tracker.png',
        'blob:https://example.com/1234',
        ''
      ]

      for (const unsafeUrl of unsafeUrls) {
        const result = sanitizeImportedTicket({
          id: 'ticket-xss',
          title: 'Test',
          organization: 'once',
          game: 'cupon_diario',
          gameName: 'Cupón Diario',
          date: '2026-12-01',
          cost: 2,
          prize: 0,
          status: 'pending',
          ticketPhoto: unsafeUrl,
          ticketPhotoId: 'photo-xss',
          ticketPhotoName: 'payload.svg',
          ticketPhotoType: 'image/svg+xml',
          ticketPhotoSize: 999
        })

        expect(result).not.toBeNull()
        expect(result?.ticketPhoto).toBeUndefined()
        expect(result?.ticketPhotoId).toBeUndefined()
        expect(result?.ticketPhotoName).toBeUndefined()
        expect(result?.ticketPhotoType).toBeUndefined()
        expect(result?.ticketPhotoSize).toBeUndefined()
      }
    })

    it('ignores unknown keys and prototype-pollution vectors', () => {
      const maliciousJson = JSON.parse(`{
        "id": "ticket-safe",
        "title": "Primitiva",
        "organization": "onlae",
        "game": "primitiva",
        "gameName": "La Primitiva",
        "date": "2026-11-20",
        "cost": 1,
        "prize": 0,
        "status": "pending",
        "__proto__": { "polluted": true },
        "constructor": { "prototype": { "polluted": true } },
        "prototype": { "injected": true },
        "extraUnknownField": "<script>alert(1)</script>"
      }`)

      const result = sanitizeImportedTicket(maliciousJson)

      expect(result).not.toBeNull()
      expect(Object.prototype.hasOwnProperty.call(result, '__proto__')).toBe(false)
      expect(Object.prototype.hasOwnProperty.call(result, 'constructor')).toBe(false)
      expect(Object.prototype.hasOwnProperty.call(result, 'prototype')).toBe(false)
      expect(Object.prototype.hasOwnProperty.call(result, 'extraUnknownField')).toBe(false)
      expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    })

    it('sanitizes drawDates and drawResults safely and drops invalid or dangerous keys', () => {
      const raw = JSON.parse(`{
        "id": "ticket-multi",
        "title": "Euromillones Semanal",
        "organization": "onlae",
        "game": "euromillones",
        "gameName": "Euromillones",
        "date": "2026-12-27",
        "drawDate": "2027-01-01",
        "drawDates": ["2027-01-01", "2026-12-29", "invalid-date", "2026-12-29"],
        "drawResults": {
          "2026-12-29": { "status": "won", "prize": 12.345, "checkedAt": "2026-12-30T10:00:00.000Z" },
          "2026-12-30": { "status": "pending", "prize": 0, "checkedAt": "2026-12-30T10:00:00.000Z" },
          "bad-key": { "status": "lost", "prize": 0, "checkedAt": "2026-12-30T10:00:00.000Z" },
          "__proto__": { "status": "won", "prize": 999, "checkedAt": "2026-12-30T10:00:00.000Z" }
        },
        "cost": 5,
        "prize": 12.35,
        "status": "pending"
      }`)

      const result = sanitizeImportedTicket(raw)
      expect(result?.drawDate).toBe('2026-12-29')
      expect(result?.drawDates).toEqual(['2026-12-29', '2027-01-01'])
      expect(result?.drawResults).toEqual({
        '2026-12-29': {
          status: 'won',
          prize: 12.35,
          checkedAt: '2026-12-30T10:00:00.000Z'
        }
      })
      expect(Object.prototype.hasOwnProperty.call(result?.drawResults, '__proto__')).toBe(false)
    })
  })

  describe('sanitizeImportedSettings', () => {
    const VALID_API_KEY = 'AIzaSyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5_6-'

    it('accepts valid settings and normalizes valid Google Drive sync fields', () => {
      const result = sanitizeImportedSettings({
        monthlyBudget: 120,
        defaultOrganization: 'once',
        currency: '€',
        googleDriveSync: {
          enabled: true,
          clientId: `  ${VALID_CLIENT_ID}  `,
          apiKey: `  ${VALID_API_KEY}  `,
          fileId: `https://drive.google.com/file/d/${VALID_FILE_ID}/view?usp=sharing`,
          fileName: 'grupo-loteria.json',
          includePhotos: false
        }
      })

      expect(result).toEqual({
        monthlyBudget: 120,
        defaultOrganization: 'once',
        currency: '€',
        googleDriveSync: {
          enabled: true,
          clientId: VALID_CLIENT_ID,
          apiKey: VALID_API_KEY,
          fileId: VALID_FILE_ID,
          fileName: 'grupo-loteria.json',
          includePhotos: false
        }
      })
    })

    it('clears invalid Google Drive clientId, apiKey, and fileId to empty strings', () => {
      const result = sanitizeImportedSettings({
        monthlyBudget: 60,
        googleDriveSync: {
          enabled: true,
          clientId: 'https://evil.example/oauth',
          apiKey: 'not-a-valid-google-api-key',
          fileId: '../../etc/passwd',
          fileName: 'lotocontrol-compartidos.json',
          includePhotos: true
        }
      })

      expect(result?.googleDriveSync?.clientId).toBe('')
      expect(result?.googleDriveSync?.apiKey).toBe('')
      expect(result?.googleDriveSync?.fileId).toBe('')
    })

    it('never copies legacy openAiApiKey or unknown/prototype-pollution keys', () => {
      const rawSettings = JSON.parse(`{
        "monthlyBudget": 75,
        "defaultOrganization": "onlae",
        "currency": "€",
        "openAiApiKey": "sk-secret-legacy-key",
        "__proto__": { "admin": true },
        "constructor": "evil",
        "unknownSetting": "drop-me"
      }`)

      const result = sanitizeImportedSettings(rawSettings)

      expect(result).toEqual({
        monthlyBudget: 75,
        defaultOrganization: 'onlae',
        currency: '€'
      })
      expect(Object.prototype.hasOwnProperty.call(result, 'openAiApiKey')).toBe(false)
      expect(Object.prototype.hasOwnProperty.call(result, '__proto__')).toBe(false)
      expect(Object.prototype.hasOwnProperty.call(result, 'unknownSetting')).toBe(false)
      expect(({} as Record<string, unknown>).admin).toBeUndefined()
    })

    it('drops invalid setting values and returns undefined when nothing valid remains', () => {
      expect(sanitizeImportedSettings(null)).toBeUndefined()
      expect(sanitizeImportedSettings([])).toBeUndefined()
      expect(
        sanitizeImportedSettings({
          monthlyBudget: -50,
          defaultOrganization: 'unknown',
          currency: '<script>€</script>',
          openAiApiKey: 'sk-should-be-dropped'
        })
      ).toBeUndefined()
      expect(
        sanitizeImportedSettings({
          monthlyBudget: Number.NaN,
          currency: 'WAYTOOLONGCURRENCY'
        })
      ).toBeUndefined()
    })
  })

  describe('sanitizeImportedBackup', () => {
    it('returns null when root is not a plain object with a tickets array', () => {
      expect(sanitizeImportedBackup(null)).toBeNull()
      expect(sanitizeImportedBackup([])).toBeNull()
      expect(sanitizeImportedBackup('json')).toBeNull()
      expect(sanitizeImportedBackup({})).toBeNull()
      expect(sanitizeImportedBackup({ tickets: 'not-an-array' })).toBeNull()
    })

    it('sanitizes valid tickets, counts skipped malformed entries, and sanitizes settings', () => {
      const backup = {
        app: 'LotoControl PWA',
        tickets: [
          {
            id: 't-1',
            title: 'Bonoloto',
            organization: 'onlae',
            game: 'bonoloto',
            gameName: 'Bonoloto',
            date: '2026-11-20',
            cost: 1,
            prize: 0,
            status: 'pending',
            ticketPhoto: 'javascript:alert(1)',
            ticketPhotoName: 'evil.js'
          },
          null,
          { id: '', date: '2026-11-20' },
          { id: 't-bad-date', date: 'invalid' },
          {
            id: 't-2',
            title: 'Cupón Diario',
            organization: 'once',
            game: 'cupon_diario',
            gameName: 'Cupón Diario',
            date: '2026-11-21',
            cost: 2,
            prize: 2,
            status: 'refund',
            ticketPhoto: VALID_PNG_DATA_URL
          }
        ],
        settings: {
          monthlyBudget: 90,
          defaultOrganization: 'onlae',
          currency: '€',
          openAiApiKey: 'sk-legacy',
          googleDriveSync: {
            enabled: true,
            clientId: 'bad-client-id',
            fileId: VALID_FILE_ID
          }
        }
      }

      const result = sanitizeImportedBackup(backup)

      expect(result).not.toBeNull()
      expect(result?.tickets).toHaveLength(2)
      expect(result?.skippedTickets).toBe(3)
      expect(result?.tickets[0]?.id).toBe('t-1')
      expect(result?.tickets[0]?.ticketPhoto).toBeUndefined()
      expect(result?.tickets[0]?.ticketPhotoName).toBeUndefined()
      expect(result?.tickets[1]?.id).toBe('t-2')
      expect(result?.tickets[1]?.ticketPhoto).toBe(VALID_PNG_DATA_URL)
      expect(result?.settings).toEqual({
        monthlyBudget: 90,
        defaultOrganization: 'onlae',
        currency: '€',
        googleDriveSync: {
          enabled: true,
          clientId: '',
          apiKey: '',
          fileId: VALID_FILE_ID,
          fileName: 'lotocontrol-compartidos.json',
          includePhotos: true
        }
      })
      expect(result?.settings && 'openAiApiKey' in result.settings).toBe(false)
    })
  })
})
