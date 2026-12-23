import type { NomadInstalledModel } from '../../../types/ollama.js'

/** The part of `localStorage` the overrides need; injectable so the derivation can be tested. */
export interface OverrideStorage {
  getItem(key: string): string | null
}

type NamedModel = Pick<NomadInstalledModel, 'name'>

export const thinkingStorageKey = (model: string) => `nomad:thinking:${model}`

/**
 * Per-model thinking overrides remembered client-side. Only models with a stored
 * entry appear in the result; the rest fall back to the global default
 * (ai.autoThinking). A storage that is missing or throws (private mode, storage
 * disabled) yields no overrides rather than an error.
 *
 * The storage comes through a getter because the `localStorage` getter itself can
 * throw: with site data blocked, Chrome raises a SecurityError on the property
 * read, before any getItem call.
 */
export function readThinkingOverrides(
  models: ReadonlyArray<NamedModel>,
  getStorage: () => OverrideStorage | undefined
): Record<string, boolean> {
  const overrides: Record<string, boolean> = {}
  let storage: OverrideStorage | undefined
  try {
    storage = getStorage()
  } catch {
    return overrides
  }
  if (!storage) return overrides
  for (const model of models) {
    try {
      const stored = storage.getItem(thinkingStorageKey(model.name))
      if (stored !== null) overrides[model.name] = stored === 'true'
    } catch {
      // Storage unavailable: no override for this model.
    }
  }
  return overrides
}

/**
 * A stable key for the installed-model list, so effects keyed on it re-run when the
 * set of models changes and not when a refetch produces a new array with the same
 * contents (or a fresh empty array while the query has no data).
 */
export function modelNamesKey(models: ReadonlyArray<NamedModel>): string {
  return models.map((model) => model.name).join('\n')
}
