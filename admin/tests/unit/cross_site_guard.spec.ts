import { test } from '@japa/runner'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { HttpContextFactory, RequestFactory, ResponseFactory } from '@adonisjs/core/factories/http'
import CrossSiteGuardMiddleware, {
  evaluateCrossSiteRequest,
  type CrossSiteRequestInput,
} from '#middleware/cross_site_guard_middleware'

// The guard replaces shield's CSRF token (which needs a session Nomad does not have). Browsers send
// Sec-Fetch-Site only to HTTPS and localhost; on a plain-HTTP LAN address Origin decides. Requests
// with neither header (curl, LAN scripts) stay allowed.

const LAN = { host: '192.168.1.5:8080', protocol: 'http', appUrl: 'http://192.168.1.5:8080' }

const decide = (input: CrossSiteRequestInput) => evaluateCrossSiteRequest(input).allowed

test.group('evaluateCrossSiteRequest', () => {
  test('reads are never rejected, whatever the site', ({ assert }) => {
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'get']) {
      assert.isTrue(
        decide({ method, secFetchSite: 'cross-site', origin: 'https://evil.example', ...LAN }),
        method
      )
    }
  })

  test('every other method is checked, not only the usual four', ({ assert }) => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'post', 'PROPFIND']) {
      assert.isFalse(decide({ method, origin: 'https://evil.example', ...LAN }), method)
    }
  })

  test('Sec-Fetch-Site same-origin or none passes, even when Origin differs from Host', ({
    assert,
  }) => {
    // Behind a reverse proxy that rewrites Host, the browser's origin is not the Host the app sees.
    assert.isTrue(
      decide({
        method: 'POST',
        secFetchSite: 'same-origin',
        origin: 'https://nomad.lan',
        host: 'localhost:8080',
      })
    )
    assert.isTrue(decide({ method: 'DELETE', secFetchSite: 'none', host: 'nomad:8080' }))
    assert.isTrue(decide({ method: 'POST', secFetchSite: ' Same-Origin ', ...LAN }))
  })

  test('Sec-Fetch-Site cross-site, same-site or anything unknown is rejected, whatever Origin says', ({
    assert,
  }) => {
    for (const secFetchSite of ['cross-site', 'same-site', 'bogus']) {
      assert.isFalse(
        decide({ method: 'POST', secFetchSite, origin: 'http://192.168.1.5:8080', ...LAN }),
        secFetchSite
      )
    }
    // same-site: another port on the appliance (Dozzle, a custom app) is another origin.
    assert.isFalse(
      decide({
        method: 'POST',
        secFetchSite: 'same-site',
        origin: 'http://192.168.1.5:9999',
        ...LAN,
      })
    )
  })

  test('a write with neither Sec-Fetch-Site nor Origin (curl, scripts) is allowed', ({
    assert,
  }) => {
    assert.isTrue(decide({ method: 'POST', ...LAN }))
    assert.isTrue(decide({ method: 'POST', origin: '  ', host: 'nomad:8080', appUrl: 'replaceme' }))
  })

  test('without Sec-Fetch-Site, an Origin equal to the request host passes', ({ assert }) => {
    assert.isTrue(decide({ method: 'POST', origin: 'http://192.168.1.5:8080', ...LAN }))
    assert.isTrue(decide({ method: 'POST', origin: 'HTTP://Box.LAN:8080', host: 'box.lan:8080' }))
    assert.isTrue(
      decide({ method: 'POST', origin: 'http://[fd00::5]:8080', host: '[FD00::5]:8080' })
    )
    // Default ports are implicit in Origin and normalised away on both sides.
    assert.isTrue(
      decide({ method: 'POST', origin: 'http://nomad.lan', host: 'nomad.lan:80', protocol: 'http' })
    )
    assert.isTrue(
      decide({
        method: 'POST',
        origin: 'https://nomad.lan',
        host: 'nomad.lan:443',
        protocol: 'https',
      })
    )
    assert.isTrue(decide({ method: 'POST', origin: 'https://nomad.lan', host: 'nomad.lan' }))
    // A trusted proxy chain: the first X-Forwarded-Host entry is the host the browser used.
    assert.isTrue(
      decide({ method: 'POST', origin: 'https://nomad.lan', host: 'nomad.lan, proxy.internal' })
    )
  })

  test('without Sec-Fetch-Site, the URL env also counts as this server', ({ assert }) => {
    // A proxy rewrote Host and forwarded nothing trusted, but the operator set URL.
    assert.isTrue(
      decide({
        method: 'POST',
        origin: 'https://nomad.lan',
        host: 'localhost:8080',
        appUrl: 'https://nomad.lan/',
      })
    )
  })

  test('without Sec-Fetch-Site, the X-Forwarded-Host a proxy adds also counts as this server', ({
    assert,
  }) => {
    // Apache's default: Host becomes the backend address, the browser's host moves to the header.
    const proxied = { host: '10.0.0.5:8080', protocol: 'http', forwardedHost: 'nomad.lan' }
    assert.isTrue(decide({ method: 'POST', origin: 'http://nomad.lan', ...proxied }))
    assert.isFalse(decide({ method: 'POST', origin: 'http://evil.example', ...proxied }))
    assert.isFalse(decide({ method: 'POST', origin: 'http://nomad.lan:8081', ...proxied }))
    // The first entry of a chain is the host the browser used; X-Forwarded-Proto sets its port.
    assert.isTrue(
      decide({
        method: 'POST',
        origin: 'https://nomad.lan',
        host: '10.0.0.5:8080',
        protocol: 'http',
        forwardedHost: 'nomad.lan, edge.internal',
        forwardedProto: 'https, http',
      })
    )
    assert.isFalse(
      decide({
        method: 'POST',
        origin: 'http://nomad.lan',
        host: '10.0.0.5:8080',
        forwardedHost: 'edge.internal, nomad.lan',
      })
    )
    // An empty or junk header adds nothing.
    for (const forwardedHost of [
      '',
      ' ',
      ',',
      'http://nomad.lan',
      'nomad.lan/x',
      'evil.example@nomad.lan',
      'nomad.lan?x',
    ]) {
      assert.isFalse(
        decide({
          method: 'POST',
          origin: 'http://nomad.lan',
          host: '10.0.0.5:8080',
          forwardedHost,
        }),
        forwardedHost
      )
    }
  })

  test('without Sec-Fetch-Site, a foreign, null, malformed or differently-ported Origin is rejected', ({
    assert,
  }) => {
    for (const origin of [
      'https://evil.example',
      'null',
      'garbage',
      'file://',
      'chrome-extension://192.168.1.5:8080',
      'http://192.168.1.5:9999',
      'https://192.168.1.5:8080.evil.example',
    ]) {
      assert.isFalse(decide({ method: 'POST', origin, ...LAN }), origin)
    }
    // A non-default port that happens to be the other scheme's default is still another origin.
    assert.isFalse(
      decide({
        method: 'POST',
        origin: 'http://nomad.lan:443',
        host: 'nomad.lan',
        protocol: 'http',
      })
    )
    // An unset or unparsable URL env never widens the match.
    for (const appUrl of [undefined, '', 'replaceme', 'evil.example']) {
      assert.isFalse(
        decide({ method: 'POST', origin: 'https://evil.example', host: 'nomad:8080', appUrl }),
        String(appUrl)
      )
    }
  })

  test('the decision carries a reason for the 403 body', ({ assert }) => {
    const decision = evaluateCrossSiteRequest({
      method: 'POST',
      origin: 'https://evil.example',
      ...LAN,
    })
    assert.isFalse(decision.allowed)
    assert.match((decision as { reason: string }).reason, /evil\.example/)
  })
})

