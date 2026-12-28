import { describe, expect, it } from 'vitest'
import type { BoletoComprobable, Sorteo } from '../app/types/sorteo'
import { comprobarBoleto } from '../app/utils/comprobacion/comprobar'
import { evaluarPendientes, fechaLimiteCobroAprox } from '../app/utils/comprobacion/lote'

const sorteoPrim = (over: Partial<Sorteo> = {}): Sorteo => ({
  id: 'primitiva:2026-10-10',
  juego: 'primitiva',
  fecha: '2026-10-10',
  numeros: [3, 7, 15, 42, 43, 49],
  complementario: 44,
  reintegro: 9,
  premios: [
    { categoria: 'especial', importe: 1_000_000 },
    { categoria: '1', importe: 500_000 },
    { categoria: '2', importe: 54_553.12 },
    { categoria: '3', importe: 1688 },
    { categoria: '4', importe: 41.23 },
    { categoria: '5', importe: 8 },
  ],
  origen: 'manual',
  actualizadoEn: '2026-10-11T00:00:00Z',
  ...over,
})

const boletoPrim = (numeros: number[], reintegro = 0): BoletoComprobable => ({
  id: 'b1',
  juego: 'primitiva',
  fechaSorteo: '2026-10-10',
  apuestas: [{ numeros }],
  reintegro,
  verificado: true,
})

describe('Primitiva', () => {
  it('3 aciertos = 5ª', () => {
    const r = comprobarBoleto(boletoPrim([3, 7, 15, 1, 2, 4]), sorteoPrim())
    expect(r.estado).toBe('premiado')
    expect(r.apuestas[0]!.categoria).toBe('5')
    expect(r.premioTotal).toBe(8)
  })
  it('5 + complementario = 2ª', () => {
    const r = comprobarBoleto(boletoPrim([3, 7, 15, 42, 43, 44]), sorteoPrim())
    expect(r.apuestas[0]!.categoria).toBe('2')
  })
  it('5 sin complementario = 3ª', () => {
    const r = comprobarBoleto(boletoPrim([3, 7, 15, 42, 43, 1]), sorteoPrim())
    expect(r.apuestas[0]!.categoria).toBe('3')
  })
  it('6 + reintegro = especial; 6 sin reintegro = 1ª', () => {
    const n = [3, 7, 15, 42, 43, 49]
    expect(comprobarBoleto(boletoPrim(n, 9), sorteoPrim()).apuestas[0]!.categoria).toBe('especial')
    expect(comprobarBoleto(boletoPrim(n, 1), sorteoPrim()).apuestas[0]!.categoria).toBe('1')
  })
  it('solo reintegro => estado reintegro y devuelve 1 €', () => {
    const r = comprobarBoleto(boletoPrim([1, 2, 4, 5, 6, 8], 9), sorteoPrim())
    expect(r.estado).toBe('reintegro')
    expect(r.premioTotal).toBe(1)
  })
  it('nada => no_premiado', () => {
    const r = comprobarBoleto(boletoPrim([1, 2, 4, 5, 6, 8], 0), sorteoPrim())
    expect(r.estado).toBe('no_premiado')
    expect(r.premioTotal).toBe(0)
  })
  it('categoría premiada sin importe => importePendiente', () => {
    const s = sorteoPrim({ premios: [] })
    const r = comprobarBoleto(boletoPrim([3, 7, 15, 42, 1, 2]), s)
    expect(r.estado).toBe('premiado')
    expect(r.importePendiente).toBe(true)
  })
  it('sin sorteo => pendiente', () => {
    expect(comprobarBoleto(boletoPrim([1, 2, 3, 4, 5, 6])).estado).toBe('pendiente')
  })
  it('datos incoherentes => revisar, nunca adivina', () => {
    const r = comprobarBoleto(boletoPrim([1, 2, 3, 4, 5, 50]), sorteoPrim())
    expect(r.estado).toBe('revisar')
    expect(r.errores.length).toBeGreaterThan(0)
  })
  it('OCR sin verificar => requiere confirmación', () => {
    const b = { ...boletoPrim([3, 7, 15, 1, 2, 4]), verificado: false }
    expect(comprobarBoleto(b, sorteoPrim()).requiereConfirmacion).toBe(true)
  })
  it('varias apuestas suman premios', () => {
    const b = boletoPrim([3, 7, 15, 1, 2, 4])
    b.apuestas.push({ numeros: [3, 7, 15, 42, 5, 6] })
    const r = comprobarBoleto(b, sorteoPrim())
    expect(r.premioTotal).toBe(8 + 41.23)
  })
})

