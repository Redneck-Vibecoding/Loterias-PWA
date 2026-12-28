<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { QrcodeStream, type DetectedBarcode } from 'vue-qrcode-reader'
import { useScanFeedback } from '~/composables/useScanFeedback'
import {
  SUPPORTED_BARCODE_FORMATS,
  configureBarcodeDetector,
  detectBarcodesFromImage,
  type ScannedBarcode
} from '~/utils/barcode'

configureBarcodeDetector()

const emit = defineEmits<{
  (e: 'detected', payload: ScannedBarcode): void
}>()

const isOpen = defineModel<boolean>('open', { default: false })

const { initAudio, triggerFeedback } = useScanFeedback()

const facingMode = ref<'environment' | 'user'>('environment')
const constraintTier = ref<'hd' | 'basic' | 'any'>('hd')
const isCameraReady = ref(false)
const torchSupported = ref(false)
const torchActive = ref(false)
const cameraError = ref<string | null>(null)
const imageError = ref<string | null>(null)
const isScanningImage = ref(false)
const imageInputRef = ref<HTMLInputElement | null>(null)

const cameraConstraints = computed<MediaTrackConstraints>(() => {
  if (constraintTier.value === 'hd') {
    return {
      facingMode: { ideal: facingMode.value },
      width: { ideal: 1280 },
      height: { ideal: 720 }
    }
  }
  if (constraintTier.value === 'basic') {
    return { facingMode: facingMode.value }
  }
  return {}
})

watch(isOpen, (open) => {
  if (open) {
    configureBarcodeDetector()
    cameraError.value = null
    imageError.value = null
    constraintTier.value = 'hd'
    isCameraReady.value = false
    torchActive.value = false
    void initAudio()
  } else {
    isCameraReady.value = false
    torchActive.value = false
  }
})

function paintBoundingBox(detectedCodes: DetectedBarcode[], ctx: CanvasRenderingContext2D): void {
  for (const code of detectedCodes) {
    const { boundingBox, cornerPoints } = code
    ctx.lineWidth = 3
    ctx.strokeStyle = '#10b981'

    if (cornerPoints && cornerPoints.length >= 2) {
      ctx.beginPath()
      ctx.moveTo(cornerPoints[0].x, cornerPoints[0].y)
      for (let i = 1; i < cornerPoints.length; i++) {
        ctx.lineTo(cornerPoints[i]!.x, cornerPoints[i]!.y)
      }
      ctx.closePath()
      ctx.stroke()
    } else if (boundingBox) {
      ctx.strokeRect(boundingBox.x, boundingBox.y, boundingBox.width, boundingBox.height)
    }
  }
}

const onDetect = (detectedCodes: DetectedBarcode[]) => {
  const firstValid = detectedCodes.find(code => Boolean(code.rawValue && code.rawValue.trim()))
  if (!firstValid) return

  triggerFeedback()
  emit('detected', {
    rawValue: firstValid.rawValue.trim(),
    format: String(firstValid.format || 'unknown')
  })
  isOpen.value = false
}

const onCameraOn = (capabilities: Partial<MediaTrackCapabilities>) => {
  const caps = capabilities as Record<string, unknown>
  torchSupported.value = 'torch' in caps && Boolean(caps.torch)
  isCameraReady.value = true
  cameraError.value = null
}

const onCameraError = (err: { name?: string, message?: string }) => {
  const errorName = err?.name || ''
  isCameraReady.value = false

  // Step down camera constraints automatically when the device rejects HD/facingMode hints.
  if (errorName === 'OverconstrainedError' && constraintTier.value !== 'any') {
    constraintTier.value = constraintTier.value === 'hd' ? 'basic' : 'any'
    return
  }

  switch (errorName) {
    case 'NotAllowedError':
      cameraError.value = 'Permiso de cámara denegado. Puedes conceder permiso o leer el código desde una imagen.'
      break
    case 'NotFoundError':
      cameraError.value = 'No se ha detectado ninguna cámara disponible en este dispositivo.'
      break
    case 'NotReadableError':
      cameraError.value = 'La cámara está siendo utilizada por otra aplicación.'
      break
    case 'OverconstrainedError':
      cameraError.value = 'La cámara seleccionada no es compatible con las restricciones solicitadas.'
      break
    case 'StreamApiNotSupportedError':
      cameraError.value = 'Este navegador no soporta acceso directo a la cámara.'
      break
    case 'InsecureContextError':
      cameraError.value = 'El acceso a la cámara requiere HTTPS o localhost.'
      break
    case 'StreamLoadTimeoutError':
      cameraError.value = 'La cámara tardó demasiado en responder. Pulsa reintentar o lee el código desde una imagen.'
      break
    default:
      cameraError.value = err?.message || 'No se pudo iniciar la cámara para escanear.'
  }
}

const toggleFacingMode = () => {
  facingMode.value = facingMode.value === 'environment' ? 'user' : 'environment'
  constraintTier.value = 'hd'
  isCameraReady.value = false
  torchActive.value = false
}

const retryCamera = () => {
  cameraError.value = null
  constraintTier.value = 'hd'
  isCameraReady.value = false
}

const triggerImageSelect = () => {
  imageError.value = null
  imageInputRef.value?.click()
}

const onImageSelected = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  isScanningImage.value = true
  imageError.value = null
  try {
    const detected = await detectBarcodesFromImage(file)
    const first = detected[0]
    if (!first) {
      imageError.value = 'No se encontró ningún código de barras o QR en la imagen seleccionada.'
      return
    }
    triggerFeedback()
    emit('detected', first)
    isOpen.value = false
  } catch (e) {
    console.error('Error detecting barcode from image:', e)
    imageError.value = 'No se pudo analizar la imagen en busca de códigos.'
  } finally {
    isScanningImage.value = false
    input.value = ''
  }
}
</script>

