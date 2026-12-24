import { describe, expect, it, vi } from 'vitest'
import type { BoletoComprobable, Sorteo } from '~/types/sorteo'
import { comprobarBoleto } from '~/utils/comprobacion/comprobar'
import {
  createSelaeStaticJsonSource,
  loadSelaeResultsFeed,
  localDrawSource,
  mapSelaeDrawToSorteo,
  parseResultadosFeed
} from '~/utils/comprobacion/fuente'
import { evaluarPendientes, fechaLimiteCobroAprox } from '~/utils/comprobacion/lote'
import { REGLAS, esJuegoComprobable } from '~/utils/comprobacion/reglas'
import { validarApuesta, validarSorteo } from '~/utils/comprobacion/validar'
import { sorteosRepo } from '~/utils/sorteosRepo'

const baseNacionalDraw = (overrides: Partial<Sorteo> = {}): Sorteo => ({
  id: 'nacional:2026-11-21',
  juego: 'nacional',
  fecha: '2026-11-21',
  numeros: [4215, 18902],
  nacional: {
    primerPremio: '04215',
    segundoPremio: '18902',
    fraccionEspecial: 3,
    serieEspecial: 12,
    extracciones4: ['1234'],
    extracciones3: ['215'],
    extracciones2: ['15'],
    reintegros: [5, 8],
    precioDecimo: 6
  },
  premios: [{ categoria: '1', importe: 60000 }],
  origen: 'manual',
  actualizadoEn: '2026-11-21T20:00:00.000Z',
  ...overrides
})

