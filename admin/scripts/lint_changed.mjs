/**
 * Lints the files a change touches and fails when they gain lint errors.
 *
 *   npm run lint:changed               (from admin/)
 *   LINT_BASE=<ref> npm run lint:changed
 *
 * The base is the merge-base of HEAD and origin/main, or LINT_BASE when set.
 * Touched files are the .ts and .tsx files under this directory that were
 * added, changed, renamed or copied between the base and the working tree,
 * untracked files included, and that ESLint does not ignore. A copy counts as
 * a new file. Each one is linted twice
 * with the working tree's config: as it is now, and as it was at the base
 * (under its base name). The script fails when any rule's error count in a
 * file rises. `prettier/prettier` counts only in files that were
 * prettier-clean at the base: upstream files written in a 4-space style fail
 * prettier on every line, and this fork keeps upstream's formatting. A new
 * file has no base, so it has to be fully clean.
 *
 * `npm run lint` still lints everything, and fails on upstream's own errors.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { ESLint } from 'eslint'

const PRETTIER_RULE = 'prettier/prettier'
const PARSE_ERROR = '(parse error)'
const LINTED_EXTENSIONS = /\.tsx?$/

// git's stderr is captured, not printed: a failing call throws with it in the error message, and
// resolveBase replaces that with its own.
function git(args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

function resolveBase() {
  const requested = process.env.LINT_BASE
  try {
    if (requested) {
      return git(['rev-parse', '--verify', '--quiet', `${requested}^{commit}`]).trim()
    }
    return git(['merge-base', 'HEAD', 'origin/main']).trim()
  } catch {
    const name = requested ? `LINT_BASE=${requested}` : 'the merge-base of HEAD and origin/main'
    throw new Error(`cannot resolve ${name}; fetch origin or set LINT_BASE to a commit`)
  }
}

/**
 * Touched files under the current directory, relative to it, each with the
 * path it had at the base (null for a file that is new since the base).
 */
function touchedFiles(base) {
  const files = []
  const diff = git(['diff', '-z', '--name-status', '-M', '--diff-filter=AMR', '--relative', base])
  const fields = diff.split('\0').filter(Boolean)
  for (let index = 0; index < fields.length; ) {
    const status = fields[index++]
    if (status.startsWith('R')) {
      const basePath = fields[index++]
      files.push({ path: fields[index++], basePath })
    } else {
      const path = fields[index++]
      files.push({ path, basePath: status === 'A' ? null : path })
    }
  }
  const untracked = git(['ls-files', '-z', '--others', '--exclude-standard'])
  for (const path of untracked.split('\0').filter(Boolean)) {
    files.push({ path, basePath: null })
  }
  return files.filter((file) => LINTED_EXTENSIONS.test(file.path))
}

function errorCounts(result) {
  const counts = new Map()
  for (const message of result?.messages ?? []) {
    if (message.severity !== 2) continue
    const rule = message.ruleId ?? PARSE_ERROR
    counts.set(rule, (counts.get(rule) ?? 0) + 1)
  }
  return counts
}

async function lintSource(eslint, source, filePath) {
  const [result] = await eslint.lintText(source, { filePath, warnIgnored: false })
  return errorCounts(result)
}

/**
 * The rules whose error count rose from `before` to `after`.
 */
function risenRules(before, after) {
  const prettierCounts = !before.has(PRETTIER_RULE)
  const risen = []
  for (const [rule, count] of after) {
    if (rule === PRETTIER_RULE && !prettierCounts) continue
    const previous = before.get(rule) ?? 0
    if (count > previous) risen.push({ rule, before: previous, after: count })
  }
  return risen.sort((a, b) => a.rule.localeCompare(b.rule))
}

async function main() {
  const base = resolveBase()
  const shortBase = base.slice(0, 7)
  const eslint = new ESLint({ cwd: process.cwd() })

  const files = []
  for (const file of touchedFiles(base)) {
    if (!(await eslint.isPathIgnored(file.path))) files.push(file)
  }

  const failures = []
  for (const file of files) {
    const after = await lintSource(eslint, readFileSync(file.path, 'utf8'), file.path)
    const before = file.basePath
      ? await lintSource(eslint, git(['show', `${base}:./${file.basePath}`]), file.basePath)
      : new Map()
    const risen = risenRules(before, after)
    if (risen.length > 0) failures.push({ path: file.path, risen })
  }

  const scope = `${files.length} touched file${files.length === 1 ? '' : 's'} (base ${shortBase})`
  if (failures.length === 0) {
    console.log(`lint:changed: no new lint errors in ${scope}.`)
    return
  }

  for (const failure of failures) {
    console.log(failure.path)
    for (const { rule, before, after } of failure.risen) {
      console.log(`  ${rule}: ${before} -> ${after}`)
    }
  }
  const ruleCount = failures.reduce((total, failure) => total + failure.risen.length, 0)
  console.log(
    `lint:changed: ${ruleCount} rule count${ruleCount === 1 ? '' : 's'} rose in ` +
      `${failures.length} of ${scope}.`
  )
  process.exitCode = 1
}

try {
  await main()
} catch (error) {
  console.error(`lint:changed: ${error.message}`)
  process.exitCode = 2
}
