import env from '#start/env'
import { isApiPath } from '#middleware/force_json_response_middleware'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { isIPv4, isIPv6 } from 'node:net'

/**
 * Answers 421 to a request whose Host, or X-Forwarded-Host when it is sent, is a name Nomad was
 * not told it is reached at.
 *
 * This closes DNS rebinding: a page on another website whose DNS name is re-pointed at the
 * appliance's LAN address is same-origin to the browser, so the cross-site guard and CORS let its
 * reads and writes through, and Nomad has no login behind them. Such a request still carries the
 * page's own name in Host, and that name is refused here.
 *
 * Accepted names need no setup on a LAN: IP literals, `localhost`, single-label names (`nomad`,
 * the `nomad_admin` container name), names under `.local`, `.lan` and `.home.arpa`, the host of
 * the URL env, and the names listed in NOMAD_ALLOWED_HOSTS (comma-separated, ports ignored; an
 * entry written as a URL counts by its host, and one that is not a host name is logged once).
 *
 * Registered as the first server middleware after the container bindings, so it covers every
 * request: API routes, Inertia pages, static files and unmatched paths.
 */

/** Suffixes of names that only a LAN resolver answers for. */
const LAN_SUFFIXES = ['.local', '.lan', '.home.arpa']

/** One DNS label: letters, digits, hyphens and underscores (Docker container names use them). */
const LABEL = /^[a-z0-9_-]+$/

/**
 * The lowercased host name of a `host[:port]` value as it appears in Host, X-Forwarded-Host, the
 * URL env's host or a NOMAD_ALLOWED_HOSTS entry, without the port and without one trailing dot. An
 * IPv6 literal keeps its brackets. Null for anything that is not a bare host and optional port.
 */
export function parseHostName(value: string | null | undefined): string | null {
  const trimmed = value?.trim().toLowerCase()
  if (!trimmed) return null

  const bracketed = trimmed.match(/^\[([^\]]+)\](?::\d{1,5})?$/)
  if (bracketed) {
    // A zone id (`fe80::1%eth0`, `%25` once URL-encoded) is not part of the address.
    const address = bracketed[1].replace(/%(25)?[a-z0-9_.-]+$/, '')
    return isIPv6(address) ? `[${address}]` : null
  }

  const plain = trimmed.match(/^([^:]+)(?::\d{1,5})?$/)
  if (!plain) return null
  const name = plain[1].endsWith('.') ? plain[1].slice(0, -1) : plain[1]
  if (!name || !name.split('.').every((label) => LABEL.test(label))) return null
  return name
}

/** True for a name accepted without being listed: an IP literal or a name only a LAN resolves. */
function isLanName(name: string): boolean {
  if (isIPv4(name)) return true
  if (name.startsWith('[')) return true // parseHostName only keeps brackets on a valid IPv6 address
  if (name === 'localhost' || !name.includes('.')) return true
  return LAN_SUFFIXES.some((suffix) => name.endsWith(suffix))
}

/** The host name of the URL env, or null when it is unset or not a URL. */
function appUrlHostName(appUrl: string | null | undefined): string | null {
  if (!appUrl) return null
  try {
    return parseHostName(new URL(appUrl).host)
  } catch {
    return null
  }
}

/** Quotes around a value, which compose keeps in `- NAME="value"`. */
const QUOTES = /^["']+|["']+$/g

/** A NOMAD_ALLOWED_HOSTS entry's host name, also when it is written as a URL like the URL env. */
function allowedHostName(entry: string): string | null {
  const bare = entry.replace(QUOTES, '')
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(bare)) return appUrlHostName(bare)
  return parseHostName(bare.endsWith('/') ? bare.slice(0, -1) : bare)
}

/**
 * The names in a NOMAD_ALLOWED_HOSTS value, separated by commas or spaces, and the entries that
 * are not a host name (a wildcard, say), which are ignored.
 */
export function readAllowedHosts(value: string | null | undefined): {
  names: string[]
  ignored: string[]
} {
  const names: string[] = []
  const ignored: string[] = []
  for (const entry of (value ?? '')
    .trim()
    .replace(QUOTES, '')
    .split(/[\s,]+/)) {
    if (!entry) continue
    const name = allowedHostName(entry)
    if (name) names.push(name)
    else ignored.push(entry)
  }
  return { names, ignored }
}

/** The names in a NOMAD_ALLOWED_HOSTS value. */
export function parseAllowedHosts(value: string | null | undefined): string[] {
  return readAllowedHosts(value).names
}

export interface HostCheckInput {
  /** The raw Host header. */
  host?: string | null
  /** The raw X-Forwarded-Host header, whoever sent it. A proxy chain lists one name per hop. */
  forwardedHost?: string | null
  /** The URL env. */
  appUrl?: string | null
  /** The NOMAD_ALLOWED_HOSTS env. */
  allowedHosts?: string | null
}

