import { test } from '@japa/runner'
import { create } from 'tar'
import {
  link,
  mkdtemp,
  mkdir,
  readdir,
  readFile,
  rm,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createBaseAssetsEntryFilter,
  extractBaseAssets,
  isAllowedBaseAssetsEntry,
} from '#services/map_service'

// storage/maps is served at the site root, so whatever comes out of the base-assets archive is
// immediately part of the app. Only the style file and the basemaps-assets tree may be extracted.

async function makeArchive(
  root: string,
  entries: Record<string, string>,
  links: { symlinks?: Record<string, string>; hardlinks?: Record<string, string> } = {},
  absoluteFile?: string
) {
  for (const [rel, content] of Object.entries(entries)) {
    await mkdir(join(root, 'archive', rel, '..'), { recursive: true })
    await writeFile(join(root, 'archive', rel), content)
  }
  for (const [rel, target] of Object.entries(links.symlinks ?? {})) {
    await mkdir(join(root, 'archive', rel, '..'), { recursive: true })
    await symlink(target, join(root, 'archive', rel))
  }
  for (const [rel, existing] of Object.entries(links.hardlinks ?? {})) {
    await mkdir(join(root, 'archive', rel, '..'), { recursive: true })
    await link(join(root, 'archive', existing), join(root, 'archive', rel))
  }
  const tarPath = join(root, 'base-assets.tar.gz')
  const paths = ['archive']
  if (absoluteFile) paths.push(absoluteFile)
  // preservePaths keeps an absolute path in the archive as an absolute entry name.
  await create({ gzip: true, file: tarPath, cwd: root, preservePaths: !!absoluteFile }, paths)
  return tarPath
}

const listTree = async (dir: string): Promise<string[]> => {
  const out: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = entry.name
    out.push(rel)
    if (entry.isDirectory()) {
      const children = await listTree(join(dir, rel))
      out.push(...children.map((child) => `${rel}/${child}`))
    }
  }
  return out.sort()
}

