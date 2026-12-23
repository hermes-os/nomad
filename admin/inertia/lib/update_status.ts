import type { SystemUpdateStatus } from '../../types/system.js'

/**
 * The updater keeps a failed run's 'error' status until the next request arrives. It reads
 * requests once a second and the page polls every two, so the first poll after Start Update
 * can still read the last run's error. That error is recognised by its timestamp, read just
 * before the request was sent, and ignored until the updater writes a status of its own.
 */
export function leftoverErrorTimestamp(status: SystemUpdateStatus | undefined): string | null {
  return status?.stage === 'error' ? status.timestamp : null
}

/**
 * What the progress view shows from Start Update until the updater writes a status of its own.
 * It replaces the last run's status, which would otherwise show that run's failure until then.
 * Its empty timestamp never matches a leftover error.
 */
export const STARTING_STATUS: SystemUpdateStatus = {
  stage: 'starting',
  progress: 0,
  message: 'Sending the update request.',
  timestamp: '',
}

/** Whether a polled status is the leftover error from before this update was requested. */
export function isLeftoverError(status: SystemUpdateStatus, leftover: string | null): boolean {
  return leftover !== null && status.stage === 'error' && status.timestamp === leftover
}
