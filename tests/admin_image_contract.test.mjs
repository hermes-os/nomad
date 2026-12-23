import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'

const repositoryRoot = resolve(import.meta.dirname, '..')
const read = (relativePath) => readFileSync(join(repositoryRoot, relativePath), 'utf8')

// install_nomad.sh and update_nomad.sh give Redis a password only when the admin image's compiled
// env schema, /app/start/env.js, names REDIS_PASSWORD. If the image stopped keeping it there, every
// probe would fail and every install and update would quietly leave Redis without a password.
test('the admin image keeps the env schema where the install scripts look for REDIS_PASSWORD', () => {
  const productionStage = read('Dockerfile').split(/^FROM /m).at(-1)
  assert.match(productionStage, /^WORKDIR \/app$/m)
  assert.match(productionStage, /^COPY --from=build \/app\/build \/app$/m)
  // node ace build compiles admin/start/env.ts to build/start/env.js.
  assert.match(read('admin/start/env.ts'), /^\s*REDIS_PASSWORD: Env\.schema\.string\.optional\(\),$/m)

  for (const script of ['install/install_nomad.sh', 'install/update_nomad.sh']) {
    assert.match(
      read(script),
      /docker run --rm --network none --entrypoint grep "\$\w+" -q REDIS_PASSWORD \/app\/start\/env\.js/,
      `${script} probes /app/start/env.js`
    )
  }
})
