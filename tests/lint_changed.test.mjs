import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'

const repositoryRoot = resolve(import.meta.dirname, '..')
const adminDirectory = join(repositoryRoot, 'admin')
const script = join(adminDirectory, 'scripts', 'lint_changed.mjs')
const skip = existsSync(join(adminDirectory, 'node_modules', 'eslint'))
  ? false
  : 'admin/node_modules is not installed (npm --prefix admin ci)'

// Prettier-clean in the admin's style, and free of other lint errors.
const CLEAN = "export function label(value: number) {\n  return value === 1 ? 'one' : 'other'\n}\n"
// Upstream's 4-space style: every indented line fails prettier/prettier.
const FOUR_SPACE = [
  'export function check(value: number) {',
  '    if (value === 1) {',
  "        return 'one'",
  '    }',
  "    return 'other'",
  '}',
  '',
].join('\n')

// Without the caller's GIT_* variables: from a git hook, GIT_DIR or GIT_INDEX_FILE would point
// every command at the real repository instead of the fixture.
const gitEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
)

function git(cwd, ...args) {
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd, encoding: 'utf8', env: gitEnv }
  ).trim()
}

const roots = []
test.after(() => {
  // Removes the node_modules symlink, not the admin's node_modules.
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

/**
 * A git repository with an admin/ directory that lints like the real one.
 * `files` (paths under admin/) are committed as the base, and origin/main
 * points at that commit.
 */
function repository(files) {
  const root = mkdtempSync(join(tmpdir(), 'nomad-lint-changed-'))
  roots.push(root)
  const admin = join(root, 'admin')
  mkdirSync(admin)
  copyFileSync(join(adminDirectory, 'eslint.config.js'), join(admin, 'eslint.config.js'))
  writeFileSync(
    join(admin, 'package.json'),
    JSON.stringify({ type: 'module', prettier: '@adonisjs/prettier-config' }, null, 2) + '\n'
  )
  symlinkSync(join(adminDirectory, 'node_modules'), join(admin, 'node_modules'))
  writeFileSync(join(root, '.gitignore'), 'node_modules\n')
  git(root, 'init', '--quiet', '--initial-branch=main')
  write(root, files)
  git(root, 'add', '.')
  git(root, 'commit', '--quiet', '-m', 'base')
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  return root
}

function write(root, files) {
  for (const [path, content] of Object.entries(files)) {
    const target = join(root, 'admin', path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content)
  }
}

function lintChanged(root, env = {}) {
  const result = spawnSync(process.execPath, [script], {
    cwd: join(root, 'admin'),
    encoding: 'utf8',
    env: { ...gitEnv, LINT_BASE: '', ...env },
  })
  return { status: result.status, output: result.stdout + result.stderr }
}

test('a new clean file passes', { skip }, () => {
  const root = repository({ 'app/base.ts': CLEAN })
  write(root, { 'app/added.ts': CLEAN })

  const result = lintChanged(root)
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /no new lint errors in 1 touched file \(base [0-9a-f]{7}\)/)
})

test('a new file with any error fails, prettier included', { skip }, () => {
  const root = repository({ 'app/base.ts': CLEAN })
  write(root, {
    'app/untracked.ts': 'export const one = "1";\n',
    'app/staged.ts': 'export function same(a: number) {\n  return a == 1\n}\n',
  })
  git(root, 'add', 'admin/app/staged.ts')

  const result = lintChanged(root)
  assert.equal(result.status, 1, result.output)
  assert.match(result.output, /^app\/untracked\.ts\n {2}prettier\/prettier: 0 -> 1$/m)
  assert.match(result.output, /^app\/staged\.ts\n {2}eqeqeq: 0 -> 1$/m)
  assert.match(result.output, /lint:changed: 2 rule counts rose in 2 of 2 touched files/)
})

test('a changed file fails when its errors rise and passes when they stay', { skip }, () => {
  const before = 'export function same(a: number) {\n  return a == 1\n}\n'
  const root = repository({ 'app/compare.ts': before })

  write(root, { 'app/compare.ts': '// Compares loosely.\n' + before })
  const unchanged = lintChanged(root)
  assert.equal(unchanged.status, 0, unchanged.output)
  assert.match(unchanged.output, /no new lint errors in 1 touched file/)

  write(root, { 'app/compare.ts': before + 'export const two = (a: number) => a == 2\n' })
  const risen = lintChanged(root)
  assert.equal(risen.status, 1, risen.output)
  assert.match(risen.output, /^app\/compare\.ts\n {2}eqeqeq: 1 -> 2$/m)
})

test('prettier does not count in a file that failed prettier at the base', { skip }, () => {
  const root = repository({ 'app/upstream.ts': FOUR_SPACE })

  write(root, {
    'app/upstream.ts': FOUR_SPACE.replace(
      "    return 'other'",
      "    if (value === 2) {\n        return 'two'\n    }\n    return 'other'"
    ),
  })
  const formatting = lintChanged(root)
  assert.equal(formatting.status, 0, formatting.output)

  write(root, { 'app/upstream.ts': FOUR_SPACE.replace('value === 1', 'value == 1') })
  const rule = lintChanged(root)
  assert.equal(rule.status, 1, rule.output)
  assert.match(rule.output, /^app\/upstream\.ts\n {2}eqeqeq: 0 -> 1\nlint:changed/m)
})

test('prettier counts in a file that was prettier-clean at the base', { skip }, () => {
  const root = repository({ 'app/clean.ts': CLEAN })
  write(root, { 'app/clean.ts': CLEAN + 'export const two = "two"\n' })

  const result = lintChanged(root)
  assert.equal(result.status, 1, result.output)
  assert.match(result.output, /^app\/clean\.ts\n {2}prettier\/prettier: 0 -> 1$/m)
})

test('a renamed file is compared with its base name', { skip }, () => {
  const root = repository({ 'app/old_name.ts': FOUR_SPACE })
  git(root, 'mv', 'admin/app/old_name.ts', 'admin/app/new_name.ts')
  write(root, { 'app/new_name.ts': '// Renamed.\n' + FOUR_SPACE })

  const result = lintChanged(root)
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /no new lint errors in 1 touched file/)
})

