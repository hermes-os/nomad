import { Head } from '@inertiajs/react'
import ErrorLayout from '~/layouts/ErrorLayout'

export default function NotFound() {
  return (
    <>
      <Head title="Page not found" />
      <ErrorLayout status={404} title="Page not found">
        There is nothing at this address. It may have been mistyped, or the page may have moved.
      </ErrorLayout>
    </>
  )
}
