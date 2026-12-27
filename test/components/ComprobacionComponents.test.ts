// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DrawJsonImport from '~/components/comprobacion/DrawJsonImport.vue'
import DrawResultForm from '~/components/comprobacion/DrawResultForm.vue'
import ProposalsPanel from '~/components/comprobacion/ProposalsPanel.vue'
import type { EnrichedProposal, PendingWithoutResult } from '~/composables/useTicketVerification'
import type { LotteryTicket } from '~/stores/lottery'
import { useSorteosStore } from '~/stores/sorteos'
import type { Sorteo } from '~/types/sorteo'
import {
  defaultComponentMocks,
  installNuxtAutoImportMocks,
  nuxtUiStubs,
  restoreNuxtAutoImportMocks
} from '../helpers/nuxtComponentMocks'

const makeTicket = (overrides: Partial<LotteryTicket> = {}): LotteryTicket => ({
  id: 't-comp-1',
  title: 'Primitiva Demo',
  organization: 'onlae',
  game: 'primitiva',
  gameName: 'La Primitiva',
  date: '2026-11-21',
  drawDate: '2026-11-21',
  numbers: '05 12 18 27 34 45 (R: 3)',
  cost: 1,
  prize: 0,
  status: 'pending',
  verified: false,
  ocrExtracted: true,
  createdAt: '2026-11-21T10:00:00.000Z',
  updatedAt: '2026-11-21T10:00:00.000Z',
  ...overrides
})

