import { Component, createElement, type ErrorInfo, type ReactNode } from 'react'
import type { ResolvedComponent } from '@inertiajs/react'
import type { PageProps } from '@inertiajs/core'
import ErrorLayout from './ErrorLayout'

interface PageErrorBoundaryProps {
  children: ReactNode
  /** Show the error message under the text: development builds only. */
  showDetails?: boolean
}

interface PageErrorBoundaryState {
  error: Error | null
}

/**
 * Catches an error thrown while a page renders, so a bug shows a way out instead of unmounting
 * the whole app to an empty screen. app.tsx keys one boundary per page visit, so the next visit
 * (the browser's Back button included) starts clean.
 */
export default class PageErrorBoundary extends Component<
  PageErrorBoundaryProps,
  PageErrorBoundaryState
> {
  state: PageErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: unknown): PageErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('The page failed to render:', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <ErrorLayout
        title="This page stopped working"
        retry
        details={this.props.showDetails ? error.message : undefined}
      >
        Something on this page failed while it was being displayed. Try again, or go back to
        Home.
      </ErrorLayout>
    )
  }
}

/**
 * Inertia's default page rendering for app.tsx's render prop, a page's `layout` property included.
 * No page sets one today: each page renders its own layout. One that did would not persist across
 * visits, since app.tsx keys the boundary around it by visit; move the key inside it then.
 */
export function renderPage({
  Component,
  key,
  props,
}: {
  Component: ResolvedComponent
  key: number | null
  props: PageProps
}): ReactNode {
  const page = createElement(Component, { key, ...props })
  const { layout } = Component
  if (Array.isArray(layout)) {
    return layout.reduceRight<ReactNode>(
      (children, Layout) => createElement(Layout, { ...props, children }),
      page
    )
  }
  return typeof layout === 'function' ? (layout as (page: ReactNode) => ReactNode)(page) : page
}
