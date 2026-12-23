import env from '#start/env'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/**
 * Rejects state-changing requests that a browser sent from another website.
 *
 * Nomad has no login, so shield's CSRF token (which needs a session) does not apply and
 * config/shield.ts leaves it off. Without a check, any web page a LAN user opens could drive every
 * write route: a hidden form submission is a browser "simple request" that needs no CORS preflight
 * and arrives from the user's own LAN position.
 *
 * Browsers send `Sec-Fetch-Site` only to potentially trustworthy URLs (HTTPS or localhost). On a
 * plain-HTTP LAN address the `Origin` header, which browsers send with every cross-site write, is
 * the protection. Requests that carry neither header (curl, scripts, other LAN services) are
 * allowed: a scriptable API on the LAN is a supported use.
 *
 * Registered as server middleware so unmatched routes and static files are covered as well as the
 * API, and nothing is exempt.
 */

/** Methods that must not change state. Every other method is checked. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export interface CrossSiteRequestInput {
  method: string
  secFetchSite?: string | null
  origin?: string | null
  /** `request.host()`: the Host header, or X-Forwarded-Host from a trusted proxy (`trustProxy`). */
  host?: string | null
  /** `request.protocol()`, under the same trust rule. Decides which port `host` leaves implicit. */
  protocol?: string | null
  /**
   * The raw X-Forwarded-Host and X-Forwarded-Proto headers, whoever sent them. A reverse proxy that
   * rewrites Host (Apache's default) puts the address the browser used there, and it reaches the
   * admin over the Docker bridge or the LAN, which `trustProxy` does not trust. Taking the header as
   * it comes cannot let another website through: a page can only add it to a cross-site request
   * after a CORS preflight, and config/cors.ts approves none. A client that is not a browser can
   * send it, but such a client can also leave Origin out, and that is allowed anyway.
   */
  forwardedHost?: string | null
  forwardedProto?: string | null
  /** The URL env: the address the operator told Nomad it is reached at. May be unset or unparsable. */
  appUrl?: string | null
}

export type CrossSiteDecision = { allowed: true } | { allowed: false; reason: string }

/**
 * Lowercased `host[:port]` of an http(s) URL with the scheme's default port dropped, as a browser
 * writes it in `Origin`. Null for anything else: `null`, junk, other schemes.
 */
function webHost(value: string | null | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.host.toLowerCase() || null
  } catch {
    return null
  }
}

/** The request's own `host[:port]`, normalised like an origin for the scheme it arrived on. */
function requestHost(host: string | null | undefined, protocol: string | null | undefined) {
  // A chain of proxies appends to X-Forwarded-Host; the first entry is the host the client used.
  const first = host?.split(',')[0]?.trim()
  // A bare host[:port] only: a path, query or user part would be dropped by the URL parser below.
  if (!first || /[/?#@\\]/.test(first)) return null
  const scheme = protocol?.split(',')[0]?.trim().toLowerCase().replace(/:$/, '')
  return webHost(`${scheme === 'https' ? 'https' : 'http'}://${first}`)
}

export function evaluateCrossSiteRequest(input: CrossSiteRequestInput): CrossSiteDecision {
  if (SAFE_METHODS.has(input.method.toUpperCase())) return { allowed: true }

  const site = input.secFetchSite?.trim().toLowerCase()
  if (site) {
    if (site === 'same-origin' || site === 'none') return { allowed: true }
    // `same-site` is still another origin: another port on this host (Dozzle, a custom app) or a
    // sibling subdomain.
    return { allowed: false, reason: `Sec-Fetch-Site is ${site}` }
  }

  // No Sec-Fetch-Site: a plain-HTTP LAN address, an older browser, or not a browser at all.
  // Browsers send Origin with every cross-site write, so a request without one is allowed.
  const origin = input.origin?.trim()
  if (!origin) return { allowed: true }

  // `Origin: null` (sandboxed frame, file:// page, cross-site redirect) never matches.
  const originHost = webHost(origin)
  if (originHost) {
    const ownHosts = [
      requestHost(input.host, input.protocol),
      requestHost(input.forwardedHost, input.forwardedProto ?? input.protocol),
      webHost(input.appUrl),
    ]
    if (ownHosts.includes(originHost)) return { allowed: true }
  }
  return { allowed: false, reason: `Origin ${origin} is not this server` }
}

export default class CrossSiteGuardMiddleware {
  async handle({ request, response, logger }: HttpContext, next: NextFn) {
    const decision = evaluateCrossSiteRequest({
      method: request.method(),
      secFetchSite: request.header('sec-fetch-site'),
      origin: request.header('origin'),
      host: request.host(),
      protocol: request.protocol(),
      forwardedHost: request.header('x-forwarded-host'),
      forwardedProto: request.header('x-forwarded-proto'),
      appUrl: env.get('URL'),
    })
    if (decision.allowed) return next()

    logger.warn(`Rejected cross-site ${request.method()} ${request.url()}: ${decision.reason}`)
    return response.status(403).send({
      success: false,
      message: `Request rejected: it was sent from another website (${decision.reason}). Open Nomad at its own address, or set URL to the address you use.`,
    })
  }
}