test('LINT_BASE replaces the merge-base with origin/main', { skip }, () => {
  const root = repository({ 'app/base.ts': CLEAN })
  write(root, { 'app/dirty.ts': 'export const one = "1"\n' })
  git(root, 'add', '.')
  git(root, 'commit', '--quiet', '-m', 'dirty')

  const againstMain = lintChanged(root)
  assert.equal(againstMain.status, 1, againstMain.output)
  assert.match(againstMain.output, /^app\/dirty\.ts$/m)

  const againstHead = lintChanged(root, { LINT_BASE: 'HEAD' })
  assert.equal(againstHead.status, 0, againstHead.output)
  assert.match(againstHead.output, /no new lint errors in 0 touched files/)

  const unknown = lintChanged(root, { LINT_BASE: 'no-such-ref' })
  assert.equal(unknown.status, 2, unknown.output)
  assert.match(unknown.output, /cannot resolve LINT_BASE=no-such-ref/)
})

test('a missing origin/main fails with the script message, not the git error', { skip }, () => {
  const root = repository({ 'app/base.ts': CLEAN })
  git(root, 'update-ref', '-d', 'refs/remotes/origin/main')

  const result = lintChanged(root)
  assert.equal(result.status, 2, result.output)
  assert.match(result.output, /cannot resolve the merge-base of HEAD and origin\/main/)
  assert.doesNotMatch(result.output, /fatal:/)
})

test('the base is the fork point, not the tip of origin/main', { skip }, () => {
  const root = repository({ 'app/base.ts': CLEAN })
  write(root, { 'app/dirty.ts': 'export const one = "1"\n' })
  git(root, 'add', '.')
  git(root, 'commit', '--quiet', '-m', 'dirty')
  // origin/main moves on with a commit that holds the same tree but not the branch.
  const side = git(
    root,
    'commit-tree',
    git(root, 'rev-parse', 'HEAD^{tree}'),
    '-p',
    'HEAD~1',
    '-m',
    'upstream moved'
  )
  git(root, 'update-ref', 'refs/remotes/origin/main', side)

  const result = lintChanged(root)
  assert.equal(result.status, 1, result.output)
  assert.match(result.output, /^app\/dirty\.ts$/m)
})

test('files outside admin/ and files ESLint does not check are left out', { skip }, () => {
  const root = repository({ 'app/base.ts': CLEAN })
  writeFileSync(join(root, 'outside.ts'), 'export const one = "1"\n')
  write(root, {
    'scripts/tool.mjs': 'export const one = "1"\n',
    'public/assets/bundle.ts': 'export const one = "1"\n',
  })

  const result = lintChanged(root)
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /no new lint errors in 0 touched files/)
})

test('React components are checked', { skip }, () => {
  const root = repository({ 'inertia/pages/base.tsx': CLEAN })
  write(root, {
    'inertia/pages/home.tsx':
      'export default function Home() {\n  return <p className="home">Home</p>;\n}\n',
  })

  const result = lintChanged(root)
  assert.equal(result.status, 1, result.output)
  assert.match(result.output, /^inertia\/pages\/home\.tsx\n {2}prettier\/prettier: 0 -> 1$/m)
})

test('frontend files may be named in camelCase or PascalCase', { skip }, () => {
  const root = repository({ 'inertia/pages/base.tsx': CLEAN })
  write(root, {
    'inertia/hooks/useLabel.ts': CLEAN,
    'inertia/hooks/useLabelView.tsx': CLEAN,
    'inertia/context/LabelContext.ts': CLEAN,
    'inertia/components/LabelBadge.tsx': CLEAN,
  })

  const result = lintChanged(root)
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /no new lint errors in 4 touched files/)
})
