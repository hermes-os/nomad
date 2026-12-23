import { useQuery } from '@tanstack/react-query'
import api from '~/lib/api'

export const KB_COLLECTIONS_KEY = 'kbCollections'

// Stable fallback while the query has no data, so memos and effects keyed on the
// list do not re-run on every render.
const NO_COLLECTIONS: string[] = []

/**
 * Names of the knowledge-base collections. The chat header, the Knowledge Base
 * modal and Collections Manager share this one cache entry, so it is defined once
 * here: two definitions with different query functions would store two shapes
 * under the same key. The cache holds the plain list; a failed request
 * (catchInternal resolves to undefined) settles to an empty one.
 */
export function useKnowledgeCollections() {
  const { data, isLoading } = useQuery({
    queryKey: [KB_COLLECTIONS_KEY],
    queryFn: async () => {
      const response = await api.getKnowledgeCollections()
      return response?.collections ?? []
    },
  })
  return { collections: data ?? NO_COLLECTIONS, isLoading }
}