/** A real Adonis HttpContext for a request with these headers from this peer address. */
function httpContext(
  method: string,
  url: string,
  headers: Record<string, string>,
  remoteAddress = '192.168.1.20'
) {
  const socket = new Socket()
  Object.defineProperty(socket, 'remoteAddress', { value: remoteAddress })
  const req = new IncomingMessage(socket)
  req.method = method
  req.url = url
  req.headers = headers
  const res = new ServerResponse(req)
  return new HttpContextFactory()
    .merge({
      request: new RequestFactory().merge({ req, res }).create(),
      response: new ResponseFactory().merge({ req, res }).create(),
    })
    .create()
}

/** Run the real middleware on a request with these headers from this peer address. */
async function runGuard(method: string, headers: Record<string, string>, remoteAddress: string) {
  const ctx = httpContext(method, '/api/system/settings', headers, remoteAddress)
  let reachedNext = false
  await new CrossSiteGuardMiddleware().handle(ctx, async () => {
    reachedNext = true
  })
  return { reachedNext, status: ctx.response.getStatus(), body: ctx.response.getBody() }
}

test.group('CrossSiteGuardMiddleware', () => {
  test('answers a cross-site write with 403 and a JSON message', async ({ assert }) => {
    const result = await runGuard(
      'POST',
      { host: '192.168.1.5:8080', origin: 'https://evil.example' },
      '192.168.1.20'
    )
    assert.isFalse(result.reachedNext)
    assert.equal(result.status, 403)
    assert.equal(result.body.success, false)
    assert.match(result.body.message, /another website/)
  })

  test('lets a same-host write and a header-less script through', async ({ assert }) => {
    const sameHost = await runGuard(
      'POST',
      { host: '192.168.1.5:8080', origin: 'http://192.168.1.5:8080' },
      '192.168.1.20'
    )
    assert.isTrue(sameHost.reachedNext)
    const script = await runGuard('DELETE', { host: '192.168.1.5:8080' }, '192.168.1.20')
    assert.isTrue(script.reachedNext)
  })

  test('lets writes through a LAN proxy that rewrites Host, and still refuses other sites', async ({
    assert,
  }) => {
    // The proxy is another container or LAN host, which trustProxy (loopback only) does not trust,
    // so request.host() is the backend address and only X-Forwarded-Host carries the browser's.
    const proxied = { 'host': '10.0.0.5:8080', 'x-forwarded-host': 'nomad.lan' }
    const own = await runGuard('POST', { ...proxied, origin: 'http://nomad.lan' }, '172.18.0.4')
    assert.isTrue(own.reachedNext)
    const foreign = await runGuard(
      'POST',
      { ...proxied, origin: 'http://evil.example' },
      '172.18.0.4'
    )
    assert.isFalse(foreign.reachedNext)
    assert.equal(foreign.status, 403)
  })
})

