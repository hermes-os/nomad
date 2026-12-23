/**
 * Sending the requests the wizard fires on Complete Setup, and reading their outcomes.
 *
 * None of the API helpers throws for an ordinary failure: the catchInternal-wrapped
 * ones resolve to undefined, installService resolves to `{ success: false, message }`
 * on a refused install, and the download endpoints answer `{ message }` for a queued
 * job. So the results have to be read, not assumed; a genuine rejection counts as a
 * failure too.
 */
export interface SetupRequest {
  /** Stable identity across presses of Complete Setup, e.g. `map:california`. */
  key: string
  /** What was requested, as shown to the user (e.g. "Map region: California"). */
  item: string
  run: () => Promise<unknown>
}

export interface SetupFailure {
  key: string
  item: string
  message: string
}

export const SETUP_REQUEST_FAILED = 'The appliance did not accept this request.'

function failureMessage(result: PromiseSettledResult<unknown>): string | null {
  if (result.status === 'rejected') {
    const reason: unknown = result.reason
    return reason instanceof Error && reason.message ? reason.message : SETUP_REQUEST_FAILED
  }
  const value = result.value
  if (value === undefined || value === null) return SETUP_REQUEST_FAILED
  if (typeof value === 'object' && 'success' in value && value.success === false) {
    const message = 'message' in value ? value.message : undefined
    return typeof message === 'string' && message ? message : SETUP_REQUEST_FAILED
  }
  return null
}

/**
 * Sends, in parallel, the requests whose key is not in `accepted`, adds the keys of
 * those the appliance accepted, and returns the ones that failed in request order
 * (empty when all were accepted).
 *
 * Remembering accepted keys makes a second press of Complete Setup after a partial
 * failure re-send only what failed. Re-sending an accepted install or download would
 * come back refused ("already in progress", "already installed") and be listed as a
 * failure although it is running, so the wizard could never finish.
 */
export async function sendSetupRequests(
  requests: ReadonlyArray<SetupRequest>,
  accepted: Set<string>
): Promise<SetupFailure[]> {
  const pending = requests.filter((request) => !accepted.has(request.key))
  const results = await Promise.allSettled(pending.map(async (request) => request.run()))
  const failures: SetupFailure[] = []
  pending.forEach(({ key, item }, i) => {
    const message = failureMessage(results[i])
    if (message === null) accepted.add(key)
    else failures.push({ key, item, message })
  })
  return failures
}
