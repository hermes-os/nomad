import { defineConfig } from '@adonisjs/cors'

/**
 * Configuration options to tweak the CORS policy. The following
 * options are documented on the official documentation website.
 * NOTE: maps routes have their own CORS handling. Config applied
 * here may be overwritten on those routes.
 *
 * https://docs.adonisjs.com/guides/security/cors
 */
const corsConfig = defineConfig({
  enabled: true,
  // No other website may read API responses: Nomad has no login, so the browser's same-origin
  // policy is all that keeps a page on the internet from reading a LAN user's appliance. Map
  // assets get read-only CORS from #middleware/maps_cors_middleware instead. Never set this to
  // '*' or true: that opens every API response to every website.
  origin: false,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE'],
  headers: true,
  exposeHeaders: [],
  credentials: false,
  maxAge: 90,
})

export default corsConfig
