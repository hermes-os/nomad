import * as assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  getSettingSchema,
  updateSettingSchema,
  validateSettingValue,
} from '../../app/validators/settings.js'
import { SETTINGS_KEYS } from '../../constants/kv_store.js'

// Keys in SETTINGS_KEYS are readable and writable by any LAN client through
// GET/PATCH /api/system/settings, so secrets and URLs with their own guarded endpoint stay out.

test('the Homebox API-key pepper is not reachable through the settings endpoint', async () => {
  const key = 'apps.homebox.apiKeyPepper'
  assert.equal((SETTINGS_KEYS as readonly string[]).includes(key), false)
  await assert.rejects(getSettingSchema.validate({ key }))
  await assert.rejects(updateSettingSchema.validate({ key, value: 'rotated' }))
})

test('ai.remoteOllamaUrl can be cleared but not set through the generic endpoint', () => {
  for (const value of ['', null, undefined]) {
    assert.equal(validateSettingValue('ai.remoteOllamaUrl', value), null, String(value))
  }
  for (const value of [
    'http://169.254.169.254/latest',
    'http://host.docker.internal:11434',
    'file:///etc/passwd',
  ]) {
    assert.match(validateSettingValue('ai.remoteOllamaUrl', value) ?? '', /configure-remote/, value)
  }
})

test('system.internetStatusTestUrl refuses loopback and link-local targets, keeps LAN and public', () => {
  for (const value of [
    'http://127.0.0.1/',
    'http://localhost:8080/api/system/info',
    'http://[::1]/',
    'http://169.254.169.254/latest/meta-data/',
    'http://0.0.0.0/',
  ]) {
    assert.match(
      validateSettingValue('system.internetStatusTestUrl', value) ?? '',
      /loopback or link-local/,
      value
    )
  }
  for (const value of [
    'https://1.1.1.1/cdn-cgi/trace',
    'https://example.com',
    'http://192.168.1.1/',
    'http://10.0.0.5:8080/ping',
    'http://router.lan/',
    '',
    null,
    undefined,
  ]) {
    assert.equal(validateSettingValue('system.internetStatusTestUrl', value), null, String(value))
  }
  // The scheme check still comes first.
  assert.match(
    validateSettingValue('system.internetStatusTestUrl', 'ftp://example.com') ?? '',
    /http or https/
  )
})
