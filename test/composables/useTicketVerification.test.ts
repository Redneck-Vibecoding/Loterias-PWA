// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useTicketVerification } from '~/composables/useTicketVerification'
import { useLotteryStore, type LotteryTicket } from '~/stores/lottery'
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

describe('useTicketVerification', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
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
})
