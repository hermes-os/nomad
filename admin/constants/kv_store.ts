export const SETTINGS_KEYS = [
  'chat.suggestionsEnabled',
  'chat.lastModel',
  'ui.hasVisitedEasySetup',
  'ui.theme',
  'ui.serviceLogsUrl',
  'system.earlyAccess',
  'system.internetStatusTestUrl',
  'ai.assistantCustomName',
  'ai.remoteOllamaUrl',
  'ai.ollamaFlashAttention',
  'ai.autoThinking',
  'ai.tasksModel',
  'ai.contextWindow',
  'ai.keepAlive',
  'ai.responseStyle',
  'ai.amdHsaOverride',
  'rag.defaultIngestPolicy',
  'rag.enabled',
  'rag.minRelevance',
  'rag.relevanceCheck',
  'autoUpdate.enabled',
  'autoUpdate.windowStart',
  'autoUpdate.windowEnd',
  'autoUpdate.cooloffHours',
  'appAutoUpdate.enabled',
  'contentAutoUpdate.enabled',
  'contentAutoUpdate.windowStart',
  'contentAutoUpdate.windowEnd',
  'contentAutoUpdate.cooloffHours',
  'contentAutoUpdate.maxBytesPerWindow',
  'benchmark.rerunBannerDismissed',
  // Not here on purpose: `apps.homebox.apiKeyPepper` is a secret DockerService generates and
  // injects into the Homebox container. Reading it would let a client forge Homebox API keys, and
  // writing it would revoke every key already issued.
] as const

export type SettingsKey = (typeof SETTINGS_KEYS)[number]
