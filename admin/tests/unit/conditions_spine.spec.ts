/**
 * Guards the curated condition spine against keyword collisions (#422).
 *
 * Bare tokens such as "fever", "cold" or "pressure" are substrings of phrases
 * that other OTC monographs use ("hay fever", "cold sores", "sinus congestion
 * and pressure"), so the reverse link on every label page and the LIKE fallback
 * of the situation finder filed antihistamines under Fever, cold-sore creams
 * under Common cold and decongestants under Gas & bloating. The spine is the
 * single source of truth (collections/conditions.json, regenerated into
 * app/data/conditions.ts), so these tests run the shipped spine through the real
 * matcher with monograph-style indication text. Dropping the bare tokens also
 * dropped real matches, so the phrases that replaced them ("reduce fever",
 * "pain and fever", "due to a cold", "cold or flu") are pinned here too.
 *
 * Pure: no MySQL, Redis or HTTP.
 */
import { test } from '@japa/runner'
import { CONDITIONS_FILE } from '../../app/data/conditions.js'
import {
  buildIndicationQuery,
  parseConditionsFile,
  situationsForIndications,
} from '../../util/conditions.js'

const spine = parseConditionsFile(CONDITIONS_FILE).conditions

/** Slugs the reverse link files a label under. */
const matches = (indications: string) =>
  situationsForIndications(indications, spine).map((c) => c.slug)

const termsOf = (slug: string) =>
  spine.find((c) => c.slug === slug)!.searchTerms.map((t) => t.toLowerCase())

// Indication wording lifted from the OTC monographs (21 CFR 341 cold/cough/
// allergy, 343 analgesic, 332 antiflatulent, 338 sleep aid) and from typical
// docosanol, antihypertensive and oncology labels.
const ANTIHISTAMINE =
  'Temporarily relieves these symptoms due to hay fever or other upper respiratory allergies: runny nose; sneezing; itchy, watery eyes; itching of the nose or throat.'
const COLD_SORE_CREAM =
  'Treats cold sores/fever blisters on the face or lips. Shortens healing time and duration of symptoms: tingling, pain, burning, and/or itching.'
const DECONGESTANT =
  'Temporarily relieves sinus congestion and pressure. Temporarily relieves nasal congestion due to the common cold, hay fever, or other upper respiratory allergies.'
const ANTIHYPERTENSIVE =
  'Indicated for the treatment of hypertension, to lower blood pressure. Lowering blood pressure reduces the risk of fatal and nonfatal cardiovascular events.'
const COLORECTAL_RX =
  'Indicated for the treatment of patients with metastatic colorectal cancer in combination with fluoropyrimidine-based chemotherapy.'
const ANALGESIC =
  'Temporarily relieves minor aches and pains due to: the common cold, headache, backache, minor pain of arthritis, toothache, muscular aches, premenstrual and menstrual cramps. Temporarily reduces fever.'
const ANTIFLATULENT =
  'Relieves bloating, pressure, fullness or stuffed feeling commonly referred to as gas.'
const SLEEP_AID = 'Helps to reduce difficulty falling asleep.'
// Wordings the bare "fever" and "cold" tokens used to catch, and the phrases
// that now carry them: aspirin, Rx analgesic and cold/flu combination labels.
const ASPIRIN =
  'For the temporary relief of minor aches and pains due to headache, muscle pain, toothache and menstrual pain, and to reduce fever.'
const RX_ANALGESIC = 'Indicated for the relief of mild to moderate pain and fever.'
const COLD_AND_FLU =
  'Temporarily relieves these symptoms due to a cold or flu: minor aches and pains, headache, sore throat, nasal congestion, sneezing, runny nose.'
const COLD_ONLY = 'Temporarily relieves these symptoms due to a cold: cough, runny nose, sneezing.'
const COLD_SORE_ANALGESIC =
  'Temporarily relieves pain and itching associated with cold sores and fever blisters.'
// "relief of fever" would catch this one, so it is no Fever search term.
const COLD_SORE_RELIEF = 'For the temporary relief of fever blisters and cold sores.'
// Rx wordings where "gas" sits inside a longer word, and an OTC one where "minor burn" does.
const OMEPRAZOLE_RX =
  'Indicated for the short-term treatment of active benign gastric ulcer and for the treatment of heartburn and other symptoms associated with gastroesophageal reflux disease (GERD).'
const METOCLOPRAMIDE_RX =
  'Indicated for the treatment of symptomatic, documented gastroesophageal reflux and for the relief of symptoms associated with acute and recurrent diabetic gastroparesis.'
const MISOPROSTOL_RX =
  'Indicated for reducing the risk of NSAID-induced gastric ulcers in patients at high risk of complications from gastric ulcer.'
const MINOR_BURNING = 'For temporary relief of minor burning and irritation of the eye.'
// True matches the whole-word rule must keep: a bare "gas" and a plural "burns".
const STOMACH_RELIEVER =
  'Relieves heartburn, indigestion, upset stomach, nausea, gas, belching and fullness.'
const BURN_GEL =
  'For temporary relief of pain and itching associated with minor burns, sunburn and scalds.'

