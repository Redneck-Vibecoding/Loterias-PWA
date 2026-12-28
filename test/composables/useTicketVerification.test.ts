// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_AUTO_SYNC_INTERVAL_MS,
  useTicketVerification
} from '~/composables/useTicketVerification'
import { useLotteryStore, type LotteryTicket } from '~/stores/lottery'
import { useSorteosStore } from '~/stores/sorteos'
import type { DrawResultSource } from '~/utils/comprobacion/fuente'

const buildTicket = (overrides: Partial<LotteryTicket> = {}): LotteryTicket => ({
  id: `t-${Math.random().toString(36).slice(2, 8)}`,
  title: 'Boleto de prueba',
  organization: 'onlae',
  game: 'primitiva',
  gameName: 'La Primitiva',
  date: '2026-10-10',
  drawDate: '2026-10-10',
  numbers: '03 07 15 42 43 49 (R: 9)',
  betsCount: 1,
  cost: 1,
  status: 'pending',
  prize: 0,
  createdAt: '2026-10-10T09:00:00.000Z',
  updatedAt: '2026-10-10T09:00:00.000Z',
  ...overrides
})

const buildFeedResponse = (payload: Record<string, unknown>) => ({
  ok: true,
  status: 200,
  json: async () => payload
}) as unknown as Response

