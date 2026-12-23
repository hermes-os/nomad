/** What saving a group of settings came to. */
export type SettingsSaveResult =
  /** Every setting was stored. */
  | { status: 'saved' }
  /** The server refused a value; `reason` is its explanation ('' when it gave none). */
  | { status: 'refused'; reason: string }
  /** A request failed and api.ts has already shown its error toast. */
  | { status: 'failed' }

/**
 * Saves `settings` one after another through `update` (api.updateSetting) and stops at the
 * first one that does not save, so a schedule is never reported saved after a failure.
 * api.updateSetting throws the server's reason when it refuses a value, and resolves undefined
 * for any other failure after showing the generic error toast itself.
 */
export async function saveSettingsInOrder(
  settings: ReadonlyArray<readonly [key: string, value: unknown]>,
  update: (key: string, value: unknown) => Promise<unknown>
): Promise<SettingsSaveResult> {
  for (const [key, value] of settings) {
    let response: unknown
    try {
      response = await update(key, value)
    } catch (error) {
      return { status: 'refused', reason: error instanceof Error ? error.message.trim() : '' }
    }
    if (response === undefined) return { status: 'failed' }
  }
  return { status: 'saved' }
}

/** The failure toast for a refusal: what failed, then the server's reason when it gave one. */
export function refusalToast(failure: string, reason: string) {
  return reason ? `${failure} ${reason}` : failure
}
