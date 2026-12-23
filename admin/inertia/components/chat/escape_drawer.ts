/** The part of an element the drawer check reads; a DOM Element has it. */
interface InDialog {
  closest(selector: string): unknown
}

/**
 * Whether an Escape closes the chat's conversation drawer. It does only when the key was
 * pressed where the chat itself is: inside no dialog on /chat, inside ChatModal's dialog in
 * the modal. An Escape that a dialog opened on top handles (the Knowledge Base, Nomad.md, a
 * confirmation) closes that dialog alone.
 */
export function escapeClosesDrawer(target: InDialog | null, root: InDialog | null): boolean {
  const dialogOf = (element: InDialog | null) => element?.closest?.('[role="dialog"]') ?? null
  return dialogOf(target) === dialogOf(root)
}

/** The part of a keydown event the drawer listener reads and acts on. */
interface EscapeEvent {
  key: string
  defaultPrevented: boolean
  target: unknown
  preventDefault(): void
}

/**
 * The drawer's window keydown listener, registered in the capture phase. In ChatModal the
 * modal's Headless UI dialog listens for Escape too, in the bubble phase, and closes the whole
 * modal; it skips a keydown whose default is prevented. So the drawer listener runs first and
 * prevents the default of the Escape it handles: the drawer closes and the modal stays open.
 * An Escape meant for a dialog opened on top is left alone, so that dialog still closes.
 */
export function drawerEscapeListener(root: () => InDialog | null, close: () => void) {
  return (event: EscapeEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    if (!escapeClosesDrawer(event.target as InDialog | null, root())) return
    event.preventDefault()
    close()
  }
}
