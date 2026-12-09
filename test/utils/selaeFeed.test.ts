import { describe, expect, it } from 'vitest'
import { comprobarBoleto } from '~/utils/comprobacion/comprobar'
import {
  mapSelaeDrawToSorteo,
  parseResultadosFeed,
  type ResultadoBono,
  type ResultadoEmil,
  type ResultadoLapr,
  type ResultadoLnac
} from '~/utils/comprobacion/fuente'
import {
  mergeDrawHistory,
  normalizeSelaeDraw,
  parseRssFallback,
  parseSpanishDecimal
} from '../../scripts/fetch-selae-results.mjs'

describe('parseSpanishDecimal', () => {
  it('convierte importes españoles, con miles y decimales a número', () => {
    expect(parseSpanishDecimal('103412,97')).toBe(103412.97)
    expect(parseSpanishDecimal('121.726,45 €')).toBe(121726.45)
    expect(parseSpanishDecimal('0,5')).toBe(0.5)
    expect(parseSpanishDecimal('0')).toBe(0)
    expect(parseSpanishDecimal('')).toBeNull()
  })
})

describe('normalizeSelaeDraw', () => {
  it('normaliza LNAC convirtiendo céntimos a euros y preservando ceros a la izquierda', () => {
    const draw = normalizeSelaeDraw('LNAC', {
      id_sorteo: '1330509097',
      fecha_sorteo: '2026-12-03 21:00:00',
      dia_semana: 'jueves',
      nombre: 'SORTEO DEL JUEVES',
      tipoSorteo: 'J',
      precioDecimo: 3,
      primerPremio: { decimo: '03683', prize: 3000000 },
      segundoPremio: { decimo: '02746', prize: 600300 },
      extraccionesDeCuatroCifras: [{ decimo: '0693', prize: 7500 }],
      extraccionesDeTresCifras: [{ decimo: '117', prize: 1500 }],
      extraccionesDeDosCifras: [{ decimo: '02', prize: 600 }],
      reintegros: [{ decimo: '3', prize: 300 }, { decimo: '5', prize: 300 }]
    }) as ResultadoLnac | null

    expect(draw).not.toBeNull()
    expect(draw?.id).toBe('LNAC_2026-12-03')
    expect(draw?.tipoSorteo).toBe('jueves')
    expect(draw?.primerPremio).toBe('03683')
    expect(draw?.segundoPremio).toBe('02746')
    expect(draw?.extracciones4).toEqual(['0693'])
    expect(draw?.extracciones2).toEqual(['02'])
    expect(draw?.reintegros).toEqual([3, 5])
    expect(draw?.premios?.find(p => p.categoria === '1')?.importe).toBe(30000)
    expect(draw?.premios?.find(p => p.categoria === 'extraccion_4')?.importe).toBe(75)
    expect(draw?.premios?.find(p => p.categoria === 'reintegro')?.importe).toBe(3)
  })

  it('normaliza LAPR, BONO y EMIL preservando Joker con ceros y El Millón', () => {
    const lapr = normalizeSelaeDraw('LAPR', {
      id_sorteo: '1330904147',
      fecha_sorteo: '2026-12-07 21:42:00',
      combinacion: '04 - 06 - 24 - 26 - 27 - 43 C(39) R(4)',
      premio_bote: '12000000',
      joker: { combinacion: '0249559' },
      escrutinio: [
        { tipo: 'Especial (6 Aciertos + R)', categoria: 1, premio: '0', ganadores: '0' },
        { tipo: '3ª (5 Aciertos)', categoria: 4, premio: '1708,02', ganadores: '111' },
        { tipo: 'Reintegro', categoria: 7, premio: '1', ganadores: '558816' }
      ]
    }) as ResultadoLapr | null
    expect(lapr?.numeros).toEqual([4, 6, 24, 26, 27, 43])
    expect(lapr?.complementario).toBe(39)
    expect(lapr?.reintegro).toBe(4)
    expect(lapr?.joker).toBe('0249559')
    expect(lapr?.premios?.find(p => p.categoria === '3')?.importe).toBe(1708.02)

    const bono = normalizeSelaeDraw('BONO', {
      fecha_sorteo: '2026-12-08 21:32:00',
      combinacion: '08 - 09 - 24 - 29 - 41 - 49 C(01) R(5)',
      escrutinio: [{ tipo: 'Reintegro', categoria: 6, premio: '0,5', ganadores: '100' }]
    }) as ResultadoBono | null
    expect(bono?.complementario).toBe(1)
    expect(bono?.reintegro).toBe(5)

    const emil = normalizeSelaeDraw('EMIL', {
      fecha_sorteo: '2026-12-08 21:19:00',
      combinacion: ' 11 - 22 - 24 - 26 - 36 - 05 - 08',
      millon: { combinacion: 'HZX30830' },
      escrutinio: [{ tipo: '2ª 5 + 1', categoria: 2, premio: '121726,45', ganadores: '1' }]
    }) as ResultadoEmil | null
    expect(emil?.numeros).toEqual([11, 22, 24, 26, 36])
    expect(emil?.estrellas).toEqual([5, 8])
    expect(emil?.millon).toBe('HZX30830')
  })
})