test.group('CORS config', () => {
  test('no other website is allowed to read API responses', async ({ assert }) => {
    const { default: corsConfig } = await import('#config/cors')
    const { default: CorsMiddleware } = await import('@adonisjs/cors/cors_middleware')
    for (const origin of ['https://evil.example', 'http://192.168.1.5:8080', '*', 'null']) {
      const ctx = httpContext('GET', '/api/system/debug-info', { host: '192.168.1.5:8080', origin })
      await new CorsMiddleware(corsConfig).handle(ctx, async () => {})
      assert.isUndefined(ctx.response.getHeader('access-control-allow-origin'), origin)
      assert.isUndefined(ctx.response.getHeader('access-control-allow-credentials'), origin)
    }
  })

  test('no preflight lets another website add X-Forwarded-Host to a write', async ({ assert }) => {
    // The guard takes X-Forwarded-Host as it comes because a page cannot send it cross-site
    // without a preflight that approves it. Neither CORS layer ever does.
    const { default: corsConfig } = await import('#config/cors')
    const { default: CorsMiddleware } = await import('@adonisjs/cors/cors_middleware')
    const { default: MapsCorsMiddleware } = await import('#middleware/maps_cors_middleware')
    const preflight = {
      'host': '192.168.1.5:8080',
      'origin': 'https://evil.example',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'x-forwarded-host',
    }
    const api = httpContext('OPTIONS', '/api/system/settings', preflight)
    await new MapsCorsMiddleware().handle(api, () =>
      new CorsMiddleware(corsConfig).handle(api, async () => {})
    )
    assert.isUndefined(api.response.getHeader('access-control-allow-origin'))
    assert.isUndefined(api.response.getHeader('access-control-allow-headers'))

    // Map assets answer preflights for anyone, but for reads and three caching headers only.
    const tiles = httpContext('OPTIONS', '/pmtiles/world.pmtiles', preflight)
    await new MapsCorsMiddleware().handle(tiles, async () => {})
    assert.equal(tiles.response.getHeader('access-control-allow-methods'), 'GET, HEAD, OPTIONS')
    assert.equal(
      tiles.response.getHeader('access-control-allow-headers'),
      'Range, If-None-Match, If-Match'
    )
  })
})
