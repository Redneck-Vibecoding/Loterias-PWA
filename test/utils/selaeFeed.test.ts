import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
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
  CLOUD_FALLBACK_URLS,
  computeExpectedNavidadNonPedreaPrize,
  fetchSelaeResults,
  mergeDrawHistory,
  normalizeSelaeDraw,
  parseCombinacionGanadoraPage,
  parseElPaisPage,
  parseRssFallback,
  parseRtveNavidadBlockHtml,
  parseRtvePage,
  parseSpanishDecimal,
  snapLnacDatesToAuthoritative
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

  it('preserves priced entries over pending nulls, upgrades pending to priced, and keeps LNAC extractions', () => {
    const existing = [
      {
        id: 'EMIL_2026-12-11',
        fecha: '2026-12-11',
        premios: [{ categoria: '1', importe: 157606502, acertantes: 0 }, { categoria: '2', importe: 246297.05, acertantes: 1 }]
      },
      {
        id: 'EMIL_2026-12-15',
        fecha: '2026-12-15',
        millon: 'JGF19636',
        premios: [{ categoria: '1', importe: null }, { categoria: '2', importe: null }]
      }
    ]
    const incoming = [
      {
        id: 'EMIL_2026-12-11',
        fecha: '2026-12-11',
        id_sorteo: '1331302099',
        premios: [{ categoria: '1', importe: null }, { categoria: '2', importe: null }]
      },
      {
        id: 'EMIL_2026-12-15',
        fecha: '2026-12-15',
        premios: [{ categoria: '1', importe: 0, acertantes: 0 }, { categoria: '2', importe: 200000.5, acertantes: 1 }]
      }
    ]

    const merged = mergeDrawHistory(existing, incoming, 10)
    const dec11 = merged.sorteos.find(d => d.fecha === '2026-12-11') as ResultadoEmil
    const dec15 = merged.sorteos.find(d => d.fecha === '2026-12-15') as ResultadoEmil
    expect(dec11.id_sorteo).toBe('1331302099')
    expect(dec11.premios?.[1]?.importe).toBe(246297.05)
    expect(dec15.millon).toBe('JGF19636')
    expect(dec15.premios?.[1]?.importe).toBe(200000.5)

    const lnacMerged = mergeDrawHistory(
      [
        {
          id: 'LNAC_2026-12-06',
          id_sorteo: '1330809098',
          fecha: '2026-12-06',
          tipoSorteo: 'extraordinario',
          precioDecimo: 15,
          primerPremio: '46448',
          segundoPremio: '02323',
          fraccionEspecial: 9,
          serieEspecial: 3,
          extracciones4: [],
          extracciones3: [],
          extracciones2: [],
          reintegros: [1, 8, 9],
          premios: [{ categoria: '1', importe: 130000 }]
        }
      ],
      [
        {
          id: 'LNAC_2026-12-06',
          fecha: '2026-12-06',
          tipoSorteo: 'sabado',
          primerPremio: '46448',
          segundoPremio: '02323',
          extracciones4: ['0589', '2089'],
          extracciones3: ['211', '299'],
          extracciones2: ['41', '90'],
          reintegros: [1, 8, 9],
          premios: []
        }
      ],
      10
    )
    const lnac = lnacMerged.sorteos[0] as ResultadoLnac
    expect(lnac.id_sorteo).toBe('1330809098')
    expect(lnac.tipoSorteo).toBe('extraordinario')
    expect(lnac.precioDecimo).toBe(15)
    expect(lnac.fraccionEspecial).toBe(9)
    expect(lnac.serieEspecial).toBe(3)
    expect(lnac.extracciones4).toEqual(['0589', '2089'])
    expect(lnac.extracciones3).toEqual(['211', '299'])
    expect(lnac.extracciones2).toEqual(['41', '90'])
    expect(lnac.premios).toEqual([{ categoria: '1', importe: 130000 }])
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

const cgLnacLatestHtml = `
  <div class="gameSummaryBlock" data-gametype="loteria-nacional">
    <span class="sk_fontSize11 fdLoteria-nacional">Sábado, 12 diciembre 2026</span>
    <dl class="numbers plain"><dt>Primer premio</dt><dd>79.584</dd></dl>
    <dl class="numbers plain"><dt>Segundo premio</dt><dd><ul><li>75.841</li></ul></dd></dl>
    <dl class="numbers plain"><dt>Últimas 4 cifras</dt><dd><ul><li>4308</li><li>5406</li></ul></dd></dl>
    <dl class="numbers plain"><dt>Últimas 3 cifras</dt><dd><ul><li>068</li><li>140</li></ul></dd></dl>
    <dl class="numbers plain"><dt>Últimas 2 cifras</dt><dd><ul><li>17</li><li>72</li><li>72</li><li>89</li></ul></dd></dl>
    <dl class="numbers plain"><dt>Reintegros</dt><dd><ul><li>2</li><li>4</li><li>9</li></ul></dd></dl>
    <table class="escrutinioTable">
      <thead><tr><th>Categorías</th><th>Premios</th></tr></thead>
      <tbody>
        <tr><td>Primer premio</td><td>60.000,00 €</td></tr>
        <tr><td>Reintegro</td><td>6,00 €</td></tr>
        <tr><td>Dos últimas cifras del 1º premio</td><td>12,00 €</td></tr>
        <tr><td>Tres últimas cifras del 1º premio</td><td>30,00 €</td></tr>
        <tr><td>Centena del primer premio</td><td>30,00 €</td></tr>
        <tr><td>Anterior y posterior al 1º premio</td><td>1.200,00 €</td></tr>
        <tr><td>Segundo premio</td><td>12.000,00 €</td></tr>
        <tr><td>Centena del 2º premio</td><td>30,00 €</td></tr>
        <tr><td>4 últimas cifras</td><td>150,00 €</td></tr>
        <tr><td>3 últimas cifras</td><td>30,00 €</td></tr>
        <tr><td>2 últimas cifras</td><td>12,00 €</td></tr>
      </tbody>
    </table>
  </div>
`

const cgLnacHistoryHtml = `
  <div class="gameSummaryBlock" data-gametype="loteria-nacional">
    <span class="sk_fontSize11 fdLoteria-nacional">Sábado, 05 diciembre 2026</span>
    <dl class="numbers plain"><dt>Primer premio</dt><dd>46.448</dd></dl>
    <dl class="numbers plain"><dt>Serie</dt><dd>003</dd><dt>Fracción</dt><dd>09</dd></dl>
    <dl class="numbers plain"><dt>Segundo premio</dt><dd><ul><li>02.323</li></ul></dd></dl>
    <dl class="numbers plain"><dt>Últimas 4 cifras</dt><dd><ul><li>0589</li><li>2089</li></ul></dd></dl>
    <dl class="numbers plain"><dt>Últimas 3 cifras</dt><dd><ul><li>211</li><li>299</li></ul></dd></dl>
    <dl class="numbers plain"><dt>Últimas 2 cifras</dt><dd><ul><li>41</li><li>90</li></ul></dd></dl>
    <dl class="numbers plain"><dt>Reintegros</dt><dd><ul><li>1</li><li>8</li><li>9</li></ul></dd></dl>
  </div>
`

const cgLaprLatestHtml = `
  <div class="gameSummaryBlock" data-gametype="primitiva">
    <span class="sk_fontSize11 fdPrimitiva">Lunes, 14 diciembre 2026</span>
    <p>Ayer. Bote: <strong>16.300.000</strong><small>€</small>.</p>
    <ul class="numbers sexy">
      <li>3</li><li>23</li><li>24</li><li>26</li><li>33</li><li>47</li>
      <li data-extra><span class="fPrimitiva" title="Complementario">C</span>25</li>
      <li data-extra><span class="fPrimitiva" title="Reintegro">R</span>6</li>
    </ul>
    <dl class="numbers"><dt>Joker</dt><dd>9320939</dd></dl>
    <table class="escrutinioTable">
      <thead><tr><th>Categorías</th><th>Acertantes</th><th>Premios</th></tr></thead>
      <tbody>
        <tr><td>Especial (6+R)</td><td>0</td><td>0,00 €</td></tr>
        <tr><td>1 (6)</td><td>1</td><td>690.373,38 €</td></tr>
        <tr><td>2 (5+C)</td><td>6</td><td>18.658,74 €</td></tr>
        <tr><td>3 (5)</td><td>96</td><td>2.137,98 €</td></tr>
        <tr><td>4 (4)</td><td>6960</td><td>42,89 €</td></tr>
        <tr><td>5 (3)</td><td>127317</td><td>8,00 €</td></tr>
        <tr><td>Reintegro</td><td>625435</td><td>1,00 €</td></tr>
      </tbody>
    </table>
    <table class="escrutinioTable">
      <thead><tr><th>Joker</th><th>Premios</th></tr></thead>
      <tbody>
        <tr><td>1ª Categoría (7 cifras)</td><td>1.000.000,00<small>€</small></td></tr>
      </tbody>
    </table>
  </div>
`

const cgBonoLatestHtml = `
  <div class="gameSummaryBlock" data-gametype="bonoloto">
    <span class="sk_fontSize11 fdBonoloto">Martes, 15 diciembre 2026</span>
    <p>Hoy. Bote: <strong>600.000</strong><small>€</small>.</p>
    <ul class="numbers sexy">
      <li>13</li><li>19</li><li>25</li><li>36</li><li>37</li><li>47</li>
      <li data-extra><span title="Complementario">C</span>43</li>
      <li data-extra><span title="Reintegro">R</span>2</li>
    </ul>
    <table class="escrutinioTable">
      <thead><tr><th>Categorías</th><th>Acertantes</th><th>Premios</th></tr></thead>
      <tbody>
        <tr><td>1 (6)</td><td>2</td><td>371.075,90 €</td></tr>
        <tr><td>2 (5+C)</td><td>2</td><td>70.821,64 €</td></tr>
        <tr><td>3 (5)</td><td>91</td><td>778,26 €</td></tr>
        <tr><td>4 (4)</td><td>5174</td><td>20,53 €</td></tr>
        <tr><td>5 (3)</td><td>86932</td><td>4,00 €</td></tr>
        <tr><td>Reintegro</td><td>468354</td><td>0,50 €</td></tr>
      </tbody>
    </table>
  </div>
`

const cgEmilLatestHtml = `
  <div class="gameSummaryBlock" data-gametype="euromillones">
    <span class="sk_fontSize11 fdEuromillones">Martes, 15 diciembre 2026</span>
    <p>Hoy. Bote: <strong>17.000.000</strong><small>€</small>.</p>
    <ul class="numbers sexy">
      <li>11</li><li>19</li><li>25</li><li>43</li><li>50</li>
      <li data-extra><span title="Estrellas">E</span>2</li>
      <li data-extra><span title="Estrellas">E</span>6</li>
    </ul>
    <dl class="numbers"><dt>Millón</dt><dd>JGF19636</dd></dl>
    <table class="escrutinioTable">
      <thead><tr><th>Categorías</th><th>Acertantes</th><th>Acertantes España</th><th>Premios</th></tr></thead>
      <tbody>
        <tr><td>1 (5+2)</td><td>-</td><td>-</td><td>-</td></tr>
        <tr><td>2 (5+1)</td><td>4</td><td>1</td><td>246.297,05 €</td></tr>
        <tr><td>Millón</td><td>-</td><td>-</td><td>-</td></tr>
        <tr><td>Lluvia de millones</td><td>-</td><td>-</td><td>-</td></tr>
      </tbody>
    </table>
    <table class="escrutinioTable">
      <thead><tr><th>Millón</th><th>Premios</th></tr></thead>
      <tbody><tr><td>JGF19636</td><td>1.000.000,00<small>€</small></td></tr></tbody>
    </table>
  </div>
`

const elPaisLnacHtml = `
  <div class="caja sorteo estirar">
    <div class="loterianacional">
      <div class="fecha">domingo 06/12/2026</div>
      <div class="resultados">
        <div class="modulo1"><h4>Primer premio</h4><ul><li>46448</li></ul></div>
        <div class="modulo2"><h4>Segundo premio</h4><ul><li>02323</li></ul></div>
        <div class="modulo3"><h4>Reintegros</h4><ul><li> 1 8 9</li></ul></div>
      </div>
    </div>
  </div>
`

const elPaisLaprHtml = `
  <div class="caja sorteo estirar">
    <div class="primitiva">
      <div class="fecha">s\uFFFDbado 12/12/2026</div>
      <div class="resultados">
        <div class="modulo1"><ul><li>06</li><li>32</li><li>36</li><li>37</li><li>42</li><li>45</li></ul></div>
        <div class="modulo3"><h4>Complementario</h4><ul><li>40</li></ul></div>
        <div class="modulo2"><h4>Reintegro</h4><ul><li>2</li></ul></div>
      </div>
      <div class="premios">
        <table><tbody>
          <tr><th>CATEGOR&Iacute;A</th><th>ACERTANTES</th><th>EUROS</th></tr>
          <tr><td>Especial (6 Aciertos + R)</td><td>0</td><td>0</td></tr>
          <tr><td>1\uFFFD (6 Aciertos)</td><td>2</td><td>621636,23</td></tr>
          <tr><td>Reintegro</td><td>993140</td><td>1</td></tr>
        </tbody></table>
      </div>
    </div>
  </div>
`

const elPaisBonoHtml = `
  <div class="caja sorteo estirar">
    <div class="bonoloto">
      <div class="fecha">s\uFFFDbado 12/12/2026</div>
      <div class="resultados">
        <div class="modulo1"><ul><li>02</li><li>06</li><li>25</li><li>36</li><li>39</li><li>44</li></ul></div>
        <div class="modulo3"><h4>Complementario</h4><ul><li>05</li></ul></div>
        <div class="modulo2"><h4>Reintegro</h4><ul><li>2</li></ul></div>
      </div>
      <div class="premios">
        <table><tbody>
          <tr><th>CATEGOR&Iacute;A</th><th>ACERTANTES</th><th>EUROS</th></tr>
          <tr><td>1\uFFFD (6 Aciertos)</td><td>0</td><td>0</td></tr>
          <tr><td>2\uFFFD (5 Aciertos + C)</td><td>2</td><td>81282,86</td></tr>
          <tr><td>Reintegro</td><td>514933</td><td>0,5</td></tr>
        </tbody></table>
      </div>
    </div>
  </div>
`

const elPaisEmilHtml = `
  <div class="caja sorteo estirar">
    <div class="euromillones">
      <div class="fecha">viernes 11/12/2026</div>
      <div class="resultados">
        <div class="modulo1"><ul><li>22</li><li>25</li><li>32</li><li>37</li><li>39</li></ul></div>
        <div class="modulo2"><ul><li>03</li><li>04</li></ul></div>
      </div>
      <div class="premios">
        <table><tbody>
          <tr><th>CATEGOR&Iacute;A</th><th>Europa</th><th>España</th><th>EUROS</th></tr>
          <tr><td>1\uFFFD 5 + 2</td><td>1</td><td>0</td><td>157606502</td></tr>
          <tr><td>2\uFFFD 5 + 1</td><td>4</td><td>1</td><td>246297,05</td></tr>
          <tr><td>13\uFFFD 2 + 0</td><td>1420182</td><td>254793</td><td>4,41</td></tr>
        </tbody></table>
      </div>
    </div>
  </div>
`

const rtveLnacHtml = `
  <li id='lnac_20261206' class='mbpelem'>
    <a href="https://www.rtve.es/loterias/loteria-nacional/?idsorteo=1330809098">Share</a>
    <article>
      <main class="mainBox">
        <ul>
          <li><span>Primer premio</span><strong class="bet_right">46448</strong></li>
          <li><span>Segundo premio</span><strong class="bet_right">02323</strong></li>
        </ul>
      </main>
      <section class="auxBox">
        <ul class="especial">
          <li><span>Fracci&oacute;n</span><strong class="bet_right">9</strong></li>
          <li><span>Serie</span><strong class="bet_right">3</strong></li>
        </ul>
        <ul>
          <li><abbr title="Reintegro">R</abbr><strong class="bet_right">1</strong></li>
          <li><abbr title="Reintegro">R</abbr><strong class="bet_right">8</strong></li>
          <li><abbr title="Reintegro">R</abbr><strong class="bet_right">9</strong></li>
        </ul>
      </section>
    </article>
    <table data-game="LNAC">
      <thead><tr><th scope="col">Categor&iacute;a</th><th scope="col">N. acertantes</th><th scope="col">Cuant&iacute;as</th></tr></thead>
      <tbody>
        <tr><th><strong>Premio Especial</strong></th><td>1</td><td>15.000.000,00 &euro;</td></tr>
        <tr><th><strong>1er Premio</strong></th><td>1</td><td>130.000,00 &euro;</td></tr>
        <tr><th><strong>2&#x00ba; Premio</strong></th><td>1</td><td>25.000,00 &euro;</td></tr>
        <tr><th><strong>Reintegro</strong></th><td>1</td><td>15,00 &euro;</td></tr>
        <tr><th><strong>Extracción de 4 cifras</strong></th><td>1</td><td>375,00 &euro;</td></tr>
        <tr><th><strong>Extracción de 3 cifras</strong></th><td>1</td><td>75,00 &euro;</td></tr>
        <tr><th><strong>Extracción de 2 cifras</strong></th><td>1</td><td>30,00 &euro;</td></tr>
      </tbody>
    </table>
  </li>
  <li id='lnac_20261203' class='mbpelem'>
    <a href="https://www.rtve.es/loterias/loteria-nacional/?idsorteo=1330509097">Share</a>
    <article>
      <main class="mainBox">
        <ul>
          <li><span>Primer premio</span><strong class="bet_right">53683</strong></li>
          <li><span>Segundo premio</span><strong class="bet_right">02746</strong></li>
        </ul>
      </main>
      <section class="auxBox">
        <ul>
          <li><abbr title="Reintegro">R</abbr><strong class="bet_right">3</strong></li>
          <li><abbr title="Reintegro">R</abbr><strong class="bet_right">5</strong></li>
          <li><abbr title="Reintegro">R</abbr><strong class="bet_right">6</strong></li>
        </ul>
      </section>
    </article>
    <table data-game="LNAC">
      <tbody>
        <tr><th><strong>1er Premio</strong></th><td>1</td><td>30.000,00 &euro;</td></tr>
        <tr><th><strong>2&#x00ba; Premio</strong></th><td>1</td><td>6.003,00 &euro;</td></tr>
        <tr><th><strong>Reintegro</strong></th><td>1</td><td>3,00 &euro;</td></tr>
      </tbody>
    </table>
  </li>
`

const rtveLaprHtml = `
  <li id='lapr_20261214' class='mbpelem'>
    <a href="https://www.rtve.es/loterias/loteria-primitiva/?idsorteo=1331604150">Share</a>
    <article>
      <main class="mainBox">
        <ul>
          <li><strong class='bet_right'>03</strong></li>
          <li><strong class='bet_right'>23</strong></li>
          <li><strong class='bet_right'>24</strong></li>
          <li><strong class='bet_right'>26</strong></li>
          <li><strong class='bet_right'>33</strong></li>
          <li><strong class='bet_right'>47</strong></li>
        </ul>
      </main>
      <section class="auxBox">
        <ul>
          <li><abbr title='Complementario'>C</abbr><strong class='bet_right'>25</strong></li>
          <li><abbr title='Reintegro'>R</abbr><strong class='bet_right'>06</strong></li>
        </ul>
      </section>
      <div class="xtraBox"><span>El joker</span><strong class="bet_right">9320939</strong></div>
    </article>
    <table data-game="LAPR">
      <tbody><tr><th><strong>1ª (6 Aciertos)</strong></th><td>1</td><td>690.373,00 &euro;</td></tr></tbody>
    </table>
  </li>
`

const rtveBonoHtml = `
  <li id='bono_20261215' class='mbpelem'>
    <a href="https://www.rtve.es/loterias/bonoloto/?idsorteo=1331701349">Share</a>
    <article>
      <main class="mainBox">
        <ul>
          <li><strong class='bet_right'>13</strong></li>
          <li><strong class='bet_right'>19</strong></li>
          <li><strong class='bet_right'>25</strong></li>
          <li><strong class='bet_right'>36</strong></li>
          <li><strong class='bet_right'>37</strong></li>
          <li><strong class='bet_right'>47</strong></li>
        </ul>
      </main>
      <section class="auxBox">
        <ul>
          <li><abbr title='Complementario'>C</abbr><strong class='bet_right'>43</strong></li>
          <li><abbr title='Reintegro'>R</abbr><strong class='bet_right'>02</strong></li>
        </ul>
      </section>
    </article>
  </li>
`

const rtveEmilHtml = `
  <li id='emil_20261211' class='mbpelem'>
    <a href="https://www.rtve.es/loterias/euromillones/?idsorteo=1331302099">Share</a>
    <article>
      <main class="mainBox">
        <ul>
          <li><strong class='bet_right'>22</strong></li>
          <li><strong class='bet_right'>25</strong></li>
          <li><strong class='bet_right'>32</strong></li>
          <li><strong class='bet_right'>37</strong></li>
          <li><strong class='bet_right'>39</strong></li>
        </ul>
      </main>
      <section class="auxBox">
        <ul>
          <li><abbr title='Estrella'>*</abbr><strong class='bet_right'>03</strong></li>
          <li><abbr title='Estrella'>*</abbr><strong class='bet_right'>04</strong></li>
        </ul>
      </section>
      <div class="xtraBox"><span>El mill&oacute;n</span><strong class="bet_right">JFG74726</strong></div>
    </article>
    <table data-game="EMIL">
      <tbody><tr><th><strong>2ª 5 + 1</strong></th><td>1</td><td>246.297,00 &euro;</td></tr></tbody>
    </table>
  </li>
`

describe('parseCombinacionGanadoraPage', () => {
  it('parses LNAC latest page with deduplicated extractions, derived precioDecimo, and merged secondary categories', () => {
    const draws = parseCombinacionGanadoraPage('LNAC', cgLnacLatestHtml) as ResultadoLnac[]
    expect(draws).toHaveLength(1)
    const draw = draws[0]!
    expect(draw.id).toBe('LNAC_2026-12-12')
    expect(draw.primerPremio).toBe('79584')
    expect(draw.segundoPremio).toBe('75841')
    expect(draw.extracciones4).toEqual(['4308', '5406'])
    expect(draw.extracciones3).toEqual(['068', '140'])
    expect(draw.extracciones2).toEqual(['17', '72', '89'])
    expect(draw.reintegros).toEqual([2, 4, 9])
    expect(draw.precioDecimo).toBe(6)
    expect(draw.tipoSorteo).toBe('sabado')
    expect(draw.premios?.find(p => p.categoria === '1')?.importe).toBe(60000)
    expect(draw.premios?.find(p => p.categoria === 'aprox_1')?.importe).toBe(1000)
    expect(draw.premios?.find(p => p.categoria === 'aprox_2')?.importe).toBe(554)
  })

  it('parses LAPR while ignoring the second Joker escrutinioTable', () => {
    const draws = parseCombinacionGanadoraPage('LAPR', cgLaprLatestHtml) as ResultadoLapr[]
    expect(draws).toHaveLength(1)
    const draw = draws[0]!
    expect(draw.fecha).toBe('2026-12-14')
    expect(draw.numeros).toEqual([3, 23, 24, 26, 33, 47])
    expect(draw.complementario).toBe(25)
    expect(draw.reintegro).toBe(6)
    expect(draw.joker).toBe('9320939')
    expect(draw.bote).toBe(16300000)
    expect(draw.premios?.find(p => p.categoria === '1')?.importe).toBe(690373.38)
    expect(draw.premios?.find(p => p.categoria === '1')?.acertantes).toBe(1)
  })

  it('parses BONO exact 0.50 € reintegro and EMIL Spain winners plus pending null amounts', () => {
    const bono = parseCombinacionGanadoraPage('BONO', cgBonoLatestHtml)[0] as ResultadoBono
    expect(bono.fecha).toBe('2026-12-15')
    expect(bono.reintegro).toBe(2)
    expect(bono.premios?.find(p => p.categoria === 'reintegro')).toEqual({
      categoria: 'reintegro',
      importe: 0.5,
      acertantes: 468354
    })

    const emil = parseCombinacionGanadoraPage('EMIL', cgEmilLatestHtml)[0] as ResultadoEmil
    expect(emil.fecha).toBe('2026-12-15')
    expect(emil.numeros).toEqual([11, 19, 25, 43, 50])
    expect(emil.estrellas).toEqual([2, 6])
    expect(emil.millon).toBe('JGF19636')
    expect(emil.premios).toHaveLength(2)
    expect(emil.premios?.[0]).toEqual({ categoria: '1', importe: null })
    expect(emil.premios?.[1]).toEqual({ categoria: '2', importe: 246297.05, acertantes: 1 })
  })
})

describe('parseElPaisPage', () => {
  it('parses LAPR, BONO, EMIL (mixed ISO-8859-1 ordinals + exact cents) and LNAC', () => {
    const lapr = parseElPaisPage('LAPR', elPaisLaprHtml)[0] as ResultadoLapr
    expect(lapr.fecha).toBe('2026-12-12')
    expect(lapr.complementario).toBe(40)
    expect(lapr.reintegro).toBe(2)
    expect(lapr.premios?.find(p => p.categoria === '1')).toEqual({
      categoria: '1',
      importe: 621636.23,
      acertantes: 2
    })

    const bono = parseElPaisPage('BONO', elPaisBonoHtml)[0] as ResultadoBono
    expect(bono.premios?.find(p => p.categoria === 'reintegro')).toEqual({
      categoria: 'reintegro',
      importe: 0.5,
      acertantes: 514933
    })

    const emil = parseElPaisPage('EMIL', elPaisEmilHtml)[0] as ResultadoEmil
    expect(emil.fecha).toBe('2026-12-11')
    expect(emil.estrellas).toEqual([3, 4])
    expect(emil.premios?.find(p => p.categoria === '2')).toEqual({
      categoria: '2',
      importe: 246297.05,
      acertantes: 1
    })
    expect(emil.premios?.find(p => p.categoria === '13')).toEqual({
      categoria: '13',
      importe: 4.41,
      acertantes: 254793
    })

    const lnac = parseElPaisPage('LNAC', elPaisLnacHtml)[0] as ResultadoLnac
    expect(lnac.fecha).toBe('2026-12-06')
    expect(lnac.dia_semana).toBe('domingo')
    expect(lnac.tipoSorteo).toBe('extraordinario')
    expect(lnac.primerPremio).toBe('46448')
    expect(lnac.segundoPremio).toBe('02323')
    expect(lnac.reintegros).toEqual([1, 8, 9])
  })
})

describe('parseRtvePage', () => {
  it('parses LNAC with id_sorteo and precioDecimo=15, plus LAPR and EMIL with empty premios', () => {
    const lnacList = parseRtvePage('LNAC', rtveLnacHtml) as ResultadoLnac[]
    expect(lnacList).toHaveLength(2)
    const dec06 = lnacList[0]!
    expect(dec06.id_sorteo).toBe('1330809098')
    expect(dec06.fecha).toBe('2026-12-06')
    expect(dec06.tipoSorteo).toBe('extraordinario')
    expect(dec06.precioDecimo).toBe(15)
    expect(dec06.fraccionEspecial).toBe(9)
    expect(dec06.serieEspecial).toBe(3)
    expect(dec06.premios?.find(p => p.categoria === 'especial')?.importe).toBe(15000000)

    const dec03 = lnacList[1]!
    expect(dec03.precioDecimo).toBe(3)
    expect(dec03.tipoSorteo).toBe('jueves')
    expect(dec03.premios?.find(p => p.categoria === '2')?.importe).toBe(6003)
    expect(dec03.premios?.find(p => p.categoria === 'aprox_1')?.importe).toBe(1200)

    const lapr = parseRtvePage('LAPR', rtveLaprHtml)[0] as ResultadoLapr
    expect(lapr.id_sorteo).toBe('1331604150')
    expect(lapr.joker).toBe('9320939')
    expect(lapr.premios).toEqual([])

    const emil = parseRtvePage('EMIL', rtveEmilHtml)[0] as ResultadoEmil
    expect(emil.id_sorteo).toBe('1331302099')
    expect(emil.millon).toBe('JFG74726')
    expect(emil.premios).toEqual([])
  })
})

describe('snapLnacDatesToAuthoritative', () => {
  it('snaps CG 2026-12-05 draw to authoritative 2026-12-06 when 46448/02323 match', () => {
    const cgDraws = parseCombinacionGanadoraPage('LNAC', cgLnacHistoryHtml)
    const authDraws = parseRtvePage('LNAC', rtveLnacHtml)

    expect(cgDraws[0]?.fecha).toBe('2026-12-05')
    const snapped = snapLnacDatesToAuthoritative(cgDraws, authDraws) as ResultadoLnac[]
    expect(snapped[0]?.fecha).toBe('2026-12-06')
    expect(snapped[0]?.id).toBe('LNAC_2026-12-06')
    expect(snapped[0]?.dia_semana).toBe('domingo')
    expect(snapped[0]?.tipoSorteo).toBe('extraordinario')
    expect(snapped[0]?.extracciones4).toEqual(['0589', '2089'])

    const mismatched = snapLnacDatesToAuthoritative(
      [{ id: 'LNAC_2026-12-05', fecha: '2026-12-05', primerPremio: '46448', segundoPremio: '99999' }],
      authDraws
    )
    expect(mismatched[0]?.fecha).toBe('2026-12-05')
  })
})

describe('fetchSelaeResults cloud fallback integration', () => {
  it('falls back to RTVE, El País and Combinación Ganadora when SELAE returns HTTP 403', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'selae-cloud-test-'))
    const outPath = path.join(tempDir, 'resultados.json')

    try {
      const responseMap: Record<string, { body: string, charset?: string }> = {
        [CLOUD_FALLBACK_URLS.LNAC.rtve]: { body: rtveLnacHtml, charset: 'ISO-8859-1' },
        [CLOUD_FALLBACK_URLS.LNAC.elPais]: { body: elPaisLnacHtml },
        [CLOUD_FALLBACK_URLS.LNAC.combinacionGanadoraHistory]: { body: cgLnacHistoryHtml },
        [CLOUD_FALLBACK_URLS.LNAC.combinacionGanadoraLatest]: { body: cgLnacLatestHtml },
        [CLOUD_FALLBACK_URLS.LAPR.rtve]: { body: rtveLaprHtml, charset: 'ISO-8859-1' },
        [CLOUD_FALLBACK_URLS.LAPR.elPais]: { body: elPaisLaprHtml },
        [CLOUD_FALLBACK_URLS.LAPR.combinacionGanadoraHistory]: { body: cgLaprLatestHtml },
        [CLOUD_FALLBACK_URLS.LAPR.combinacionGanadoraLatest]: { body: cgLaprLatestHtml },
        [CLOUD_FALLBACK_URLS.BONO.rtve]: { body: rtveBonoHtml, charset: 'ISO-8859-1' },
        [CLOUD_FALLBACK_URLS.BONO.elPais]: { body: elPaisBonoHtml },
        [CLOUD_FALLBACK_URLS.BONO.combinacionGanadoraHistory]: { body: cgBonoLatestHtml },
        [CLOUD_FALLBACK_URLS.BONO.combinacionGanadoraLatest]: { body: cgBonoLatestHtml },
        [CLOUD_FALLBACK_URLS.EMIL.rtve]: { body: rtveEmilHtml, charset: 'ISO-8859-1' },
        [CLOUD_FALLBACK_URLS.EMIL.elPais]: { body: elPaisEmilHtml },
        [CLOUD_FALLBACK_URLS.EMIL.combinacionGanadoraHistory]: { body: cgEmilLatestHtml },
        [CLOUD_FALLBACK_URLS.EMIL.combinacionGanadoraLatest]: { body: cgEmilLatestHtml }
      }

      const fetchImpl = async (url: string) => {
        if (url.includes('loteriasyapuestas.es')) {
          return new Response('Forbidden', { status: 403 })
        }
        const fixture = responseMap[url]
        if (!fixture) {
          return new Response('Not found', { status: 404 })
        }
        const bodyBytes = fixture.charset === 'ISO-8859-1'
          ? Buffer.from(fixture.body, 'latin1')
          : fixture.body
        return new Response(bodyBytes, {
          status: 200,
          headers: { 'content-type': `text/html; charset=${fixture.charset ?? 'UTF-8'}` }
        })
      }

      const result = await fetchSelaeResults({
        outPath,
        retries: 1,
        now: new Date('2026-12-15T21:00:00Z'),
        fetchImpl
      })

      expect(result.escrito).toBe(true)
      expect(result.payload?.status).toBe('ok')
      expect(result.payload?.source).toBe('SELAE (respaldo público: RTVE, El País, Combinación Ganadora)')

      const written = JSON.parse(await fs.readFile(outPath, 'utf8'))
      expect(written.status).toBe('ok')

      const lnacDec06 = written.LNAC.find((d: ResultadoLnac) => d.fecha === '2026-12-06') as ResultadoLnac
      expect(lnacDec06).toBeDefined()
      expect(lnacDec06.id_sorteo).toBe('1330809098')
      expect(lnacDec06.precioDecimo).toBe(15)
      expect(lnacDec06.extracciones4).toEqual(['0589', '2089'])
      expect(lnacDec06.premios?.find(p => p.categoria === 'extraccion_4')?.importe).toBe(375)
      expect(written.LNAC.some((d: ResultadoLnac) => d.fecha === '2026-12-05')).toBe(false)

      const laprDec14 = written.LAPR.find((d: ResultadoLapr) => d.fecha === '2026-12-14') as ResultadoLapr
      expect(laprDec14.id_sorteo).toBe('1331604150')
      expect(laprDec14.joker).toBe('9320939')
      expect(laprDec14.premios?.find(p => p.categoria === '1')?.importe).toBe(690373.38)

      const bonoDec15 = written.BONO.find((d: ResultadoBono) => d.fecha === '2026-12-15') as ResultadoBono
      expect(bonoDec15.id_sorteo).toBe('1331701349')
      expect(bonoDec15.premios?.find(p => p.categoria === 'reintegro')?.importe).toBe(0.5)

      const emilDec11 = written.EMIL.find((d: ResultadoEmil) => d.fecha === '2026-12-11') as ResultadoEmil
      expect(emilDec11.id_sorteo).toBe('1331302099')
      expect(emilDec11.millon).toBe('JFG74726')
      expect(emilDec11.premios?.find(p => p.categoria === '2')?.importe).toBe(246297.05)

      const parsedFeed = parseResultadosFeed(written)
      expect(parsedFeed.status).toBe('ok')
      expect(parsedFeed.byGame.nacional.length).toBeGreaterThanOrEqual(2)
      expect(parsedFeed.byGame.primitiva.length).toBeGreaterThanOrEqual(2)
      expect(parsedFeed.byGame.bonoloto.length).toBeGreaterThanOrEqual(2)
      expect(parsedFeed.byGame.euromillones.length).toBeGreaterThanOrEqual(2)
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true })
    }
  })

  it('continues updating from remaining cloudUrls even when one fallback site fails with HTTP 500', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'selae-cloud-partial-'))
    const outPath = path.join(tempDir, 'resultados.json')

    try {
      const fetchImpl = async (url: string) => {
        if (url.includes('loteriasyapuestas.es')) {
          return new Response('Forbidden', { status: 403 })
        }
        if (url.includes('/fail-site')) {
          return new Response('Server Error', { status: 500 })
        }
        const map: Record<string, string> = {
          'https://mock.local/lnac/rtve': rtveLnacHtml,
          'https://mock.local/lnac/cg-latest': cgLnacLatestHtml,
          'https://mock.local/lapr/cg-latest': cgLaprLatestHtml,
          'https://mock.local/bono/cg-latest': cgBonoLatestHtml,
          'https://mock.local/emil/ep': elPaisEmilHtml
        }
        const html = map[url]
        return html ? new Response(html, { status: 200 }) : new Response('Not found', { status: 404 })
      }

      const result = await fetchSelaeResults({
        outPath,
        retries: 1,
        now: new Date('2026-12-15T21:00:00Z'),
        fetchImpl,
        cloudUrls: {
          LNAC: {
            rtve: 'https://mock.local/lnac/rtve',
            elPais: 'https://mock.local/fail-site',
            combinacionGanadoraHistory: 'https://mock.local/fail-site',
            combinacionGanadoraLatest: 'https://mock.local/lnac/cg-latest'
          },
          LAPR: {
            rtve: 'https://mock.local/fail-site',
            elPais: 'https://mock.local/fail-site',
            combinacionGanadoraHistory: 'https://mock.local/fail-site',
            combinacionGanadoraLatest: 'https://mock.local/lapr/cg-latest'
          },
          BONO: {
            rtve: 'https://mock.local/fail-site',
            elPais: 'https://mock.local/fail-site',
            combinacionGanadoraHistory: 'https://mock.local/fail-site',
            combinacionGanadoraLatest: 'https://mock.local/bono/cg-latest'
          },
          EMIL: {
            rtve: 'https://mock.local/fail-site',
            elPais: 'https://mock.local/emil/ep',
            combinacionGanadoraHistory: 'https://mock.local/fail-site',
            combinacionGanadoraLatest: 'https://mock.local/fail-site'
          }
        }
      })

      expect(result.escrito).toBe(true)
      expect(result.payload?.status).toBe('ok')
      expect(result.payload?.LNAC).toHaveLength(3)
      expect(result.payload?.LAPR).toHaveLength(1)
      expect(result.payload?.BONO).toHaveLength(1)
      expect(result.payload?.EMIL).toHaveLength(1)
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true })
    }
  })
})

