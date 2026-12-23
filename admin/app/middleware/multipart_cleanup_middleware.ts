import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'

/**
 * The bodyparser spools every part of an auto-processed multipart upload to the OS temp dir and
 * never deletes it: a file the controller does not move() (an unexpected field name, a validation
 * failure before the move, a failed move, a body that broke the size limit halfway) stays on disk
 * until the container is recreated. Delete whatever is still spooled once the response has gone
 * out. Registered ahead of the bodyparser so the cleanup is armed even when parsing throws.
 */

interface SpooledFile {
  tmpPath?: string
  state: string
}

/** A MultipartFile, as opposed to the objects and arrays that nested field names produce. */
function isSpooledFile(value: object): value is SpooledFile {
  return typeof (value as Partial<SpooledFile>).state === 'string'
}

/**
 * Temp paths of uploaded parts the handler did not move into place. Field names like `a[b][]`
 * nest the files in objects and arrays, so walk the whole tree. Only paths directly inside
 * `spoolDir` (where the bodyparser spools) qualify, so a manual upload handler that reports its
 * final path as tmpPath can never have that file deleted.
 */
export function leftoverTmpPaths(files: unknown, spoolDir: string = tmpdir()): string[] {
  if (Array.isArray(files)) return files.flatMap((file) => leftoverTmpPaths(file, spoolDir))
  if (!files || typeof files !== 'object') return []
  if (isSpooledFile(files)) {
    const { tmpPath, state } = files
    if (!tmpPath || state === 'moved') return []
    return dirname(resolve(tmpPath)) === resolve(spoolDir) ? [tmpPath] : []
  }
  return Object.values(files).flatMap((file) => leftoverTmpPaths(file, spoolDir))
}

export default class MultipartCleanupMiddleware {
  async handle({ request, response }: HttpContext, next: NextFn) {
    if (!request.is(['multipart/form-data'])) return next()

    let done = false
    const cleanup = () => {
      if (done) return
      done = true
      let files: unknown
      try {
        files = request.allFiles()
      } catch {
        return // The bodyparser never ran, so nothing was spooled.
      }
      for (const tmpPath of leftoverTmpPaths(files)) {
        rm(tmpPath, { force: true }).catch(() => undefined)
      }
    }
    // 'finish': the response was fully written (after any streaming). 'close': the client went away.
    response.response.once('finish', cleanup)
    response.response.once('close', cleanup)
    return next()
  }
}