describe('Euromillones', () => {
  const sorteo: Sorteo = {
    id: 'euromillones:2026-07-07',
    juego: 'euromillones',
    fecha: '2026-07-07',
    numeros: [5, 29, 33, 45, 47],
    estrellas: [5, 8],
    premios: [{ categoria: '13', importe: 4.5 }, { categoria: '1', importe: 100e6 }],
    origen: 'manual',
    actualizadoEn: '',
  }
  const boleto = (numeros: number[], estrellas: number[]): BoletoComprobable => ({
    id: 'e1', juego: 'euromillones', fechaSorteo: '2026-07-07',
    apuestas: [{ numeros, estrellas }], verificado: true,
  })
  it('5+2 = 1ª', () => {
    const r = comprobarBoleto(boleto([5, 29, 33, 45, 47], [5, 8]), sorteo)
    expect(r.apuestas[0]!.categoria).toBe('1')
  })
  it('2+0 = 13ª', () => {
    const r = comprobarBoleto(boleto([5, 29, 1, 2, 3], [1, 2]), sorteo)
    expect(r.apuestas[0]!.categoria).toBe('13')
    expect(r.premioTotal).toBe(4.5)
  })
  it('1+0 = sin premio', () => {
    const r = comprobarBoleto(boleto([5, 1, 2, 3, 4], [1, 2]), sorteo)
    expect(r.estado).toBe('no_premiado')
  })
})

describe('lote', () => {
  it('separa propuestas, sin resultado y futuros', () => {
    const hoy = '2026-10-12'
    const pasado = boletoPrim([1, 2, 3, 4, 5, 6])
    const sinRes = { ...boletoPrim([1, 2, 3, 4, 5, 6]), id: 'b2', fechaSorteo: '2026-10-11' }
    const futuro = { ...boletoPrim([1, 2, 3, 4, 5, 6]), id: 'b3', fechaSorteo: '2026-10-20' }
    const r = evaluarPendientes([pasado, sinRes, futuro], [sorteoPrim()], hoy)
    expect(r.propuestas).toHaveLength(1)
    expect(r.sinResultado).toHaveLength(1)
    expect(r.futuros).toBe(1)
  })
  it('fecha límite aprox. 3 meses tras el día siguiente', () => {
    expect(fechaLimiteCobroAprox('euromillones', '2026-07-07')).toBe('2026-10-08')
    expect(fechaLimiteCobroAprox('nacional', '2026-07-07')).toBe('2026-10-08')
  })
})