describe('comprobacion validation, rules, and SELAE feed mapping', () => {
  describe('validarApuesta', () => {
    it('validates Lotería Nacional numbers, fraction, series, and décimos bounds', () => {
      const errors = validarApuesta(
        {
          numeros: [123],
          numeroNacional: '123',
          fraccion: 11,
          serie: 0,
          decimos: 0
        },
        REGLAS.nacional,
        0
      )

      expect(errors).toEqual([
        'Apuesta 1: el número de Lotería Nacional debe tener 5 cifras',
        'Apuesta 1: fracción inválida (1-10)',
        'Apuesta 1: serie inválida (1-999)',
        'Apuesta 1: número de décimos inválido (>= 1)'
      ])
    })

    it('validates numeric combinations, ranges, duplicates, multiple bets, and stars', () => {
      const wrongCount = validarApuesta({ numeros: [1, 2, 3] }, REGLAS.primitiva, 0)
      expect(wrongCount).toEqual(['Apuesta 1 números: se esperaban 6 valores'])

      const multipleNotice = validarApuesta({ numeros: [1, 2, 3, 4, 5, 6, 7] }, REGLAS.primitiva, 0)
      expect(multipleNotice).toContain('Apuesta 1: apuestas múltiples no soportadas todavía')

      const euroErrors = validarApuesta(
        {
          numeros: [0, 2, 2, 51, 10],
          estrellas: [1, 1]
        },
        REGLAS.euromillones,
        1
      )
      expect(euroErrors).toEqual([
        'Apuesta 2 números: valores fuera de rango 1-50',
        'Apuesta 2 números: valores repetidos',
        'Apuesta 2 estrellas: valores repetidos'
      ])
    })
  })

  describe('validarSorteo', () => {
    it('validates Lotería Nacional draws thoroughly', () => {
      expect(validarSorteo({
        ...baseNacionalDraw(),
        nacional: undefined
      }, REGLAS.nacional)).toEqual(['Sorteo: faltan los datos de Lotería Nacional'])

      const invalidNacional = validarSorteo(
        baseNacionalDraw({
          nacional: {
            primerPremio: '123',
            segundoPremio: '123',
            fraccionEspecial: 15,
            extracciones4: ['12'],
            extracciones3: ['1234'],
            extracciones2: ['A1'],
            reintegros: [1, 1, 10, 2],
            precioDecimo: -5
          }
        }),
        REGLAS.nacional
      )

      expect(invalidNacional).toContain('Sorteo: el 1º premio debe tener exactamente 5 cifras')
      expect(invalidNacional).toContain('Sorteo: el 2º premio debe tener exactamente 5 cifras')
      expect(invalidNacional).toContain('Sorteo: el premio especial requiere fracción y serie')
      expect(invalidNacional).toContain('Sorteo: extracciones de 4 cifras con formato inválido')
      expect(invalidNacional).toContain('Sorteo: extracciones de 3 cifras con formato inválido')
      expect(invalidNacional).toContain('Sorteo: extracciones de 2 cifras con formato inválido')
      expect(invalidNacional).toContain('Sorteo: máximo 3 reintegros permitidos (0-9)')
      expect(invalidNacional).toContain('Sorteo: precio por décimo inválido')

      const duplicateSecondAndInvalidReintegros = validarSorteo(
        baseNacionalDraw({
          nacional: {
            primerPremio: '04215',
            segundoPremio: '04215',
            fraccionEspecial: 11,
            serieEspecial: 1000,
            reintegros: [5, 5, 12]
          }
        }),
        REGLAS.nacional
      )
      expect(duplicateSecondAndInvalidReintegros).toContain('Sorteo: el 2º premio no puede coincidir con el 1º premio')
      expect(duplicateSecondAndInvalidReintegros).toContain('Sorteo: fracción especial inválida (1-10)')
      expect(duplicateSecondAndInvalidReintegros).toContain('Sorteo: serie especial inválida (1-999)')
      expect(duplicateSecondAndInvalidReintegros).toContain('Sorteo: reintegros inválidos (0-9)')
      expect(duplicateSecondAndInvalidReintegros).toContain('Sorteo: reintegros repetidos')
    })

    it('validates Primitiva/Bonoloto/Euromillones draw fields', () => {
      const primErrors = validarSorteo(
        {
          id: 'primitiva:2026-11-21',
          juego: 'primitiva',
          fecha: '2026-11-21',
          numeros: [1, 2, 3, 4, 5, 6],
          complementario: 6,
          reintegro: 12,
          premios: [],
          origen: 'manual',
          actualizadoEn: '2026-11-21T20:00:00.000Z'
        },
        REGLAS.primitiva
      )
      expect(primErrors).toEqual([
        'Sorteo: el complementario no puede estar entre los números',
        'Sorteo: reintegro inválido (0-9)'
      ])

      const badCompAndStars = validarSorteo(
        {
          id: 'euromillones:2026-11-20',
          juego: 'euromillones',
          fecha: '2026-11-20',
          numeros: [1, 2, 3, 4, 5],
          estrellas: [0, 13],
          premios: [],
          origen: 'manual',
          actualizadoEn: '2026-11-20T20:00:00.000Z'
        },
        REGLAS.euromillones
      )
      expect(badCompAndStars).toEqual(['Sorteo estrellas: valores fuera de rango 1-12'])

      const invalidComp = validarSorteo(
        {
          id: 'bonoloto:2026-11-20',
          juego: 'bonoloto',
          fecha: '2026-11-20',
          numeros: [1, 2, 3, 4, 5, 6],
          complementario: 99,
          reintegro: 1,
          premios: [],
          origen: 'manual',
          actualizadoEn: '2026-11-20T20:00:00.000Z'
        },
        REGLAS.bonoloto
      )
      expect(invalidComp).toEqual(['Sorteo: complementario inválido'])
    })
  })

  describe('comprobarBoleto & lote edge cases', () => {
    it('flags unsupported games, mismatched draws, empty bets, missing reintegro, and OCR draws', () => {
      const unsupported = comprobarBoleto({
        id: 'b-unsupported',
        juego: 'cuponazo' as unknown as BoletoComprobable['juego'],
        fechaSorteo: '2026-11-21',
        apuestas: [{ numeros: [1] }],
        verificado: true
      })
      expect(unsupported.estado).toBe('revisar')
      expect(unsupported.errores[0]).toContain('Juego no soportado')

      const bonolotoDraw: Sorteo = {
        id: 'bonoloto:2026-11-21',
        juego: 'bonoloto',
        fecha: '2026-11-21',
        numeros: [1, 2, 3, 4, 5, 6],
        complementario: 7,
        reintegro: 4,
        premios: [{ categoria: '5', importe: 4 }],
        origen: 'ocr',
        actualizadoEn: '2026-11-21T20:00:00.000Z'
      }

      const mismatched = comprobarBoleto(
        {
          id: 'b-empty',
          juego: 'bonoloto',
          fechaSorteo: '2026-11-20',
          apuestas: [],
          verificado: true
        },
        bonolotoDraw
      )
      expect(mismatched.estado).toBe('revisar')
      expect(mismatched.errores).toContain('El sorteo no corresponde al juego/fecha del boleto')
      expect(mismatched.errores).toContain('El boleto no tiene apuestas')

      const ocrRefund = comprobarBoleto(
        {
          id: 'b-no-r',
          juego: 'bonoloto',
          fechaSorteo: '2026-11-21',
          apuestas: [{ numeros: [1, 2, 3, 10, 11, 12] }],
          verificado: true
        },
        bonolotoDraw
      )
      expect(ocrRefund.estado).toBe('premiado')
      expect(ocrRefund.premioTotal).toBe(4)
      expect(ocrRefund.avisos).toContain('Boleto sin reintegro: no se puede comprobar')
      expect(ocrRefund.requiereConfirmacion).toBe(true)

      const onlyRefund = comprobarBoleto(
        {
          id: 'b-r',
          juego: 'bonoloto',
          fechaSorteo: '2026-11-21',
          apuestas: [{ numeros: [10, 11, 12, 13, 14, 15] }],
          reintegro: 4,
          verificado: true
        },
        bonolotoDraw
      )
      expect(onlyRefund.estado).toBe('reintegro')
      expect(onlyRefund.premioTotal).toBe(0.5)
    })

    it('ignores non-pending or unsupported tickets in evaluarPendientes and validates fechaLimiteCobroAprox', () => {
      expect(esJuegoComprobable('primitiva')).toBe(true)
      expect(esJuegoComprobable('cuponazo')).toBe(false)
      expect(fechaLimiteCobroAprox('cuponazo', '2026-11-21')).toBeNull()

      const res = evaluarPendientes(
        [
          {
            id: 'done-ticket',
            juego: 'bonoloto',
            fechaSorteo: '2026-11-20',
            apuestas: [{ numeros: [1, 2, 3, 4, 5, 6] }],
            verificado: true,
            estadoActual: 'premiado'
          },
          {
            id: 'once-ticket',
            juego: 'cuponazo' as unknown as BoletoComprobable['juego'],
            fechaSorteo: '2026-11-20',
            apuestas: [{ numeros: [12345] }],
            verificado: true
          }
        ],
        [],
        '2026-11-21'
      )
      expect(res).toEqual({ propuestas: [], sinResultado: [], futuros: 0 })
    })
  })

  describe('fuente SELAE mapping & loading', () => {
    it('validates mapSelaeDrawToSorteo and parseResultadosFeed edge cases', () => {
      expect(mapSelaeDrawToSorteo('LNAC', null)).toBeNull()
      expect(mapSelaeDrawToSorteo('LNAC', { fecha: 'invalid', primerPremio: '04215' })).toBeNull()
      expect(mapSelaeDrawToSorteo('LNAC', { fecha: '2026-11-21', primerPremio: '123' })).toBeNull()

      const bono = mapSelaeDrawToSorteo('BONO', {
        fecha: '2026-11-21',
        numeros: [1, 2, 3, 4, 5, 6],
        complementario: 7,
        reintegro: 8,
        premios: [{ categoria: '5', importe: 4, acertantes: 100 }, { categoria: '', importe: 99 }]
      })
      expect(bono?.sorteo.juego).toBe('bonoloto')
      expect(bono?.sorteo.premios).toHaveLength(1)

      const invalidFeed = parseResultadosFeed(null)
      expect(invalidFeed.status).toBe('error')
      expect(invalidFeed.draws).toEqual([])

      const partialFeed = parseResultadosFeed({
        updatedAt: '2026-11-21T22:00:00Z',
        status: 'partial',
        EMIL: Array.from({ length: 12 }, (_, idx) => ({
          id: `emil-${idx}`,
          fecha: `2026-11-${String(idx + 1).padStart(2, '0')}`,
          numeros: [1, 2, 3, 4, 5],
          estrellas: [1, 2]
        }))
      })
      expect(partialFeed.status).toBe('partial')
      expect(partialFeed.byGame.euromillones).toHaveLength(10)
      expect(partialFeed.byGame.euromillones[0]?.fecha).toBe('2026-11-12')
    })

    it('loads draws from localDrawSource and handles loadSelaeResultsFeed HTTP responses', async () => {
      await sorteosRepo.guardar(baseNacionalDraw())
      const localDraws = await localDrawSource.loadDraws()
      expect(localDraws).toHaveLength(1)

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          updatedAt: '2026-11-21T22:00:00Z',
          status: 'ok',
          BONO: [{ id: 'b1', fecha: '2026-11-21', numeros: [1, 2, 3, 4, 5, 6], complementario: 7, reintegro: 2 }]
        })
      } as Response)

      const source = createSelaeStaticJsonSource('/custom/resultados.json')
      const loaded = await source.loadDraws()
      expect(loaded).toHaveLength(1)
      expect(fetchSpy).toHaveBeenCalledWith('/custom/resultados.json', expect.any(Object))

      fetchSpy.mockResolvedValueOnce({
        ok: false,
        status: 503
      } as Response)
      await expect(loadSelaeResultsFeed('/custom/resultados.json')).rejects.toThrow('HTTP 503')

      fetchSpy.mockRestore()
    })
  })
})
