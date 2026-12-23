import { test } from '@japa/runner'
import { readFile } from 'node:fs/promises'

import {
  makeMarkerDecorative,
  makePinButton,
  pinInView,
  shouldRestorePinFocus,
} from '../../inertia/components/maps/pin_button.js'

/**
 * Saved pins on the map. MapLibre names every marker element "Map marker" and gives it no
 * role, so pins were unnamed to a screen reader and out of the keyboard's reach.
 */

const appRoot = new URL('../../', import.meta.url)
const read = (path: string) => readFile(new URL(path, appRoot), 'utf8')

/** A stand-in for a marker's element: its attributes, and its key listeners. */
function fakeElement() {
  const attributes = new Map<string, string>([['aria-label', 'Map marker']])
  const listeners = new Map<string, Set<(event: Event) => void>>()
  return {
    attributes,
    listeners,
    setAttribute: (name: string, value: string) => void attributes.set(name, value),
    removeAttribute: (name: string) => void attributes.delete(name),
    addEventListener: (type: string, listener: any) => {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(listener)
    },
    removeEventListener: (type: string, listener: any) =>
      void listeners.get(type)?.delete(listener),
    /** Dispatches a keydown and says whether a listener cancelled it. */
    press(key: string) {
      let prevented = false
      const event = { key, preventDefault: () => (prevented = true) } as unknown as Event
      for (const listener of listeners.get('keydown') ?? []) listener(event)
      return prevented
    },
    focus() {
      for (const listener of listeners.get('focus') ?? []) listener({} as Event)
    },
  }
}

test.group('Map pins: a saved pin is a button', () => {
  test('the pin is named after itself, in the tab order, and says whether it is selected', ({
    assert,
  }) => {
    const element = fakeElement()
    makePinButton(element as any, { name: 'Water cache', selected: false, onActivate() {} })
    assert.equal(element.attributes.get('role'), 'button')
    assert.equal(element.attributes.get('aria-label'), 'Water cache')
    assert.equal(element.attributes.get('tabindex'), '0')
    assert.equal(element.attributes.get('aria-pressed'), 'false')

    makePinButton(element as any, { name: 'Water cache', selected: true, onActivate() {} })
    assert.equal(element.attributes.get('aria-pressed'), 'true')
  })

  test('Enter and Space select the pin; other keys pass through to the map', ({ assert }) => {
    const element = fakeElement()
    let activations = 0
    const cleanup = makePinButton(element as any, {
      name: 'Trailhead',
      selected: false,
      onActivate: () => activations++,
    })

    assert.isTrue(element.press('Enter'))
    assert.isTrue(element.press(' '))
    assert.equal(activations, 2)
    // Arrow keys pan the map and +/- zoom it: the pin leaves them alone.
    assert.isFalse(element.press('ArrowLeft'))
    assert.isFalse(element.press('+'))
    assert.equal(activations, 2)

    cleanup()
    element.press('Enter')
    assert.equal(activations, 2)
    assert.equal(element.listeners.get('keydown')?.size, 0)
  })

  test('the fly-to crosshair is hidden instead of being one more "Map marker"', ({ assert }) => {
    const element = fakeElement()
    makeMarkerDecorative(element as any)
    assert.isFalse(element.attributes.has('aria-label'))
    assert.equal(element.attributes.get('aria-hidden'), 'true')
  })

  test('a pin the keyboard reaches tells the map, so it can come into view', ({ assert }) => {
    const element = fakeElement()
    let focused = 0
    const cleanup = makePinButton(element as any, {
      name: 'Far east',
      selected: false,
      onActivate() {},
      onFocus: () => focused++,
    })
    element.focus()
    assert.equal(focused, 1)

    cleanup()
    element.focus()
    assert.equal(focused, 1)
    assert.equal(element.listeners.get('focus')?.size, 0)

    // Without onFocus, focus does nothing.
    makePinButton(element as any, { name: 'Trailhead', selected: false, onActivate() {} })
    assert.doesNotThrow(() => element.focus())
  })

  test('a pin is in view only when all of it shows on the map', ({ assert }) => {
    const map = { width: 1440, height: 800 }
    assert.isTrue(pinInView({ x: 700, y: 400 }, map))
    // Past the right edge, as a pin far east of the view is.
    assert.isFalse(pinInView({ x: 3293, y: 400 }, map))
    assert.isFalse(pinInView({ x: -5, y: 400 }, map))
    // The tip is in the map but the pin above it is not, or the other way round.
    assert.isFalse(pinInView({ x: 700, y: 20 }, map))
    assert.isFalse(pinInView({ x: 700, y: 801 }, map))
    assert.isFalse(pinInView({ x: 1430, y: 400 }, map))
  })

  test('closing a pin gives focus back to it only when focus was dropped', ({ assert }) => {
    const body = {}
    const otherPin = {}
    // The popup's Close button had focus; removing it left focus on the body.
    assert.isTrue(shouldRestorePinFocus(true, false, body, body))
    assert.isTrue(shouldRestorePinFocus(true, false, null, body))
    // Another pin, or the map, took focus: it keeps it.
    assert.isFalse(shouldRestorePinFocus(true, false, otherPin, body))
    // Only a pin that was selected and no longer is.
    assert.isFalse(shouldRestorePinFocus(false, false, body, body))
    assert.isFalse(shouldRestorePinFocus(false, true, body, body))
    assert.isFalse(shouldRestorePinFocus(true, true, body, body))
  })

  test('the map draws saved pins through the pin button and keeps the click', async ({
    assert,
  }) => {
    const source = await read('inertia/components/maps/MapComponent.tsx')
    // The contract, not its spelling: saved pins are SavedPin, which hands MapLibre's marker
    // element to makePinButton, and the crosshair is decorative. That the pin button's effect
    // runs after react-map-gl's Marker sets MapLibre's generic name (a child's effect runs
    // first) is checked in a browser, not here.
    assert.include(source, '<SavedPin')
    const pin = source.slice(source.indexOf('function SavedPin('), source.indexOf('export default'))
    assert.include(pin, 'makePinButton(')
    assert.include(pin, 'getElement()')
    // A click still selects, and does not reach the map, which would drop a new pin.
    assert.include(pin, 'stopPropagation()')
    // Focus comes back to the pin when its popup closes, and a pin out of view comes into it.
    assert.include(pin, 'shouldRestorePinFocus(')
    assert.include(pin, 'pinInView(')
    assert.include(source, 'makeMarkerDecorative(')
  })

  test("Escape closes a pin's popup from inside it", async ({ assert }) => {
    // The popup took focus on its Close button but ignored Escape, which closes the pin form.
    // Checked in a browser too: Escape closes it and the pin has focus again.
    const popup = await read('inertia/components/maps/ViewMapMarkerPopup.tsx')
    assert.match(
      popup,
      /onKeyDown=\{\(e\) => \{\s*if \(e\.key !== 'Escape'\) return\s*e\.stopPropagation\(\)\s*onClose\(\)/
    )
  })
})
