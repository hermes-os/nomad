import { Head, usePage } from '@inertiajs/react'
import ErrorLayout from '~/layouts/ErrorLayout'
import { UsePageProps } from '../../../types/system'

export default function ServerError({ error }: { error?: { message?: string; status?: number } }) {
  const { environment } = usePage().props as unknown as UsePageProps

  return (
    <>
      <Head title="Something went wrong" />
      <ErrorLayout
        status={error?.status ?? 500}
        title="Nomad hit a problem"
        retry
        details={environment === 'development' ? error?.message : undefined}
      >
        Something went wrong while loading this page. Try again in a moment, or go back to
        Home.
      </ErrorLayout>
    </>
  )
}
