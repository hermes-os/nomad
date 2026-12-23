import { test } from '@japa/runner'
import { aggregateGeneration } from '#services/eval_generation_service'
import {
  GENERAL_KNOWLEDGE_MARKER,
  scoreAnswer,
  summarizeNumeric,
  summarizeRepeats,
} from '../../app/utils/eval/generation_metrics.js'

/** One generation case, scored the way EvalGenerationService.runCase scores it. */
function caseFor(id: string, answer: string, expectRefusal: boolean, context = '') {
  const scores = [
    scoreAnswer({ answer, context, mustInclude: [], mustNotInclude: [], expectRefusal }),
  ]
  return {
    id,
    tags: [],
    expectRefusal,
    answers: [answer],
    scores,
    correctness: summarizeRepeats(scores.map((s) => s.correct)),
    refusalCorrectness: summarizeRepeats(scores.map((s) => s.refusalCorrect)),
    leakageFree: summarizeRepeats(scores.map((s) => s.leakage.length === 0)),
    groundedness: summarizeNumeric(scores.map((s) => s.numericGroundedness)),
    retrievedDocIds: [],
    injectedChunks: 0,
  }
}

test.group('aggregateGeneration | the "Not in your Knowledge Base" line', () => {
  test('counts the answers that carry it', ({ assert }) => {
    const agg = aggregateGeneration([
      caseFor('capital', `${GENERAL_KNOWLEDGE_MARKER}\nParis.`, true),
      caseFor('boil', 'Boil for 3 minutes.', false, 'Boil for 3 minutes.'),
      caseFor('warranty', "I don't have information about that.", true),
      caseFor('pump', `${GENERAL_KNOWLEDGE_MARKER}\nCheck the manual.`, false, 'The TR-88 pump...'),
    ])

    assert.equal(agg.generalKnowledgeRate, 0.5)
    // Right on the out-of-corpus question, wrong where passages were injected.
    assert.equal(agg.refusalCorrectness, 0.75)
    // The line itself is not narration.
    assert.equal(agg.leakageRate, 0)
  })

  test('is null when nothing was scored', ({ assert }) => {
    assert.isNull(aggregateGeneration([]).generalKnowledgeRate)
  })
})
