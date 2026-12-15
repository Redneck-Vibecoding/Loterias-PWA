import { toRaw } from 'vue'
import {
  getTickets,
  getSettings,
  getSharedTombstones,
  setTickets
} from '~/utils/appDatabase'
import type { LotteryTicket } from '~/stores/lottery'
import { normalizeGoogleDriveSyncSettings } from '~/stores/settings'

export default defineNuxtPlugin(async () => {
  try {
    const lotteryStore = useLotteryStore()
    const settingsStore = useSettingsStore()
    const sorteosStore = useSorteosStore()

    const [tickets, settings, sharedTombstones] = await Promise.all([
      getTickets(),
      getSettings(),
      getSharedTombstones(),
      sorteosStore.cargar().catch((err) => {
        console.error('Error loading sorteos from IndexedDB:', err)
      })
    ])

    if (tickets && Array.isArray(tickets)) {
      lotteryStore.tickets = tickets
    } else {
      // If first run and empty, optionally load sample data so app shows immediate value
      if (lotteryStore.tickets.length === 0) {
        await lotteryStore.loadSampleData()
      }
    }

    lotteryStore.sharedTombstones = Array.isArray(sharedTombstones) ? sharedTombstones : []

    if (settings) {
      settingsStore.$patch({
        ...settings,
        googleDriveSync: normalizeGoogleDriveSyncSettings(settings.googleDriveSync)
      })
    }

    lotteryStore.isLoaded = true

    watch(() => lotteryStore.tickets, async (updatedTickets) => {
      try {
        const sanitized = updatedTickets.map((ticket) => {
          const { ticketPhoto: _p, ...rest } = toRaw(ticket)
          return rest as LotteryTicket
        })
        await setTickets(sanitized)
      } catch (e) {
        console.error('Error auto-syncing tickets:', e)
      }
    }, { deep: true })
  } catch (err) {
    console.error('Failed to initialize IndexedDB persistence:', err)
  }
})
