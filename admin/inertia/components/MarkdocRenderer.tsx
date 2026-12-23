import React from 'react'
import Markdoc from '@markdoc/markdoc'
import { Heading } from './markdoc/Heading'
import { List } from './markdoc/List'
import { ListItem } from './markdoc/ListItem'
import { Image } from './markdoc/Image'
import { Table, TableHead, TableBody, TableRow, TableHeader, TableCell } from './markdoc/Table'

// Paragraph component. Markdoc puts an image in a paragraph of its own, and the Image component
// draws a <figure>, which a <p> cannot hold; such a paragraph renders as a <div>.
const Paragraph = ({ children }: { children: React.ReactNode }) => {
  const holdsFigure = React.Children.toArray(children).some(
    (child) => React.isValidElement(child) && child.type === Image
  )
  const Tag = holdsFigure ? 'div' : 'p'
  return <Tag className="mb-4 leading-relaxed text-ink">{children}</Tag>
}

// Link component
const Link = ({
  href,
  title,
  children,
}: {
  href: string
  title?: string
  children: React.ReactNode
}) => {
  const isExternal = href?.startsWith('http')
  return (
    <a
      href={href}
      title={title}
      className="rounded-sm text-link underline decoration-link/50 underline-offset-2 transition-[color,text-decoration-color] hover:text-ink hover:decoration-ink focus-visible:focus-ring"
      {...(isExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {children}
      {isExternal && <span className="sr-only"> (opens in a new tab)</span>}
    </a>
  )
}

// Inline code component. A long command or setting has no space to break at, so it may wrap
// anywhere instead of widening the page past a phone screen.
const InlineCode = ({ content, children }: { content?: string; children?: React.ReactNode }) => {
  return (
    <code className="bg-surface-2 text-ink border border-line px-1.5 py-0.5 rounded text-[0.875em] font-mono wrap-anywhere">
      {content || children}
    </code>
  )
}

// Code block component
const CodeBlock = ({
  content,
  language,
  children,
}: {
  content?: string
  language?: string
  children?: React.ReactNode
}) => {
  const code = content || (typeof children === 'string' ? children : '')
  return (
    <div className="my-6 overflow-hidden rounded-lg border border-line bg-code-surface">
      {language && (
        <div className="border-b border-code-ink/15 px-4 py-1.5 text-xs font-mono text-code-ink/80">
          {language}
        </div>
      )}
      {/* Focusable so a block wider than the page can be scrolled from the keyboard. The ring is
          the code colour: the light theme's accent ring would not show on the dark code surface. */}
      <pre
        tabIndex={0}
        aria-label={language ? `${language} code` : 'Code'}
        className="overflow-x-auto p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-code-ink"
      >
        <code className="text-sm font-mono text-code-ink leading-relaxed whitespace-pre">
          {code}
        </code>
      </pre>
    </div>
  )
}

// Horizontal rule component
const HorizontalRule = () => {
  return (
    <hr className="my-10 border-0 h-px bg-line-2" />
  )
}

// Callout component
const Callout = ({
  type = 'info',
  title,
  children,
}: {
  type?: string
  title?: string
  children: React.ReactNode
}) => {
  const styles: Record<string, string> = {
    info: 'bg-info-bg border-info-border text-ink',
    warning: 'bg-warning-bg border-warning-border text-ink',
    error: 'bg-danger-bg border-danger-border text-ink',
    success: 'bg-success-bg border-success-border text-ink',
  }

  return (
    <div className={`border-l-4 rounded-r-lg p-5 mb-6 ${styles[type] || styles.info}`}>
      {title && <h4 className="font-semibold mb-2">{title}</h4>}
      <div className="[&>p:last-child]:mb-0">{children}</div>
    </div>
  )
}

// Component mapping for Markdoc
const components = {
  Paragraph,
  Image,
  Link,
  InlineCode,
  CodeBlock,
  HorizontalRule,
  Callout,
  Heading,
  List,
  ListItem,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableHeader,
  TableCell,
}

interface MarkdocRendererProps {
  content: any // Markdoc transformed content
}

const MarkdocRenderer: React.FC<MarkdocRendererProps> = ({ content }) => {
  return (
    <div className="text-base text-ink">{Markdoc.renderers.react(content, React, { components })}</div>
  )
}

export default MarkdocRenderer