describe('mergeDrawHistory', () => {
  it('deduplica por fecha, ordena descendente y recorta a 10 sorteos sin perder histórico previo', () => {
    const previos = Array.from({ length: 10 }, (_, idx) => ({
      id: `BONO_2026-11-${String(10 + idx).padStart(2, '0')}`,
      fecha: `2026-11-${String(10 + idx).padStart(2, '0')}`,
      premios: [{ categoria: '1', importe: 500000 }]
    }))

    const entrantes = [
      { id: 'BONO_2026-11-25', fecha: '2026-11-25', premios: [] },
      { id: 'BONO_2026-11-19', fecha: '2026-11-19', premios: [] } // duplicado con menos datos
    ]

    const res = mergeDrawHistory(previos, entrantes, 10)
    expect(res.sorteos).toHaveLength(10)
    expect(res.nuevos).toBe(1)
    expect(res.sorteos[0]?.fecha).toBe('2026-11-25')
    expect(res.sorteos[9]?.fecha).toBe('2026-11-11')
    // Conserva premios existentes cuando el entrante viene sin ellos
    expect(res.sorteos.find(d => d.fecha === '2026-11-19')?.premios).toHaveLength(1)
  })
})

describe('parseRssFallback y mapeo a comprobarBoleto', () => {
  it('parsea respaldo RSS de LAPR y conecta con comprobarBoleto', () => {
    const rssXml = `
      <rss><channel><item>
        <title>La Primitiva: premios y ganadores del 07 de diciembre de 2026</title>
        <description><![CDATA[
          <p><b>04 - 06 - 24 - 26 - 27 - 43</b> Complementario: <b>C(39)</b> Reintegro: <b>R(4)</b> Joker: <b>J(3249559)</b></p>
          <table><tr><td>5ª (3 Aciertos)</td><td>104436</td><td>8,00 &euro;</td></tr></table>
        ]]></description>
      </item></channel></rss>
    `
    const parsedRss = parseRssFallback('LAPR', rssXml)
    expect(parsedRss).toHaveLength(1)

    const mapped = mapSelaeDrawToSorteo('LAPR', parsedRss[0], '2026-12-09T12:00:00Z')
    expect(mapped).not.toBeNull()

    const check = comprobarBoleto(
      {
        id: 't1',
        juego: 'primitiva',
        fechaSorteo: '2026-12-07',
        apuestas: [{ numeros: [4, 6, 24, 1, 2, 3] }],
        reintegro: 0,
        verificado: true
      },
      mapped!.sorteo
    )
    expect(check.estado).toBe('premiado')
    expect(check.premioTotal).toBe(8)
  })

  it('parseResultadosFeed devuelve los 4 juegos mapeados para comprobación', () => {
    const feed = parseResultadosFeed({
      updatedAt: '2026-12-09T21:00:00Z',
      status: 'ok',
      LNAC: [{ id: 'LNAC_2026-12-06', fecha: '2026-12-06', primerPremio: '46448', reintegros: [8], precioDecimo: 15, premios: [{ categoria: '1', importe: 130000 }] }],
      LAPR: [{ id: 'LAPR_2026-12-07', fecha: '2026-12-07', numeros: [4, 6, 24, 26, 27, 43], complementario: 39, reintegro: 4, premios: [] }],
      BONO: [{ id: 'BONO_2026-12-08', fecha: '2026-12-08', numeros: [8, 9, 24, 29, 41, 49], complementario: 1, reintegro: 5, premios: [] }],
      EMIL: [{ id: 'EMIL_2026-12-08', fecha: '2026-12-08', numeros: [11, 22, 24, 26, 36], estrellas: [5, 8], premios: [] }]
    })

    expect(feed.byGame.nacional).toHaveLength(1)
    expect(feed.byGame.primitiva).toHaveLength(1)
    expect(feed.byGame.bonoloto).toHaveLength(1)
    expect(feed.byGame.euromillones).toHaveLength(1)
    expect(feed.draws).toHaveLength(4)
  })
})