describe('Navidad and El Niño parsing, pedrea helpers, and merge preservation', () => {
  it('parses Combinación Ganadora Navidad page with 3rd, 4th, 5th prizes and fixed per-décimo prize table', () => {
    const cgNavidadHtml = `
      <div class="gameSummaryBlock" data-gametype="loteria-navidad">
        <span class="sk_fontSize11 fdLoteria-navidad">Martes, 22 diciembre 2026</span>
        <dl class="numbers plain"><dt>Primer premio</dt><dd>11.076</dd></dl>
        <dl class="numbers plain"><dt>Segundo premio</dt><dd>41.078</dd></dl>
        <dl class="numbers plain"><dt>Tercer premio</dt><dd>65.539</dd></dl>
        <dl class="numbers plain"><dt>Cuartos premios</dt><dd><ul><li>63.042</li><li>83.256</li></ul></dd></dl>
        <dl class="numbers plain"><dt>Quintos premios</dt><dd><ul><li>9.445</li><li>42.599</li><li>46.081</li><li>54.028</li><li>68.127</li><li>80.438</li><li>91.256</li><li>94.529</li></ul></dd></dl>
        <table class="escrutinioTable">
          <tbody>
            <tr><td>Primer premio</td><td>4.000.000,00 €</td></tr>
            <tr><td>La pedrea</td><td>1.000,00 €</td></tr>
          </tbody>
        </table>
      </div>
    `
    const parsed = parseCombinacionGanadoraPage('LNAC', cgNavidadHtml) as ResultadoLnac[]
    expect(parsed).toHaveLength(1)
    const nav = parsed[0]!
    expect(nav.tipoSorteo).toBe('navidad')
    expect(nav.precioDecimo).toBe(20)
    expect(nav.primerPremio).toBe('11076')
    expect(nav.segundoPremio).toBe('41078')
    expect(nav.tercerPremio).toBe('65539')
    expect(nav.cuartosPremios).toEqual(['63042', '83256'])
    expect(nav.quintosPremios).toEqual(['09445', '42599', '46081', '54028', '68127', '80438', '91256', '94529'])
    // Fixed per-décimo table prevents 10x per-serie inflation
    expect(nav.premios?.find(p => p.categoria === '1')?.importe).toBe(400000)
    expect(nav.premios?.find(p => p.categoria === 'pedrea')?.importe).toBe(100)
    expect(nav.premios?.find(p => p.categoria === 'reintegro')?.importe).toBe(20)
  })

  it('parses Combinación Ganadora El Niño page normalizing per-serie amounts when >= 1,000,000', () => {
    const cgNinoHtml = `
      <div class="gameSummaryBlock" data-gametype="loteria-nino">
        <span class="sk_fontSize11 fdLoteria-nino">Miércoles, 06 enero 2027</span>
        <dl class="numbers plain"><dt>Primer premio</dt><dd>12.345</dd></dl>
        <dl class="numbers plain"><dt>Segundo premio</dt><dd>54.321</dd></dl>
        <dl class="numbers plain"><dt>Tercer premio</dt><dd>77.777</dd></dl>
        <dl class="numbers plain"><dt>Reintegros</dt><dd><ul><li>5</li><li>2</li><li>9</li></ul></dd></dl>
        <table class="escrutinioTable">
          <tbody>
            <tr><td>Primer premio</td><td>2.000.000,00 €</td></tr>
            <tr><td>Aproximación al 3º premio</td><td>3.100,00 €</td></tr>
          </tbody>
        </table>
      </div>
    `
    const parsed = parseCombinacionGanadoraPage('LNAC', cgNinoHtml) as ResultadoLnac[]
    expect(parsed).toHaveLength(1)
    const nino = parsed[0]!
    expect(nino.tipoSorteo).toBe('nino')
    expect(nino.tercerPremio).toBe('77777')
    expect(nino.premios?.find(p => p.categoria === '1')?.importe).toBe(200000)
    expect(nino.premios?.find(p => p.categoria === 'aprox_3')?.importe).toBe(310)
    expect(nino.premios?.find(p => p.categoria === 'term_3_2')?.importe).toBe(100)
  })

  it('parses RTVE Navidad block HTML and computes non-pedrea expected prizes', () => {
    const blockHtml = `
      <table>
        <tr><td>5.054</td><td>P</td><td>1.000€</td></tr>
        <tr><td>5.076</td><td>T</td><td>1.200€</td></tr>
        <tr><td>5.006</td><td>T</td><td>200€</td></tr>
        <tr><td class="n">11.073</td><td>PC</td><td class="p">2.000&#x20AC;</td></tr>
        <tr class="p1"><td colspan="3"><b class="n">11.076</b><br>1er. Premio<br><b class="p">4.000.000&#x20AC;</b></td></tr>
      </table>
    `
    const rows = parseRtveNavidadBlockHtml(blockHtml)
    expect(rows).toEqual([
      { numero: '05054', flag: 'P', seriesAmount: 1000 },
      { numero: '05076', flag: 'T', seriesAmount: 1200 },
      { numero: '05006', flag: 'T', seriesAmount: 200 },
      { numero: '11073', flag: 'PC', seriesAmount: 2000 },
      { numero: '11076', flag: 'MAJOR', seriesAmount: 4000000 }
    ])

    const draw = {
      primerPremio: '11076',
      segundoPremio: '41078',
      tercerPremio: '65539',
      cuartosPremios: ['63042', '83256'],
      quintosPremios: ['09445']
    }
    expect(computeExpectedNavidadNonPedreaPrize('05076', draw)).toBe(120)
    expect(computeExpectedNavidadNonPedreaPrize('11076', draw)).toBe(400000)
    expect(computeExpectedNavidadNonPedreaPrize('83256', draw)).toBe(20020)
    expect(computeExpectedNavidadNonPedreaPrize('11075', draw)).toBe(2100)
  })

  it('preserves navidad tipoSorteo, major prizes, and pedreas in mergeDrawHistory', () => {
    const merged = mergeDrawHistory(
      [
        {
          id: 'LNAC_2026-12-22',
          fecha: '2026-12-22',
          tipoSorteo: 'navidad',
          precioDecimo: 20,
          primerPremio: '11076',
          segundoPremio: '41078',
          tercerPremio: '65539',
          cuartosPremios: ['63042', '83256'],
          quintosPremios: ['09445'],
          pedreas: ['05054', '12346'],
          reintegros: [6],
          premios: []
        }
      ],
      [
        {
          id: 'LNAC_2026-12-22',
          fecha: '2026-12-22',
          tipoSorteo: 'extraordinario',
          precioDecimo: 20,
          primerPremio: '11076',
          segundoPremio: '41078',
          reintegros: [6],
          premios: []
        }
      ],
      10
    )
    const nav = merged.sorteos[0] as ResultadoLnac
    expect(nav.tipoSorteo).toBe('navidad')
    expect(nav.tercerPremio).toBe('65539')
    expect(nav.cuartosPremios).toEqual(['63042', '83256'])
    expect(nav.quintosPremios).toEqual(['09445'])
    expect(nav.pedreas).toEqual(['05054', '12346'])
  })

  it('rejects RTVE Navidad pedrea enrichment when Gordo verification fails', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'selae-nav-mismatch-'))
    const outPath = path.join(tempDir, 'resultados.json')
    try {
      let rtveBlockCalled = false
      const fetchImpl = async (url: string) => {
        if (url.includes('buscadorSorteos?game_id=LNAC')) {
          return new Response(
            JSON.stringify([{
              id_sorteo: '1332409102',
              fecha_sorteo: '2026-12-22 10:00:00',
              dia_semana: 'martes',
              nombre: 'SORTEO EXTRAORDINARIO DE NAVIDAD',
              precioDecimo: 20,
              primerPremio: { decimo: '11076', prize: 40000000 },
              segundoPremio: { decimo: '41078', prize: 12500000 },
              tercerPremio: { decimo: '65539', prize: 5000000 },
              cuartosPremios: [{ decimo: '63042' }, { decimo: '83256' }],
              quintosPremios: [{ decimo: '09445' }],
              reintegros: [{ decimo: '6', prize: 2000 }]
            }]),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        if (url.includes('Loteria_10000.shtml')) {
          rtveBlockCalled = true
          return new Response('<table><tr><td>12.345</td><td>G</td><td>4.000.000€</td></tr></table>', { status: 200 })
        }
        return new Response('Forbidden', { status: 403 })
      }
      const res = await fetchSelaeResults({
        outPath,
        retries: 1,
        now: new Date('2026-12-28T12:00:00Z'),
        fetchImpl
      })
      expect(rtveBlockCalled).toBe(true)
      expect(res.escrito).toBe(true)
      const content = JSON.parse(await fs.readFile(outPath, 'utf8'))
      expect(content.LNAC[0].tipoSorteo).toBe('navidad')
      expect(content.LNAC[0].pedreas).toBeUndefined()
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true })
    }
  })
})

