import { test } from '@japa/runner'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import env from '#start/env'
import KVStore from '#models/kv_store'
import { DockerService } from '#services/docker_service'
import { SystemService } from '#services/system_service'

// The internet status check fetches the test URL from the admin container. It used to follow
// redirects, so a LAN test URL that answered 302 could send that fetch on to a loopback or
// link-local address (a cloud metadata endpoint, say) that the settings rule refuses as a test
// URL. A redirect already proves the host answered, so it counts as online and is not followed.
// A real local HTTP server stands in for the LAN host; the env override is used because the
// stored setting refuses a loopback URL.

test.group('SystemService.getInternetStatus redirects', (group) => {
  let server: Server
  let base = ''
  const hits: string[] = []
  let previousEnvUrl: string | undefined
  const originalGetValue = KVStore.getValue

  group.setup(async () => {
    server = createServer((req, res) => {
      hits.push(req.url ?? '')
      if (req.url === '/probe') {
        res.writeHead(302, { Location: `${base}/redirect-target` })
        res.end()
        return
      }
      res.writeHead(200)
      res.end('reached')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    return () => new Promise<void>((resolve) => server.close(() => resolve()))
  })

  group.each.setup(() => {
    hits.length = 0
    previousEnvUrl = env.get('INTERNET_STATUS_TEST_URL')
    KVStore.getValue = (async () => null) as typeof KVStore.getValue
  })
  group.each.teardown(() => {
    env.set('INTERNET_STATUS_TEST_URL', previousEnvUrl ?? '')
    KVStore.getValue = originalGetValue
  })

  test('a 3xx counts as online and its Location is never fetched', async ({ assert }) => {
    env.set('INTERNET_STATUS_TEST_URL', `${base}/probe`)
    const online = await new SystemService(new DockerService()).getInternetStatus()
    assert.isTrue(online)
    assert.deepEqual(hits, ['/probe'])
  })
})