describe('Lotería Nacional', () => {
  const sorteoSabado = (over: Partial<Sorteo> = {}): Sorteo => ({
    id: 'nacional:2026-11-21',
    juego: 'nacional',
    fecha: '2026-11-21',
    numeros: [4215, 18902],
    nacional: {
      primerPremio: '04215',
      segundoPremio: '18902',
      extracciones4: ['3456'],
      extracciones3: ['789'],
      extracciones2: ['44'],
      reintegros: [5, 1, 8],
      precioDecimo: 6,
      ...over.nacional,
    },
    premios: over.premios ?? [
      { categoria: 'especial', importe: 300_000 },
      { categoria: '1', importe: 60_000 },
      { categoria: '2', importe: 12_000 },
      { categoria: 'aprox_1', importe: 1000 },
      { categoria: 'aprox_2', importe: 554 },
      { categoria: 'centena_1', importe: 30 },
      { categoria: 'centena_2', importe: 30 },
      { categoria: 'term_3_1', importe: 30 },
      { categoria: 'term_2_1', importe: 12 },
      { categoria: 'extraccion_4', importe: 150 },
      { categoria: 'extraccion_3', importe: 30 },
      { categoria: 'extraccion_2', importe: 12 },
      { categoria: 'reintegro', importe: 6 },
    ],
    origen: 'manual',
    actualizadoEn: '2026-11-21T15:00:00Z',
    ...over,
  })

  const boletoNac = (
    numeroNacional: string,
    extra: Partial<BoletoComprobable['apuestas'][number]> = {},
    ticketExtra: Partial<BoletoComprobable> = {},
  ): BoletoComprobable => ({
    id: 'bn-1',
    juego: 'nacional',
    fechaSorteo: '2026-11-21',
    apuestas: [{ numeros: [Number(numeroNacional)], numeroNacional, ...extra }],
    verificado: true,
    ...ticketExtra,
  })

  it('1º premio exacto con ceros a la izquierda no duplica centena, terminaciones ni reintegro', () => {
    const r = comprobarBoleto(boletoNac('04215'), sorteoSabado())
    expect(r.estado).toBe('premiado')
    expect(r.apuestas[0]!.categorias).toEqual(['1'])
    expect(r.premioTotal).toBe(60_000)
    expect(r.reintegro).toBe(false)
  })

  it('Premio Especial con fracción y serie coincidentes; avisa si falta fracción/serie', () => {
    const s = sorteoSabado({
      nacional: {
        primerPremio: '04215',
        segundoPremio: '18902',
        fraccionEspecial: 3,
        serieEspecial: 12,
        reintegros: [5, 1, 8],
        precioDecimo: 6,
      },
    })
    const winEspecial = comprobarBoleto(boletoNac('04215', { fraccion: 3, serie: 12 }), s)
    expect(winEspecial.apuestas[0]!.categorias).toEqual(['especial'])
    expect(winEspecial.premioTotal).toBe(300_000)

    const missingMeta = comprobarBoleto(boletoNac('04215'), s)
    expect(missingMeta.apuestas[0]!.categorias).toEqual(['1'])
    expect(missingMeta.avisos.length).toBeGreaterThan(0)
  })

  it('2º premio, aproximaciones 1º/2º y wrap-around 00000 <-> 99999', () => {
    expect(comprobarBoleto(boletoNac('18902'), sorteoSabado()).apuestas[0]!.categorias).toEqual(['2'])

    const sWrap = sorteoSabado({
      nacional: {
        primerPremio: '00000',
        segundoPremio: '99999',
        reintegros: [0, 3],
        precioDecimo: 6,
      },
    })
    const wrapAprox1 = comprobarBoleto(boletoNac('99999'), sWrap)
    expect(wrapAprox1.apuestas[0]!.categorias).toContain('aprox_1')
    expect(wrapAprox1.apuestas[0]!.categorias).toContain('2')

    const wrapAprox2 = comprobarBoleto(boletoNac('00000'), sWrap)
    expect(wrapAprox2.apuestas[0]!.categorias).toContain('1')
    expect(wrapAprox2.apuestas[0]!.categorias).toContain('aprox_2')
  })

  it('centenas 1º/2º y acumulación con reintegro adicional', () => {
    // 04218 -> centena_1 (042xx) + extra reintegro (8)
    const r = comprobarBoleto(boletoNac('04218'), sorteoSabado())
    expect(r.estado).toBe('premiado')
    expect(r.apuestas[0]!.categorias).toEqual(['centena_1', 'reintegro'])
    expect(r.premioTotal).toBe(36)
    expect(r.reintegro).toBe(true)

    // 18977 -> centena_2 (189xx)
    const r2 = comprobarBoleto(boletoNac('18977'), sorteoSabado())
    expect(r2.apuestas[0]!.categorias).toEqual(['centena_2'])
    expect(r2.premioTotal).toBe(30)
  })

  it('terminaciones de 4, 3 y 2 cifras del 1º premio según Jueves vs Sábado', () => {
    // Sábado does not configure term_4_1 -> 14215 hits term_3_1 (30 €) and excludes 1º-derived reintegro
    const rSab = comprobarBoleto(boletoNac('14215'), sorteoSabado())
    expect(rSab.apuestas[0]!.categorias).toEqual(['term_3_1'])
    expect(rSab.premioTotal).toBe(30)

    // Jueves configures term_4_1 -> 14215 hits term_4_1 (75 €) instead of term_3_1/term_2_1
    const sJue = sorteoSabado({
      nacional: {
        primerPremio: '04215',
        segundoPremio: '18902',
        reintegros: [5, 1, 8],
        precioDecimo: 3,
      },
      premios: [
        { categoria: '1', importe: 30_000 },
        { categoria: 'term_4_1', importe: 75 },
        { categoria: 'term_3_1', importe: 15 },
        { categoria: 'term_2_1', importe: 6 },
        { categoria: 'reintegro', importe: 3 },
      ],
    })
    const rJue = comprobarBoleto(boletoNac('14215'), sJue)
    expect(rJue.apuestas[0]!.categorias).toEqual(['term_4_1'])
    expect(rJue.premioTotal).toBe(75)
  })

  it('extracciones independientes de 4, 3 y 2 cifras acumulan premios', () => {
    // 53456 -> extraccion_4 (3456)
    const r4 = comprobarBoleto(boletoNac('53456'), sorteoSabado())
    expect(r4.apuestas[0]!.categorias).toEqual(['extraccion_4'])
    expect(r4.premioTotal).toBe(150)

    // 10789 -> extraccion_3 (789)
    const r3 = comprobarBoleto(boletoNac('10789'), sorteoSabado())
    expect(r3.apuestas[0]!.categorias).toEqual(['extraccion_3'])
    expect(r3.premioTotal).toBe(30)

    // 99944 -> extraccion_2 (44)
    const r2 = comprobarBoleto(boletoNac('99944'), sorteoSabado())
    expect(r2.apuestas[0]!.categorias).toEqual(['extraccion_2'])
    expect(r2.premioTotal).toBe(12)
  })

  it('solo reintegro usa precioDecimo o costeUnitario como respaldo y multiplica por décimos', () => {
    const sNoRefundAmount = sorteoSabado({
      nacional: {
        primerPremio: '04215',
        reintegros: [5, 1, 8],
        precioDecimo: undefined,
      },
      premios: [{ categoria: '1', importe: 30_000 }],
    })
    const r = comprobarBoleto(
      boletoNac('77771', { decimos: 3 }, { costeUnitario: 3 }),
      sNoRefundAmount,
    )
    expect(r.estado).toBe('reintegro')
    expect(r.premioTotal).toBe(9)
    expect(r.apuestas[0]!.decimos).toBe(3)
  })

  it('número inválido pasa a revisar y premio sin importe marca importePendiente', () => {
    const bad = comprobarBoleto(boletoNac('4215'), sorteoSabado())
    expect(bad.estado).toBe('revisar')
    expect(bad.errores.length).toBeGreaterThan(0)

    const pendingAmount = comprobarBoleto(
      boletoNac('04215'),
      sorteoSabado({ premios: [] }),
    )
    expect(pendingAmount.estado).toBe('premiado')
    expect(pendingAmount.importePendiente).toBe(true)
  })
})

