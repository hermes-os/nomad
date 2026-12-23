import { defineConfig } from '@adonisjs/core/bodyparser'

const bodyParserConfig = defineConfig({
  /**
   * The bodyparser middleware will parse the request body
   * for the following HTTP methods.
   */
  allowedMethods: ['POST', 'PUT', 'PATCH', 'DELETE'],

  /**
   * Config for the "application/x-www-form-urlencoded"
   * content-type parser. No types: the app and its documented API send JSON
   * and multipart only, while a urlencoded body is what a hidden form on
   * another website sends without a CORS preflight. Such a body is ignored, a
   * second layer behind #middleware/cross_site_guard_middleware.
   */
  form: {
    convertEmptyStringsToNull: true,
    types: [],
  },

  /**
   * Config for the JSON parser
   */
  json: {
    convertEmptyStringsToNull: true,
    types: [
      'application/json',
      'application/json-patch+json',
      'application/vnd.api+json',
      'application/csp-report',
    ],
  },

  /**
   * Config for the "multipart/form-data" content-type parser.
   * File uploads are handled by the multipart parser.
   */
  multipart: {
    /**
     * Only the routes that take file uploads get their multipart parts
     * spooled to the OS temp folder. For every other route a multipart
     * body is ignored, so an upload aimed at a route that never reads files
     * cannot fill the disk. Patterns are full route patterns, prefix included.
     */
    autoProcess: ['/api/rag/upload', '/api/ollama/chat'],
    convertEmptyStringsToNull: true,
    processManually: ['/api/zim/upload'],

    /**
     * Maximum limit of data to parse including all files
     * and fields
     */
    limit: '110mb', // Set to 110MB to allow for some overhead beyond the 100MB file size limit
    types: ['multipart/form-data'],
  },
})

export default bodyParserConfig
