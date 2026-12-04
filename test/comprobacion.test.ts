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
  })
})
