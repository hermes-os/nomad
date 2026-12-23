import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import env from '#start/env'
import { IncomingMessage, ServerResponse, createServer, request, type Server } from 'node:http'
import { Socket, type AddressInfo } from 'node:net'
import { HttpContextFactory, RequestFactory, ResponseFactory } from '@adonisjs/core/factories/http'
import HostGuardMiddleware, {
  evaluateHost,
  parseAllowedHosts,
  parseHostName,
  readAllowedHosts,
  refusalMessage,
  type HostCheckInput,
} from '#middleware/host_guard_middleware'

// DNS rebinding (#30): a page on another website whose name is re-pointed at the appliance is
// same-origin to the browser, so only the Host it sends gives it away. Names a LAN uses without
// setup pass; any other name needs the URL env or NOMAD_ALLOWED_HOSTS.

const APP_URL = 'http://192.168.1.5:8080'
const allowed = (input: HostCheckInput) => evaluateHost({ appUrl: APP_URL, ...input }).allowed

test.group('evaluateHost', () => {
  test('accepts IP literals, with or without a port', ({ assert }) => {
    for (const host of [
      '192.168.1.5',
      '192.168.1.5:8080',
      '10.0.0.7:80',
      '127.0.0.1:8080',
      '[::1]',
      '[::1]:8080',
      '[fe80::1%25eth0]:8080',
      '[2001:db8::5]:8080',
    ]) {
      assert.isTrue(allowed({ host }), host)
    }
  })

  test('accepts localhost, single-label names and the LAN suffixes, in any case', ({ assert }) => {
    for (const host of [
      'localhost',
      'localhost:8080',
      'LocalHost:3333',
      'nomad',
      'nomad_admin:8080', // the healthcheck and sibling containers by container name
      'nomad.',
      'nomad.local',
      'Nomad.LOCAL:8080',
      'box.lan',
      'nomad.home.arpa:8080',
      'a.b.home.arpa',
    ]) {
      assert.isTrue(allowed({ host }), host)
    }
  })

  test('refuses a public name, a name that only ends like a LAN suffix, and junk', ({ assert }) => {
    for (const host of [
      'rebind.example.com',
      'rebind.example.com:8080',
      'rebind.examplelocal',
      'evil.mylan',
      'x.myhome.arpa',
      'local.example.com',
      'nomad.local.example.com',
      '::1', // an IPv6 literal must be bracketed
      '[not-an-ip]:8080',
      '192.168.1.5:8080/path',
      'user@192.168.1.5',
      'a..lan',
      '.lan',
      'nomad.local:port',
      '',
      '   ',
    ]) {
      assert.isFalse(allowed({ host }), JSON.stringify(host))
    }
  })

  test('refuses a request without a Host header', ({ assert }) => {
    assert.isFalse(allowed({}))
    assert.isFalse(allowed({ host: null }))
    assert.deepEqual(evaluateHost({ host: undefined }), { allowed: false, refused: '(none)' })
  })

  test('accepts the host of the URL env, whatever its port or case', ({ assert }) => {
    const appUrl = 'https://Nomad.Example.org:8443/'
    for (const host of ['nomad.example.org', 'noMAD.example.ORG:8443', 'nomad.example.org:80']) {
      assert.isTrue(evaluateHost({ host, appUrl }).allowed, host)
    }
    assert.isFalse(evaluateHost({ host: 'other.example.org', appUrl }).allowed)
    // An unset or unparsable URL adds nothing and breaks nothing.
    assert.isFalse(evaluateHost({ host: 'nomad.example.org', appUrl: 'replaceme' }).allowed)
    assert.isTrue(evaluateHost({ host: 'nomad.local', appUrl: null }).allowed)
  })

  test('accepts NOMAD_ALLOWED_HOSTS entries, with spaces, case and ports ignored', ({ assert }) => {
    const allowedHosts = ' Nomad.Example.com , files.example.net:8443,,[2001:db8::1]:80, bad/entry '
    assert.deepEqual(parseAllowedHosts(allowedHosts), [
      'nomad.example.com',
      'files.example.net',
      '[2001:db8::1]',
    ])
    for (const host of ['nomad.example.com', 'noMAD.EXAMPLE.COM:8080', 'files.example.net']) {
      assert.isTrue(allowed({ host, allowedHosts }), host)
    }
    assert.isFalse(allowed({ host: 'sub.nomad.example.com', allowedHosts }))
    assert.isFalse(allowed({ host: 'rebind.example.com', allowedHosts }))
    assert.isFalse(allowed({ host: 'rebind.example.com', allowedHosts: '' }))
  })

  // The URL line beside it in compose.yml is a URL, and compose keeps quotes in `- NAME="value"`.
  test('reads NOMAD_ALLOWED_HOSTS entries written as URLs, in quotes or space-separated', ({
    assert,
  }) => {
    for (const value of [
      'https://nomad.example.com',
      'http://Nomad.Example.com:8443/',
      '"nomad.example.com"',
      "'nomad.example.com'",
      'nomad.example.com/',
      '"nomad.example.com,other.example.com"',
      'other.example.com nomad.example.com',
    ]) {
      assert.include(parseAllowedHosts(value), 'nomad.example.com', value)
      assert.deepEqual(readAllowedHosts(value).ignored, [], value)
      assert.isTrue(allowed({ host: 'nomad.example.com', allowedHosts: value }), value)
    }
  })

  test('reports the NOMAD_ALLOWED_HOSTS entries it cannot read as a host name', ({ assert }) => {
    assert.deepEqual(readAllowedHosts('*.example.com, nomad.example.com, bad/entry'), {
      names: ['nomad.example.com'],
      ignored: ['*.example.com', 'bad/entry'],
    })
    assert.deepEqual(readAllowedHosts('https://*.example.com').ignored, ['https://*.example.com'])
    assert.deepEqual(readAllowedHosts(undefined), { names: [], ignored: [] })
  })

  test('checks X-Forwarded-Host too, every hop of it, when it is sent', ({ assert }) => {
    const host = '192.168.1.5:8080'
    assert.isTrue(allowed({ host, forwardedHost: 'nomad.lan' }))
    assert.isTrue(allowed({ host, forwardedHost: 'nomad.lan, nomad_admin:8080' }))
    assert.isTrue(allowed({ host, forwardedHost: '' }))
    assert.deepEqual(evaluateHost({ host, forwardedHost: 'rebind.example.com', appUrl: APP_URL }), {
      allowed: false,
      refused: 'rebind.example.com',
    })
    assert.isFalse(allowed({ host, forwardedHost: 'nomad.lan, rebind.example.com' }))
    // A proxy name the operator listed passes.
    assert.isTrue(
      allowed({ host, forwardedHost: 'nomad.example.com', allowedHosts: 'nomad.example.com' })
    )
    // Host is checked whatever X-Forwarded-Host says.
    assert.isFalse(allowed({ host: 'rebind.example.com', forwardedHost: 'localhost' }))
  })

  test('parseHostName keeps brackets on IPv6 and drops the port and a trailing dot', ({
    assert,
  }) => {
    assert.equal(parseHostName('[::1]:8080'), '[::1]')
    assert.equal(parseHostName('Nomad.Local.:8080'), 'nomad.local')
    assert.isNull(parseHostName('[::g]'))
  })
})