export type HostDecision = { allowed: true } | { allowed: false; refused: string }

/** What a refusal reports when the request sent no Host at all. */
const NO_HOST = '(none)'

/**
 * The name to report for a refused header value: its host name when it has one, so every port of
 * a name is reported (and logged) as one, else a short, single-line copy of the value.
 */
function shown(value: string | null | undefined): string {
  const name = parseHostName(value)
  if (name) return name
  // Control characters dropped, so the value cannot break a log line.
  const text = [...(value ?? '')]
    .filter((c) => c.charCodeAt(0) > 0x1f && c.charCodeAt(0) !== 0x7f)
    .join('')
    .trim()
  if (!text) return NO_HOST
  return text.length > 100 ? `${text.slice(0, 100)}...` : text
}

export function evaluateHost(input: HostCheckInput): HostDecision {
  const listed = new Set(parseAllowedHosts(input.allowedHosts))
  const urlHost = appUrlHostName(input.appUrl)
  if (urlHost) listed.add(urlHost)

  const accepted = (value: string) => {
    const name = parseHostName(value)
    return name !== null && (isLanName(name) || listed.has(name))
  }

  // An absent Host is refused: every HTTP/1.1 client sends one.
  if (!input.host || !accepted(input.host)) return { allowed: false, refused: shown(input.host) }

  // Every hop of a forwarded chain must be accepted. A header that is sent empty says nothing.
  if (input.forwardedHost?.trim()) {
    for (const entry of input.forwardedHost.split(',')) {
      if (!accepted(entry)) return { allowed: false, refused: shown(entry) }
    }
  }
  return { allowed: true }
}

/** The text of a 421 answer for this refused name. */
export function refusalMessage(refused: string): string {
  if (refused === NO_HOST) {
    return 'Nomad refused this request because it named no host (the Host header is missing).'
  }
  return (
    `Nomad does not answer to the name ${refused}. Open it at its IP address, or add this name ` +
    `to NOMAD_ALLOWED_HOSTS in the admin service of compose.yml, then recreate the admin ` +
    `(docker compose up -d admin in the install folder).`
  )
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

/** Names already logged, so a refusal is logged once per name rather than on every request. */
const loggedNames = new Set<string>()
/** Ignored NOMAD_ALLOWED_HOSTS entries already logged. The env value bounds this set. */
const loggedIgnoredEntries = new Set<string>()
/** Past this many names, refusals are no longer logged, so neither memory nor the log grows. */
const MAX_LOGGED_NAMES = 256

export default class HostGuardMiddleware {
  async handle({ request, response, logger }: HttpContext, next: NextFn) {
    const allowedHosts = env.get('NOMAD_ALLOWED_HOSTS')
    // Said once, so an operator who wrote a name in a form the guard cannot read sees why it is
    // still refused.
    for (const entry of readAllowedHosts(allowedHosts).ignored) {
      if (loggedIgnoredEntries.has(entry)) continue
      loggedIgnoredEntries.add(entry)
      logger.warn(
        `NOMAD_ALLOWED_HOSTS entry "${shown(entry)}" is not a host name and is ignored: write each name in full, such as nomad.example.com, separated by commas. Wildcards are not supported.`
      )
    }

    const decision = evaluateHost({
      host: request.header('host'),
      forwardedHost: request.header('x-forwarded-host'),
      appUrl: env.get('URL'),
      allowedHosts,
    })
    if (decision.allowed) return next()

    if (!loggedNames.has(decision.refused) && loggedNames.size <= MAX_LOGGED_NAMES) {
      if (loggedNames.size === MAX_LOGGED_NAMES) {
        // One line, then silence: a client sending a new name on every request cannot flood the log.
        logger.warn(
          `Refused requests for more than ${MAX_LOGGED_NAMES} host names (421). Further refused names are not logged until Nomad restarts.`
        )
      } else if (decision.refused === NO_HOST) {
        logger.warn('Refused requests that named no host (421). Later ones are not logged.')
      } else {
        logger.warn(
          `Refused requests for the host name ${decision.refused} (421). List it in NOMAD_ALLOWED_HOSTS if Nomad should answer to it. Later refusals of this name are not logged.`
        )
      }
      // Holds at most MAX_LOGGED_NAMES + 1 names: the last one only marks the overflow as logged.
      loggedNames.add(decision.refused)
    }

    const message = refusalMessage(decision.refused)
    response.status(421)
    if (isApiPath(request.url()) || request.accepts(['html', 'json']) === 'json') {
      return response.send({ message })
    }
    response.header('content-type', 'text/html; charset=utf-8')
    return response.send(
      `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>Unknown host name</title></head>` +
        `<body><h1>Unknown host name</h1><p>${escapeHtml(message)}</p></body></html>\n`
    )
  }
}