test.group('base assets extraction', (group) => {
  let root: string
  group.each.setup(async () => {
    root = await mkdtemp(join(tmpdir(), 'nomad-base-assets-'))
    return () => rm(root, { recursive: true, force: true })
  })

  test('isAllowedBaseAssetsEntry admits only files and directories under the expected paths', ({
    assert,
  }) => {
    for (const [path, type] of [
      ['archive/nomad-base-styles.json', 'File'],
      ['archive/nomad-base-styles.json', 'OldFile'],
      ['archive/basemaps-assets', 'Directory'],
      ['archive/basemaps-assets/', 'Directory'],
      ['archive/basemaps-assets/fonts/Noto Sans Regular', 'Directory'],
      ['archive/basemaps-assets/fonts/Noto Sans Regular/0-255.pbf', 'File'],
      ['archive/basemaps-assets/sprites/v4/light.json', 'ContiguousFile'],
      ['archive/basemaps-assets/sprites/v4/light@2x.png', 'File'],
      // An archive made from inside its directory: `strip: 1` removes the leading `.`.
      ['./nomad-base-styles.json', 'File'],
      ['./basemaps-assets/fonts/a.pbf', 'File'],
    ] as const) {
      assert.isTrue(isAllowedBaseAssetsEntry(path, type), `${type} ${path}`)
    }
    for (const [path, type] of [
      ['archive/index.html', 'File'],
      ['archive/evil.js', 'File'],
      ['archive/pmtiles/world.pmtiles', 'File'],
      ['archive/nomad-base-styles.json', 'SymbolicLink'],
      ['archive/nomad-base-styles.json', 'Directory'],
      ['archive/nomad-base-styles.json/x', 'File'],
      ['archive/basemaps-assets/escape', 'SymbolicLink'],
      ['archive/basemaps-assets/hard', 'Link'],
      ['archive/basemaps-assets/dev', 'CharacterDevice'],
      ['archive/basemaps-assets/fifo', 'FIFO'],
      ['archive/basemaps-assets', 'GNUDumpDir'],
      // Under basemaps-assets, only the glyphs and sprites MapLibre fetches: no page or script.
      ['archive/basemaps-assets', 'File'],
      ['archive/basemaps-assets/index.html', 'File'],
      ['archive/basemaps-assets/fonts/x.js', 'File'],
      ['archive/basemaps-assets/fonts/a.pbf.html', 'File'],
      ['archive/basemaps-assets/sprites/v4/light.svg', 'File'],
      ['archive/basemaps-assets/sprites/v4/light.html', 'File'],
      ['archive/basemaps-assets/light.json', 'File'],
      ['archive/basemaps-assets/fonts.pbf', 'File'],
      ['archive/basemaps-assets/../index.html', 'File'],
      ['archive/basemaps-assets/./../../x', 'File'],
      ['archive/basemaps-assets//x', 'File'],
      ['../basemaps-assets/x', 'File'],
      ['/archive/nomad-base-styles.json', 'File'],
      ['/basemaps-assets/x', 'File'],
      ['C:/archive/basemaps-assets/x', 'File'],
      ['archive\\basemaps-assets\\x', 'File'],
      ['archive', 'Directory'],
      ['archive/', 'Directory'],
      ['nomad-base-styles.json', 'File'],
      ['', 'File'],
    ] as const) {
      assert.isFalse(isAllowedBaseAssetsEntry(path, type), `${type} ${path}`)
    }
  })

  test('the entry filter stops admitting entries once a cap is passed', ({ assert }) => {
    const font = (name: string) => `archive/basemaps-assets/fonts/${name}.pbf`
    const bySize = createBaseAssetsEntryFilter(100, 10)
    assert.isTrue(bySize.filter(font('a'), { type: 'File', size: 60 }))
    assert.isTrue(bySize.filter(font('b'), { type: 'File', size: 40 }))
    assert.isFalse(bySize.exceeded)
    assert.isFalse(bySize.filter(font('c'), { type: 'File', size: 1 }))
    assert.isTrue(bySize.exceeded)
    // Once over, nothing else gets in, however small.
    assert.isFalse(bySize.filter(font('d'), { type: 'File', size: 0 }))

    const byCount = createBaseAssetsEntryFilter(1000, 2)
    assert.isTrue(byCount.filter('archive/basemaps-assets', { type: 'Directory', size: 0 }))
    assert.isTrue(byCount.filter(font('a'), { type: 'File', size: 0 }))
    assert.isFalse(byCount.filter(font('b'), { type: 'File', size: 0 }))
    assert.isTrue(byCount.exceeded)
  })

  test('extracts only the styles file and assets tree, replacing the previous ones', async ({
    assert,
  }) => {
    const outside = join(root, 'outside.txt')
    await writeFile(outside, 'absolute')
    const tarPath = await makeArchive(
      root,
      {
        'nomad-base-styles.json': '{"version":8}',
        'basemaps-assets/fonts/a.pbf': 'font',
        'basemaps-assets/sprites/light.json': '{}',
        'basemaps-assets/index.html': '<script>alert(1)</script>',
        'basemaps-assets/sprites/evil.svg': '<svg onload="alert(1)"/>',
        'index.html': '<script>alert(1)</script>',
        'evil.js': 'alert(1)',
        'pmtiles/world.pmtiles': 'not a map',
      },
      {
        symlinks: {
          'basemaps-assets/escape': '../../../..',
          'basemaps-assets/passwd': '/etc/passwd',
          'styles-link': '/etc/hostname',
        },
        hardlinks: { 'basemaps-assets/fonts/hard.pbf': 'basemaps-assets/fonts/a.pbf' },
      },
      outside
    )
    const dest = join(root, 'maps')
    await mkdir(join(dest, 'basemaps-assets', 'fonts'), { recursive: true })
    await mkdir(join(dest, 'pmtiles'), { recursive: true })
    await writeFile(join(dest, 'basemaps-assets', 'fonts', 'stale.pbf'), 'old')
    await writeFile(join(dest, 'nomad-base-styles.json'), '{"version":7}')
    await writeFile(join(dest, 'pmtiles', 'keep.pmtiles'), 'keep')

    await extractBaseAssets(tarPath, dest)

    assert.deepEqual(await listTree(dest), [
      'basemaps-assets',
      'basemaps-assets/fonts',
      'basemaps-assets/fonts/a.pbf',
      'basemaps-assets/sprites',
      'basemaps-assets/sprites/light.json',
      'nomad-base-styles.json',
      'pmtiles',
      'pmtiles/keep.pmtiles',
    ])
    assert.equal(await readFile(join(dest, 'nomad-base-styles.json'), 'utf8'), '{"version":8}')
    assert.equal(await readFile(join(dest, 'pmtiles', 'keep.pmtiles'), 'utf8'), 'keep')
  })

  test('clears scratch directories an earlier process left behind, not one in use', async ({
    assert,
  }) => {
    const tarPath = await makeArchive(root, {
      'nomad-base-styles.json': '{"version":8}',
      'basemaps-assets/fonts/a.pbf': 'font',
    })
    const dest = join(root, 'maps')
    // A process that died mid-extract never ran its cleanup; its scratch is older than this one.
    await mkdir(join(dest, '.base-assets-dead', 'basemaps-assets'), { recursive: true })
    await utimes(join(dest, '.base-assets-dead'), 0, 0)
    // Another extraction in this process, still running.
    await mkdir(join(dest, '.base-assets-busy'), { recursive: true })

    await extractBaseAssets(tarPath, dest)

    const left = await readdir(dest)
    assert.sameMembers(left, ['.base-assets-busy', 'basemaps-assets', 'nomad-base-styles.json'])
  })

  test('an archive without the expected content is refused and leaves the served tree untouched', async ({
    assert,
  }) => {
    const tarPath = await makeArchive(root, {
      'index.html': '<h1>owned</h1>',
      'basemaps-assets/fonts/x.pbf': 'x',
    })
    const dest = join(root, 'maps')
    await mkdir(dest, { recursive: true })
    await writeFile(join(dest, 'nomad-base-styles.json'), '{"version":7}')

    await assert.rejects(
      () => extractBaseAssets(tarPath, dest),
      /styles file and the assets directory/
    )
    assert.deepEqual(await listTree(dest), ['nomad-base-styles.json'])
    assert.equal(await readFile(join(dest, 'nomad-base-styles.json'), 'utf8'), '{"version":7}')
  })

  test('an archive over the size cap is refused and leaves the served tree untouched', async ({
    assert,
  }) => {
    const tarPath = await makeArchive(root, {
      'nomad-base-styles.json': '{"version":8}',
      'basemaps-assets/fonts/big.pbf': 'x'.repeat(4096),
    })
    const dest = join(root, 'maps')
    await mkdir(join(dest, 'basemaps-assets'), { recursive: true })
    await writeFile(join(dest, 'nomad-base-styles.json'), '{"version":7}')

    await assert.rejects(() => extractBaseAssets(tarPath, dest, { maxBytes: 1024 }), /larger than/)
    assert.deepEqual(await listTree(dest), ['basemaps-assets', 'nomad-base-styles.json'])
    assert.equal(await readFile(join(dest, 'nomad-base-styles.json'), 'utf8'), '{"version":7}')
  })
})
