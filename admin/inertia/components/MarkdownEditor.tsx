import { useEffect, useRef } from 'react'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { markdown } from '@codemirror/lang-markdown'
import { oneDark } from '@codemirror/theme-one-dark'
import { basicSetup } from 'codemirror'
import { useThemeContext } from '~/providers/ThemeProvider'

interface MarkdownEditorProps {
  /** Initial document contents. Read once on mount; later edits are reported via onChange. */
  initialValue: string
  onChange: (value: string) => void
  className?: string
  /** Accessible name of the editing area. Read once on mount, like initialValue. */
  ariaLabel?: string
}

/** One Dark's two text colours that read under 4.5:1, lifted to at least 4.7:1 on its editor
 * background (#282c34) and on its active line (#2c313a): the grey of comments, link text and
 * meta marks (#7d8799, 3.6:1), and the coral of headings and names (#e06c75, 4.1:1). */
const DARK_TEXT_COLORS = { comment: '#959eae', coral: '#e57d86' }

const darkHighlightOverrides = HighlightStyle.define([
  { tag: [tags.meta, tags.comment, tags.link], color: DARK_TEXT_COLORS.comment },
  {
    tag: [tags.name, tags.deleted, tags.character, tags.propertyName, tags.macroName, tags.heading],
    color: DARK_TEXT_COLORS.coral,
  },
])

/** One Dark, with its gutter numbers lifted from 3.9:1 to 5.3:1 or more against its background
 * and the colours above. Listed first so they take precedence over One Dark's own. */
const darkTheme = [
  EditorView.theme({ '.cm-gutters': { color: '#9da5b4' } }, { dark: true }),
  syntaxHighlighting(darkHighlightOverrides),
  oneDark,
]

/**
 * A thin React wrapper that mounts a CodeMirror 6 editor tuned for Markdown.
 * The editor is uncontrolled after mount (its state lives in CodeMirror); the
 * current value is surfaced to the parent through onChange. The one-dark theme
 * is applied via a Compartment so light/dark toggles reconfigure in place
 * without rebuilding the document.
 */
export default function MarkdownEditor({
  initialValue,
  onChange,
  className,
  ariaLabel = 'Markdown editor',
}: MarkdownEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)
  const themeCompartment = useRef(new Compartment())
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const { theme } = useThemeContext()

  useEffect(() => {
    if (!hostRef.current) return

    const state = EditorState.create({
      doc: initialValue,
      extensions: [
        basicSetup,
        markdown(),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': ariaLabel }),
        // Fill the host element and scroll internally rather than growing the page. The focus
        // ring sits just inside the edge, where a clipping parent cannot hide it.
        EditorView.theme({
          '&': { height: '100%' },
          '.cm-scroller': { overflow: 'auto' },
          '&.cm-focused': { outline: '2px solid var(--color-focus-ring)', outlineOffset: '-2px' },
        }),
        themeCompartment.current.of(theme === 'dark' ? darkTheme : []),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString())
          }
        }),
      ],
    })

    const view = new EditorView({ state, parent: hostRef.current })
    viewRef.current = view

    return () => {
      view.destroy()
      viewRef.current = null
    }
    // Mount once; initialValue/theme changes are handled below or by remounting.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: themeCompartment.current.reconfigure(theme === 'dark' ? darkTheme : []),
    })
  }, [theme])

  return <div ref={hostRef} className={className} />
}
