export const SAFE_RASTER_IMAGE_DATA_URL_RE =
  /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i

/**
 * Validates that a value is a safe base64-encoded raster image data URL
 * (JPEG, PNG, or WebP). Rejects SVG, HTML, external URLs, javascript:, and blob: URLs.
 */
export const isSafeRasterImageDataUrl = (value: unknown): value is string => {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed) return false
  return SAFE_RASTER_IMAGE_DATA_URL_RE.test(trimmed)
}

/**
 * Returns the trimmed data URL if it is a safe raster image data URL,
 * or undefined otherwise.
 */
export const sanitizeRasterImageDataUrl = (value: unknown): string | undefined => {
  if (!isSafeRasterImageDataUrl(value)) return undefined
  return value.trim()
}
