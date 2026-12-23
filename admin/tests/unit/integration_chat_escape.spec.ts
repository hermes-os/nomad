import { test } from '@japa/runner'
import { readFile } from 'node:fs/promises'
import {
  drawerEscapeListener,
  escapeClosesDrawer,
} from '../../inertia/components/chat/escape_drawer.js'

/**
 * The chat's conversation drawer closes on Escape. A dialog opened on top of the chat (the
 * Knowledge Base, Nomad.md) handles the same key, so the drawer must leave that Escape alone,
 * or both close and focus does not go back to the button that opened the dialog.
 */

/** A stand-in for an element: `closest('[role="dialog"]')` answers the dialog it sits in. */
const inDialog = (dialog: object | null) => ({ closest: () => dialog })

test.group('Chat drawer | Escape', () => {
  const kbDialog = { name: 'Knowledge Base' }
  const chatModal = { name: 'ChatModal' }

  test('on /chat, Escape in the chat closes the drawer', ({ assert }) => {
    assert.isTrue(escapeClosesDrawer(inDialog(null), inDialog(null)))
  })

  test('on /chat, Escape in a dialog opened on top leaves the drawer', ({ assert }) => {
    assert.isFalse(escapeClosesDrawer(inDialog(kbDialog), inDialog(null)))
  })

  test('in ChatModal, Escape in the chat closes the drawer', ({ assert }) => {
    assert.isTrue(escapeClosesDrawer(inDialog(chatModal), inDialog(chatModal)))
  })

  test('in ChatModal, Escape in a dialog opened on top leaves the drawer', ({ assert }) => {
    assert.isFalse(escapeClosesDrawer(inDialog(kbDialog), inDialog(chatModal)))
  })

  test('the drawer listener asks the helper about the chat root', async ({ assert }) => {
    const source = await readFile(
      new URL('../../inertia/components/chat/index.tsx', import.meta.url),
      'utf8'
    )
    assert.match(source, /drawerEscapeListener\(\s*\(\) => rootRef\.current,/)
    assert.match(source, /<div\s+ref=\{rootRef\}/)
    // In the capture phase, ahead of ChatModal's Headless UI dialog, which listens in the bubble
    // phase on window and so would otherwise run first and close the whole modal.
    assert.include(source, "window.addEventListener('keydown', closeOnEscape, true)")
    assert.include(source, "window.removeEventListener('keydown', closeOnEscape, true)")
  })
})

/** A keydown stand-in that records whether its default was prevented. */
function keydown(key: string, target: object, defaultPrevented = false) {
  return {
    key,
    target,
    defaultPrevented,
    preventDefault() {
      this.defaultPrevented = true
    },
  }
}

test.group('Chat drawer | Escape listener', () => {
  const kbDialog = { name: 'Knowledge Base' }
  const chatModal = { name: 'ChatModal' }

  const listen = () => {
    const closed: string[] = []
    const listener = drawerEscapeListener(
      () => inDialog(chatModal),
      () => closed.push('drawer')
    )
    return { closed, listener }
  }

  test('in ChatModal, Escape in the chat closes the drawer and keeps the modal open', ({
    assert,
  }) => {
    // Headless UI's dialog skips a keydown whose default is prevented.
    const { closed, listener } = listen()
    const event = keydown('Escape', inDialog(chatModal))
    listener(event)
    assert.deepEqual(closed, ['drawer'])
    assert.isTrue(event.defaultPrevented)
  })

  test('Escape in a dialog opened on top is left to that dialog', ({ assert }) => {
    const { closed, listener } = listen()
    const event = keydown('Escape', inDialog(kbDialog))
    listener(event)
    assert.deepEqual(closed, [])
    assert.isFalse(event.defaultPrevented)
  })

  test('other keys, and an Escape already handled, are left alone', ({ assert }) => {
    const { closed, listener } = listen()
    const enter = keydown('Enter', inDialog(chatModal))
    listener(enter)
    listener(keydown('Escape', inDialog(chatModal), true))
    assert.deepEqual(closed, [])
    assert.isFalse(enter.defaultPrevented)
  })
})

test.group('Chat drawer | focus', () => {
  test('focus moves into the drawer as it opens, back to its opener as it closes', async ({
    assert,
  }) => {
    // The opener sits under the backdrop: left there, the next Tab went to the controls behind it.
    const source = await readFile(
      new URL('../../inertia/components/chat/index.tsx', import.meta.url),
      'utf8'
    )
    assert.include(
      source,
      "rootRef.current?.querySelector<HTMLElement>('#chat-sidebar button')?.focus()"
    )
    assert.include(source, 'drawerOpenerRef.current?.focus()')
    assert.match(
      source,
      /<button\s+ref=\{drawerOpenerRef\}[^>]*aria-label="Open conversation sidebar"/
    )
    // The main column is inert under the open drawer, so Tab stays in the drawer.
    assert.match(source, /min-w-0"\s+inert=\{isMobileSidebarOpen \|\| undefined\}/)
  })
})
