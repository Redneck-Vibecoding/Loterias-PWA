import { toRaw } from 'vue'
import {
  getTickets,
  getSettings,
  getSharedTombstones,
  setTickets
} from '~/utils/appDatabase'
import {
  removeLegacySampleTickets,
  type LotteryTicket
} from '~/stores/lottery'
import { deleteLotteryAttachments } from '~/utils/lotteryAttachments'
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
      const { tickets: cleanedTickets, removed } = removeLegacySampleTickets(tickets)
      lotteryStore.tickets = cleanedTickets
      if (removed.length > 0) {
        const photoIds = removed
          .map(ticket => ticket.ticketPhotoId)
          .filter((id): id is string => Boolean(id))
        if (photoIds.length > 0) {
          await deleteLotteryAttachments(photoIds)
        }
        const sanitized = cleanedTickets.map((ticket) => {
          const { ticketPhoto: _p, ...rest } = toRaw(ticket)
          return rest as LotteryTicket
        })
        await setTickets(sanitized)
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
