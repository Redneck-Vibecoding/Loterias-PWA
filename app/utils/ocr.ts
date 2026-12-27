// Client-side OCR helper for lottery tickets. Runs entirely in the browser with
// tesseract.js so ticket photos never leave the user's device.

const OCR_LANGS = 'spa'

const canUseCanvasPreprocessing = (): boolean =>
  typeof document !== 'undefined'
  && typeof Image !== 'undefined'
  && typeof URL !== 'undefined'
  && typeof URL.createObjectURL === 'function'

const loadImageElement = (source: string | Blob): Promise<{ img: HTMLImageElement, revoke: () => void }> =>
  new Promise((resolve, reject) => {
    const isBlob = typeof source !== 'string'
    const url = isBlob ? URL.createObjectURL(source) : source
    const revoke = () => {
      if (isBlob) URL.revokeObjectURL(url)
    }

    const img = new Image()
    img.onload = () => resolve({ img, revoke })
    img.onerror = () => {
      revoke()
      reject(new Error('Could not decode image for OCR preprocessing'))
    }
    img.src = url
  })

const applyMildSharpen = (imageData: ImageData): ImageData => {
  const { width, height, data } = imageData
  const output = new Uint8ClampedArray(data.length)
  // Gentle unsharp mask: lifts faded thermal-receipt strokes without harsh ringing artifacts.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        output[idx] = output[idx + 1] = output[idx + 2] = data[idx]!
        output[idx + 3] = 255
        continue
      }
      const center = data[idx]!
      const neighborsAvg = (
        data[idx - 4]!
        + data[idx + 4]!
        + data[idx - width * 4]!
        + data[idx + width * 4]!
      ) * 0.25
      const value = Math.max(0, Math.min(255, Math.round(center + 0.35 * (center - neighborsAvg))))
      output[idx] = output[idx + 1] = output[idx + 2] = value
      output[idx + 3] = 255
    }
  }
  return new ImageData(output, width, height)
}

/**
 * Prepares a ticket photo for Tesseract OCR by normalizing dimensions into [1000, 1800],
 * adding a white quiet-zone margin, converting the inner receipt area to grayscale,
 * conditionally stretching contrast and applying a gentle unsharp mask only on low-contrast
 * images (high - low < 200), and exporting a lossless PNG Blob.
 */
export async function preprocessImageForOcr(source: string | Blob): Promise<string | Blob> {
  if (!canUseCanvasPreprocessing()) {
    return source
  }

  try {
    const { img, revoke } = await loadImageElement(source)
    try {
      const srcW = img.naturalWidth || img.width
      const srcH = img.naturalHeight || img.height
      if (srcW <= 0 || srcH <= 0) return source

      const maxSide = 1800
      const minTargetWidth = 1000
      const pad = 24
      let scale = 1

      if (srcW < minTargetWidth) {
        scale = minTargetWidth / srcW
      }
      if (Math.max(srcW * scale, srcH * scale) > maxSide) {
        scale = maxSide / Math.max(srcW, srcH)
      }

      const drawWidth = Math.max(1, Math.round(srcW * scale))
      const drawHeight = Math.max(1, Math.round(srcH * scale))

      const canvas = document.createElement('canvas')
      canvas.width = drawWidth + pad * 2
      canvas.height = drawHeight + pad * 2
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return source

      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, pad, pad, drawWidth, drawHeight)

      // Read only the inner receipt region so the white quiet zone does not skew the histogram.
      const imageData = ctx.getImageData(pad, pad, drawWidth, drawHeight)
      const data = imageData.data
      const histogram = new Uint32Array(256)
      const pixelCount = drawWidth * drawHeight

      for (let i = 0; i < data.length; i += 4) {
        const lum = Math.round(0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!)
        data[i] = data[i + 1] = data[i + 2] = lum
        histogram[lum] = (histogram[lum] ?? 0) + 1
      }

      const lowTarget = Math.floor(pixelCount * 0.02)
      const highTarget = Math.floor(pixelCount * 0.98)
      let low = 0
      let high = 255
      let cumulative = 0

      for (let i = 0; i < 256; i++) {
        cumulative += histogram[i] ?? 0
        if (cumulative >= lowTarget) {
          low = i
          break
        }
      }

      cumulative = 0
      for (let i = 255; i >= 0; i--) {
        cumulative += histogram[i] ?? 0
        if (cumulative >= pixelCount - highTarget) {
          high = i
          break
        }
      }

      if (high - low < 200) {
        const span = Math.max(24, high - low)
        for (let i = 0; i < data.length; i += 4) {
          const stretched = Math.max(0, Math.min(255, Math.round(((data[i]! - low) / span) * 255)))
          data[i] = data[i + 1] = data[i + 2] = stretched
        }
        const sharpened = applyMildSharpen(imageData)
        ctx.putImageData(sharpened, pad, pad)
      } else {
        ctx.putImageData(imageData, pad, pad)
      }

      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
      return blob || source
    } finally {
      revoke()
    }
  } catch {
    return source
  }
}

// Recognise the combined text of one or more images, reusing a single worker.
export async function recognizeImages(
  images: (string | Blob)[],
  onProgress?: (progress: number) => void
): Promise<string> {
  if (images.length === 0) return ''
  const { createWorker } = await import('tesseract.js')
  let pageIndex = 0
  const worker = await createWorker(OCR_LANGS, 1, {
    logger: onProgress
      ? (m: { status: string, progress: number }) => {
          if (m.status === 'recognizing text') {
            onProgress((pageIndex + m.progress) / images.length)
          }
        }
      : undefined
  })
  try {
    if (typeof worker.setParameters === 'function') {
      await worker.setParameters({
        preserve_interword_spaces: '1'
      })
    }
    const texts: string[] = []
    for (let i = 0; i < images.length; i++) {
      pageIndex = i
      const { data } = await worker.recognize(images[i]!)
      texts.push(data.text || '')
    }
    return texts.join('\n')
  } finally {
    await worker.terminate()
  }
}

/**
 * Preprocesses a lottery ticket image for thermal-receipt legibility and runs local OCR.
 */
export async function recognizeTicketImage(
  image: string | Blob,
  onProgress?: (progress: number) => void
): Promise<string> {
  const prepared = await preprocessImageForOcr(image)
  return recognizeImages([prepared], onProgress)
}

export async function recognizeText(
  image: string | Blob,
  onProgress?: (progress: number) => void
): Promise<string> {
  return recognizeImages([image], onProgress)
}
