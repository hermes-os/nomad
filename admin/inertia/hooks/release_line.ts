// No imports on purpose: tests/unit/whats_new_release_line.spec.ts loads this file, which
// puts it in the server typecheck, where the client's `~` alias and DOM globals do not exist.

/**
 * The major.minor release line of a version ("1.34.2" -> "1.34"). Null for versions
 * that name no release: the dev server's "dev", and the "0.0.0" placeholder
 * SystemService.getAppVersion reports when version.json cannot be read.
 */
export function releaseLine(version: string | undefined | null): string | null {
  const match = (version ?? '').match(/^(\d+)\.(\d+)/)
  if (!match || (match[1] === '0' && match[2] === '0')) return null
  return `${match[1]}.${match[2]}`
}
