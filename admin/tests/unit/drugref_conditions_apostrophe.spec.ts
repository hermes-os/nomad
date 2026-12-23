/**
 * Apostrophes in the conditions matcher. The curated spine writes three search terms with a
 * curly apostrophe (athlete’s foot, traveler’s diarrhea, swimmer’s ear), while FDA label text
 * and typed queries usually use a straight one, so both forms must match both ways, and the
 * FULLTEXT and LIKE searches must be given the straight form too.
 *
 * The module is in the browser bundle (the Drug Reference pages import remedySourceName from
 * it), so it must not use regex lookbehind, which older Safari versions reject at parse time.
 *
 * Pure: no MySQL, Redis or HTTP.
 */
import { test } from '@japa/runner'
import { readFile } from 'node:fs/promises'
import { CONDITIONS_FILE } from '../../app/data/conditions.js'
import {
  buildIndicationQuery,
  normalizeApostrophes,
  parseConditionsFile,
  situationsForIndications,
} from '../../util/conditions.js'

const spine = parseConditionsFile(CONDITIONS_FILE).conditions
const matches = (text: string) => situationsForIndications(text, spine).map((c) => c.slug)

test.group('conditions matcher apostrophes', () => {
  test('label text with a straight apostrophe matches the curly spine terms', ({ assert }) => {
    assert.include(matches("For the treatment of athlete's foot (tinea pedis)"), 'fungal-infection')
    assert.include(matches("Prevents and treats traveler's diarrhea"), 'diarrhea')
    assert.include(matches("Helps dry water in the ear; relieves swimmer's ear"), 'earache')
  })

  test('label text with a curly apostrophe still matches', ({ assert }) => {
    assert.include(matches('Cures athlete’s foot'), 'fungal-infection')
    assert.include(matches('Relieves swimmer’s ear'), 'earache')
  })

  test('a straight-apostrophe term matches curly label text', ({ assert }) => {
    const conditions = parseConditionsFile({
      version: 'test',
      conditions: [{ slug: 'itch', label: 'Itch', category: 'Skin', searchTerms: ["jock's itch"] }],
    }).conditions
    const slugs = (text: string) => situationsForIndications(text, conditions).map((c) => c.slug)
    assert.deepEqual(slugs('relieves jock’s itch'), ['itch'])
    assert.deepEqual(slugs('relieves jockʼs itch'), ['itch'])
    assert.deepEqual(slugs('relieves jocks itch'), [])
  })

  test('the FULLTEXT query carries the straight form as well as the curated one', ({ assert }) => {
    const terms = spine.find((c) => c.slug === 'fungal-infection')!.searchTerms
    assert.include(terms, 'athlete’s foot')
    assert.include(terms, "athlete's foot")
    const query = buildIndicationQuery(terms)
    assert.include(query, '"athlete’s foot"')
    assert.include(query, `"athlete's foot"`)
    // A term with no curly apostrophe is not doubled.
    assert.equal(query.match(/ringworm/g)?.length, 1)
  })

  test('normalizeApostrophes leaves other text alone', ({ assert }) => {
    assert.equal(normalizeApostrophes("‘a’ ʼb' c"), "'a' 'b' c")
    assert.equal(normalizeApostrophes('no apostrophe'), 'no apostrophe')
  })

  test('whole-word matching still holds at the start of the text and after punctuation', ({
    assert,
  }) => {
    assert.include(matches("athlete's foot"), 'fungal-infection')
    assert.include(matches('(ringworm)'), 'fungal-infection')
    assert.notInclude(matches('antiringworms'), 'fungal-infection')
  })

  test('the module has no regex lookbehind', async ({ assert }) => {
    const source = await readFile(new URL('../../util/conditions.ts', import.meta.url), 'utf8')
    assert.notMatch(source, /\(\?<[=!]/)
  })
})