/** A real Adonis HttpContext for a request to `url` with these headers. */
function httpContext(url: string, headers: Record<string, string>) {
  const req = new IncomingMessage(new Socket())
  req.method = 'GET'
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

async function runGuard(url: string, headers: Record<string, string>) {
  const ctx = httpContext(url, headers)
  const warnings: string[] = []
  ctx.logger = { warn: (message: string) => warnings.push(message) } as any
  let reachedNext = false
  await new HostGuardMiddleware().handle(ctx, async () => {
    reachedNext = true
  })
  return {
    reachedNext,
    warnings,
    status: ctx.response.getStatus(),
    body: ctx.response.getBody(),
    type: String(ctx.response.getHeader('content-type') ?? ''),
  }
}

test.group('refusalMessage', () => {
  // NOMAD_ALLOWED_HOSTS holds only the extra names, and the admin reads it when it starts.
  test('tells how to add a refused name and that the admin must be recreated', ({ assert }) => {
    assert.equal(
      refusalMessage('proxy.example.com'),
      'Nomad does not answer to the name proxy.example.com. Open it at its IP address, or add ' +
        'this name to NOMAD_ALLOWED_HOSTS in the admin service of compose.yml, then recreate the ' +
        'admin (docker compose up -d admin in the install folder).'
    )
  })

  test('says a request named no host, with no advice about names', ({ assert }) => {
    const message = refusalMessage('(none)')
    assert.include(message, 'named no host')
    assert.notInclude(message, 'NOMAD_ALLOWED_HOSTS')
  })
})

test.group('HostGuardMiddleware', (group) => {
  const savedAllowedHosts = env.get('NOMAD_ALLOWED_HOSTS')
  group.each.teardown(() => {
    env.set('NOMAD_ALLOWED_HOSTS', savedAllowedHosts ?? '')
  })

  // Runs first in this group: no earlier request has logged a missing Host.
  test('says a request named no host instead of naming one', async ({ assert }) => {
    const result = await runGuard('/api/health', {})
    assert.equal(result.status, 421)
    assert.include(result.body.message, 'named no host')
    assert.deepEqual(result.warnings, [
      'Refused requests that named no host (421). Later ones are not logged.',
    ])
  })

  test('logs each NOMAD_ALLOWED_HOSTS entry it ignores, once', async ({ assert }) => {
    env.set('NOMAD_ALLOWED_HOSTS', 'ignored-check.example.com, *.ignored-check.example.com')
    const first = await runGuard('/api/health', { host: 'ignored-check.example.com' })
    const second = await runGuard('/api/health', { host: 'ignored-check.example.com' })
    assert.isTrue(first.reachedNext)
    assert.deepEqual(first.warnings, [
      'NOMAD_ALLOWED_HOSTS entry "*.ignored-check.example.com" is not a host name and is ignored: ' +
        'write each name in full, such as nomad.example.com, separated by commas. Wildcards are ' +
        'not supported.',
    ])
    assert.lengthOf(second.warnings, 0)
  })

  test('lets an accepted name through', async ({ assert }) => {
    const result = await runGuard('/api/health', { host: 'localhost:8080' })
    assert.isTrue(result.reachedNext)
  })

  test('answers 421 with a JSON message on /api and to a client that accepts JSON', async ({
    assert,
  }) => {
    for (const [url, accept] of [
      ['/api/system/info', 'text/html'],
      ['/settings', 'application/json'],
    ]) {
      const result = await runGuard(url, { host: 'json-check.example.com', accept })
      assert.isFalse(result.reachedNext, url)
      assert.equal(result.status, 421, url)
      assert.deepEqual(Object.keys(result.body), ['message'], url)
      assert.include(result.body.message, 'json-check.example.com', url)
      assert.include(result.body.message, 'NOMAD_ALLOWED_HOSTS in the admin service', url)
    }
  })

  test('answers 421 with a small HTML page to a browser page load', async ({ assert }) => {
    const result = await runGuard('/home', {
      host: '<b>html-check.example.com</b>',
      accept: 'text/html,application/xhtml+xml',
    })
    assert.equal(result.status, 421)
    // Not a valid host name, but it is still named, escaped.
    assert.isString(result.body)
    assert.include(result.body, '&#60;b&#62;html-check.example.com&#60;/b&#62;')
    assert.notInclude(result.body, '<b>')
    assert.include(result.body, 'NOMAD_ALLOWED_HOSTS')
    assert.include(result.type, 'text/html')
  })

  test('refuses an X-Forwarded-Host that is not accepted while Host is fine', async ({
    assert,
  }) => {
    const result = await runGuard('/api/health', {
      'host': '192.168.1.5:8080',
      'x-forwarded-host': 'forwarded-check.example.com',
    })
    assert.isFalse(result.reachedNext)
    assert.equal(result.status, 421)
    assert.include(result.body.message, 'forwarded-check.example.com')
  })

  test('reads NOMAD_ALLOWED_HOSTS from the env service on each request', async ({ assert }) => {
    env.set('NOMAD_ALLOWED_HOSTS', 'Listed-Check.example.com:8443, other.example.com')
    const result = await runGuard('/api/health', { host: 'listed-check.EXAMPLE.com' })
    assert.isTrue(result.reachedNext)
  })

  test('logs a refused name once, not on every request', async ({ assert }) => {
    const first = await runGuard('/api/health', { host: 'log-check.example.com' })
    const second = await runGuard('/', { host: 'log-check.example.com:8080' })
    const other = await runGuard('/', { host: 'log-check-2.example.com' })
    assert.lengthOf(first.warnings, 1)
    assert.include(first.warnings[0], 'log-check.example.com')
    assert.lengthOf(second.warnings, 0)
    assert.lengthOf(other.warnings, 1)
  })

  // Runs last in this group: it fills the set of logged names for the rest of the process.
  test('stops logging new names once many were refused, instead of logging each one', async ({
    assert,
  }) => {
    const warnings: string[] = []
    for (let i = 0; i < 600; i++) {
      const result = await runGuard('/', { host: `flood-${i}.example.com` })
      warnings.push(...result.warnings)
    }
    const overflow = warnings.filter((line) => line.includes('are not logged until'))
    assert.lengthOf(overflow, 1)
    assert.isAtMost(warnings.length, 257)
    const later = await runGuard('/', { host: 'after-flood.example.com' })
    assert.equal(later.status, 421)
    assert.lengthOf(later.warnings, 0)
  })
})

test.group('HostGuardMiddleware in the real HTTP stack', (group) => {
  let port = 0

  group.setup(async () => {
    const server = await app.container.make('server')
    await server.boot()
    const httpServer: Server = createServer(server.handle.bind(server))
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
    port = (httpServer.address() as AddressInfo).port
    return () => new Promise<void>((resolve) => httpServer.close(() => resolve()))
  })

  /** GET `path` with this Host header (fetch cannot set one). */
  function get(path: string, headers: Record<string, string>) {
    return new Promise<{ status: number; type: string; text: string }>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path, headers }, (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => (text += chunk))
        res.on('end', () =>
          resolve({ status: res.statusCode!, type: res.headers['content-type'] ?? '', text })
        )
      })
      req.on('error', reject)
      req.end()
    })
  }

  test('a rebound name is refused before routing, static files and pages included', async ({
    assert,
  }) => {
    const api = await get('/api/no-such-endpoint', { host: 'rebind.example.com:8080' })
    assert.equal(api.status, 421)
    assert.include(api.type, 'application/json')
    assert.include(JSON.parse(api.text).message, 'rebind.example.com')

    const staticFile = await get('/favicon.svg', { host: 'rebind.example.com:8080' })
    assert.equal(staticFile.status, 421)

    const page = await get('/no-such-page', {
      host: 'rebind.example.com:8080',
      accept: 'text/html',
    })
    assert.equal(page.status, 421)
    assert.include(page.type, 'text/html')
  })

  test('a LAN address reaches the router as before', async ({ assert }) => {
    const api = await get('/api/no-such-endpoint', { host: '192.168.1.5:8080' })
    assert.equal(api.status, 404)
    const staticFile = await get('/favicon.svg', { host: 'nomad.local:8080' })
    assert.equal(staticFile.status, 200)
  })
})
