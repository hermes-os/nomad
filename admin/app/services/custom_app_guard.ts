import { dirname, normalize } from 'node:path'
import env from '#start/env'

/**
 * Security guardrails for user-defined ("custom app") containers.
 *
 * nomad runs containers as host siblings via the mounted Docker socket (DooD), so a
 * misconfigured bind mount or image is a real host-takeover vector. The posture here is
 * "guardrails with warnings": hard-block the genuinely catastrophic, warn-but-allow the merely
 * risky so a trusted admin keeps their power without an easy foot-gun.
 */

export interface GuardEvaluation {
  /** Hard rejections — the install cannot proceed until these are fixed. */
  blocked: string[]
  /** Advisory warnings — overridable via the "install anyway" force flag. */
  warnings: string[]
}

/** Absolute host directories that must never be bind-mounted into a custom container. */
const SYSTEM_BLOCK_PREFIXES = [
  '/etc',
  '/proc',
  '/sys',
  '/boot',
  '/dev',
  '/run',
  '/var/run',
  // Host binaries and libraries: a read-write bind here is root on the host at the next exec.
  // /usr also covers /usr/lib/systemd (unit files).
  '/usr',
  '/bin',
  '/sbin',
  '/lib',
  '/lib64',
  // root's home (authorized_keys, shell rc files), cron spools, and Docker's own state.
  '/root',
  '/var/spool/cron',
  '/var/lib/docker',
  '/var/lib/containerd',
  // dpkg's maintainer scripts (info/*.postinst, *.prerm) run as root at the next apt run.
  '/var/lib/dpkg',
]

/**
 * The places in a home directory that run code as its user, who on an appliance usually has
 * sudo: every hidden entry directly in it (`.ssh/authorized_keys`, `.bashrc`, `.profile`,
 * `.config/autostart`, `.local/bin`) and `bin`, which Debian's `.profile` puts on PATH once it
 * exists. Also the directories above them: mounting `/home` or `/home/<user>` hands the container
 * all of it. Other folders inside a home directory stay mountable.
 */
const USER_HOME_PRIVATE_PATTERN = /^\/home(\/[^/]+)?$|^\/home\/[^/]+\/(\.[^/]+|bin)(\/|$)/

/** `/home` and the home directories in it. */
const HOME_DIR_PATTERN = /^\/home(\/[^/]+)?$/

/**
 * Where the installer puts Nomad itself: compose.yml (APP_KEY and the database passwords; the
 * updater runs `compose up` on it as root), mysql/, redis/ and the sidecar build contexts. Only the
 * storage root inside it is meant to be mounted. Fixed rather than derived from the storage root,
 * which an operator may relocate to a data pool whose siblings are legitimate mounts.
 */
const NOMAD_INSTALL_DIR = '/opt/nomad'

/**
 * Upstream's install path. The installer and the updater move an install found there to
 * NOMAD_INSTALL_DIR and leave this path behind as a symlink to it, so on a migrated host it is the
 * install tree under another name, which checks that read paths as text would not see. On a host
 * without it, Docker would create it for a bind, and both scripts then refuse to run.
 */
const LEGACY_INSTALL_DIR = '/opt/project-nomad'

/**
 * The default storage root, the same path as DockerService.DEFAULT_HOST_STORAGE_ROOT. Custom apps
 * and edited curated apps keep their binds as saved, so after an operator relocates storage they
 * can still name this prefix. DockerService rewrites it to the real root whenever it creates a
 * container from a stored config (install, edit, image update), so the container mounts the moved
 * data. Such a bind is not Nomad's install tree, so it is not blocked, but it is outside storage
 * and gets a warning that names the new location, so the stored bind can be corrected.
 */
const DEFAULT_STORAGE_ROOT = '/opt/nomad/storage'

/**
 * Docker bind options a volume may carry as its third `host:container:options` segment, e.g. `ro`
 * or `ro,z`. A closed list, so the options segment can never smuggle in a path.
 */
export const BIND_MODE_PATTERN =
  /^(ro|rw|z|Z|rshared|shared|rslave|slave|rprivate|private|nocopy)(,(ro|rw|z|Z|rshared|shared|rslave|slave|rprivate|private|nocopy))*$/

export interface BindMountInput {
  host_path: string
  container_path: string
  mode?: string
}

/** Registries we ship curated apps from; anything else is allowed but warned on. */
const TRUSTED_REGISTRIES = ['docker.io', 'registry-1.docker.io', 'ghcr.io', 'lscr.io', 'quay.io']

