import env from '#start/env'
import { redisConnectionOptions } from '#config/queue'
import { defineConfig } from '@adonisjs/transmit'
import { redis } from '@adonisjs/transmit/transports'

/**
 * The options of the Transmit transport's Redis clients: the shared connection settings, so they
 * send REDIS_PASSWORD too, under Transmit's own key prefix.
 */
export function transmitRedisOptions() {
  return {
    ...redisConnectionOptions(),
    keyPrefix: 'transmit:',
  }
}

export default defineConfig({
  pingInterval: '30s',
  transport:
    env.get('NODE_ENV') === 'test'
      ? null
      : {
          driver: redis(transmitRedisOptions()),
        },
})
