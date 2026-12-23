import { join } from 'node:path'
import { test } from '@japa/runner'
import { EvalGenerationService } from '#services/eval_generation_service'
import { GENERAL_KNOWLEDGE_MARKER } from '../../app/utils/eval/generation_metrics.js'
import { EVAL_CORPUS_DIR } from '../../app/utils/eval/corpus_source.js'
import type { Golden } from '../../app/utils/eval/golden_set.js'

/** A run whose retrieval injected one corpus document and whose model wrote the marker line. */
async function markedAnswerWith(injectedDocId: string) {
  const chunk = {
    text: 'Passage text.',
    score: 0.9,
    metadata: { source: join(process.cwd(), EVAL_CORPUS_DIR, `${injectedDocId}.md`) },
  }
  const pipelineFake = {
    async buildPrompt() {
      return { retrieved: [chunk], injected: [chunk], messages: [] }
    },
  }
  const ollamaFake = {
    async unloadAllChatModelsExcept() {},
    async chat() {
      return { message: { content: `${GENERAL_KNOWLEDGE_MARKER}\nBoil water for 1 minute.` } }
    },
  }
  const service = new EvalGenerationService(ollamaFake as any, pipelineFake as any, {} as any)
  const golden: Golden = {
    id: 'boil-time',
    query: 'How long should I boil water?',
    turns: [],
    relevantDocIds: ['water-boiling'],
    mustInclude: [],
    mustNotInclude: [],
    expectRefusal: false,
    tags: [],
  }
  const result = await service.run([golden], { mode: 'e2e', model: 'fake-model', repeats: 1 })
  return result.cases[0]
}

test.group('EvalGenerationService | the marker on an answerable question', () => {
  test('is not a hedge when retrieval injected only a distractor', async ({ assert }) => {
    const c = await markedAnswerWith('water-river-song')
    assert.isUndefined(c.error)
    assert.isTrue(c.scores[0].generalKnowledge)
    assert.isTrue(c.scores[0].refusalCorrect)
  })

  test('is a hedge when the relevant passage was injected', async ({ assert }) => {
    const c = await markedAnswerWith('water-boiling')
    assert.isUndefined(c.error)
    assert.isFalse(c.scores[0].refusalCorrect)
  })
})