/** Resolve the managed storage root (where bind mounts are expected to live). */
export function getStorageRoot(): string {
  return normalize(env.get('NOMAD_STORAGE_PATH', DEFAULT_STORAGE_ROOT)).replace(/\/+$/, '')
}

/**
 * Normalize an absolute path the way Docker cleans a bind source: collapse duplicate slashes and
 * `..`/`.` segments, strip any trailing slash. No case folding: Linux paths are case-sensitive, so
 * `/ETC` is a different (new, empty) directory, not `/etc`.
 *
 * Every check in this file reads the path as text, and symlinks are where that stops. Docker
 * follows a link in a bind source on the host each time the container starts. A container that can
 * write under the storage root can plant one (`ln -s / x`), and another bind whose path runs through
 * it reads as inside storage here but mounts the link's target. The admin does see the storage root
 * (/app/storage), but checking for links at save time would not close this: the link can be planted
 * or swapped before any later start.
 */
export function normalizeHostPath(p: string): string {
  return normalize(p).replace(/\/+$/, '') || '/'
}

/** True when `child` equals `ancestor` or sits beneath it. */
function isWithin(child: string, ancestor: string): boolean {
  return child === ancestor || child.startsWith(ancestor + '/')
}

/**
 * Evaluate user-supplied bind mounts. Hard-blocks the Docker socket, core system directories,
 * host binaries, root's home, cron spools, Docker's and dpkg's state, the hidden entries and bin
 * folder of users' home directories (a storage root inside one stays mountable), any directory
 * above one of those, nomad's own install tree apart from the storage root, and upstream's old
 * install path. Warns on any host path outside the managed storage root.
 */
export function evaluateBindMounts(volumes: BindMountInput[]): GuardEvaluation {
  const blocked: string[] = []
  const warnings: string[] = []

  const storageRoot = getStorageRoot()
  // The install tree is the parent of the storage root (e.g. /opt/nomad). Mounting it —
  // or any ancestor, up to and including `/` — would hand a container nomad's own files.
  const installRoot = dirname(storageRoot)

  for (const { host_path: hostPath, container_path: containerPath, mode } of volumes) {
    const host = normalizeHostPath(hostPath)

    if (!hostPath.startsWith('/')) {
      blocked.push(`Volume host path "${hostPath}" must be an absolute path.`)
      continue
    }
    if (!containerPath.startsWith('/')) {
      blocked.push(`Volume container path "${containerPath}" must be an absolute path.`)
      continue
    }

    // A colon is Docker's bind delimiter (host:container:options). A path containing one would be
    // re-split by Docker into a different mount than the one validated here — reject it outright so
    // the checks below can't be bypassed by a parse-differential. (The validator blocks this too;
    // this keeps the guard self-defending for any caller that skips validation.)
    if (hostPath.includes(':') || containerPath.includes(':')) {
      blocked.push(`Volume paths must not contain a colon (":"): "${hostPath}" → "${containerPath}".`)
      continue
    }
    if (mode !== undefined && !BIND_MODE_PATTERN.test(mode)) {
      blocked.push(
        `Volume options "${mode}" are not valid Docker bind options (e.g. "ro" or "ro,z").`
      )
      continue
    }

    // The Docker socket is the most dangerous mount of all — full control of the host daemon.
    if (host.endsWith('docker.sock') || /\/docker\.sock$/.test(host)) {
      blocked.push(
        `Mounting the Docker socket ("${hostPath}") is not allowed — it grants full host control.`
      )
      continue
    }

    // Core system directories, host binaries, root's home, cron, Docker and dpkg state, and any
    // directory above one of them (`/var` would hand over /var/spool/cron and /var/lib/docker).
    if (host === '/' || SYSTEM_BLOCK_PREFIXES.some((p) => isWithin(host, p) || isWithin(p, host))) {
      blocked.push(`Mounting system directory "${hostPath}" is not allowed.`)
      continue
    }
    // Storage the operator put in a hidden folder (~/.local/share/nomad, ~/.nomad) is still
    // storage, so the binds inside it pass. Not when the root is /home or a home directory, which
    // holds the .ssh and start-up files themselves.
    const inStorage = isWithin(host, storageRoot) && !HOME_DIR_PATTERN.test(storageRoot)
    if (USER_HOME_PRIVATE_PATTERN.test(host) && !inStorage) {
      blocked.push(
        `Mounting "${hostPath}" would expose a user's SSH keys, shell start-up files or ~/bin and is not allowed. Mount another folder inside the home directory instead.`
      )
      continue
    }

    // At or above nomad's own install tree (covers `/`, `/opt`, `/opt/nomad`, also when storage
    // was relocated), or inside it but outside storage (compose.yml, mysql/, redis/, the sidecars).
    // The default storage root is never part of that, also after a move (see DEFAULT_STORAGE_ROOT).
    if (
      host === installRoot ||
      isWithin(installRoot, host) ||
      isWithin(NOMAD_INSTALL_DIR, host) ||
      (isWithin(host, NOMAD_INSTALL_DIR) &&
        !isWithin(host, storageRoot) &&
        !isWithin(host, DEFAULT_STORAGE_ROOT))
    ) {
      blocked.push(
        `Mounting "${hostPath}" would expose Nomad's own files and is not allowed.`
      )
      continue
    }

    // Upstream's install path (see LEGACY_INSTALL_DIR), its storage/ too unless NOMAD_STORAGE_PATH
    // points there: a migration rewrote the stored binds to the new path. The directories above it
    // are blocked by the check before.
    if (isWithin(host, LEGACY_INSTALL_DIR) && !isWithin(host, storageRoot)) {
      blocked.push(
        `Mounting "${hostPath}" is not allowed: ${LEGACY_INSTALL_DIR} is Nomad's old install path, which links to ${NOMAD_INSTALL_DIR} on migrated hosts. Use a path under ${storageRoot} instead.`
      )
      continue
    }

    // Anything outside the managed storage root is allowed but flagged. A bind still under the
    // default storage root after a move most likely means the moved data: name its new path.
    if (!isWithin(host, storageRoot)) {
      warnings.push(
        isWithin(host, DEFAULT_STORAGE_ROOT)
          ? `Volume "${hostPath}" is under the default storage path (${DEFAULT_STORAGE_ROOT}), but storage has moved to ${storageRoot}. Use ${storageRoot}${host.slice(DEFAULT_STORAGE_ROOT.length)} instead.`
          : `Volume "${hostPath}" is outside the managed storage root (${storageRoot}). Make sure you trust this image with access to that path.`
      )
    }
  }

  return { blocked, warnings }
}

