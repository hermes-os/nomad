/**
 * SYSTEM_PROMPTS.drug_reference tells the model about the offline Drug Reference.
 * Nothing sent it: the block existed only in constants/ollama.ts. RagPipelineService
 * now adds it after the default prompt, and only where the FDA dataset has rows.
 *
 * Japa suite: RagPipelineService pulls in the AdonisJS container. Every dependency
 * is a fake, so no MySQL, Qdrant or Ollama is touched.
 */
import { test } from '@japa/runner'
import { RagPipelineService } from '#services/rag_pipeline_service'
import { DrugReferenceService } from '#services/drug_reference_service'
import { EvalGenerationService, MOCK_MODEL } from '#services/eval_generation_service'
import { SYSTEM_PROMPTS } from '../../constants/ollama.js'
import type { OllamaChatMessage } from '../../types/ollama.js'
import type { PipelineOptions } from '../../types/rag.js'
import type { Golden } from '../../app/utils/eval/golden_set.js'

function pipeline(opts: { rows: boolean; nomadMd?: string }) {
  const calls = { hasRows: 0 }
  const fakes = {
    ollamaService: {
      async getModelInfo() {
        return { hasThinking: false, parameterSize: '8.0B' }
      },
    },
    ragService: {},
    nomadMdService: {
      async getSystemPrompt() {
        return opts.nomadMd ?? null
      },
    },
    contextWindowService: {
      async windowFor() {
        return 4096
      },
    },
    tokenCalibration: {
      async ratioFor() {
        return 1
      },
    },
    relevanceJudge: {},
    drugReference: {
      async hasRows() {
        calls.hasRows++
        return opts.rows
      },
    },
  }
  const service = new RagPipelineService(
    fakes.ollamaService as any,
    fakes.ragService as any,
    fakes.nomadMdService as any,
    fakes.contextWindowService as any,
    fakes.tokenCalibration as any,
    fakes.relevanceJudge as any,
    fakes.drugReference as any
  )
  return { service, calls }
}

const question: OllamaChatMessage[] = [{ role: 'user', content: 'What helps a headache?' }]
// Retrieval is beside the point here; skipping it keeps every fake trivial.
const noRetrieval = { skipRetrieval: true }

const systemContents = (messages: OllamaChatMessage[]) =>
  messages.filter((m) => m.role === 'system').map((m) => m.content)

test.group('RagPipelineService | Drug Reference block', () => {
  test('follows the default prompt when the dataset has rows', async ({ assert }) => {
    const { service } = pipeline({ rows: true, nomadMd: 'Answer in metric units.' })

    const trace = await service.buildPrompt(question, 'llama3.1:8b', noRetrieval)

    assert.deepEqual(systemContents(trace.messages), [
      'Answer in metric units.',
      SYSTEM_PROMPTS.default,
      SYSTEM_PROMPTS.drug_reference,
    ])
  })

  test('is absent when the dataset has no rows', async ({ assert }) => {
    const { service } = pipeline({ rows: false })

    const trace = await service.buildPrompt(question, 'llama3.1:8b', noRetrieval)

    assert.deepEqual(systemContents(trace.messages), [SYSTEM_PROMPTS.default])
  })

  test('counts against the prompt budget like the default prompt', async ({ assert }) => {
    const withRows = await pipeline({ rows: true }).service.buildPrompt(
      question,
      'llama3.1:8b',
      noRetrieval
    )
    const without = await pipeline({ rows: false }).service.buildPrompt(
      question,
      'llama3.1:8b',
      noRetrieval
    )

    assert.isAbove(withRows.budget!.systemTokens, without.budget!.systemTokens)
  })

  test('is not added, nor looked up, when the caller sends its own system message', async ({
    assert,
  }) => {
    const { service, calls } = pipeline({ rows: true })
    const messages: OllamaChatMessage[] = [
      { role: 'system', content: 'You are a test harness.' },
      ...question,
    ]

    const trace = await service.buildPrompt(messages, 'llama3.1:8b', noRetrieval)

    assert.deepEqual(systemContents(trace.messages), ['You are a test harness.'])
    assert.equal(calls.hasRows, 0)
  })

  test('is not added, nor looked up, when the run skips it, as the generation evals do', async ({
    assert,
  }) => {
    const { service, calls } = pipeline({ rows: true })

    const trace = await service.buildPrompt(question, 'llama3.1:8b', {
      ...noRetrieval,
      skipDrugReference: true,
    })

    assert.deepEqual(systemContents(trace.messages), [SYSTEM_PROMPTS.default])
    assert.equal(calls.hasRows, 0)
  })
})

test.group('EvalGenerationService | Drug Reference block', () => {
  test('every generation mode asks the pipeline to skip it', async ({ assert }) => {
    // A score must not move because one machine has the FDA dataset installed.
    const seen: PipelineOptions[] = []
    const pipelineFake = {
      async buildPrompt(_messages: OllamaChatMessage[], _model: string, opts: PipelineOptions) {
        seen.push(opts)
        return { retrieved: [], injected: [], messages: [] }
      },
    }
    const corpusFake = {
      async loadCorpus() {
        return []
      },
    }
    const service = new EvalGenerationService({} as any, pipelineFake as any, corpusFake as any)
    const golden: Golden = {
      id: 'drug-ref-skip',
      query: 'What helps a headache?',
      turns: [],
      relevantDocIds: [],
      mustInclude: [],
      mustNotInclude: [],
      expectRefusal: true,
      tags: [],
    }

    for (const mode of ['e2e', 'oracle', 'noretrieval'] as const) {
      const result = await service.run([golden], { mode, model: MOCK_MODEL, repeats: 1 })
      assert.isUndefined(result.cases[0].error, mode)
    }

    assert.lengthOf(seen, 3)
    for (const opts of seen) assert.isTrue(opts.skipDrugReference)
  })
})

test.group('DrugReferenceService.hasRows', () => {
  test('looks once a minute rather than on every chat message', async ({ assert }) => {
    const service = new DrugReferenceService()
    let counted = 0
    let installed = true
    service.anyRow = async () => {
      counted++
      return installed
    }
    // A COUNT(*) over the whole label table would buy nothing here.
    service.rowCount = async () => {
      throw new Error('hasRows must not count the table')
    }
    // Earlier than any real clock reading, so whatever another test left cached has expired.
    const start = 1_000_000_000_000

    assert.isTrue(await service.hasRows(start))
    installed = false
    assert.isTrue(await service.hasRows(start + 59_000))
    assert.equal(counted, 1)

    assert.isFalse(await service.hasRows(start + 61_000))
    assert.equal(counted, 2)
  })

  test('a clock that stepped back reads the table again', async ({ assert }) => {
    const service = new DrugReferenceService()
    let counted = 0
    service.anyRow = async () => {
      counted++
      return true
    }
    const start = 1_000_000_000_000

    await service.hasRows(start)
    await service.hasRows(start - 1_000)

    assert.equal(counted, 2)
  })
})