test.group('condition spine: the reported false matches no longer occur', () => {
  test('a hay-fever antihistamine is not filed under Fever', ({ assert }) => {
    const slugs = matches(ANTIHISTAMINE)
    assert.notInclude(slugs, 'fever')
    assert.include(slugs, 'allergic-reaction')
  })

  test('a cold-sore cream is not filed under Fever or Common cold', ({ assert }) => {
    const slugs = matches(COLD_SORE_CREAM)
    assert.notInclude(slugs, 'fever')
    assert.notInclude(slugs, 'common-cold')
    assert.include(slugs, 'canker-sores')
  })

  test('a sinus decongestant is not filed under Gas & bloating', ({ assert }) => {
    const slugs = matches(DECONGESTANT)
    assert.notInclude(slugs, 'gas')
    assert.notInclude(slugs, 'fever')
    assert.include(slugs, 'nasal-congestion')
  })

  test('an antihypertensive ("lower blood pressure") is not filed under Gas & bloating', ({
    assert,
  }) => {
    assert.notInclude(matches(ANTIHYPERTENSIVE), 'gas')
  })

  test('a colorectal-cancer label is not filed under Hemorrhoids', ({ assert }) => {
    assert.notInclude(matches(COLORECTAL_RX), 'hemorrhoids')
  })

  test('ulcer and reflux labels ("gastric", "gastroesophageal") are not filed under Gas & bloating', ({
    assert,
  }) => {
    for (const label of [OMEPRAZOLE_RX, METOCLOPRAMIDE_RX, MISOPROSTOL_RX]) {
      assert.notInclude(matches(label), 'gas', label)
    }
  })

  test('a label for "minor burning" is not filed under Burns', ({ assert }) => {
    assert.notInclude(matches(MINOR_BURNING), 'burns')
  })
})

test.group('condition spine: the true matches still hold', () => {
  test('an analgesic/antipyretic still matches Fever, Pain, Headache and Common cold', ({
    assert,
  }) => {
    const slugs = matches(ANALGESIC)
    assert.include(slugs, 'fever')
    assert.include(slugs, 'pain')
    assert.include(slugs, 'headache')
    assert.include(slugs, 'common-cold')
  })

  test('a whole "gas" and a plural "burns" still match', ({ assert }) => {
    assert.include(matches(STOMACH_RELIEVER), 'gas')
    assert.include(matches(BURN_GEL), 'burns')
    // The ulcer label still names heartburn, as a word of its own.
    assert.include(matches(OMEPRAZOLE_RX), 'heartburn')
  })

  test('an antiflatulent still matches Gas & bloating', ({ assert }) => {
    assert.include(matches(ANTIFLATULENT), 'gas')
  })

  test('a sleep aid still matches Sleeplessness', ({ assert }) => {
    assert.include(matches(SLEEP_AID), 'sleeplessness')
  })

  test('an aspirin label ("to reduce fever") still matches Fever', ({ assert }) => {
    assert.include(matches(ASPIRIN), 'fever')
  })

  test('an analgesic label ("relief of ... pain and fever") still matches Fever', ({ assert }) => {
    assert.include(matches(RX_ANALGESIC), 'fever')
  })

  test('a cold/flu label ("due to a cold or flu") still matches Common cold', ({ assert }) => {
    assert.include(matches(COLD_AND_FLU), 'common-cold')
  })

  test('a cold label ("symptoms due to a cold") still matches Common cold', ({ assert }) => {
    assert.include(matches(COLD_ONLY), 'common-cold')
  })

  test('the replacement phrases do not pull cold-sore products back in', ({ assert }) => {
    for (const text of [COLD_SORE_CREAM, COLD_SORE_ANALGESIC, COLD_SORE_RELIEF]) {
      const slugs = matches(text)
      assert.notInclude(slugs, 'fever')
      assert.notInclude(slugs, 'common-cold')
    }
  })
})

test.group('condition spine: colliding bare tokens stay out of the JSON', () => {
  test('the tokens behind the reported false matches are no search term anywhere', ({ assert }) => {
    // Each of these is a word inside a phrase another condition legitimately
    // uses ("hay fever", "cold sores", "sinus pressure", "colorectal"), so it
    // can never be a safe bare search term.
    for (const token of ['fever', 'cold', 'pressure', 'rectal', 'nighttime']) {
      for (const c of spine) {
        assert.notInclude(termsOf(c.slug), token, `"${token}" is a bare search term of ${c.slug}`)
      }
    }
  })

  test('"gas" is a search term of the Gas condition only', ({ assert }) => {
    const carriers = spine.filter((c) => termsOf(c.slug).includes('gas'))
    assert.deepEqual(
      carriers.map((c) => c.slug),
      ['gas']
    )
  })

  test('the Fever FULLTEXT query is made of quoted phrases only', ({ assert }) => {
    // A bare `fever` token matches "hay fever" and "fever blisters" rows in
    // NATURAL LANGUAGE MODE; quoted phrases do not.
    const query = buildIndicationQuery(termsOf('fever'))
    assert.isNotEmpty(query)
    for (const part of query.match(/"[^"]+"|\S+/g) ?? []) {
      assert.match(part, /^".+"$/, `unquoted token in the Fever query: ${part}`)
    }
  })

  test('the Common cold FULLTEXT query has no bare "cold" token', ({ assert }) => {
    // "colds" is a different FULLTEXT word, but an unquoted term such as
    // "cold/flu" is split on the slash and brings the bare `cold` token back.
    const query = buildIndicationQuery(termsOf('common-cold'))
    assert.isNotEmpty(query)
    for (const part of query.match(/"[^"]+"|\S+/g) ?? []) {
      if (part.startsWith('"')) continue
      assert.notMatch(part, /\bcold\b/i, `bare cold token in the Common cold query: ${part}`)
    }
  })
})
