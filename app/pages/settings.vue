<script setup lang="ts">
import { storeToRefs } from 'pinia'
import {
  getDatabaseUsageStats,
  type AppDatabaseUsageStats
} from '~/utils/appDatabase'
import { sanitizeImportedBackup } from '~/utils/backupValidation'
import type { LotteryOrganization } from '~/utils/lotteryGames'
import {
  decryptBackup,
  encryptBackup,
  isEncryptedBackup,
  type BackupPayload,
  type EncryptedBackup
} from '~/utils/secureBackup'
import { DEFAULT_GITHUB_PAGES_URL, getAppShareUrl, shareApp } from '~/utils/shareApp'

const lotteryStore = useLotteryStore()
const settingsStore = useSettingsStore()
const { tickets } = storeToRefs(lotteryStore)
const runtimeConfig = useRuntimeConfig()
const { public: { appVersion, appReleaseDate } } = runtimeConfig
const { t } = useI18n()
const toast = useToast()
const isSharingApp = ref(false)
const isCheckingAppUpdate = ref(false)
const isChangelogOpen = ref(false)
const swCheckUpdate = useState<(() => Promise<'updated' | 'up-to-date' | 'unsupported'>) | null>('swCheckUpdate', () => null)
const swUpdateTrigger = useState<(() => void) | null>('swUpdateTrigger', () => null)

const handleCheckAppUpdate = async () => {
  if (isCheckingAppUpdate.value) return
  isCheckingAppUpdate.value = true
  try {
    const result = swCheckUpdate.value ? await swCheckUpdate.value() : 'unsupported'
    if (result === 'updated') {
      toast.add({
        title: 'Actualización detectada',
        description: 'Recargando a la última versión...',
        color: 'primary',
        icon: 'i-heroicons-arrow-path'
      })
      swUpdateTrigger.value?.()
      return
    }
    toast.add({
      title: `Versión comprobada (v${appVersion})`,
      description: 'Ya estás en la última versión disponible en este dispositivo.',
      color: 'success',
      icon: 'i-heroicons-check-circle',
      actions: [{
        label: 'Recargar app',
        onClick: () => {
          window.location.reload()
        }
      }]
    })
  } finally {
    isCheckingAppUpdate.value = false
  }
}

const monthlyBudgetInput = ref(String(settingsStore.monthlyBudget || 50))
const selectedOrg = ref<LotteryOrganization>(settingsStore.defaultOrganization || 'onlae')

const storageStats = ref<AppDatabaseUsageStats | null>(null)
const isLoadingStats = ref(false)

const loadStorageStats = async () => {
  isLoadingStats.value = true
  try {
    storageStats.value = await getDatabaseUsageStats()
  } finally {
    isLoadingStats.value = false
  }
}

onMounted(() => {
  loadStorageStats()
})

const handleSavePreferences = async () => {
  const budget = parseFloat(monthlyBudgetInput.value.replace(',', '.')) || 50
  await settingsStore.updateMonthlyBudget(budget)
  await settingsStore.updateDefaultOrganization(selectedOrg.value)
  toast.add({
    title: 'Preferencias guardadas',
    description: 'Se han actualizado tus ajustes con éxito',
    color: 'success'
  })
}

const handleClearAll = async () => {
  if (confirm('¿Estás seguro de que deseas eliminar TODOS los boletos y fotos? Esta acción no se puede deshacer.')) {
    await lotteryStore.clearAll()
    await loadStorageStats()
    toast.add({
      title: 'Boletos eliminados',
      description: 'La base de datos local ha sido vaciada',
      color: 'info'
    })
  }
}

// Backup Export (optional AES-256-GCM encryption)
const showEncryptOption = ref(false)
const exportPassword = ref('')
const isExportingBackup = ref(false)

const toggleEncryptOption = () => {
  showEncryptOption.value = !showEncryptOption.value
  if (!showEncryptOption.value) {
    exportPassword.value = ''
  }
}

