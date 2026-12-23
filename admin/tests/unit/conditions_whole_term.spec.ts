/**
 * Edge cases of the reverse link's whole-word matching (situationsForIndications), on
 * made-up conditions: punctuation counts as a word boundary, plurals of single words and of
 * phrases match, and a term is matched literally even when it holds regex syntax.
 *
 * Pure: no MySQL, Redis or HTTP.
 */
import { test } from '@japa/runner'
import { parseConditionsFile, situationsForIndications } from '../../util/conditions.js'

const conditions = parseConditionsFile({
  version: 'test',
  conditions: [
    { slug: 'gas', label: 'Gas', category: 'Stomach', searchTerms: ['gas'] },
    { slug: 'burns', label: 'Burns', category: 'Skin', searchTerms: ['minor burn'] },
    { slug: 'rash', label: 'Rash', category: 'Skin', searchTerms: ['rash'] },
    { slug: 'reflux', label: 'Reflux', category: 'Stomach', searchTerms: ['reflux (gerd)'] },
    { slug: 'dotted', label: 'Dotted', category: 'Test', searchTerms: ['a.b'] },
    { slug: 'vitamin', label: 'Vitamin', category: 'Test', searchTerms: ['b12'] },
  ],
}).conditions

const matches = (text: string) => situationsForIndications(text, conditions).map((c) => c.slug)

test.group('situationsForIndications whole-word matching', () => {
  test('punctuation, hyphens and case are word boundaries, letters are not', ({ assert }) => {
    assert.include(matches('Relieves GAS, bloating'), 'gas')
    assert.include(matches('Gas-X type antigas product (gas)'), 'gas')
    assert.notInclude(matches('gastric ulcer, gastroesophageal reflux'), 'gas')
    assert.notInclude(matches('a degassing step'), 'gas')
    // Any script's letters and digits count as part of a word.
    assert.notInclude(matches('gasé'), 'gas')
    assert.notInclude(matches('b123'), 'vitamin')
    assert.include(matches('vitamin b12.'), 'vitamin')
  })

  test('plural -s and -es match, for a word and for the last word of a phrase', ({ assert }) => {
    assert.include(matches('gases'), 'gas')
    assert.include(matches('rashes'), 'rash')
    assert.include(matches('minor burns and scalds'), 'burns')
    assert.notInclude(matches('minor burning'), 'burns')
  })

  test('regex syntax in a term is matched literally', ({ assert }) => {
    assert.include(matches('treats Reflux (GERD) symptoms'), 'reflux')
    assert.notInclude(matches('treats reflux gerd'), 'reflux')
    assert.include(matches('a.b'), 'dotted')
    assert.notInclude(matches('axb'), 'dotted')
  })
})
