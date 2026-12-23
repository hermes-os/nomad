import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import api from '~/lib/api'
import AppShell from './AppShell'

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  const { data, isLoading } = useQuery({
    queryKey: ['docs'],
    queryFn: async () => {
      const docs = await api.listDocs()
      // api.listDocs shows its own error toast and returns nothing. The throw records the
      // failure, so the next docs page asks again; a retry here would repeat the toast.
      if (!docs) throw new Error('The docs list could not be loaded.')
      return docs
    },
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  })

  const items = useMemo(() => {
    if (isLoading || !data) return []

    return data.map((doc) => ({
      name: doc.title,
      href: `/docs/${doc.slug}`,
      current: false,
    }))
  }, [data, isLoading])

  return <AppShell nav={{ title: 'Documentation', items }}>{children}</AppShell>
}