const downloadJsonFile = (payload: unknown, filename: string) => {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

const handleExportBackup = async () => {
  if (isExportingBackup.value) return
  isExportingBackup.value = true

  try {
    const data: BackupPayload = {
      app: 'LotoControl PWA',
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      tickets: tickets.value,
      settings: {
        monthlyBudget: settingsStore.monthlyBudget,
        defaultOrganization: settingsStore.defaultOrganization,
        currency: settingsStore.currency,
        googleDriveSync: { ...settingsStore.googleDriveSync }
      }
    }

    const dateStamp = new Date().toISOString().slice(0, 10)
    const password = exportPassword.value

    if (password.length > 0) {
      const encrypted = await encryptBackup(password, data)
      downloadJsonFile(encrypted, `lotocontrol-backup-${dateStamp}-cifrado.json`)
      exportPassword.value = ''
      showEncryptOption.value = false
      toast.add({
        title: 'Copia cifrada exportada',
        description: 'Archivo JSON protegido con AES-256-GCM descargado correctamente',
        color: 'success'
      })
    } else {
      downloadJsonFile(data, `lotocontrol-backup-${dateStamp}.json`)
      toast.add({
        title: 'Copia exportada',
        description: 'Archivo JSON descargado correctamente',
        color: 'success'
      })
    }
  } catch (err) {
    console.error('Export error:', err)
    toast.add({
      title: 'Error al exportar',
      description: 'No se pudo generar la copia de seguridad',
      color: 'error'
    })
  } finally {
    isExportingBackup.value = false
  }
}

// Backup Import (strict sanitization + inline encrypted unlock)
const fileInputRef = ref<HTMLInputElement | null>(null)
const pendingEncryptedBackup = ref<EncryptedBackup | null>(null)
const pendingEncryptedFileName = ref('')
const importPassword = ref('')
const importPasswordError = ref('')
const isDecryptingBackup = ref(false)

const handleImportClick = () => {
  fileInputRef.value?.click()
}

const handleCancelEncryptedImport = () => {
  pendingEncryptedBackup.value = null
  pendingEncryptedFileName.value = ''
  importPassword.value = ''
  importPasswordError.value = ''
}

const applyImportedPayload = async (payload: unknown): Promise<boolean> => {
  const sanitized = sanitizeImportedBackup(payload)
  if (!sanitized) {
    toast.add({
      title: 'Error de formato',
      description: 'El archivo no contiene un formato de copia válido',
      color: 'error'
    })
    return false
  }

  for (const ticket of sanitized.tickets) {
    await lotteryStore.saveTicket(ticket)
  }

  if (sanitized.settings) {
    await settingsStore.loadSettings(sanitized.settings)
    monthlyBudgetInput.value = String(settingsStore.monthlyBudget || 50)
    selectedOrg.value = settingsStore.defaultOrganization || 'onlae'
  }

  await loadStorageStats()

  const importedCount = sanitized.tickets.length
  const skippedCount = sanitized.skippedTickets
  toast.add({
    title: 'Copia restaurada',
    description: skippedCount > 0
      ? `Se han importado ${importedCount} boletos (${skippedCount} omitidos por formato no válido)`
      : `Se han importado ${importedCount} boletos con éxito`,
    color: skippedCount > 0 ? 'warning' : 'success'
  })
  return true
}

const handleFileSelected = async (e: Event) => {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  try {
    const text = await file.text()
    const parsed: unknown = JSON.parse(text)

    if (isEncryptedBackup(parsed)) {
      pendingEncryptedBackup.value = parsed
      pendingEncryptedFileName.value = file.name
      importPassword.value = ''
      importPasswordError.value = ''
      toast.add({
        title: 'Copia cifrada detectada',
        description: 'Introduce la contraseña para descifrar e importar la copia',
        color: 'info'
      })
      return
    }

    handleCancelEncryptedImport()
    await applyImportedPayload(parsed)
  } catch (err) {
    console.error('Import error:', err)
    toast.add({
      title: 'Error al importar',
      description: 'No se pudo leer el archivo JSON seleccionado',
      color: 'error'
    })
  } finally {
    input.value = ''
  }
}

const handleUnlockEncryptedBackup = async () => {
  if (!pendingEncryptedBackup.value || isDecryptingBackup.value) return
  if (!importPassword.value) {
    importPasswordError.value = 'Introduce la contraseña para descifrar el archivo'
    return
  }

  isDecryptingBackup.value = true
  importPasswordError.value = ''
  try {
    const decrypted = await decryptBackup(importPassword.value, pendingEncryptedBackup.value)
    const applied = await applyImportedPayload(decrypted)
    if (applied) {
      handleCancelEncryptedImport()
    }
  } catch (err) {
    console.error('Decrypt error:', err)
    importPasswordError.value = 'Contraseña incorrecta o archivo cifrado no válido'
    toast.add({
      title: 'No se pudo descifrar',
      description: 'Comprueba la contraseña e inténtalo de nuevo',
      color: 'error'
    })
  } finally {
    isDecryptingBackup.value = false
  }
}

const formatBytes = (bytes: number): string => {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`
}

const handleShareApp = async () => {
  if (isSharingApp.value) return
  isSharingApp.value = true
  try {
    const baseURL = (runtimeConfig.app?.baseURL as string) || '/'
    const shareUrl = getAppShareUrl(baseURL, DEFAULT_GITHUB_PAGES_URL)

    const outcome = await shareApp({
      title: t('settings.share_app_title'),
      text: t('settings.share_app_text'),
      url: shareUrl
    })

    if (outcome === 'shared') {
      toast.add({
        title: t('settings.share_app_success'),
        color: 'success',
        icon: 'i-heroicons-check-circle'
      })
    } else if (outcome === 'copied') {
      toast.add({
        title: t('settings.share_app_copied'),
        description: shareUrl,
        color: 'success',
        icon: 'i-heroicons-check-circle'
      })
    } else if (outcome === 'failed') {
      toast.add({
        title: shareUrl,
        color: 'neutral'
      })
    }
  } finally {
    isSharingApp.value = false
  }
}
</script>

<template>
  <div class="max-w-3xl mx-auto space-y-6">
    <input ref="fileInputRef" type="file" accept=".json" class="hidden" @change="handleFileSelected">

    <!-- App Version Identifier -->
    <div class="rounded-3xl bg-gradient-to-r from-brand-700 via-brand-600 to-brand-800 text-white p-4 sm:p-5 shadow-md flex flex-col gap-3">
      <div class="flex items-center gap-3">
        <SiteLogo class="size-11 shrink-0 rounded-2xl shadow-xs" />
        <div>
          <span class="text-sm sm:text-base font-black tracking-tight block">LotoControl PWA</span>
          <span class="text-xs text-blue-100 block">Control de Boletos y Premios</span>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 sm:gap-3 w-full">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-[11px] font-bold uppercase tracking-wider text-blue-200">Versión</span>
          <button
            id="app-version-badge-btn"
            type="button"
            class="inline-flex flex-wrap items-center gap-x-1.5 px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 active:scale-[0.98] border border-white/25 font-mono text-xs sm:text-sm font-black text-white cursor-pointer transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            :aria-label="$t('settings.changelog.open_aria', { version: appVersion })"
            :title="$t('settings.changelog.open_tooltip')"
            @click="isChangelogOpen = true"
          >
            <span>v{{ appVersion }}</span>
            <template v-if="appReleaseDate">
              <span class="opacity-60">·</span>
              <span class="text-[11px] sm:text-xs font-semibold text-blue-100">{{ appReleaseDate }}</span>
            </template>
            <UIcon name="i-heroicons-clock" class="size-3.5 text-blue-100 ml-0.5" aria-hidden="true" />
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-2 shrink-0 ml-auto">
          <UButton
            id="check-app-update-btn"
            icon="i-heroicons-arrow-path"
            color="neutral"
            variant="ghost"
            size="sm"
            class="bg-white/15 hover:bg-white/25 text-white border border-white/25 rounded-xl cursor-pointer font-semibold shrink-0"
            :loading="isCheckingAppUpdate"
            label="Buscar actualización"
            @click="handleCheckAppUpdate"
          />

          <UButton
            id="share-app-url-btn"
            icon="i-heroicons-share"
            color="neutral"
            variant="ghost"
            size="sm"
            class="bg-white/15 hover:bg-white/25 text-white border border-white/25 rounded-xl cursor-pointer font-semibold shrink-0"
            :loading="isSharingApp"
            @click="handleShareApp"
          >
            {{ $t('settings.share_app') }}
          </UButton>
        </div>
      </div>
    </div>

    <!-- Header -->
    <div>
      <h1 class="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">
        Ajustes y Datos
      </h1>
      <p class="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-0.5">
        Gestiona tus preferencias de presupuesto, copias de seguridad y almacenamiento
      </p>
    </div>

    <!-- 1. GENERAL PREFERENCES -->
    <div class="rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-5 sm:p-6 shadow-xs space-y-4">
      <div class="flex items-center gap-3">
        <div class="size-9 rounded-xl bg-blue-50 dark:bg-blue-950 flex items-center justify-center text-brand-600 dark:text-brand-400">
          <UIcon name="i-heroicons-adjustments-vertical" class="size-5" />
        </div>
        <div>
          <h2 class="text-base font-bold text-gray-900 dark:text-white">Preferencias de Lotería</h2>
          <p class="text-xs text-gray-500 dark:text-gray-400">Objetivo mensual y organización por defecto</p>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
        <div class="space-y-1.5">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
            Presupuesto Mensual Objetivo (€)
          </label>
          <div class="relative">
            <input
              v-model="monthlyBudgetInput"
              type="text"
              inputmode="decimal"
              class="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
            >
            <span class="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold">€</span>
          </div>
          <p class="text-[11px] text-gray-400">Te ayuda a comparar tu gasto acumulado mensual</p>
        </div>

        <div class="space-y-1.5">
          <label class="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wide">
            Organización Preferida
          </label>
          <select
            v-model="selectedOrg"
            class="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm font-semibold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
            <option value="onlae">ONLAE / Loterías y Apuestas del Estado</option>
            <option value="once">ONCE</option>
            <option value="otros">Otros Sorteos y Rifas</option>
          </select>
          <p class="text-[11px] text-gray-400">Seleccionada por defecto al añadir un nuevo boleto</p>
        </div>
      </div>

      <div class="pt-2 flex justify-end">
        <UButton
          color="primary"
          icon="i-heroicons-check"
          label="Guardar Preferencias"
          size="sm"
          @click="handleSavePreferences"
        />
      </div>
    </div>

    <!-- 1B. SHARED TICKETS SYNC (GOOGLE DRIVE) -->
    <GoogleDriveSyncCard />

    <!-- 2. DATA MANAGEMENT (MAINTENANCE) -->
    <div class="rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-5 sm:p-6 shadow-xs space-y-4">
      <div class="flex items-center gap-3">
        <div class="size-9 rounded-xl bg-amber-50 dark:bg-amber-950 flex items-center justify-center text-amber-600">
          <UIcon name="i-heroicons-circle-stack" class="size-5" />
        </div>
        <div>
          <h2 class="text-base font-bold text-gray-900 dark:text-white">Mantenimiento de Datos</h2>
          <p class="text-xs text-gray-500 dark:text-gray-400">Restablecer los boletos almacenados en este dispositivo</p>
        </div>
      </div>

      <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
        <UButton
          color="error"
          variant="outline"
          icon="i-heroicons-trash"
          label="Borrar Todos los Boletos"
          @click="handleClearAll"
        />
      </div>
    </div>

    <!-- 3. BACKUP & RESTORE (JSON) -->
    <div class="rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-5 sm:p-6 shadow-xs space-y-4">
      <div class="flex items-center gap-3">
        <div class="size-9 rounded-xl bg-emerald-50 dark:bg-emerald-950 flex items-center justify-center text-emerald-600">
          <UIcon name="i-heroicons-arrow-down-tray" class="size-5" />
        </div>
        <div>
          <h2 class="text-base font-bold text-gray-900 dark:text-white">Copia de Seguridad (Backup)</h2>
          <p class="text-xs text-gray-500 dark:text-gray-400">Exporta e importa tus boletos en archivo JSON con cifrado opcional</p>
        </div>
      </div>

      <!-- Optional AES-256-GCM Password Protection -->
      <div class="rounded-2xl bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700/70 p-3.5 space-y-3">
        <button
          type="button"
          class="w-full flex items-center justify-between gap-2 text-left text-xs font-bold text-gray-700 dark:text-gray-200 cursor-pointer"
          @click="toggleEncryptOption"
        >
          <span class="inline-flex items-center gap-2">
            <UIcon name="i-heroicons-lock-closed" class="size-4 text-emerald-600 dark:text-emerald-400" />
            <span>Proteger copia con contraseña (AES-256-GCM)</span>
          </span>
          <UIcon
            :name="showEncryptOption ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
            class="size-4 text-gray-400 shrink-0"
          />
        </button>

        <div v-if="showEncryptOption" class="space-y-1.5 pt-1">
          <label
            for="backup-export-password"
            class="block text-[11px] font-semibold text-gray-600 dark:text-gray-300"
          >
            Contraseña para cifrar la exportación (opcional)
          </label>
          <input
            id="backup-export-password"
            v-model="exportPassword"
            type="password"
            autocomplete="new-password"
            placeholder="Déjalo vacío para exportar sin cifrar"
            class="w-full px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
          >
          <p class="text-[11px] text-gray-500 dark:text-gray-400">
            El cifrado se realiza localmente en tu navegador. Si olvidas la contraseña no podrás recuperar el archivo.
          </p>
        </div>
      </div>

      <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
        <UButton
          color="neutral"
          variant="outline"
          :icon="exportPassword.length > 0 ? 'i-heroicons-lock-closed' : 'i-heroicons-arrow-down-tray'"
          :label="exportPassword.length > 0 ? 'Exportar Copia Cifrada (JSON)' : 'Exportar Copia (JSON)'"
          :loading="isExportingBackup"
          @click="handleExportBackup"
        />

        <UButton
          color="neutral"
          variant="outline"
          icon="i-heroicons-arrow-up-tray"
          label="Importar Copia (JSON)"
          @click="handleImportClick"
        />
      </div>

      <!-- Inline Unlock Box for Encrypted Backups -->
      <form
        v-if="pendingEncryptedBackup"
        class="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 p-4 space-y-3"
        @submit.prevent="handleUnlockEncryptedBackup"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <UIcon name="i-heroicons-shield-check" class="size-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <p class="text-xs font-bold text-gray-900 dark:text-white">
                Copia cifrada pendiente de descifrado
              </p>
              <p class="text-[11px] text-gray-600 dark:text-gray-300 break-all">
                {{ pendingEncryptedFileName }}
              </p>
            </div>
          </div>
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-heroicons-x-mark"
            aria-label="Cancelar importación cifrada"
            @click="handleCancelEncryptedImport"
          />
        </div>

        <div class="space-y-1.5">
          <label
            for="backup-import-password"
            class="block text-[11px] font-semibold text-gray-700 dark:text-gray-300"
          >
            Contraseña de la copia cifrada
          </label>
          <input
            id="backup-import-password"
            v-model="importPassword"
            type="password"
            autocomplete="current-password"
            placeholder="Introduce la contraseña para descifrar"
            class="w-full px-3 py-2 rounded-xl bg-white dark:bg-gray-900 border border-emerald-300 dark:border-emerald-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
          >
          <p v-if="importPasswordError" class="text-xs font-medium text-red-600 dark:text-red-400">
            {{ importPasswordError }}
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <UButton
            type="submit"
            color="primary"
            size="sm"
            icon="i-heroicons-shield-check"
            label="Descifrar e Importar"
            :loading="isDecryptingBackup"
          />
          <UButton
            type="button"
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-x-mark"
            label="Cancelar"
            @click="handleCancelEncryptedImport"
          />
        </div>
      </form>
    </div>

    <!-- 4. STORAGE & OFFLINE PERSISTENCE INFO -->
    <div class="rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-5 sm:p-6 shadow-xs space-y-4">
      <div class="flex items-center gap-3">
        <div class="size-9 rounded-xl bg-purple-50 dark:bg-purple-950 flex items-center justify-center text-purple-600">
          <UIcon name="i-heroicons-server-stack" class="size-5" />
        </div>
        <div>
          <h2 class="text-base font-bold text-gray-900 dark:text-white">Almacenamiento Local (IndexedDB)</h2>
          <p class="text-xs text-gray-500 dark:text-gray-400">
            Tus boletos y fotos se almacenan de forma privada en tu dispositivo
          </p>
        </div>
      </div>

      <div v-if="storageStats" class="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
        <div class="p-3 rounded-2xl bg-gray-50 dark:bg-gray-800/40 border border-gray-100 dark:border-gray-800">
          <span class="block text-[10px] uppercase font-bold text-gray-400">Boletos Registrados</span>
          <span class="text-base font-black text-gray-900 dark:text-white mt-0.5 block">
            {{ tickets.length }}
          </span>
        </div>

        <div class="p-3 rounded-2xl bg-gray-50 dark:bg-gray-800/40 border border-gray-100 dark:border-gray-800">
          <span class="block text-[10px] uppercase font-bold text-gray-400">Fotos de Boletos</span>
          <span class="text-base font-black text-gray-900 dark:text-white mt-0.5 block">
            {{ storageStats.attachmentCount }}
          </span>
        </div>

        <div class="p-3 rounded-2xl bg-gray-50 dark:bg-gray-800/40 border border-gray-100 dark:border-gray-800 col-span-2 sm:col-span-1">
          <span class="block text-[10px] uppercase font-bold text-gray-400">Espacio Ocupado</span>
          <span class="text-base font-black text-gray-900 dark:text-white mt-0.5 block">
            {{ formatBytes(storageStats.totalBytes) }}
          </span>
        </div>
      </div>
    </div>

    <ChangelogModal v-model:open="isChangelogOpen" />
  </div>
</template>