/**
 * Evaluate a Docker image reference. Hard-blocks malformed references; warns on moving tags
 * (`:latest`/untagged) and images from registries outside the trusted set.
 */
export function evaluateImageReference(image: string): GuardEvaluation {
  const blocked: string[] = []
  const warnings: string[] = []

  const ref = image.trim()
  // Loose validity check: no whitespace/control chars, and a sane character set for an image ref.
  if (!ref || /\s/.test(ref) || !/^[\w./:@-]+$/.test(ref)) {
    blocked.push(`"${image}" is not a valid image reference.`)
    return { blocked, warnings }
  }

  // Split off any digest, then any tag, to inspect the registry and tag.
  const [nameAndTag] = ref.split('@')
  const firstSegment = nameAndTag.split('/')[0]
  const hasRegistryHost =
    nameAndTag.includes('/') && (firstSegment.includes('.') || firstSegment.includes(':'))
  const registry = hasRegistryHost ? firstSegment.split(':')[0] : 'docker.io'

  if (!TRUSTED_REGISTRIES.includes(registry)) {
    warnings.push(
      `Image is from "${registry}", which is outside Nomad's trusted registries. Only install images you trust.`
    )
  }

  // Determine the tag (ignore a colon that's part of a registry host:port in the first segment).
  const remainder = hasRegistryHost ? nameAndTag.slice(firstSegment.length + 1) : nameAndTag
  const tag = remainder.includes(':') ? remainder.split(':').pop() : undefined
  const hasDigest = ref.includes('@sha256:')
  if (!hasDigest && (!tag || tag === 'latest')) {
    warnings.push(
      `Image "${image}" uses a moving tag (${tag ? ':latest' : 'no tag'}). Pin a specific version for reproducible installs.`
    )
  }

  return { blocked, warnings }
}

/** Combine bind-mount and image evaluations into a single result. */
export function evaluateCustomApp(input: {
  image?: string
  volumes?: BindMountInput[]
}): GuardEvaluation {
  const bind = evaluateBindMounts(input.volumes ?? [])
  const img = input.image ? evaluateImageReference(input.image) : { blocked: [], warnings: [] }
  return {
    blocked: [...bind.blocked, ...img.blocked],
    warnings: [...bind.warnings, ...img.warnings],
  }
}

/** Default resource caps applied to custom containers unless the user overrides them. */
export const DEFAULT_MEMORY_MB = 1024
export const DEFAULT_CPUS = 1
