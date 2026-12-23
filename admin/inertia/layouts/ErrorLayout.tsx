import NomadMark from '~/components/brand/NomadMark'

interface ErrorLayoutProps {
  title: string
  /** One or two sentences on what happened and what to do. */
  children: React.ReactNode
  /** The HTTP status, shown small above the title. */
  status?: number
  /** Offer "Try again" (a reload) before the way home. */
  retry?: boolean
  /** Raw detail for developers. Pass it in development only; production never shows one. */
  details?: string
}

/**
 * The screen for a missing page, a server error or a page that crashed. It stands alone, with
 * no app bar and no API calls, because what the full shell talks to may be what failed. The way
 * home is a plain link, so it works even when the client-side router is in a bad state.
 */
export default function ErrorLayout({ title, children, status, retry, details }: ErrorLayoutProps) {
  return (
    <main
      id="main"
      tabIndex={-1}
      className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-6 py-16 text-center text-ink focus:outline-none"
    >
      <NomadMark className="size-16 text-accent-ink" />
      {status !== undefined && (
        <p className="mt-6 text-sm font-medium text-ink-3">Error {status}</p>
      )}
      <h1
        className={
          status !== undefined ? 'mt-1 text-2xl font-semibold' : 'mt-6 text-2xl font-semibold'
        }
      >
        {title}
      </h1>
      <p className="mt-3 max-w-md text-base text-ink-2">{children}</p>
      {details && (
        <pre className="mt-6 max-w-2xl overflow-x-auto whitespace-pre-wrap rounded-md border border-line bg-surface-2 p-3 text-left font-mono text-xs text-ink-2">
          {details}
        </pre>
      )}
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        {retry && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-11 cursor-pointer items-center rounded-md border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2 focus-visible:focus-ring"
          >
            Try again
          </button>
        )}
        <a
          href="/home"
          className="inline-flex h-11 items-center rounded-md bg-accent px-4 text-sm font-medium text-on-accent hover:bg-accent-hover focus-visible:focus-ring"
        >
          Go to Home
        </a>
      </div>
    </main>
  )
}
