import KVStore from '#models/kv_store'
import { SystemService } from '#services/system_service'
import { defineConfig } from '@adonisjs/inertia'
import type { InferSharedProps } from '@adonisjs/inertia/types'

let assistantNameCache: { value: string; expiresAt: number } | null = null

export function invalidateAssistantNameCache() {
  assistantNameCache = null
}

const DEFAULT_ASSISTANT_NAME = 'AI Assistant'

/**
 * The assistant name shared with every page, error pages included. When the database is
 * unreachable the default name is used and not cached, so a status page can still render
 * during the outage that caused it and the custom name returns once the database is back.
 */
export async function resolveAssistantName(): Promise<string> {
  const now = Date.now()
  if (assistantNameCache && now < assistantNameCache.expiresAt) {
    return assistantNameCache.value
  }
  let customName: string | null
  try {
    customName = await KVStore.getValue('ai.assistantCustomName')
  } catch {
    return DEFAULT_ASSISTANT_NAME
  }
  const value = customName && customName.trim() ? customName : DEFAULT_ASSISTANT_NAME
  assistantNameCache = { value, expiresAt: now + 60_000 }
  return value
}

const inertiaConfig = defineConfig({
  /**
   * Path to the Edge view that will be used as the root view for Inertia responses
   */
  rootView: 'inertia_layout',

  /**
   * Data that should be shared with all rendered pages
   */
  sharedData: {
    appVersion: () => SystemService.getAppVersion(),
    environment: process.env.NODE_ENV || 'production',
    aiAssistantName: resolveAssistantName,
  },

  /**
   * Options for the server-side rendering
   */
  ssr: {
    enabled: false,
    entrypoint: 'inertia/app/ssr.tsx',
  },
})

export default inertiaConfig

declare module '@adonisjs/inertia/types' {
  export interface SharedProps extends InferSharedProps<typeof inertiaConfig> {}
}
