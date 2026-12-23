/** The key press a pin's listener reads. */
type PinKeyEvent = { key: string; preventDefault(): void }

/**
 * The parts of a marker's DOM element these helpers touch. Written out rather than taken from
 * HTMLElement so the server-side tests, which have no DOM types, can pass a stand-in.
 */
export interface MarkerElement {
  setAttribute(name: string, value: string): void
  removeAttribute(name: string): void
  addEventListener(type: 'keydown', listener: (event: PinKeyEvent) => void): void
  addEventListener(type: 'focus', listener: () => void): void
  removeEventListener(type: 'keydown', listener: (event: PinKeyEvent) => void): void
  removeEventListener(type: 'focus', listener: () => void): void
}

export type PinButtonOptions = {
  /** The pin's name, which becomes the button's name. */
  name: string
  /** Whether the pin is the selected one. */
  selected: boolean
  /** Selects the pin, or clears the selection when it is the selected one. */
  onActivate: () => void
  /** Runs when the pin takes focus, so the map can bring a pin outside the view into it. */
  onFocus?: () => void
}

/**
 * Turns a saved pin's marker element into a button.
 *
 * MapLibre labels every marker element "Map marker" and gives it no role, so a screen reader
 * heard a row of identical names on elements that do nothing, and the keyboard could not reach
 * a pin at all. The element becomes a button named after the pin, in the tab order, that Enter
 * or Space selects as a click does. Returns the cleanup that removes its listeners.
 */
export function makePinButton(element: MarkerElement, options: PinButtonOptions): () => void {
  element.setAttribute('role', 'button')
  element.setAttribute('aria-label', options.name)
  element.setAttribute('aria-pressed', String(options.selected))
  element.setAttribute('tabindex', '0')

  const onKeyDown = (event: PinKeyEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    // Space would scroll the page, and Enter must not reach anything else.
    event.preventDefault()
    options.onActivate()
  }

  const onFocus = () => options.onFocus?.()

  element.addEventListener('keydown', onKeyDown)
  element.addEventListener('focus', onFocus)
  return () => {
    element.removeEventListener('keydown', onKeyDown)
    element.removeEventListener('focus', onFocus)
  }
}

/** The largest a pin draws (MarkerPin, selected), in pixels. */
const PIN_SIZE = { width: 42, height: 52 }

/**
 * Whether a pin whose bottom tip sits at `tip`, in the map's pixels, shows whole inside a map
 * `width` by `height`. Every saved pin is in the tab order, also those outside the view; one the
 * keyboard reaches there has to be brought in, or its focus ring is off the screen.
 */
export function pinInView(
  tip: { x: number; y: number },
  map: { width: number; height: number }
): boolean {
  return (
    tip.x - PIN_SIZE.width / 2 >= 0 &&
    tip.x + PIN_SIZE.width / 2 <= map.width &&
    tip.y - PIN_SIZE.height >= 0 &&
    tip.y <= map.height
  )
}

/**
 * Whether a pin that was just deselected takes focus back. Closing its popup removes the button
 * that had focus, which drops focus to the page body, and the next Tab would start from the top
 * of the page. Focus that went somewhere else, such as another pin or the map, stays there.
 */
export function shouldRestorePinFocus(
  wasSelected: boolean,
  selected: boolean,
  active: unknown,
  body: unknown
): boolean {
  return wasSelected && !selected && (!active || active === body)
}

/**
 * Hides a marker that only marks a spot, such as the fly-to crosshair, from assistive
 * technology: MapLibre's "Map marker" name on an element with no role is an error, and the
 * crosshair has nothing to say.
 */
export function makeMarkerDecorative(element: MarkerElement) {
  element.removeAttribute('aria-label')
  element.setAttribute('aria-hidden', 'true')
}
