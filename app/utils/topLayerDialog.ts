let supportsDisplayTransition: boolean | undefined

export function resetTopLayerSupportCache(): void {
  supportsDisplayTransition = undefined
}

export function canTransitionDisplay(): boolean {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition
  if (typeof window === 'undefined' || typeof document === 'undefined' || !document.body) {
    return false
  }
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete')) {
    supportsDisplayTransition = false
    return false
  }

  const probe = document.createElement('div')
  // Intentionally use shorthand with allow-discrete so browsers without discrete display
  // transitions drop the declaration and switch to display: none immediately.
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;'
  document.body.appendChild(probe)
  const initialDisplay = getComputedStyle(probe).display
  probe.style.display = 'none'
  supportsDisplayTransition = initialDisplay === 'block' && getComputedStyle(probe).display === 'block'
  probe.remove()
  return supportsDisplayTransition
}

export function supportsTopLayerExit(): boolean {
  return Boolean(
    typeof window !== 'undefined'
    && window.CSS?.supports?.('overlay', 'auto')
    && canTransitionDisplay()
  )
}

export function supportsDialogClosedBy(): boolean {
  return typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype
}

export function isPointerOutsideDialog(
  point: { clientX: number, clientY: number },
  dialog: HTMLDialogElement
): boolean {
  const rect = dialog.getBoundingClientRect()
  if (rect.width === 0 && rect.height === 0) return false
  return (
    point.clientX < rect.left
    || point.clientX > rect.right
    || point.clientY < rect.top
    || point.clientY > rect.bottom
  )
}

export async function closeTopLayerDialog(dialog: HTMLDialogElement): Promise<void> {
  if (!dialog.open) return

  if (!supportsTopLayerExit()) {
    if (dialog.hasAttribute('data-closing')) return
    dialog.setAttribute('data-closing', '')
    const animations = typeof dialog.getAnimations === 'function'
      ? dialog.getAnimations({ subtree: true })
      : []

    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map(animation => animation.finished)),
        new Promise<void>(resolve => setTimeout(resolve, 2000))
      ])
    }

    if (!dialog.hasAttribute('data-closing')) return
    dialog.removeAttribute('data-closing')
  }

  if (dialog.open && typeof dialog.close === 'function') {
    dialog.close()
  }
}
