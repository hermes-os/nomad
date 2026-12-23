import { BaseStylesFile, MapLayer } from '../../types/maps.js'
import {
  DownloadRemoteSuccessCallback,
  FileEntry,
} from '../../types/files.js'
import { doResumableDownloadWithRetry } from '../utils/downloads.js'
import { extract } from 'tar'
import env from '#start/env'
import {
  listDirectoryContentsRecursive,
  getFileStatsIfExists,
  deleteFileIfExists,
  getFile,
  ensureDirectoryExists,
} from '../utils/fs.js'
import { join, resolve, sep } from 'path'
import urlJoin from 'url-join'
import { RunDownloadJob } from '#jobs/run_download_job'
import { RunExtractPmtilesJob } from '#jobs/run_extract_pmtiles_job'
import logger from '@adonisjs/core/services/logger'
import { assertNotPrivateUrl, filenameFromUrl } from '#validators/common'
import InstalledResource from '#models/installed_resource'
import { CollectionManifestService } from './collection_manifest_service.js'
import { decideSupersededDeletion } from '../utils/superseded_resource.js'
import { isExecTimeout } from '../utils/exec_timeout.js'
import type { CollectionWithStatus, MapsSpec } from '../../types/collections.js'
import type { Country, CountryCode, CountryGroup, MapExtractPreflight } from '../../types/maps.js'
import {
  EXTRACT_DEFAULT_MAX_ZOOM,
  EXTRACT_MAX_ZOOM,
  EXTRACT_MIN_ZOOM,
  PMTILES_BINARY_PATH,
  WORLD_BASEMAP_FILENAME,
  WORLD_BASEMAP_MAX_ZOOM,
  WORLD_BASEMAP_SOURCE_NAME,
  buildPmtilesExtractArgs,
} from '../../constants/map_regions.js'
import { CountriesService } from './countries_service.js'
import { execFile } from 'child_process'
import { createHash, randomBytes } from 'crypto'
import { mkdtemp, readdir, rename, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'os'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

/** The size estimate ran past its time limit, as opposed to failing outright. */
export class MapPreflightTimeoutError extends Error {}
/** The caller abandoned the size estimate (e.g. the browser moved on), so the child was killed. */
export class MapPreflightAbortedError extends Error {}
// Estimating a selection reads the planet archive's directory for every tile in
// it, so the time scales with land area: Canada alone took 41 s and US+CA+MX 61 s
// on a fast box (#1258). Sized far above that so a slower box still finishes.
const DRY_RUN_TIMEOUT_MS = 10 * 60_000
const DRY_RUN_MAX_BUFFER = 256 * 1024
// Real extract of z0-5 world tiles; generous to tolerate slow/metered links
// since a failure leaves the map grey for uncovered regions.
const WORLD_BASEMAP_EXTRACT_TIMEOUT_MS = 5 * 60_000
// The preflight's HEAD request returns headers only, so it gets the same 15 s as the other
// catalog calls. Axios sets no limit by default, so a host that accepted the connection and
// never answered held the preflight open.
const PREFLIGHT_HEAD_TIMEOUT_MS = 15_000

const PROTOMAPS_BUILDS_METADATA_URL = 'https://build-metadata.protomaps.dev/builds.json'
const PROTOMAPS_BUILD_BASE_URL = 'https://build.protomaps.com'

export interface ProtomapsBuildInfo {
  url: string
  date: string
  size: number
  key: string
}

const BASE_ASSETS_MIME_TYPES = [
  'application/gzip',
  'application/x-gzip',
  'application/octet-stream',
]

/**
 * The base assets (map style, sprites, fonts) come from one fixed archive. Its contents are
 * extracted into storage/maps, which the maps static middleware serves at the site root, so the
 * source is not a request parameter and only the entries below may come out of the archive.
 */
const BASE_ASSETS_TAR_URL =
  'https://github.com/Crosstalk-Solutions/project-nomad-maps/raw/refs/heads/master/base-assets.tar.gz'
const BASE_ASSETS_STYLES_FILE = 'nomad-base-styles.json'
const BASE_ASSETS_DIR = 'basemaps-assets'
/** Unpacked bytes the archive may not exceed; the real one is about 10 MB packed. */
export const BASE_ASSETS_MAX_BYTES = 256 * 1024 * 1024
/** Entries the archive may not exceed (a few thousand glyph files in the real one). */
export const BASE_ASSETS_MAX_ENTRIES = 50_000

/** node-tar's names for regular files. Links, symlinks, devices and FIFOs are never admitted. */
const BASE_ASSETS_FILE_TYPES = new Set(['File', 'OldFile', 'ContiguousFile'])

/**
 * The files under basemaps-assets/ that MapLibre fetches: glyph ranges and sprite sheets, which
 * the generated style points at (`fonts/{fontstack}/{range}.pbf`, `sprites/v4/light`). Nothing else
 * there is ever requested, so nothing else is unpacked: an .html, .js or .svg would run script on
 * the admin origin.
 */
const BASE_ASSETS_FILE_PATTERN = /^(fonts\/.+\.pbf|sprites\/.+\.(json|png))$/

/** Prefix of the scratch directories extractBaseAssets unpacks into, beside the served tree. */
const BASE_ASSETS_SCRATCH_PREFIX = '.base-assets-'

/**
 * Whether an archive entry may be extracted. `entryPath` is the path as stored in the archive,
 * i.e. before `strip: 1` removes its top-level directory (`.` when the archive was made from
 * inside it). Only the styles file, directories under `basemaps-assets/` and the glyph and sprite
 * files in them are admitted: anything else (an index.html or script at the served root, a symlink
 * or hard link out of the tree, an absolute path, a `..` segment) would become part of the app.
 */
export function isAllowedBaseAssetsEntry(entryPath: string, type: string): boolean {
  const isFile = BASE_ASSETS_FILE_TYPES.has(type)
  if (!isFile && type !== 'Directory') return false
  if (entryPath.startsWith('/') || entryPath.includes('\\') || /^[A-Za-z]:/.test(entryPath)) {
    return false
  }
  const [top, ...rest] = entryPath.replace(/\/$/, '').split('/')
  if (top === '' || top === '..' || rest.length === 0) return false
  if (rest.some((part) => part === '' || part === '.' || part === '..')) return false
  if (rest[0] === BASE_ASSETS_STYLES_FILE) return isFile && rest.length === 1
  if (rest[0] !== BASE_ASSETS_DIR) return false
  return !isFile || BASE_ASSETS_FILE_PATTERN.test(rest.slice(1).join('/'))
}

/** A node-tar `filter` that applies the entry allowlist and running caps on bytes and entries. */
export function createBaseAssetsEntryFilter(
  maxBytes: number = BASE_ASSETS_MAX_BYTES,
  maxEntries: number = BASE_ASSETS_MAX_ENTRIES
) {
  let bytes = 0
  let entries = 0
  let exceeded = false
  return {
    // node-tar types the entry as `Stats | ReadEntry`; only a ReadEntry carries `type`.
    filter(entryPath: string, entry: { type?: unknown; size?: number }): boolean {
      if (exceeded) return false
      if (!isAllowedBaseAssetsEntry(entryPath, String(entry.type ?? ''))) return false
      bytes += entry.size ?? 0
      entries += 1
      if (bytes > maxBytes || entries > maxEntries) {
        exceeded = true
        return false
      }
      return true
    },
    get exceeded() {
      return exceeded
    },
  }
}

/**
 * Remove the scratch directories a process that died mid-extract left behind (its `finally` never
 * ran). Only those older than this process: a concurrent extraction here may own a newer one.
 */
async function removeStaleBaseAssetsScratch(destDir: string): Promise<void> {
  const processStart = Date.now() - process.uptime() * 1000
  const entries = await readdir(destDir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(BASE_ASSETS_SCRATCH_PREFIX)) continue
    const path = join(destDir, entry.name)
    const stats = await stat(path).catch(() => null)
    if (stats && stats.mtimeMs < processStart) await rm(path, { recursive: true, force: true })
  }
}