<template>
  <div>
    <input
      ref="imageInputRef"
      type="file"
      accept="image/*"
      class="hidden"
      @change="onImageSelected"
    >

    <Teleport to="body">
      <div v-if="isOpen" data-swipe-lock="true" class="fixed inset-0 z-[60] flex items-stretch sm:items-center justify-center sm:p-4">
        <div class="fixed inset-0 bg-gray-900/75 backdrop-blur-xs" @click="isOpen = false" />

        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="barcode-scanner-title"
          class="relative z-10 w-full sm:max-w-lg bg-white dark:bg-gray-900 sm:rounded-3xl shadow-2xl border border-gray-200 dark:border-gray-800 flex flex-col max-h-[100dvh] overflow-hidden"
        >
          <!-- Header -->
          <div class="flex items-center justify-between p-4 border-b border-gray-100 dark:border-gray-800">
            <div class="flex items-center gap-2.5">
              <div class="size-9 rounded-xl bg-brand-50 dark:bg-brand-950 flex items-center justify-center text-brand-600 dark:text-brand-400">
                <UIcon name="i-heroicons-qr-code" class="size-5" />
              </div>
              <div>
                <h2 id="barcode-scanner-title" class="text-base font-black text-gray-900 dark:text-white">
                  Escanear Código de Barras / QR
                </h2>
                <p class="text-[11px] text-gray-500 dark:text-gray-400">
                  Lectura 100% local sin enviar datos fuera del dispositivo
                </p>
              </div>
            </div>

            <UButton
              icon="i-heroicons-x-mark"
              color="neutral"
              variant="ghost"
              size="sm"
              aria-label="Cerrar escáner"
              @click="isOpen = false"
            />
          </div>

          <!-- Camera Preview or Error State -->
          <div class="p-4 space-y-3">
            <div class="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-slate-950 border border-gray-200 dark:border-gray-800 flex items-center justify-center">
              <QrcodeStream
                v-if="isOpen && !cameraError"
                :formats="SUPPORTED_BARCODE_FORMATS"
                :constraints="cameraConstraints"
                :torch="torchActive"
                :track="paintBoundingBox"
                class="w-full h-full object-cover"
                @detect="onDetect"
                @camera-on="onCameraOn"
                @error="onCameraError"
              />

              <div v-else-if="cameraError" class="p-6 text-center space-y-3 text-white max-w-xs" role="alert">
                <UIcon name="i-heroicons-exclamation-triangle" class="size-10 text-amber-400 mx-auto" />
                <p class="text-xs text-gray-200 leading-relaxed">
                  {{ cameraError }}
                </p>
                <UButton
                  type="button"
                  size="xs"
                  color="primary"
                  variant="subtle"
                  icon="i-heroicons-arrow-path"
                  label="Reintentar cámara"
                  @click="retryCamera"
                />
              </div>

              <!-- Viewfinder Guide Overlay -->
              <div
                v-if="!cameraError"
                class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 gap-2.5"
              >
                <div class="relative w-64 h-44 sm:w-72 sm:h-48 rounded-2xl border border-white/40 shadow-inner">
                  <span class="absolute -top-0.5 -left-0.5 size-6 border-t-4 border-l-4 border-emerald-400 rounded-tl-xl" />
                  <span class="absolute -top-0.5 -right-0.5 size-6 border-t-4 border-r-4 border-emerald-400 rounded-tr-xl" />
                  <span class="absolute -bottom-0.5 -left-0.5 size-6 border-b-4 border-l-4 border-emerald-400 rounded-bl-xl" />
                  <span class="absolute -bottom-0.5 -right-0.5 size-6 border-b-4 border-r-4 border-emerald-400 rounded-br-xl" />
                </div>
                <span
                  role="status"
                  aria-live="polite"
                  class="px-2.5 py-1 rounded-full bg-slate-950/70 backdrop-blur-xs text-[11px] font-semibold text-white"
                >
                  {{ isCameraReady ? 'Cámara activa · Buscando QR o código de barras…' : 'Iniciando cámara…' }}
                </span>
              </div>
            </div>

            <p class="text-[11px] text-center text-gray-500 dark:text-gray-400">
              Apunta al código de barras del décimo (Code 128, EAN-13, ITF) o al código QR del resguardo.
            </p>

            <div role="status" aria-live="polite">
              <UAlert
                v-if="imageError"
                color="warning"
                variant="soft"
                icon="i-heroicons-exclamation-triangle"
                :title="imageError"
              />
            </div>
          </div>

          <!-- Controls Footer -->
          <div class="p-4 border-t border-gray-100 dark:border-gray-800 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <UButton
                type="button"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-heroicons-arrow-path"
                label="Cambiar cámara"
                @click="toggleFacingMode"
              />
              <UButton
                v-if="torchSupported"
                type="button"
                size="xs"
                :color="torchActive ? 'warning' : 'neutral'"
                :variant="torchActive ? 'solid' : 'outline'"
                icon="i-heroicons-bolt"
                :label="torchActive ? 'Linterna ON' : 'Linterna'"
                @click="torchActive = !torchActive"
              />
            </div>

            <div class="flex items-center gap-2">
              <UButton
                type="button"
                size="xs"
                color="primary"
                variant="subtle"
                icon="i-heroicons-photo"
                label="Leer desde imagen"
                :loading="isScanningImage"
                @click="triggerImageSelect"
              />
              <UButton
                type="button"
                size="xs"
                color="neutral"
                variant="ghost"
                label="Cerrar"
                @click="isOpen = false"
              />
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
