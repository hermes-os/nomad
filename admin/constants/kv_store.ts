// The keys GET/PATCH /api/system/settings may read and write. Server-internal
// state (secrets such as 'apps.homebox.apiKeyPepper', update bookkeeping) stays
// out: services reach it through KVStore directly, which takes any KVStoreKey.
// tests/unit/settings_validator.spec.ts pins this list, so a change gets reviewed.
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
] as const

export type SettingsKey = (typeof SETTINGS_KEYS)[number]
