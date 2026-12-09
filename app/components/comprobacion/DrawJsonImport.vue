<script setup lang="ts">
import { ref } from 'vue'
import { useTicketVerification } from '~/composables/useTicketVerification'

const emit = defineEmits<{
  (e: 'imported', count: number): void
}>()

const { importDrawsFromJson } = useTicketVerification()
const toast = useToast()

const jsonText = ref('')
const isImporting = ref(false)
const importErrors = ref<string[]>([])
const importedCount = ref<number | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)

const EXAMPLE_JSON = JSON.stringify([
  {
    juego: 'primitiva',
    fecha: '2026-11-21',
    numeros: [5, 12, 18, 27, 34, 45],
    complementario: 9,
    reintegro: 3,
    premios: [
      { categoria: 'especial', importe: 2500000 },
      { categoria: '1', importe: 800000 },
      { categoria: '2', importe: 45000 },
      { categoria: '3', importe: 1850 },
      { categoria: '4', importe: 48.2 },
      { categoria: '5', importe: 8 },
      { categoria: 'reintegro', importe: 1 }
    ]
  },
  {
    juego: 'euromillones',
    fecha: '2026-11-20',
    numeros: [8, 19, 24, 33, 46],
    estrellas: [2, 8],
    premios: [
      { categoria: '1', importe: 52000000 },
      { categoria: '10', importe: 11.4 },
      { categoria: '13', importe: 4.5 }
    ]
  },
  {
    juego: 'nacional',
    fecha: '2026-11-21',
    nacional: {
      primerPremio: '04215',
      segundoPremio: '18902',
      extracciones4: ['1234', '5678'],
      extracciones3: ['215', '890'],
      extracciones2: ['15', '02'],
      reintegros: [5, 1, 8],
      precioDecimo: 6
    },
    premios: [
      { categoria: '1', importe: 60000 },
      { categoria: '2', importe: 12000 },
      { categoria: 'aprox_1', importe: 1000 },
      { categoria: 'aprox_2', importe: 554 },
      { categoria: 'centena_1', importe: 30 },
      { categoria: 'centena_2', importe: 30 },
      { categoria: 'term_3_1', importe: 30 },
      { categoria: 'term_2_1', importe: 12 },
      { categoria: 'extraccion_4', importe: 150 },
      { categoria: 'extraccion_3', importe: 30 },
      { categoria: 'extraccion_2', importe: 12 },
      { categoria: 'reintegro', importe: 6 }
    ]
  }
], null, 2)

const triggerFileSelect = () => {
  fileInputRef.value?.click()
}

const onFileSelected = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  try {
    jsonText.value = await file.text()
    importErrors.value = []
    importedCount.value = null
  } finally {
    input.value = ''
  }
}

const loadExample = () => {
  jsonText.value = EXAMPLE_JSON
  importErrors.value = []
  importedCount.value = null
}

const handleImport = async () => {
  if (!jsonText.value.trim()) {
    importErrors.value = ['Pega un JSON o selecciona un archivo .json antes de importar.']
    return
  }

  isImporting.value = true
  importErrors.value = []
  importedCount.value = null

  try {
    const res = await importDrawsFromJson(jsonText.value)
    importedCount.value = res.imported
    importErrors.value = res.errors

    if (res.imported > 0) {
      toast.add({
        title: 'Sorteos importados',
        description: `Se han cargado ${res.imported} sorteos correctamente.`,
        color: 'success'
      })
      emit('imported', res.imported)
    } else if (res.errors.length > 0) {
      toast.add({
        title: 'Error al importar',
        description: 'Revisa los mensajes de validación.',
        color: 'error'
      })
    }
  } finally {
    isImporting.value = false
  }
}
</script>

<template>
  <div class="space-y-4">
    <input ref="fileInputRef" type="file" accept=".json,application/json" class="hidden" @change="onFileSelected">

    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-xs text-gray-500 dark:text-gray-400">
        Importa un sorteo individual, un array JSON o un objeto <code class="font-mono text-brand-600 dark:text-brand-400">{ "sorteos": [...] }</code>.
      </p>

      <div class="flex items-center gap-2">
        <UButton
          type="button"
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-heroicons-document-arrow-up"
          label="Seleccionar .json"
          @click="triggerFileSelect"
        />
        <UButton
          type="button"
          size="xs"
          color="neutral"
          variant="ghost"
          label="Cargar ejemplo"
          @click="loadExample"
        />
      </div>
    </div>

    <textarea
      v-model="jsonText"
      rows="10"
      placeholder="Pega aquí el JSON con los resultados oficiales de Primitiva, Bonoloto, Euromillones o Lotería Nacional..."
      class="w-full p-3 rounded-2xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 font-mono text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-500"
    />

    <UAlert
      v-if="importedCount !== null && importedCount > 0"
      color="success"
      variant="soft"
      icon="i-heroicons-check-circle"
      :title="`Importados ${importedCount} sorteo(s) correctamente`"
    />

    <UAlert
      v-if="importErrors.length > 0"
      color="error"
      variant="soft"
      icon="i-heroicons-exclamation-triangle"
      title="Errores durante la importación"
    >
      <template #description>
        <ul class="list-disc list-inside text-xs space-y-0.5 mt-1">
          <li v-for="err in importErrors" :key="err">{{ err }}</li>
        </ul>
      </template>
    </UAlert>

    <div class="flex justify-end">
      <UButton
        type="button"
        color="primary"
        icon="i-heroicons-arrow-down-tray"
        label="Importar Resultados"
        :loading="isImporting"
        @click="handleImport"
      />
    </div>
  </div>
</template>
