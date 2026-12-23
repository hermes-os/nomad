import { test } from '@japa/runner'
import axios from 'axios'
import { BenchmarkService } from '#services/benchmark_service'
import { OllamaService } from '#services/ollama_service'

/**
 * The live benchmark view's AI tile shows tokens per second and the time to the first token
 * from the telemetry frames' stage_metric. The AI stage must report each timed run there, or
 * the tile reads "Waiting for first token..." for the whole stage.
 */

test.group('BenchmarkService | live AI metric', () => {
  test('each timed AI run is reported as the stage metric', async ({ assert, cleanup }) => {
    const service = new BenchmarkService({
      getServiceURL: async () => 'http://ollama.test',
    } as any) as any
    const metrics: Array<[string, number, number | undefined]> = []
    service.telemetry = {
      setStage() {},
      setGpuStats() {},
      setStageMetric: (kind: string, value: number, ttft?: number) =>
        metrics.push([kind, value, ttft]),
    }
    service._updateStatus = () => {}
    service._probeGpuStats = async () => null
    service._unloadResidentModels = async () => {}
    const runs = [
      { tps: 10, ttft: 300 }, // warm-up, discarded
      { tps: 40, ttft: 120 },
      { tps: 42, ttft: 110 },
      { tps: 41, ttft: 115 },
    ]
    service._runSingleAIInference = async () => runs.shift() ?? { tps: 41, ttft: 115 }

    const originalGet = axios.get
    const originalDownload = OllamaService.prototype.downloadModel
    axios.get = (async () => ({ data: { version: '0.0.0' } })) as typeof axios.get
    OllamaService.prototype.downloadModel = (async () => ({ success: true })) as any
    cleanup(() => {
      axios.get = originalGet
      OllamaService.prototype.downloadModel = originalDownload
    })

    const scores = await service._runAIBenchmark()
    assert.isAbove(metrics.length, 0, 'the AI stage reported a live metric')
    assert.deepEqual(metrics[0], ['tokens_per_sec', 40, 120])
    assert.deepEqual(metrics.at(-1)?.[0], 'tokens_per_sec')
    assert.equal(scores.ai_tokens_per_second, 41)
  })
})
