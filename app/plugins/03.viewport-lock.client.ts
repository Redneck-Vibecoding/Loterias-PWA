export function registerViewportZoomLock(targetDocument: Document = document): () => void {
  const preventGesture = (event: Event): void => {
    event.preventDefault()
  }

  const preventMultiTouch = (event: Event): void => {
    if ('touches' in event && (event as TouchEvent).touches.length > 1) {
      event.preventDefault()
    }
  }

  const options: AddEventListenerOptions = { passive: false }

  targetDocument.addEventListener('gesturestart', preventGesture, options)
  targetDocument.addEventListener('gesturechange', preventGesture, options)
  targetDocument.addEventListener('gestureend', preventGesture, options)
  targetDocument.addEventListener('touchstart', preventMultiTouch, options)
  targetDocument.addEventListener('touchmove', preventMultiTouch, options)

  return () => {
    targetDocument.removeEventListener('gesturestart', preventGesture, options)
    targetDocument.removeEventListener('gesturechange', preventGesture, options)
    targetDocument.removeEventListener('gestureend', preventGesture, options)
    targetDocument.removeEventListener('touchstart', preventMultiTouch, options)
    targetDocument.removeEventListener('touchmove', preventMultiTouch, options)
  }
}

export default defineNuxtPlugin(() => {
  if (!import.meta.client) return
  registerViewportZoomLock(document)
})
