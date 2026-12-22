type FocusHandler = ((event: Event) => void) | undefined

// What had focus just before it first moved into each open dialog. Watched here
// rather than in Radix's open event, which is skipped when a box inside the
// dialog has autoFocus.
const openers = new WeakMap<Element, HTMLElement>()
if (typeof document !== "undefined")
  document.addEventListener(
    "focusout",
    ({ target, relatedTarget }) => {
      if (!(target instanceof HTMLElement) || !(relatedTarget instanceof Element)) return
      const dialog = relatedTarget.closest("[role=dialog],[role=alertdialog]")
      if (dialog && !dialog.contains(target) && !openers.has(dialog)) openers.set(dialog, target)
    },
    true,
  )

/**
 * Puts focus back on whatever opened a dialog when it closes. Radix does this
 * only for its own <Trigger>; every dialog here is opened by state, so closing
 * one dropped focus at the top of the page and a keyboard or screen-reader user
 * had to start again from there.
 */
export function returnFocus(onClose: FocusHandler) {
  return (event: Event) => {
    onClose?.(event)
    const opener = event.target instanceof Element ? openers.get(event.target) : undefined
    if (event.defaultPrevented || !opener?.isConnected) return
    event.preventDefault()
    opener.focus({ preventScroll: true })
  }
}