/**
 * Unpack a base-assets archive into `destDir`. Extracts into a scratch directory beside the
 * target (same filesystem, so the final step is a rename; a dot directory, which the static
 * middleware does not serve) with the entry allowlist and caps, then swaps the styles file and the
 * assets directory into place. A bad, oversized or truncated archive leaves the served tree
 * untouched.
 */
export async function extractBaseAssets(
  tarPath: string,
  destDir: string,
  limits: { maxBytes?: number; maxEntries?: number } = {}
): Promise<void> {
  const { maxBytes = BASE_ASSETS_MAX_BYTES, maxEntries = BASE_ASSETS_MAX_ENTRIES } = limits
  await removeStaleBaseAssetsScratch(destDir)
  const scratch = await mkdtemp(join(destDir, BASE_ASSETS_SCRATCH_PREFIX))
  try {
    const guard = createBaseAssetsEntryFilter(maxBytes, maxEntries)
    await extract({ cwd: scratch, file: tarPath, strip: 1, filter: guard.filter })
    if (guard.exceeded) {
      throw new Error(
        `Base assets archive is larger than ${maxBytes} bytes or ${maxEntries} entries`
      )
    }
    const stylesSource = join(scratch, BASE_ASSETS_STYLES_FILE)
    const assetsSource = join(scratch, BASE_ASSETS_DIR)
    const hasStyles = await getFileStatsIfExists(stylesSource)
    const hasAssets = await getFileStatsIfExists(assetsSource)
    if (!hasStyles || !hasAssets) {
      throw new Error(
        'Base assets archive does not contain the styles file and the assets directory'
      )
    }
    const assetsTarget = join(destDir, BASE_ASSETS_DIR)
    await rm(assetsTarget, { recursive: true, force: true })
    await rename(assetsSource, assetsTarget)
    await rename(stylesSource, join(destDir, BASE_ASSETS_STYLES_FILE))
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

const PMTILES_ATTRIBUTION =
  '<a href="https://github.com/protomaps/basemaps">Protomaps</a> © <a href="https://openstreetmap.org">OpenStreetMap</a>'
const PMTILES_MIME_TYPES = ['application/vnd.pmtiles', 'application/octet-stream']

interface IMapService {
  downloadRemoteSuccessCallback: DownloadRemoteSuccessCallback
}

/**
 * After a base asset download or world basemap extract fails (usually no internet), page views
 * and style requests wait this long before they try again, so an offline box does not repeat the
 * attempt on every request. The explicit download actions always try.
 */
export const FAILED_SETUP_RETRY_MS = 60_000

/** What the map setup in one storage directory is doing, shared by every MapService instance. */
interface MapSetupState {
  baseAssetsDownload: Promise<boolean> | null
  baseAssetsFailedAt: number | null
  worldBasemapExtract: Promise<void> | null
  worldBasemapFailedAt: number | null
}

/**
 * Keyed by storage directory. The container builds a MapService per request, so state kept on
 * the instance guarded nothing: two map pages opened at once each started a pmtiles extract into
 * the same file.
 */
const mapSetupStates = new Map<string, MapSetupState>()

/**
 * Map files a request has checked and is about to queue, across every MapService instance.
 * Setting up the base assets first can take minutes, and the job is only in the queue once it is
 * dispatched, so the queue alone cannot tell that the file is taken.
 */
const mapFilesBeingQueued = new Set<string>()

function failedRecently(failedAt: number | null): boolean {
  return failedAt !== null && Date.now() - failedAt < FAILED_SETUP_RETRY_MS
}

export class MapService implements IMapService {
  private readonly mapStoragePath = '/storage/maps'
  private readonly baseStylesFile = BASE_ASSETS_STYLES_FILE
  private readonly basemapsAssetsDir = BASE_ASSETS_DIR
  private readonly baseAssetsTarFile = 'base-assets.tar.gz'
  private readonly baseDirPath = join(process.cwd(), this.mapStoragePath)

  private get setupState(): MapSetupState {
    const key = resolve(this.baseDirPath)
    let state = mapSetupStates.get(key)
    if (!state) {
      state = {
        baseAssetsDownload: null,
        baseAssetsFailedAt: null,
        worldBasemapExtract: null,
        worldBasemapFailedAt: null,
      }
      mapSetupStates.set(key, state)
    }
    return state
  }

  /**
   * Run `work` while no other request in this process may queue `filepath`, and refuse if one
   * already is. The claim is taken before the first await, so two requests cannot both pass.
   */
  private async whileQueueing<T>(filepath: string, name: string, work: () => Promise<T>) {
    const target = resolve(filepath)
    if (mapFilesBeingQueued.has(target)) {
      throw new Error(`Download already in progress for ${name}`)
    }
    mapFilesBeingQueued.add(target)
    try {
      return await work()
    } finally {
      mapFilesBeingQueued.delete(target)
    }
  }

  async listRegions() {
    const files = (await this.listAllMapStorageItems()).filter(
      (item) =>
        item.type === 'file' &&
        item.name.endsWith('.pmtiles') &&
        item.name !== WORLD_BASEMAP_FILENAME
    )

    return {
      files,
    }
  }

  /**
   * Download and extract the base assets. A caller that comes while a download is running joins
   * it instead of writing the same archive a second time.
   */
  async downloadBaseAssets(): Promise<boolean> {
    const state = this.setupState
    if (!state.baseAssetsDownload) {
      state.baseAssetsDownload = this.fetchBaseAssets().finally(() => {
        state.baseAssetsDownload = null
      })
    }
    return state.baseAssetsDownload
  }

  private async fetchBaseAssets(): Promise<boolean> {
    const tempTarPath = join(this.baseDirPath, this.baseAssetsTarFile)

    try {
      await doResumableDownloadWithRetry({
        url: BASE_ASSETS_TAR_URL,
        filepath: tempTarPath,
        timeout: 30000,
        max_retries: 2,
        allowedMimeTypes: BASE_ASSETS_MIME_TYPES,
        onAttemptError(error, attempt) {
          console.error(`Attempt ${attempt} to download tar file failed: ${error.message}`)
        },
      })
      const tarFileBuffer = await getFileStatsIfExists(tempTarPath)
      if (!tarFileBuffer) {
        throw new Error(`Failed to download tar file`)
      }

      await extractBaseAssets(tempTarPath, this.baseDirPath)
    } finally {
      await deleteFileIfExists(tempTarPath)
    }

    this.setupState.baseAssetsFailedAt = null
    return true
  }

  async downloadCollection(slug: string): Promise<string[] | null> {
    const manifestService = new CollectionManifestService()
    const spec = await manifestService.getSpecWithFallback<MapsSpec>('maps')
    if (!spec) return null

    const collection = spec.collections.find((c) => c.slug === slug)
    if (!collection) return null

    // Filter out already installed
    const installed = await InstalledResource.query().where('resource_type', 'map')
    const installedIds = new Set(installed.map((r) => r.resource_id))
    const toDownload = collection.resources.filter((r) => !installedIds.has(r.id))

    if (toDownload.length === 0) return null

    const downloadFilenames: string[] = []

    for (const resource of toDownload) {
      try {
        assertNotPrivateUrl(resource.url)
      } catch {
        logger.warn(`[MapService] Blocked download from private/loopback URL: ${resource.url}`)
        continue
      }

      const existing = await RunDownloadJob.getActiveByUrl(resource.url)
      if (existing) {
        logger.warn(`[MapService] Download already in progress for URL ${resource.url}, skipping.`)
        continue
      }

      const filename = filenameFromUrl(resource.url)
      if (!filename) {
        logger.warn(`[MapService] Could not determine filename from URL ${resource.url}, skipping.`)
        continue
      }

      const filepath = join(process.cwd(), this.mapStoragePath, 'pmtiles', filename)
      // The same file from another link (a pasted mirror link) has its own job id; both jobs
      // would write one .tmp file. The claim covers the queue check and the dispatch, so a link
      // download for the file cannot slip in between them. Nothing awaits between the has()
      // check and whileQueueing(), so whileQueueing() does not refuse here.
      const skip = () =>
        logger.warn(`[MapService] ${filename} is already being downloaded, skipping.`)
      if (mapFilesBeingQueued.has(resolve(filepath))) {
        skip()
        continue
      }
      const queued = await this.whileQueueing(filepath, filename, async () => {
        if (await RunDownloadJob.getActiveByFilepath(filepath)) return false
        await RunDownloadJob.dispatch({
          url: resource.url,
          filepath,
          timeout: 30000,
          allowedMimeTypes: PMTILES_MIME_TYPES,
          forceNew: true,
          filetype: 'map',
          title: (resource as any).title || undefined,
          resourceMetadata: {
            resource_id: resource.id,
            version: resource.version,
            collection_ref: slug,
          },
        })
        return true
      })
      if (!queued) {
        skip()
        continue
      }
      downloadFilenames.push(filename)
    }

    return downloadFilenames.length > 0 ? downloadFilenames : null
  }

  async downloadRemoteSuccessCallback(urls: string[], _: boolean) {
    // Create InstalledResource entries for downloaded map files
    for (const url of urls) {
      const filename = filenameFromUrl(url)
      if (!filename) continue

      const parsed = CollectionManifestService.parseMapFilename(filename)
      if (!parsed) continue

      const pmtilesDir = join(process.cwd(), this.mapStoragePath, 'pmtiles')
      const filepath = join(pmtilesDir, filename)
      const stats = await getFileStatsIfExists(filepath)

      try {
        // Capture the prior install for this resource_id before updateOrCreate
        // overwrites it, so we know the old file to clean up (#634).
        const prior = await InstalledResource.query()
          .where('resource_id', parsed.resource_id)
          .where('resource_type', 'map')
          .first()

        const { DateTime } = await import('luxon')
        await InstalledResource.updateOrCreate(
          { resource_id: parsed.resource_id, resource_type: 'map' },
          {
            version: parsed.version,
            url: url,
            file_path: filepath,
            file_size_bytes: stats ? Number(stats.size) : null,
            installed_at: DateTime.now(),
          }
        )
        logger.info(`[MapService] Created InstalledResource entry for: ${parsed.resource_id}`)

        // Remove the superseded prior version's pmtiles file if every safety
        // rail passes (see decideSupersededDeletion). Maps have no library index,
        // so a direct delete of the recorded old file is sufficient.
        const decision = decideSupersededDeletion({
          existing: prior ? { file_path: prior.file_path, version: prior.version } : null,
          newFilePath: filepath,
          newVersion: parsed.version,
          newFileExists: !!stats,
          storageBaseDir: pmtilesDir,
        })
        if (decision.delete && decision.path) {
          try {
            await deleteFileIfExists(decision.path)
            logger.info(
              `[MapService] Removed superseded ${parsed.resource_id} file: ${decision.path}`
            )
          } catch (err) {
            logger.warn(`[MapService] Failed to remove superseded file ${decision.path}:`, err)
          }
        } else if (decision.reason !== 'first_install' && decision.reason !== 'same_file') {
          logger.info(
            `[MapService] Kept prior ${parsed.resource_id} file (reason: ${decision.reason})`
          )
        }
      } catch (error) {
        logger.error(`[MapService] Failed to create InstalledResource for ${filename}:`, error)
      }
    }
  }

  async downloadRemote(url: string): Promise<{ filename: string; jobId?: string }> {
    const parsed = new URL(url)
    if (!parsed.pathname.endsWith('.pmtiles')) {
      throw new Error(`Invalid PMTiles file URL: ${url}. URL must end with .pmtiles`)
    }

    const existing = await RunDownloadJob.getActiveByUrl(url)
    if (existing) {
      throw new Error(`Download already in progress for URL ${url}`)
    }

    // From the URL path, not the raw string: a query string or fragment must not end up in the
    // name (it would hide the file from the library and could name a `.tmp` or another file).
    const filename = filenameFromUrl(url)
    if (!filename || !filename.endsWith('.pmtiles')) {
      throw new Error('Could not determine filename from URL')
    }

    const filepath = join(process.cwd(), this.mapStoragePath, 'pmtiles', filename)
    return this.whileQueueing(filepath, filename, async () => {
      // First, ensure base assets are present - regions depend on them. Asked for by the user,
      // so a download that failed a moment ago (on a page view) is tried again.
      const baseAssetsExist = await this.ensureBaseAssets({ retryAfterFailure: true })
      if (!baseAssetsExist) {
        throw new Error(
          'Base map assets are missing and could not be downloaded. Please check your connection and try again.'
        )
      }

      // Another link to the same file (a fresh presigned link) has its own job id; both jobs
      // would write one .tmp file. Checked here, after the base assets, which can take minutes
      // to set up, so a job queued meanwhile (a collection install) is seen.
      if (await RunDownloadJob.getActiveByFilepath(filepath)) {
        throw new Error(`Download already in progress for ${filename}`)
      }

      const parsedFilename = CollectionManifestService.parseMapFilename(filename)
      const resourceMetadata = parsedFilename
        ? {
            resource_id: parsedFilename.resource_id,
            version: parsedFilename.version,
            collection_ref: null,
          }
        : undefined

      const result = await RunDownloadJob.dispatch({
        url,
        filepath,
        timeout: 30000,
        allowedMimeTypes: PMTILES_MIME_TYPES,
        forceNew: true,
        filetype: 'map',
        resourceMetadata,
      })

      if (!result.job) {
        throw new Error('Failed to dispatch download job')
      }

      logger.info(`[MapService] Dispatched download job ${result.job.id} for URL ${url}`)

      return {
        filename,
        jobId: result.job?.id,
      }
    })
  }

  async downloadRemotePreflight(
    url: string
  ): Promise<{ filename: string; size: number } | { message: string }> {
    try {
      assertNotPrivateUrl(url)
      const parsed = new URL(url)
      if (!parsed.pathname.endsWith('.pmtiles')) {
        throw new Error(`Invalid PMTiles file URL: ${url}. URL must end with .pmtiles`)
      }

      const filename = filenameFromUrl(url)
      if (!filename || !filename.endsWith('.pmtiles')) {
        throw new Error('Could not determine filename from URL')
      }

      // Perform a HEAD request to get the content length
      const { default: axios } = await import('axios')
      const response = await axios.head(url, { timeout: PREFLIGHT_HEAD_TIMEOUT_MS })

      if (response.status !== 200) {
        throw new Error(`Failed to fetch file info: ${response.status} ${response.statusText}`)
      }

      const contentLength = response.headers['content-length']
      const size = contentLength ? parseInt(contentLength.toString(), 10) : 0

      return { filename, size }
    } catch (error: any) {
      logger.error({ err: error }, '[MapService] Preflight check failed for URL')
      return { message: 'Preflight check failed. Please verify the URL is valid and accessible.' }
    }
  }

  async generateStylesJSON(host: string | null = null, protocol: string = 'http'): Promise<BaseStylesFile> {
    if (!(await this.checkBaseAssetsExist())) {
      throw new Error('Base map assets are missing from storage/maps')
    }

    const baseStylePath = join(this.baseDirPath, this.baseStylesFile)
    const baseStyle = await getFile(baseStylePath, 'string')
    if (!baseStyle) {
      throw new Error('Base styles file not found in storage/maps')
    }

    const rawStyles = JSON.parse(baseStyle.toString()) as BaseStylesFile

    const [regions, worldBasemapExists] = await Promise.all([
      this.listRegions().then((result) => result.files),
      this.checkWorldBasemapExists(),
    ])

    /** If we have the host, use it to build public URLs, otherwise we'll fallback to defaults
    * This is mainly useful because we need to know what host the user is accessing from in order to
    * properly generate URLs in the styles file
    * e.g. user is accessing from "example.com", but we would by default generate "localhost:8080/..." so maps would
    * fail to load.
    */
    const sources = this.generateSourcesArray(host, regions, protocol, worldBasemapExists)
    const baseUrl = this.getPublicFileBaseUrl(host, this.basemapsAssetsDir, protocol)

    const styles = await this.generateStylesFile(
      rawStyles,
      sources,
      urlJoin(baseUrl, 'sprites/v4/light'),
      urlJoin(baseUrl, 'fonts/{fontstack}/{range}.pbf')
    )

    return styles
  }

  async listCuratedCollections(): Promise<CollectionWithStatus[]> {
    const manifestService = new CollectionManifestService()
    return manifestService.getMapCollectionsWithStatus()
  }

  async fetchLatestCollections(): Promise<boolean> {
    const manifestService = new CollectionManifestService()
    return manifestService.fetchAndCacheSpec('maps')
  }

  /**
   * Make sure the base assets are there, and try the world basemap. Page views and style requests
   * call this as is, so after a failed download they skip it for FAILED_SETUP_RETRY_MS. A user
   * action that needs the assets (starting a map download) passes `retryAfterFailure: true` and
   * tries the download again. The world basemap stays throttled either way: a download does not
   * need it.
   */
  async ensureBaseAssets(options: { retryAfterFailure?: boolean } = {}): Promise<boolean> {
    const retryAfterFailure = options.retryAfterFailure ?? false
    if (!(await this.ensureBaseAssetFiles({ retryAfterFailure }))) return false

    try {
      await this.ensureWorldBasemap({ retryAfterFailure: false })
    } catch (err) {
      logger.warn(`[MapService] World basemap setup failed, continuing without it: ${err}`)
    }

    return true
  }

  /**
   * Whether the low-zoom world basemap is present on disk. Used to warn the user instead of
   * showing a silent grey map when the basemap was never provisioned (e.g. installed straight
   * offline, #1030), and to leave it out of the style when it is missing. A file that an extract
   * is still writing does not count.
   */
  async checkWorldBasemapExists(): Promise<boolean> {
    if (this.setupState.worldBasemapExtract) return false
    return this.worldBasemapOnDisk()
  }

  private async worldBasemapOnDisk(): Promise<boolean> {
    const basePath = resolve(join(this.baseDirPath, 'pmtiles'))
    const filepath = resolve(join(basePath, WORLD_BASEMAP_FILENAME))
    if (!filepath.startsWith(basePath + sep)) return false
    const stats = await getFileStatsIfExists(filepath)
    return !!stats && Number(stats.size) > 0
  }

  /**
   * Explicitly (re)provision the world basemap on demand. Ensures base assets exist, then extracts
   * the basemap if it isn't present yet. Requires internet — surfaced to the user as a "download the
   * base map" action so the one network dependency can be satisfied deliberately while online (#1030).
   * Being asked for, it tries again even if the last attempt failed a moment ago.
   */
  async provisionWorldBasemap(): Promise<boolean> {
    // Skip ensureBaseAssets(): it swallows a failed extract, and this action reports it.
    if (!(await this.ensureBaseAssetFiles({ retryAfterFailure: true }))) return false
    await this.ensureWorldBasemap({ retryAfterFailure: true })
    return this.checkWorldBasemapExists()
  }

  /**
   * Extract a low-zoom global basemap once so the map isn't grey outside a
   * regional extract's polygon. Cheap (~15 MB, a handful of HTTP range
   * requests) and layered underneath regional sources at render time.
   *
   * Concurrent callers in this process share one extract, so two `/maps` requests on a cold
   * start don't both launch `pmtiles extract` against the same output path. After a failure,
   * callers that did not ask for a retry skip the extract for FAILED_SETUP_RETRY_MS.
   */
  private async ensureWorldBasemap(options: { retryAfterFailure: boolean }): Promise<void> {
    const state = this.setupState
    if (state.worldBasemapExtract) return state.worldBasemapExtract
    // Claim the extract only when the file is missing: while a claim is held,
    // checkWorldBasemapExists() answers false, and every page view comes through here.
    if (await this.worldBasemapOnDisk()) return
    // Read again after the await. From here to the claim nothing awaits, so two callers that
    // both found the file missing still share one extract.
    if (state.worldBasemapExtract) return state.worldBasemapExtract
    if (!options.retryAfterFailure && failedRecently(state.worldBasemapFailedAt)) return
    state.worldBasemapExtract = this._setupWorldBasemap()
      .then(
        () => {
          state.worldBasemapFailedAt = null
        },
        (err) => {
          state.worldBasemapFailedAt = Date.now()
          throw err
        }
      )
      .finally(() => {
        state.worldBasemapExtract = null
      })
    return state.worldBasemapExtract
  }

  /**
   * Download the style/sprite/font base assets if missing. Does not touch the world basemap.
   * A failed download (usually no internet) answers false, so the maps pages render their
   * missing-assets alert instead of a 500, and callers that did not ask for a retry answer false
   * without downloading for FAILED_SETUP_RETRY_MS. The explicit download endpoint calls
   * downloadBaseAssets() itself, so it always tries and still reports the failure.
   */
  private async ensureBaseAssetFiles(options: { retryAfterFailure: boolean }): Promise<boolean> {
    if (await this.checkBaseAssetsExist()) return true
    const state = this.setupState
    if (
      !state.baseAssetsDownload &&
      !options.retryAfterFailure &&
      failedRecently(state.baseAssetsFailedAt)
    ) {
      return false
    }
    try {
      return await this.downloadBaseAssets()
    } catch (err) {
      state.baseAssetsFailedAt = Date.now()
      logger.warn(`[MapService] Base map assets are missing and could not be downloaded: ${err}`)
      return false
    }
  }

  private async _setupWorldBasemap(): Promise<void> {
    const basePath = resolve(join(this.baseDirPath, 'pmtiles'))
    const filepath = resolve(join(basePath, WORLD_BASEMAP_FILENAME))
    if (!filepath.startsWith(basePath + sep)) {
      throw new Error('Invalid world basemap path')
    }

    await ensureDirectoryExists(basePath)

    const existing = await getFileStatsIfExists(filepath)
    if (existing && Number(existing.size) > 0) return

    const info = await this.getGlobalMapInfo()
    const args = buildPmtilesExtractArgs({
      sourceUrl: info.url,
      outputFilepath: filepath,
      maxzoom: WORLD_BASEMAP_MAX_ZOOM,
      downloadThreads: 4,
    })

    logger.info(
      `[MapService] Extracting world basemap (z0-${WORLD_BASEMAP_MAX_ZOOM}) from ${info.url}`
    )
    try {
      await execFileAsync(PMTILES_BINARY_PATH, args, {
        timeout: WORLD_BASEMAP_EXTRACT_TIMEOUT_MS,
        maxBuffer: DRY_RUN_MAX_BUFFER,
      })
    } catch (err: any) {
      await deleteFileIfExists(filepath)
      throw new Error(
        `pmtiles extract for world basemap failed: ${err.message}. stderr: ${err.stderr ?? ''}`
      )
    }
  }

  /**
   * Checked on disk every time, not cached: a cache shared across requests would go stale when
   * the files are removed or put back by hand, and the check is two stat calls.
   */
  private async checkBaseAssetsExist(): Promise<boolean> {
    await ensureDirectoryExists(this.baseDirPath)

    const baseStylePath = join(this.baseDirPath, this.baseStylesFile)
    const basemapsAssetsPath = join(this.baseDirPath, this.basemapsAssetsDir)

    const [baseStyleExists, basemapsAssetsExists] = await Promise.all([
      getFileStatsIfExists(baseStylePath),
      getFileStatsIfExists(basemapsAssetsPath),
    ])

    return !!baseStyleExists && !!basemapsAssetsExists
  }

  private async listAllMapStorageItems(): Promise<FileEntry[]> {
    await ensureDirectoryExists(this.baseDirPath)
    return await listDirectoryContentsRecursive(this.baseDirPath)
  }

  /**
   * Compare two map-file versions (YYYY-MM, or null for an undated legacy file). Returns >0 if
   * `a` is newer than `b`, <0 if older, 0 if equal. A dated build is always newer than an undated
   * legacy file; two dated builds compare lexicographically (correct for zero-padded YYYY-MM).
   */
  private static compareMapVersions(a: string | null, b: string | null): number {
    if (a === b) return 0
    if (a === null) return -1
    if (b === null) return 1
    return a < b ? -1 : 1
  }

  private generateSourcesArray(
    host: string | null,
    regions: FileEntry[],
    protocol: string = 'http',
    includeWorldBasemap: boolean = false
  ): BaseStylesFile['sources'][] {
    const sources: BaseStylesFile['sources'][] = []
    const baseUrl = this.getPublicFileBaseUrl(host, 'pmtiles', protocol)

    // World basemap goes first so its layers render underneath regional extracts.
    // Only emitted when the file is on disk — otherwise the style would
    // reference a file that doesn't exist and produce 404s on every tile request.
    if (includeWorldBasemap) {
      const worldSource: BaseStylesFile['sources'] = {}
      worldSource[WORLD_BASEMAP_SOURCE_NAME] = {
        type: 'vector',
        attribution: PMTILES_ATTRIBUTION,
        url: `pmtiles://${urlJoin(baseUrl, WORLD_BASEMAP_FILENAME)}`,
      }
      sources.push(worldSource)
    }

    // Dedupe by region name, keeping only the newest file per region. The source name is the
    // date-stripped region (e.g. both "washington.pmtiles" and "washington_2025-12.pmtiles" map
    // to "washington"). Emitting both produces duplicate source keys and duplicate layer ids,
    // which MapLibre rejects outright — blanking the ENTIRE map, not just that region. Old copies
    // linger when a newer curated version installs (#634), so guard against it here so the style
    // stays valid even if cleanup hasn't run. A dated build beats an undated legacy file; between
    // two dated builds the later YYYY-MM wins (lexicographic compare is correct for that format).
    const bestByRegion = new Map<string, { region: FileEntry; version: string | null }>()
    for (const region of regions) {
      if (region.type === 'file' && region.name.endsWith('.pmtiles')) {
        const parsed = CollectionManifestService.parseMapFilename(region.name)
        const regionName = parsed ? parsed.resource_id : region.name.replace('.pmtiles', '')
        const version = parsed?.version ?? null
        const existing = bestByRegion.get(regionName)
        if (!existing || MapService.compareMapVersions(version, existing.version) > 0) {
          if (existing) {
            logger.warn(
              `[MapService] Duplicate map region "${regionName}": using "${region.name}" over "${existing.region.name}" (keeping newest)`
            )
          }
          bestByRegion.set(regionName, { region, version })
        } else {
          logger.warn(
            `[MapService] Duplicate map region "${regionName}": skipping "${region.name}" in favor of "${existing.region.name}" (keeping newest)`
          )
        }
      }
    }

    for (const [regionName, { region }] of bestByRegion) {
      const source: BaseStylesFile['sources'] = {}
      const sourceUrl = urlJoin(baseUrl, region.name)

      source[regionName] = {
        type: 'vector',
        attribution: PMTILES_ATTRIBUTION,
        url: `pmtiles://${sourceUrl}`,
      }
      sources.push(source)
    }

    return sources
  }

  private async generateStylesFile(
    template: BaseStylesFile,
    sources: BaseStylesFile['sources'][],
    sprites: string,
    glyphs: string
  ): Promise<BaseStylesFile> {
    const layersTemplates = template.layers.filter((layer) => layer.source)
    const withoutSources = template.layers.filter((layer) => !layer.source)

    template.sources = {} // Clear existing sources
    template.layers = [...withoutSources] // Start with layers that don't depend on sources

    for (const source of sources) {
      for (const layerTemplate of layersTemplates) {
        const layer: MapLayer = {
          ...layerTemplate,
          id: `${layerTemplate.id}-${Object.keys(source)[0]}`,
          type: layerTemplate.type,
          source: Object.keys(source)[0],
        }
        template.layers.push(layer)
      }

      template.sources = Object.assign(template.sources, source)
    }

    template.sprite = sprites
    template.glyphs = glyphs

    return template
  }

  async getGlobalMapInfo(): Promise<ProtomapsBuildInfo> {
    const { default: axios } = await import('axios')
    const response = await axios.get(PROTOMAPS_BUILDS_METADATA_URL, { timeout: 15000 })
    const builds = response.data as Array<{ key: string; size: number }>

    if (!builds || builds.length === 0) {
      throw new Error('No protomaps builds found')
    }

    // Latest build first
    const sorted = builds.sort((a, b) => b.key.localeCompare(a.key))
    const latest = sorted[0]

    const dateStr = latest.key.replace('.pmtiles', '')
    const date = `${dateStr.slice(0, 4)}-${dateStr.slice(4, 6)}-${dateStr.slice(6, 8)}`

    return {
      url: `${PROTOMAPS_BUILD_BASE_URL}/${latest.key}`,
      date,
      size: latest.size,
      key: latest.key,
    }
  }

  async downloadGlobalMap(): Promise<{ filename: string; jobId?: string }> {
    const info = await this.getGlobalMapInfo()

    // Active jobs only: a download that failed for good stays in the queue, and would otherwise
    // refuse every retry as in progress.
    const existing = await RunDownloadJob.getActiveByUrl(info.url)
    if (existing) {
      throw new Error(`Download already in progress for URL ${info.url}`)
    }

    const basePath = resolve(join(this.baseDirPath, 'pmtiles'))
    const filepath = resolve(join(basePath, info.key))

    // Prevent path traversal — resolved path must stay within the storage directory
    if (!filepath.startsWith(basePath + sep)) {
      throw new Error('Invalid filename')
    }
    // The same build file from a pasted link has its own job id; both jobs would write one .tmp.
    if (await RunDownloadJob.getActiveByFilepath(filepath)) {
      throw new Error(`Download already in progress for ${info.key}`)
    }

    return this.whileQueueing(filepath, info.key, async () => {
      // First, ensure base assets are present - the global map depends on them
      const baseAssetsExist = await this.ensureBaseAssets({ retryAfterFailure: true })
      if (!baseAssetsExist) {
        throw new Error(
          'Base map assets are missing and could not be downloaded. Please check your connection and try again.'
        )
      }

      // Again, right before dispatch: setting up the base assets can take minutes.
      if (await RunDownloadJob.getActiveByFilepath(filepath)) {
        throw new Error(`Download already in progress for ${info.key}`)
      }

      // forceNew: false so retries resume partial downloads
      const result = await RunDownloadJob.dispatch({
        url: info.url,
        filepath,
        timeout: 30000,
        allowedMimeTypes: PMTILES_MIME_TYPES,
        forceNew: false,
        filetype: 'map',
      })

      if (!result.job) {
        throw new Error('Failed to dispatch download job')
      }

      logger.info(`[MapService] Dispatched global map download job ${result.job.id}`)

      return {
        filename: info.key,
        jobId: result.job?.id,
      }
    })
  }

  async listCountries(): Promise<Country[]> {
    return CountriesService.getInstance().list()
  }

  async listCountryGroups(): Promise<CountryGroup[]> {
    return CountriesService.getInstance().listGroups()
  }

  /**
   * @param signal Aborting it kills the pmtiles child. Pass one tied to the HTTP
   *   request so an estimate the browser abandoned stops reading the remote archive
   *   instead of running out the full timeout.
   */
  async extractPreflight(
    params: {
      countries: CountryCode[]
      maxzoom?: number
    },
    signal?: AbortSignal
  ): Promise<MapExtractPreflight> {
    this.validateMaxzoom(params.maxzoom)
    const countries = await CountriesService.getInstance().resolveCodes(params.countries)
    const regionFilepath = await CountriesService.getInstance().writeRegionFile(countries)
    const info = await this.getGlobalMapInfo()
    return this.runDryRun(info, regionFilepath, params.maxzoom, signal)
  }

  private async runDryRun(
    info: { url: string; date: string; key: string },
    regionFilepath: string,
    maxzoom?: number,
    signal?: AbortSignal
  ): Promise<MapExtractPreflight> {
    if (signal?.aborted) {
      throw new MapPreflightAbortedError('Size estimate cancelled before it started')
    }
    const dryRunOutput = join(tmpdir(), `pmtiles-dry-run-${randomBytes(6).toString('hex')}.pmtiles`)
    const args = buildPmtilesExtractArgs({
      sourceUrl: info.url,
      outputFilepath: dryRunOutput,
      regionFilepath,
      maxzoom,
      dryRun: true,
    })

    let stdout = ''
    let stderr = ''
    try {
      const result = await execFileAsync(PMTILES_BINARY_PATH, args, {
        timeout: DRY_RUN_TIMEOUT_MS,
        maxBuffer: DRY_RUN_MAX_BUFFER,
        signal,
      })
      stdout = result.stdout
      stderr = result.stderr
    } catch (err: any) {
      // An abort rejects with an AbortError (code ABORT_ERR), which isExecTimeout
      // already rejects. Catch it here so it doesn't fall through to the generic 500.
      if (signal?.aborted || err?.code === 'ABORT_ERR') {
        throw new MapPreflightAbortedError('Size estimate cancelled by the caller')
      }
      if (isExecTimeout(err)) {
        throw new MapPreflightTimeoutError(
          `Estimating the size of this selection took longer than ${DRY_RUN_TIMEOUT_MS / 60_000} minutes ` +
            'and was stopped. Try fewer countries or a lower max zoom.'
        )
      }
      throw new Error(
        `pmtiles extract --dry-run failed: ${err.message}. stderr: ${err.stderr ?? ''}`
      )
    }

    const parsed = this.parseDryRunOutput(stdout + '\n' + stderr)

    return {
      tiles: parsed.tiles,
      bytes: parsed.bytes,
      source: { url: info.url, date: info.date, key: info.key },
    }
  }

  async extractRegion(params: {
    countries: CountryCode[]
    maxzoom?: number
    label?: string
    estimatedBytes?: number
  }): Promise<{ filename: string; jobId?: string }> {
    this.validateMaxzoom(params.maxzoom)
    const countriesService = CountriesService.getInstance()
    const countries = await countriesService.resolveCodes(params.countries)
    const regionFilepath = await countriesService.writeRegionFile(countries)
    const maxzoom = params.maxzoom ?? EXTRACT_DEFAULT_MAX_ZOOM

    const [baseAssetsExist, info, groups] = await Promise.all([
      this.ensureBaseAssets({ retryAfterFailure: true }),
      this.getGlobalMapInfo(),
      countriesService.listGroups(),
    ])
    if (!baseAssetsExist) {
      throw new Error(
        'Base map assets are missing and could not be downloaded. Please check your connection and try again.'
      )
    }

    const groupMatch = findExactGroupMatch(countries, groups)
    const slug = this.buildRegionSlug(countries, groupMatch)
    const dateSlug = info.key.replace('.pmtiles', '')
    const filename = `${slug}_${dateSlug}_z${maxzoom}.pmtiles`
    const basePath = resolve(join(this.baseDirPath, 'pmtiles'))
    const filepath = resolve(join(basePath, filename))

    if (!filepath.startsWith(basePath + sep)) {
      throw new Error('Invalid filename')
    }

    let estimatedBytes = params.estimatedBytes ?? 0
    if (estimatedBytes === 0) {
      try {
        const preflight = await this.runDryRun(info, regionFilepath, maxzoom)
        estimatedBytes = preflight.bytes
      } catch (err) {
        logger.warn(`[MapService] extractRegion preflight failed, proceeding without estimate: ${err}`)
      }
    }

    const title = params.label ?? this.buildRegionTitle(countries, groupMatch)

    const result = await RunExtractPmtilesJob.dispatch({
      sourceUrl: info.url,
      outputFilepath: filepath,
      regionFilepath,
      maxzoom,
      estimatedBytes,
      filetype: 'map',
      title,
      resourceMetadata: {
        resource_id: slug,
        version: dateSlug,
        collection_ref: null,
      },
    })

    if (!result.job) {
      throw new Error('Failed to dispatch extract job')
    }

    logger.info(
      `[MapService] Dispatched extract job ${result.job.id} for ${filename} ` +
        `(countries=[${countries.join(',')}] maxzoom=${maxzoom} est=${estimatedBytes} bytes)`
    )

    return {
      filename,
      jobId: result.job.id,
    }
  }

  private buildRegionSlug(countries: CountryCode[], groupMatch: CountryGroup | null): string {
    if (groupMatch) return groupMatch.id
    if (countries.length === 1) return countries[0].toLowerCase()
    const hash = createHash('sha1').update(countries.join(',')).digest('hex').slice(0, 8)
    return `custom-${hash}`
  }

  private buildRegionTitle(countries: CountryCode[], groupMatch: CountryGroup | null): string {
    if (groupMatch) return groupMatch.name
    if (countries.length === 1) return countries[0]
    if (countries.length <= 3) return countries.join(', ')
    return `${countries.slice(0, 2).join(', ')} +${countries.length - 2} more`
  }

  private validateMaxzoom(maxzoom: number | undefined): void {
    if (typeof maxzoom !== 'number') return
    if (
      !Number.isInteger(maxzoom) ||
      maxzoom < EXTRACT_MIN_ZOOM ||
      maxzoom > EXTRACT_MAX_ZOOM
    ) {
      throw new Error(
        `maxzoom must be an integer in [${EXTRACT_MIN_ZOOM}, ${EXTRACT_MAX_ZOOM}]`
      )
    }
  }

  // go-pmtiles output format isn't stable across versions — parse loosely and
  // fall back to zeros. The extract can still proceed without an estimate.
  private parseDryRunOutput(output: string): { tiles: number; bytes: number } {
    let bytes = 0
    let tiles = 0

    const byteLine = output.match(/archive\s+size\s+of\s+([\d,.]+)\s*(B|KB|MB|GB|TB|bytes?)?/i)
    if (byteLine) {
      const raw = parseFloat(byteLine[1].replace(/,/g, ''))
      const unit = (byteLine[2] ?? 'B').toUpperCase()
      const multipliers: Record<string, number> = {
        B: 1,
        BYTE: 1,
        BYTES: 1,
        KB: 1_000,
        MB: 1_000_000,
        GB: 1_000_000_000,
        TB: 1_000_000_000_000,
      }
      bytes = Math.round(raw * (multipliers[unit] ?? 1))
    }

    const tileLine = output.match(/(?:tiles\s+to\s+extract|tiles)[^\d]*([\d,]+)/i)
    if (tileLine) {
      tiles = parseInt(tileLine[1].replace(/,/g, ''), 10) || 0
    }

    return { tiles, bytes }
  }

  async delete(file: string): Promise<void> {
    let fileName = file
    if (!fileName.endsWith('.pmtiles')) {
      fileName += '.pmtiles'
    }

    if (fileName === WORLD_BASEMAP_FILENAME) {
      throw new Error('The world basemap cannot be deleted')
    }

    const basePath = resolve(join(this.baseDirPath, 'pmtiles'))
    const fullPath = resolve(join(basePath, fileName))

    // Prevent path traversal — resolved path must stay within the storage directory
    if (!fullPath.startsWith(basePath + sep)) {
      throw new Error('Invalid filename')
    }

    const exists = await getFileStatsIfExists(fullPath)
    if (!exists) {
      throw new Error('not_found')
    }

    await deleteFileIfExists(fullPath)

    // Clean up InstalledResource entry
    const parsed = CollectionManifestService.parseMapFilename(fileName)
    if (parsed) {
      await InstalledResource.query()
        .where('resource_id', parsed.resource_id)
        .where('resource_type', 'map')
        .delete()
      logger.info(`[MapService] Deleted InstalledResource entry for: ${parsed.resource_id}`)
    }
  }

  /**
   * Gets the appropriate public URL for a map asset depending on environment. The host and protocol that the user
   * is accessing the maps from must match the host and protocol used in the generated URLs, otherwise maps will fail to load.
   * If you make changes to this function, you need to ensure it handles all the following cases correctly:
   * - No host provided (should default to localhost or env URL)
   * - Host provided as full URL (e.g. "http://example.com:8080")
   * - Host provided as host:port (e.g. "example.com:8080")
   * - Host provided as bare hostname (e.g. "example.com")
   * @param specifiedHost - the host as provided by the user/request, can be null or in various formats (full URL, host:port, bare hostname)
   * @param childPath - the path to append to the base URL (e.g. "basemaps-assets", "pmtiles")
   * @param protocol - the protocol to use in the generated URL (e.g. "http", "https"), defaults to "http"
   * @returns the public URL for the map asset
   */
  private getPublicFileBaseUrl(specifiedHost: string | null, childPath: string, protocol: string = 'http'): string {
    function getHost() {
      try {
        const localUrlRaw = env.get('URL')
        if (!localUrlRaw) return 'localhost'

        const localUrl = new URL(localUrlRaw)
        return localUrl.host
      } catch (error) {
        return 'localhost'
      }
    }

    function specifiedHostOrDefault() {
      if (specifiedHost === null) {
        return getHost()
      }
      // Try as a full URL first (e.g. "http://example.com:8080")
      try {
        const specifiedUrl = new URL(specifiedHost)
        if (specifiedUrl.host) return specifiedUrl.host
      } catch {}
      // Try as a bare host or host:port (e.g. "nomad-box:8080", "192.168.1.1:8080", "example.com")
      try {
        const specifiedUrl = new URL(`http://${specifiedHost}`)
        if (specifiedUrl.host) return specifiedUrl.host
      } catch {}
      return getHost()
    }

    const host = specifiedHostOrDefault();
    const withProtocol = `${protocol}://${host}`
    const baseUrlPath =
      process.env.NODE_ENV === 'production' ? childPath : urlJoin(this.mapStoragePath, childPath)

    const baseUrl = new URL(baseUrlPath, withProtocol).toString()
    return baseUrl
  }
}

function findExactGroupMatch(
  countries: CountryCode[],
  groups: CountryGroup[]
): CountryGroup | null {
  return (
    groups.find(
      (g) =>
        g.countries.length === countries.length &&
        g.countries.every((c, i) => c === countries[i])
    ) ?? null
  )
}