describe('useTicketVerification', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('classifies proposals, missing results, future draws and ignores unsupported games', async () => {
    const lotteryStore = useLotteryStore()
    await lotteryStore.saveTicket(
      buildTicket({
        id: 't-with-draw',
        drawDate: '2026-10-10',
        numbers: '03 07 15 01 02 04 (R: 0)',
        verified: true
      })
    )
    await lotteryStore.saveTicket(
      buildTicket({
        id: 't-no-draw',
        game: 'bonoloto',
        gameName: 'BonoLoto',
        drawDate: '2026-10-09',
        numbers: '01 02 03 04 05 06 (R: 1)',
        verified: true
      })
    )
    await lotteryStore.saveTicket(
      buildTicket({
        id: 't-future',
        drawDate: '2026-10-20',
        numbers: '01 02 03 04 05 06 (R: 1)',
        verified: true
      })
    )
    await lotteryStore.saveTicket(
      buildTicket({
        id: 't-unsupported',
        organization: 'once',
        game: 'cuponazo',
        gameName: 'Cuponazo',
        drawDate: '2026-10-10',
        numbers: '12345 serie 012'
      })
    )

    const verification = useTicketVerification({ today: () => '2026-10-12' })
    await verification.initialize()

    await verification.saveDrawResult({
      juego: 'primitiva',
      fecha: '2026-10-10',
      numeros: [3, 7, 15, 42, 43, 49],
      complementario: 44,
      reintegro: 9,
      premios: [{ categoria: '5', importe: 8 }],
      origen: 'manual'
    })

    expect(verification.proposals.value.map(p => p.ticket.id)).toEqual(['t-with-draw'])
    expect(verification.withoutResult.value.map(item => item.ticket.id)).toEqual(['t-no-draw'])
    expect(verification.futureCount.value).toBe(1)
  })

  it('requires confirmation for OCR/unverified tickets, applies prize on confirm, and tracks claim collection', async () => {
    const lotteryStore = useLotteryStore()
    await lotteryStore.saveTicket(
      buildTicket({
        id: 't-ocr-win',
        drawDate: '2026-10-10',
        numbers: '03 07 15 01 02 04 (R: 2)',
        ocrExtracted: true,
        verified: false
      })
    )

    const verification = useTicketVerification({ today: () => '2026-10-15' })
    await verification.initialize()

    const jsonPayload = JSON.stringify({
      sorteos: [
        {
          juego: 'primitiva',
          fecha: '2026-10-10',
          numeros: [3, 7, 15, 42, 43, 49],
          complementario: 44,
          reintegro: 9,
          premios: [{ categoria: '5', importe: 8 }]
        }
      ]
    })

    const importRes = await verification.importDrawsFromJson(jsonPayload)
    expect(importRes.imported).toBe(1)
    expect(importRes.errors).toEqual([])

    // Must not auto-mark the unverified OCR ticket as won before confirmation
    expect(lotteryStore.tickets[0]!.status).toBe('pending')
    expect(verification.proposals.value).toHaveLength(1)
    expect(verification.proposals.value[0]!.result.estado).toBe('premiado')
    expect(verification.proposals.value[0]!.result.requiereConfirmacion).toBe(true)

    const confirmRes = await verification.confirmProposal('t-ocr-win')
    expect(confirmRes.ok).toBe(true)

    const updated = lotteryStore.tickets.find(t => t.id === 't-ocr-win')!
    expect(updated.status).toBe('won')
    expect(updated.prize).toBe(8)
    expect(updated.verified).toBe(true)
    expect(verification.proposals.value).toHaveLength(0)

    expect(verification.uncollectedPrizes.value).toHaveLength(1)
    expect(verification.uncollectedPrizes.value[0]!.claim.deadlineDate).toBe('2027-01-11')

    await verification.markPrizeCollected('t-ocr-win', true)
    expect(updated.collected).toBe(true)
    expect(verification.uncollectedPrizes.value).toHaveLength(0)
  })

  it('prompts for manual prize when importePendiente is true and blocks confirm until provided', async () => {
    const lotteryStore = useLotteryStore()
    await lotteryStore.saveTicket(
      buildTicket({
        id: 't-missing-amount',
        drawDate: '2026-10-10',
        numbers: '03 07 15 42 01 02 (R: 0)',
        verified: true
      })
    )

    const verification = useTicketVerification({ today: () => '2026-10-12' })
    await verification.initialize()

    const saved = await verification.saveDrawResult({
      juego: 'primitiva',
      fecha: '2026-10-10',
      numeros: [3, 7, 15, 42, 43, 49],
      complementario: 44,
      reintegro: 9,
      premios: [{ categoria: '4', importe: null }],
      origen: 'manual'
    })
    expect(saved.ok).toBe(true)
    expect(verification.proposals.value[0]!.result.importePendiente).toBe(true)

    const blocked = await verification.confirmProposal('t-missing-amount')
    expect(blocked.ok).toBe(false)
    expect(lotteryStore.tickets[0]!.status).toBe('pending')

    const okRes = await verification.confirmProposal('t-missing-amount', { manualPrize: 123.45 })
    expect(okRes.ok).toBe(true)
    expect(lotteryStore.tickets[0]!.status).toBe('won')
    expect(lotteryStore.tickets[0]!.prize).toBe(123.45)
  })

  it('refuses confirming tickets flagged as revisar due to incoherent numbers', async () => {
    const lotteryStore = useLotteryStore()
    await lotteryStore.saveTicket(
      buildTicket({
        id: 't-bad-ocr',
        drawDate: '2026-10-10',
        numbers: '03 07 15 42 43 99',
        ocrExtracted: true,
        verified: false
      })
    )

    const verification = useTicketVerification({ today: () => '2026-10-12' })
    await verification.initialize()

    await verification.saveDrawResult({
      juego: 'primitiva',
      fecha: '2026-10-10',
      numeros: [3, 7, 15, 42, 43, 49],
      complementario: 44,
      reintegro: 9,
      premios: [{ categoria: '5', importe: 8 }],
      origen: 'manual'
    })

    expect(verification.proposals.value[0]!.result.estado).toBe('revisar')
    const confirmRes = await verification.confirmProposal('t-bad-ocr')
    expect(confirmRes.ok).toBe(false)
    expect(lotteryStore.tickets[0]!.status).toBe('pending')
  })

  it('supports swapping the draw result source cleanly', async () => {
    const lotteryStore = useLotteryStore()
    await lotteryStore.saveTicket(
      buildTicket({
        id: 't-euro-remote',
        game: 'euromillones',
        gameName: 'Euromillones',
        drawDate: '2026-10-11',
        numbers: '05 29 33 45 47 + 05 08',
        verified: true
      })
    )

    const mockRemoteSource: DrawResultSource = {
      id: 'mock-gh-pages-json',
      label: 'Mock remote static JSON',
      loadDraws: async () => [
        {
          id: 'euromillones:2026-10-11',
          juego: 'euromillones',
          fecha: '2026-10-11',
          numeros: [5, 29, 33, 45, 47],
          estrellas: [5, 8],
          premios: [{ categoria: '1', importe: 50_000_000 }],
          origen: 'remoto',
          actualizadoEn: '2026-10-11T22:00:00.000Z'
        }
      ]
    }

    const verification = useTicketVerification({
      source: mockRemoteSource,
      today: () => '2026-10-12'
    })
    await verification.initialize()

    expect(verification.proposals.value).toHaveLength(1)
    expect(verification.proposals.value[0]!.result.estado).toBe('premiado')
    expect(verification.proposals.value[0]!.result.premioTotal).toBe(50_000_000)
  })

  it('imports Lotería Nacional JSON draws, generates cumulative proposals and tracks uncollected prizes', async () => {
    const lotteryStore = useLotteryStore()
    await lotteryStore.saveTicket(
      buildTicket({
        id: 't-nac-1',
        title: 'Décimo Sábado',
        game: 'nacional',
        gameName: 'Lotería Nacional',
        drawDate: '2026-11-21',
        numbers: '04218 Fracción 2 Serie 5',
        betsCount: 2,
        cost: 12,
        verified: true
      })
    )

    const verification = useTicketVerification({ today: () => '2026-11-25' })
    await verification.initialize()

    const payload = JSON.stringify({
      juego: 'nacional',
      fecha: '2026-11-21',
      nacional: {
        primerPremio: '04215',
        segundoPremio: '18902',
        reintegros: [5, 1, 8],
        precioDecimo: 6
      },
      premios: [
        { categoria: '1', importe: 60000 },
        { categoria: 'centena_1', importe: 30 },
        { categoria: 'reintegro', importe: 6 }
      ]
    })

    const importRes = await verification.importDrawsFromJson(payload)
    expect(importRes.imported).toBe(1)
    expect(importRes.errors).toEqual([])

    expect(verification.proposals.value).toHaveLength(1)
    const proposal = verification.proposals.value[0]!
    expect(proposal.result.estado).toBe('premiado')
    expect(proposal.result.premioTotal).toBe(72) // (30 + 6) * 2 décimos

    const confirmRes = await verification.confirmProposal('t-nac-1')
    expect(confirmRes.ok).toBe(true)

    const updated = lotteryStore.tickets.find(t => t.id === 't-nac-1')!
    expect(updated.status).toBe('won')
    expect(updated.prize).toBe(72)
    expect(verification.uncollectedPrizes.value.map(u => u.ticket.id)).toContain('t-nac-1')
  })

  it('shares reactive official sync state across multiple composable instances and fetches with no-cache', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      buildFeedResponse({
        updatedAt: '2026-12-15T20:00:00.000Z',
        status: 'ok',
        LAPR: [
          {
            id: 'LAPR_2026-12-14',
            fecha: '2026-12-14',
            dia_semana: 'lunes',
            numeros: [4, 6, 24, 26, 27, 43],
            complementario: 39,
            reintegro: 4,
            joker: '0249559',
            premios: [{ categoria: '5', importe: 8 }]
          }
        ]
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    const first = useTicketVerification({ today: () => '2026-12-15' })
    const second = useTicketVerification({ today: () => '2026-12-15' })

    await first.syncOfficialResults('/resultados.json')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/resultados.json', {
      headers: { Accept: 'application/json' },
      cache: 'no-cache'
    })

    expect(first.officialUpdatedAt.value).toBe('2026-12-15T20:00:00.000Z')
    expect(second.officialUpdatedAt.value).toBe('2026-12-15T20:00:00.000Z')
    expect(first.officialStatus.value).toBe('ok')
    expect(second.officialStatus.value).toBe('ok')
    expect(second.officialExtrasById.value['primitiva:2026-12-14']?.joker).toBe('0249559')

    first.isOfflineMode.value = true
    expect(second.isOfflineMode.value).toBe(true)
  })

  it('syncOfficialResultsIfStale skips within maxAgeMs, runs once stale, and skips while offline', async () => {
    const onLineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        buildFeedResponse({
          updatedAt: '2026-12-15T20:00:00.000Z',
          status: 'ok',
          BONO: [
            {
              id: 'BONO_2026-12-14',
              fecha: '2026-12-14',
              numeros: [1, 2, 3, 4, 5, 6],
              complementario: 7,
              reintegro: 8,
              premios: []
            }
          ]
        })
      )
      .mockResolvedValueOnce(
        buildFeedResponse({
          updatedAt: '2026-12-15T21:00:00.000Z',
          status: 'ok',
          BONO: [
            {
              id: 'BONO_2026-12-15',
              fecha: '2026-12-15',
              numeros: [10, 11, 12, 13, 14, 15],
              complementario: 16,
              reintegro: 9,
              premios: []
            }
          ]
        })
      )
    vi.stubGlobal('fetch', fetchMock)

    const verification = useTicketVerification({ today: () => '2026-12-15' })
    const sorteosStore = useSorteosStore()

    const ranInitial = await verification.syncOfficialResultsIfStale({
      feedUrl: '/resultados.json'
    })
    expect(ranInitial).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(verification.officialUpdatedAt.value).toBe('2026-12-15T20:00:00.000Z')
    expect(sorteosStore.lastSyncAttemptAt).toBeGreaterThan(0)

    const ranWithinCooldown = await verification.syncOfficialResultsIfStale({
      feedUrl: '/resultados.json',
      maxAgeMs: DEFAULT_AUTO_SYNC_INTERVAL_MS,
      nowMs: sorteosStore.lastSyncAttemptAt + 5 * 60 * 1000
    })
    expect(ranWithinCooldown).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const ranAfterStale = await verification.syncOfficialResultsIfStale({
      feedUrl: '/resultados.json',
      maxAgeMs: DEFAULT_AUTO_SYNC_INTERVAL_MS,
      nowMs: sorteosStore.lastSyncAttemptAt + DEFAULT_AUTO_SYNC_INTERVAL_MS + 1000
    })
    expect(ranAfterStale).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(verification.officialUpdatedAt.value).toBe('2026-12-15T21:00:00.000Z')

    onLineSpy.mockReturnValue(false)
    const ranOffline = await verification.syncOfficialResultsIfStale({
      feedUrl: '/resultados.json',
      maxAgeMs: 0,
      nowMs: sorteosStore.lastSyncAttemptAt + DEFAULT_AUTO_SYNC_INTERVAL_MS * 2
    })
    expect(ranOffline).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(verification.isOfflineMode.value).toBe(true)
  })

  it('explicit syncOfficialResults bypasses cooldown and preserves manual draws', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        buildFeedResponse({
          updatedAt: '2026-12-15T20:00:00.000Z',
          status: 'ok',
          LAPR: [
            {
              id: 'LAPR_2026-12-14',
              fecha: '2026-12-14',
              numeros: [10, 20, 30, 40, 41, 42],
              complementario: 43,
              reintegro: 1,
              premios: []
            }
          ],
          BONO: [
            {
              id: 'BONO_2026-12-15',
              fecha: '2026-12-15',
              numeros: [1, 2, 3, 4, 5, 6],
              complementario: 7,
              reintegro: 2,
              premios: []
            }
          ]
        })
      )
      .mockResolvedValueOnce(
        buildFeedResponse({
          updatedAt: '2026-12-15T21:30:00.000Z',
          status: 'partial',
          LAPR: [
            {
              id: 'LAPR_2026-12-14',
              fecha: '2026-12-14',
              numeros: [11, 21, 31, 41, 42, 43],
              complementario: 44,
              reintegro: 3,
              premios: []
            }
          ],
          BONO: [
            {
              id: 'BONO_2026-12-15',
              fecha: '2026-12-15',
              numeros: [7, 8, 9, 10, 11, 12],
              complementario: 13,
              reintegro: 4,
              premios: [{ categoria: '5', importe: 4 }]
            }
          ]
        })
      )
    vi.stubGlobal('fetch', fetchMock)

    const verification = useTicketVerification({ today: () => '2026-12-15' })
    const sorteosStore = useSorteosStore()

    await verification.initialize()
    await verification.saveDrawResult({
      juego: 'primitiva',
      fecha: '2026-12-14',
      numeros: [1, 2, 3, 4, 5, 6],
      complementario: 7,
      reintegro: 8,
      premios: [{ categoria: '5', importe: 8 }],
      origen: 'manual'
    })

    await verification.syncOfficialResultsIfStale({ feedUrl: '/resultados.json' })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const skippedWithinCooldown = await verification.syncOfficialResultsIfStale({
      feedUrl: '/resultados.json',
      nowMs: sorteosStore.lastSyncAttemptAt + 1000
    })
    expect(skippedWithinCooldown).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Explicit manual sync must bypass cooldown and refresh remote draws immediately
    await verification.syncOfficialResults('/resultados.json')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(verification.officialUpdatedAt.value).toBe('2026-12-15T21:30:00.000Z')
    expect(verification.officialStatus.value).toBe('partial')

    const manualDraw = sorteosStore.buscar('primitiva', '2026-12-14')
    expect(manualDraw?.origen).toBe('manual')
    expect(manualDraw?.numeros).toEqual([1, 2, 3, 4, 5, 6])

    const remoteDraw = sorteosStore.buscar('bonoloto', '2026-12-15')
    expect(remoteDraw?.origen).toBe('remoto')
    expect(remoteDraw?.numeros).toEqual([7, 8, 9, 10, 11, 12])
  })

  it('marks offline status on fetch failure without locking out subsequent stale sync retries', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(
        buildFeedResponse({
          updatedAt: '2026-12-15T22:00:00.000Z',
          status: 'ok',
          BONO: []
        })
      )
    vi.stubGlobal('fetch', fetchMock)

    const verification = useTicketVerification({ today: () => '2026-12-15' })
    const sorteosStore = useSorteosStore()

    const firstAttempt = await verification.syncOfficialResultsIfStale({
      feedUrl: '/resultados.json'
    })
    expect(firstAttempt).toBe(true)
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(verification.isOfflineMode.value).toBe(true)
    expect(verification.officialStatus.value).toBe('offline')
    expect(sorteosStore.lastSyncAttemptAt).toBe(0)

    const retryAttempt = await verification.syncOfficialResultsIfStale({
      feedUrl: '/resultados.json'
    })
    expect(retryAttempt).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(verification.isOfflineMode.value).toBe(false)
    expect(verification.officialStatus.value).toBe('ok')
    expect(verification.officialUpdatedAt.value).toBe('2026-12-15T22:00:00.000Z')
    expect(sorteosStore.lastSyncAttemptAt).toBeGreaterThan(0)
  })

  it('validates saveDrawResult, importDrawsFromJson error cases, deleteDrawResult, and officialFeedByGame capping', async () => {
    const verification = useTicketVerification({ today: () => '2026-12-15' })
    const sorteosStore = useSorteosStore()

    expect(await verification.confirmProposal('missing-ticket')).toEqual({
      ok: false,
      error: 'No se encontró la propuesta para este boleto.'
    })

    const badGame = await verification.saveDrawResult({
      juego: 'cuponazo' as unknown as 'primitiva',
      fecha: '2026-12-15',
      numeros: [1],
      premios: [],
      origen: 'manual'
    })
    expect(badGame.ok).toBe(false)
    expect(badGame.errors[0]).toContain('Juego no soportado')

    const badDate = await verification.saveDrawResult({
      juego: 'primitiva',
      fecha: '15/12/2026',
      numeros: [1, 2, 3, 4, 5, 6],
      complementario: 7,
      reintegro: 8,
      premios: [],
      origen: 'manual'
    })
    expect(badDate.ok).toBe(false)
    expect(badDate.errors[0]).toContain('YYYY-MM-DD')

    // importDrawsFromJson error paths
    expect((await verification.importDrawsFromJson('not json')).errors[0]).toContain('JSON válido')
    expect((await verification.importDrawsFromJson('123')).errors[0]).toContain('Formato JSON no reconocido')
    expect((await verification.importDrawsFromJson('[]')).errors[0]).toContain('no contiene ningún sorteo')
    const mixedImport = await verification.importDrawsFromJson(JSON.stringify({
      sorteos: [
        'not-an-object',
        { juego: 'once_invalid', fecha: '2026-12-15' },
        { juego: 'bonoloto', fecha: 'bad-date' },
        {
          juego: 'bonoloto',
          fecha: '2026-12-14',
          numeros: [1, 2, 3, 4, 5, 6],
          complementario: 7,
          reintegro: 8,
          premios: []
        }
      ]
    }))
    expect(mixedImport.imported).toBe(1)
    expect(mixedImport.errors).toHaveLength(3)

    // Save 11 draws and confirm officialFeedByGame caps at 10 newest
    for (let day = 1; day <= 11; day++) {
      await verification.saveDrawResult({
        juego: 'bonoloto',
        fecha: `2026-11-${String(day).padStart(2, '0')}`,
        numeros: [1, 2, 3, 4, 5, 6],
        complementario: 7,
        reintegro: 8,
        premios: [],
        origen: 'remoto'
      })
    }
    expect(verification.officialFeedByGame.value.bonoloto).toHaveLength(10)
    expect(verification.officialFeedByGame.value.bonoloto[0]?.fecha).toBe('2026-12-14')

    await verification.deleteDrawResult('bonoloto:2026-12-14')
    expect(sorteosStore.buscar('bonoloto', '2026-12-14')).toBeUndefined()
  })

  it('evaluates and confirms multi-date tickets one draw at a time and accumulates total prize', async () => {
    const lotteryStore = useLotteryStore()
    await lotteryStore.saveTicket(
      buildTicket({
        id: 't-euro-multi',
        title: 'Euromillones Semanal',
        game: 'euromillones',
        gameName: 'Euromillones',
        date: '2026-12-27',
        drawDate: '2026-12-29',
        drawDates: ['2026-12-29', '2027-01-01'],
        numbers: '05 12 23 34 45 + 02 09',
        cost: 5,
        verified: true
      })
    )

    const verification = useTicketVerification({ today: () => '2027-01-05' })
    await verification.initialize()

    await verification.saveDrawResult({
      juego: 'euromillones',
      fecha: '2026-12-29',
      numeros: [5, 12, 23, 30, 40],
      estrellas: [1, 3],
      premios: [{ categoria: '10', importe: 9.5 }],
      origen: 'manual'
    })
    await verification.saveDrawResult({
      juego: 'euromillones',
      fecha: '2027-01-01',
      numeros: [5, 12, 20, 30, 40],
      estrellas: [2, 4],
      premios: [{ categoria: '12', importe: 6.2 }],
      origen: 'manual'
    })

    expect(verification.proposals.value).toHaveLength(2)

    const firstConfirm = await verification.confirmProposal('t-euro-multi', { drawDate: '2026-12-29' })
    expect(firstConfirm.ok).toBe(true)
    const afterFirst = lotteryStore.tickets.find(t => t.id === 't-euro-multi')!
    expect(afterFirst.status).toBe('pending')
    expect(afterFirst.prize).toBe(9.5)
    expect(verification.proposals.value).toHaveLength(1)

    const secondConfirm = await verification.confirmProposal('t-euro-multi', { drawDate: '2027-01-01' })
    expect(secondConfirm.ok).toBe(true)
    const afterSecond = lotteryStore.tickets.find(t => t.id === 't-euro-multi')!
    expect(afterSecond.status).toBe('won')
    expect(afterSecond.prize).toBe(15.7)
    expect(verification.proposals.value).toHaveLength(0)
  })

  it('auto-verifies navidad_nino tickets, upgrades stale lost/refund tickets, preserves collected tickets, and updates status computeds', async () => {
    const lotteryStore = useLotteryStore()
    await lotteryStore.saveTicket(
      buildTicket({
        id: 't-nav-pending-4th',
        title: 'Décimo 4º Premio',
        game: 'navidad_nino',
        gameName: 'Navidad / El Niño',
        drawDate: '2026-12-22',
        numbers: '83.256',
        cost: 20,
        status: 'pending',
        prize: 0,
        ocrExtracted: true,
        verified: false
      })
    )
    await lotteryStore.saveTicket(
      buildTicket({
        id: 't-nav-stale-lost',
        title: 'Décimo 5º Premio antes perdido',
        game: 'navidad_nino',
        gameName: 'Navidad / El Niño',
        drawDate: '2026-12-22',
        numbers: '9.445',
        cost: 20,
        status: 'lost',
        prize: 0,
        verified: true
      })
    )
    await lotteryStore.saveTicket(
      buildTicket({
        id: 't-nav-collected',
        title: 'Décimo ya cobrado',
        game: 'navidad_nino',
        gameName: 'Navidad / El Niño',
        drawDate: '2026-12-22',
        numbers: '12.346',
        cost: 20,
        status: 'refund',
        prize: 20,
        collected: true,
        verified: true
      })
    )

    const fetchMock = vi.fn().mockResolvedValue(
      buildFeedResponse({
        updatedAt: '2026-12-28T12:00:00.000Z',
        status: 'ok',
        LNAC: [
          {
            id: 'LNAC_2026-12-22',
            fecha: '2026-12-22',
            tipoSorteo: 'navidad',
            precioDecimo: 20,
            primerPremio: '11076',
            segundoPremio: '41078',
            tercerPremio: '65539',
            cuartosPremios: ['63042', '83256'],
            quintosPremios: ['09445', '42599', '46081', '54028', '68127', '80438', '91256', '94529'],
            pedreas: ['12346'],
            reintegros: [6],
            premios: []
          }
        ]
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    const verification = useTicketVerification({ today: () => '2026-12-28' })
    const summary = await verification.verifyTicketsNow({ forceSync: true, feedUrl: '/resultados.json' })

    expect(summary.checkedCount).toBe(2)
    expect(summary.wonCount).toBe(2)
    expect(summary.upgradedCount).toBe(1)
    expect(summary.totalPrizeFound).toBe(26020)

    const fourth = lotteryStore.tickets.find(t => t.id === 't-nav-pending-4th')!
    expect(fourth.status).toBe('won')
    expect(fourth.prize).toBe(20020)
    // markVerified: false preserves original OCR verified flag
    expect(fourth.verified).toBe(false)

    const fifth = lotteryStore.tickets.find(t => t.id === 't-nav-stale-lost')!
    expect(fifth.status).toBe('won')
    expect(fifth.prize).toBe(6000)

    // Collected tickets must never be altered by automatic upgrades
    const collected = lotteryStore.tickets.find(t => t.id === 't-nav-collected')!
    expect(collected.status).toBe('refund')
    expect(collected.prize).toBe(20)

    expect(verification.hasPendingVerification.value).toBe(false)
    expect(verification.pendingVerificationCount.value).toBe(0)
    expect(verification.winningTickets.value).toHaveLength(3)
    expect(verification.uncollectedWinningTickets.value).toHaveLength(2)
    expect(verification.uncollectedWinningTotalAmount.value).toBe(26020)
    expect(verification.winningTotalAmount.value).toBe(26040)
  })
})