describe('Lotería Nacional de Navidad y El Niño', () => {
  const sorteoNavidad2026: Sorteo = {
    id: 'nacional:2026-12-22',
    juego: 'nacional',
    fecha: '2026-12-22',
    numeros: [11076, 41078, 65539],
    nacional: {
      tipoSorteo: 'navidad',
      primerPremio: '11076',
      segundoPremio: '41078',
      tercerPremio: '65539',
      cuartosPremios: ['63042', '83256'],
      quintosPremios: ['09445', '42599', '46081', '54028', '68127', '80438', '91256', '94529'],
      pedreas: ['05054', '12346'],
      reintegros: [6],
      precioDecimo: 20,
    },
    premios: [
      { categoria: '1', importe: 400000 },
      { categoria: '2', importe: 125000 },
      { categoria: '3', importe: 50000 },
      { categoria: '4', importe: 20000 },
      { categoria: '5', importe: 6000 },
      { categoria: 'aprox_1', importe: 2000 },
      { categoria: 'aprox_2', importe: 1250 },
      { categoria: 'aprox_3', importe: 960 },
      { categoria: 'centena_1', importe: 100 },
      { categoria: 'centena_2', importe: 100 },
      { categoria: 'centena_3', importe: 100 },
      { categoria: 'centena_4', importe: 100 },
      { categoria: 'term_2_1', importe: 100 },
      { categoria: 'term_2_2', importe: 100 },
      { categoria: 'term_2_3', importe: 100 },
      { categoria: 'pedrea', importe: 100 },
      { categoria: 'reintegro', importe: 20 },
    ],
    origen: 'remoto',
    actualizadoEn: '2026-12-22T15:00:00Z',
  }

  const boletoNavidad = (numeroNacional: string): BoletoComprobable => ({
    id: `nav-${numeroNacional}`,
    juego: 'nacional',
    fechaSorteo: '2026-12-22',
    apuestas: [{ numeros: [Number(numeroNacional)], numeroNacional }],
    verificado: true,
  })

  it('detecta 1º, 2º, 3º, 4º, 5º premios y pedreas con acumulación oficial de reintegro', () => {
    // 1º exacto NO cobra reintegro
    const gordo = comprobarBoleto(boletoNavidad('11076'), sorteoNavidad2026)
    expect(gordo.apuestas[0]!.categorias).toEqual(['1'])
    expect(gordo.premioTotal).toBe(400000)

    const segundo = comprobarBoleto(boletoNavidad('41078'), sorteoNavidad2026)
    expect(segundo.apuestas[0]!.categorias).toEqual(['2'])
    expect(segundo.premioTotal).toBe(125000)

    const tercero = comprobarBoleto(boletoNavidad('65539'), sorteoNavidad2026)
    expect(tercero.apuestas[0]!.categorias).toEqual(['3'])
    expect(tercero.premioTotal).toBe(50000)

    // 4º acabado en 6 suma reintegro
    const cuartoReintegro = comprobarBoleto(boletoNavidad('83256'), sorteoNavidad2026)
    expect(cuartoReintegro.apuestas[0]!.categorias).toEqual(['4', 'reintegro'])
    expect(cuartoReintegro.premioTotal).toBe(20020)

    // 5º acabado en 6 suma reintegro
    const quintoReintegro = comprobarBoleto(boletoNavidad('91256'), sorteoNavidad2026)
    expect(quintoReintegro.apuestas[0]!.categorias).toEqual(['5', 'reintegro'])
    expect(quintoReintegro.premioTotal).toBe(6020)

    // Pedrea normal (100 €) y pedrea acabada en 6 (120 €)
    const pedrea = comprobarBoleto(boletoNavidad('05054'), sorteoNavidad2026)
    expect(pedrea.apuestas[0]!.categorias).toEqual(['pedrea'])
    expect(pedrea.premioTotal).toBe(100)

    const pedreaReintegro = comprobarBoleto(boletoNavidad('12346'), sorteoNavidad2026)
    expect(pedreaReintegro.apuestas[0]!.categorias).toEqual(['pedrea', 'reintegro'])
    expect(pedreaReintegro.premioTotal).toBe(120)
  })

  it('acumula aproximaciones con centenas, term_2 con reintegro y NO dispara term_3_1 en Navidad', () => {
    expect(comprobarBoleto(boletoNavidad('11075'), sorteoNavidad2026).premioTotal).toBe(2100)
    expect(comprobarBoleto(boletoNavidad('41079'), sorteoNavidad2026).premioTotal).toBe(1350)
    expect(comprobarBoleto(boletoNavidad('65540'), sorteoNavidad2026).premioTotal).toBe(1060)

    // 05076 -> term_2_1 (100) + reintegro (20) = 120 €
    const t21 = comprobarBoleto(boletoNavidad('05076'), sorteoNavidad2026)
    expect(t21.apuestas[0]!.categorias).toEqual(['term_2_1', 'reintegro'])
    expect(t21.premioTotal).toBe(120)

    // 01076 comparte las 3 últimas cifras del Gordo pero Navidad NO paga term_3_1
    const noTerm3 = comprobarBoleto(boletoNavidad('01076'), sorteoNavidad2026)
    expect(noTerm3.apuestas[0]!.categorias).toEqual(['term_2_1', 'reintegro'])
    expect(noTerm3.premioTotal).toBe(120)

    // term_2_2, term_2_3 y centena_4
    expect(comprobarBoleto(boletoNavidad('99978'), sorteoNavidad2026).apuestas[0]!.categorias).toEqual(['term_2_2'])
    expect(comprobarBoleto(boletoNavidad('99939'), sorteoNavidad2026).apuestas[0]!.categorias).toEqual(['term_2_3'])
    expect(comprobarBoleto(boletoNavidad('63000'), sorteoNavidad2026).apuestas[0]!.categorias).toEqual(['centena_4'])
  })

  it('comprueba 3º premio, aprox_3 y term_3_2 en El Niño', () => {
    const sorteoNino: Sorteo = {
      id: 'nacional:2027-01-06',
      juego: 'nacional',
      fecha: '2027-01-06',
      numeros: [12345, 54321, 77777],
      nacional: {
        tipoSorteo: 'nino',
        primerPremio: '12345',
        segundoPremio: '54321',
        tercerPremio: '77777',
        reintegros: [5, 2, 9],
        precioDecimo: 20,
      },
      premios: [
        { categoria: '1', importe: 200000 },
        { categoria: '2', importe: 75000 },
        { categoria: '3', importe: 25000 },
        { categoria: 'aprox_3', importe: 310 },
        { categoria: 'centena_3', importe: 100 },
        { categoria: 'term_3_2', importe: 100 },
        { categoria: 'reintegro', importe: 20 },
      ],
      origen: 'remoto',
      actualizadoEn: '2027-01-06T14:00:00Z',
    }

    const b = (num: string): BoletoComprobable => ({
      id: `nino-${num}`,
      juego: 'nacional',
      fechaSorteo: '2027-01-06',
      apuestas: [{ numeros: [Number(num)], numeroNacional: num }],
      verificado: true,
    })

    expect(comprobarBoleto(b('77777'), sorteoNino).premioTotal).toBe(25000)
    expect(comprobarBoleto(b('77778'), sorteoNino).apuestas[0]!.categorias).toEqual(['aprox_3', 'centena_3'])
    expect(comprobarBoleto(b('77778'), sorteoNino).premioTotal).toBe(410)
    expect(comprobarBoleto(b('00321'), sorteoNino).apuestas[0]!.categorias).toEqual(['term_3_2'])
    expect(comprobarBoleto(b('00321'), sorteoNino).premioTotal).toBe(100)
  })
})