describe('Comprobación components', () => {
  let autoImportMocks: ReturnType<typeof installNuxtAutoImportMocks>

  beforeEach(() => {
    setActivePinia(createPinia())
    autoImportMocks = installNuxtAutoImportMocks()
  })

  afterEach(() => {
    restoreNuxtAutoImportMocks()
  })

  describe('DrawJsonImport.vue', () => {
    it('validates empty/invalid JSON, loads example JSON, and imports valid draws into store', async () => {
      const wrapper = mount(DrawJsonImport, {
        global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
      })

      const importBtn = wrapper.findAll('button').find(b => b.text().includes('Importar Resultados'))!
      await importBtn.trigger('click')
      expect(wrapper.text()).toContain('Pega un JSON')

      await wrapper.find('textarea').setValue('{bad json')
      await importBtn.trigger('click')
      await flushPromises()
      expect(wrapper.text()).toContain('El texto no es un JSON válido')
      expect(autoImportMocks.toastAdd).toHaveBeenCalledWith(
        expect.objectContaining({ color: 'error' })
      )

      const exampleBtn = wrapper.findAll('button').find(b => b.text().includes('Cargar ejemplo'))!
      await exampleBtn.trigger('click')
      expect((wrapper.find('textarea').element as HTMLTextAreaElement).value).toContain('primitiva')

      await importBtn.trigger('click')
      await vi.waitFor(() => {
        expect(wrapper.emitted('imported')?.[0]).toEqual([3])
      })
      expect(wrapper.text()).toContain('Importados 3 sorteo(s) correctamente')

      const sorteosStore = useSorteosStore()
      expect(sorteosStore.buscar('primitiva', '2026-11-21')).toBeDefined()
      expect(sorteosStore.buscar('euromillones', '2026-11-20')).toBeDefined()
      expect(sorteosStore.buscar('nacional', '2026-11-21')).toBeDefined()
    })
  })

  describe('ProposalsPanel.vue', () => {
    it('renders empty state and future draws badge when no proposals exist', () => {
      const wrapper = mount(ProposalsPanel, {
        props: {
          proposals: [],
          withoutResult: [],
          futureCount: 2
        },
        global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
      })

      expect(wrapper.text()).toContain('No hay propuestas pendientes de confirmar')
      expect(wrapper.text()).toContain('2 sorteo(s) futuro(s)')
    })

    it('renders Primitiva/Euromillones/Nacional proposals, parses manual prize, and emits confirm/edit/loadDraw', async () => {
      const primitivaTicket = makeTicket({ id: 't-prim' })
      const primitivaDraw: Sorteo = {
        id: 'primitiva:2026-11-21',
        juego: 'primitiva',
        fecha: '2026-11-21',
        numeros: [5, 12, 18, 27, 34, 45],
        complementario: 9,
        reintegro: 3,
        premios: [{ categoria: 'especial', importe: null }],
        origen: 'manual',
        actualizadoEn: '2026-11-21T20:00:00.000Z'
      }

      const euroTicket = makeTicket({
        id: 't-euro',
        game: 'euromillones',
        gameName: 'Euromillones',
        title: 'Euromillones',
        numbers: '08 19 24 33 46 + 02 08',
        verified: true,
        ocrExtracted: false
      })
      const euroDraw: Sorteo = {
        id: 'euromillones:2026-11-20',
        juego: 'euromillones',
        fecha: '2026-11-20',
        numeros: [8, 19, 24, 33, 46],
        estrellas: [2, 8],
        premios: [{ categoria: '1', importe: 50000000 }],
        origen: 'manual',
        actualizadoEn: '2026-11-20T20:00:00.000Z'
      }

      const nacTicket = makeTicket({
        id: 't-nac',
        game: 'nacional',
        gameName: 'Lotería Nacional',
        title: 'Décimo Sábado',
        numbers: '04215 Frac 3 Serie 2',
        betsCount: 2,
        verified: true,
        ocrExtracted: false
      })
      const nacDraw: Sorteo = {
        id: 'nacional:2026-11-21',
        juego: 'nacional',
        fecha: '2026-11-21',
        numeros: [4215],
        nacional: {
          primerPremio: '04215',
          reintegros: [5]
        },
        premios: [{ categoria: '1', importe: 60000 }],
        origen: 'manual',
        actualizadoEn: '2026-11-21T20:00:00.000Z'
      }

      const proposals: EnrichedProposal[] = [
        {
          ticket: primitivaTicket,
          draw: primitivaDraw,
          checkable: {
            id: 't-prim',
            juego: 'primitiva',
            fechaSorteo: '2026-11-21',
            apuestas: [{ numeros: [5, 12, 18, 27, 34, 45] }],
            reintegro: 3,
            verificado: false
          },
          result: {
            boletoId: 't-prim',
            sorteoId: primitivaDraw.id,
            estado: 'premiado',
            premioTotal: 0,
            importePendiente: true,
            reintegro: true,
            apuestas: [{ indice: 0, aciertos: 6, complementario: false, estrellas: 0, categoria: 'especial', importe: null }],
            errores: [],
            avisos: [],
            requiereConfirmacion: true
          }
        },
        {
          ticket: euroTicket,
          draw: euroDraw,
          checkable: {
            id: 't-euro',
            juego: 'euromillones',
            fechaSorteo: '2026-11-20',
            apuestas: [{ numeros: [8, 19, 24, 33, 46], estrellas: [2, 8] }],
            verificado: true
          },
          result: {
            boletoId: 't-euro',
            sorteoId: euroDraw.id,
            estado: 'premiado',
            premioTotal: 50000000,
            importePendiente: false,
            reintegro: false,
            apuestas: [{ indice: 0, aciertos: 5, complementario: false, estrellas: 2, categoria: '1', importe: 50000000 }],
            errores: [],
            avisos: [],
            requiereConfirmacion: false
          }
        },
        {
          ticket: nacTicket,
          draw: nacDraw,
          checkable: {
            id: 't-nac',
            juego: 'nacional',
            fechaSorteo: '2026-11-21',
            apuestas: [{ numeros: [4215], numeroNacional: '04215', fraccion: 3, serie: 2, decimos: 2 }],
            verificado: true
          },
          result: {
            boletoId: 't-nac',
            sorteoId: nacDraw.id,
            estado: 'premiado',
            premioTotal: 120000,
            importePendiente: false,
            reintegro: false,
            apuestas: [{ indice: 0, aciertos: 5, complementario: false, estrellas: 0, categoria: '1', categorias: ['1'], decimos: 2, importe: 120000 }],
            errores: [],
            avisos: [],
            requiereConfirmacion: false
          }
        }
      ]

      const withoutResult: PendingWithoutResult[] = [
        {
          ticket: makeTicket({ id: 't-missing', game: 'bonoloto', gameName: 'Bonoloto', title: 'Bono sin sorteo' }),
          checkable: {
            id: 't-missing',
            juego: 'bonoloto',
            fechaSorteo: '2026-11-19',
            apuestas: [{ numeros: [1, 2, 3, 4, 5, 6] }],
            verificado: true
          }
        }
      ]

      const wrapper = mount(ProposalsPanel, {
        props: { proposals, withoutResult, futureCount: 0 },
        global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
      })

      expect(wrapper.text()).toContain('Requiere confirmación manual')
      expect(wrapper.text()).toContain('¡Acertado!')
      expect(wrapper.text()).toContain('★2')
      expect(wrapper.text()).toContain('04215')
      expect(wrapper.text()).toContain('×2 décimos')

      await wrapper.find('input[inputmode="decimal"]').setValue('42,50')
      const confirmBtn = wrapper.findAll('button').find(b => b.text().includes('Confirmar resultado'))!
      await confirmBtn.trigger('click')
      expect(wrapper.emitted('confirm')?.[0]).toEqual(['t-prim', 42.5])

      const editBtn = wrapper.findAll('button').find(b => b.text().includes('Editar boleto'))!
      await editBtn.trigger('click')
      expect(wrapper.emitted('editTicket')?.[0]).toEqual([primitivaTicket])

      const loadDrawBtn = wrapper.findAll('button').find(b => b.text().includes('Cargar resultado'))!
      await loadDrawBtn.trigger('click')
      expect(wrapper.emitted('loadDraw')?.[0]).toEqual(['bonoloto', '2026-11-19'])
    })

    it('renders multi-draw position badge and emits drawDate on confirm', async () => {
      const multiTicket = makeTicket({
        id: 't-multi-euro',
        game: 'euromillones',
        gameName: 'Euromillones',
        title: 'Euromillones Semanal',
        drawDate: '2026-12-29',
        drawDates: ['2026-12-29', '2027-01-01'],
        verified: true,
        ocrExtracted: false
      })
      const draw2: Sorteo = {
        id: 'euromillones:2027-01-01',
        juego: 'euromillones',
        fecha: '2027-01-01',
        numeros: [5, 12, 18, 27, 34],
        estrellas: [2, 8],
        premios: [{ categoria: '12', importe: 6.2 }],
        origen: 'manual',
        actualizadoEn: '2027-01-01T21:00:00.000Z'
      }

      const wrapper = mount(ProposalsPanel, {
        props: {
          proposals: [
            {
              ticket: multiTicket,
              draw: draw2,
              checkable: {
                id: 't-multi-euro::2027-01-01',
                ticketId: 't-multi-euro',
                juego: 'euromillones',
                fechaSorteo: '2027-01-01',
                apuestas: [{ numeros: [5, 12, 18, 27, 34], estrellas: [2, 8] }],
                verificado: true
              },
              result: {
                boletoId: 't-multi-euro::2027-01-01',
                sorteoId: draw2.id,
                estado: 'premiado',
                premioTotal: 6.2,
                importePendiente: false,
                reintegro: false,
                apuestas: [{ indice: 0, aciertos: 2, complementario: false, estrellas: 1, categoria: '12', importe: 6.2 }],
                errores: [],
                avisos: [],
                requiereConfirmacion: false
              }
            }
          ],
          withoutResult: [],
          futureCount: 0
        },
        global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
      })

      expect(wrapper.text()).toContain('Sorteo 2/2')
      const applyBtn = wrapper.findAll('button').find(b => b.text().includes('Aplicar resultado'))!
      await applyBtn.trigger('click')
      expect(wrapper.emitted('confirm')?.[0]).toEqual(['t-multi-euro', undefined, '2027-01-01'])
    })
  })

  describe('DrawResultForm.vue', () => {
    it('validates invalid draws, applies Lotería Nacional presets, and saves valid Primitiva and Nacional draws', async () => {
      const wrapper = mount(DrawResultForm, {
        props: {
          prefillGame: 'primitiva',
          prefillDate: '2026-11-21'
        },
        global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
      })

      // Submitting incomplete Primitiva shows validation errors
      await wrapper.find('form').trigger('submit')
      expect(wrapper.text()).toContain('Revisa los datos del sorteo')

      // Fill valid Primitiva draw and submit
      const numberInputs = wrapper.findAll('input[type="number"]')
      const primitivaNumbers = [5, 12, 18, 27, 34, 45, 9, 3]
      for (let i = 0; i < primitivaNumbers.length; i++) {
        await numberInputs[i]!.setValue(String(primitivaNumbers[i]))
      }

      await wrapper.find('form').trigger('submit')
      await vi.waitFor(() => {
        expect(wrapper.emitted('saved')).toHaveLength(1)
      })

      const savedEvents = wrapper.emitted('saved') as Array<[Sorteo]>
      expect(savedEvents[0]![0].id).toBe('primitiva:2026-11-21')

      // Switch to Lotería Nacional, apply Thursday preset, fill 1st prize, and save
      await wrapper.find('select').setValue('nacional')
      const thursdayBtn = wrapper.findAll('button').find(b => b.text().includes('Plantilla Jueves'))!
      await thursdayBtn.trigger('click')
      await wrapper.find('input[placeholder="04215"]').setValue('04215')

      await wrapper.find('form').trigger('submit')
      await vi.waitFor(() => {
        expect(wrapper.emitted('saved')).toHaveLength(2)
      })

      const allSaved = wrapper.emitted('saved') as Array<[Sorteo]>
      expect(allSaved[1]![0].juego).toBe('nacional')
      expect(allSaved[1]![0].nacional?.primerPremio).toBe('04215')
      expect(allSaved[1]![0].nacional?.precioDecimo).toBe(3)
    })

    it('supports editing an existing draw and emitting cancel', async () => {
      const existingDraw: Sorteo = {
        id: 'euromillones:2026-11-20',
        juego: 'euromillones',
        fecha: '2026-11-20',
        numeros: [8, 19, 24, 33, 46],
        estrellas: [2, 8],
        premios: [],
        origen: 'manual',
        actualizadoEn: '2026-11-20T20:00:00.000Z'
      }

      const wrapper = mount(DrawResultForm, {
        props: { initialDraw: existingDraw },
        global: { stubs: nuxtUiStubs, mocks: defaultComponentMocks }
      })

      expect(wrapper.find('select').attributes('disabled')).toBeDefined()
      const cancelBtn = wrapper.findAll('button').find(b => b.text().includes('Cancelar edición'))!
      await cancelBtn.trigger('click')
      expect(wrapper.emitted('cancel')).toHaveLength(1)
    })
  })
})
