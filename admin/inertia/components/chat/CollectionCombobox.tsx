import { Portal } from '@headlessui/react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

interface CollectionComboboxProps {
  /** Current value. Empty string means "Uncategorized". */
  value: string
  onChange: (value: string) => void
  /** Presets + known-in-use tags, already merged and deduped by the caller. */
  options: string[]
  placeholder?: string
  allowUncategorized?: boolean
  className?: string
  /** Takes no input while true, as while a change saves. The field stays read-only rather than
   * disabled, because a disabled field drops keyboard focus to <body>. */
  disabled?: boolean
  /** Accessible name, for a field that no <label> wraps. */
  ariaLabel?: string
  /** Leaving the field keeps what was typed, as Enter would, instead of putting the value back.
   * For a field that a button beside it reads, such as the upload row's; a table row's field
   * leaves it off, so tabbing past a half-typed name does not move the file. */
  commitOnBlur?: boolean
}

export type CollectionOption = {
  kind: 'uncategorized' | 'existing' | 'create'
  /** The value onChange receives. */
  value: string
  label: string
}

/**
 * The rows of the list for what is in the field. Filtering and the "+ Create" row only start
 * once the user has typed: the field opens holding the current value, which must not filter the
 * list down to itself. Names are matched without case; the server trims, lowercases and caps
 * them (sanitizeCollectionName), so a new name is offered lowercased.
 */
export function collectionOptions(
  options: string[],
  query: string,
  userTyped: boolean,
  allowUncategorized: boolean
): CollectionOption[] {
  const normalized = query.trim().toLowerCase()
  const filter = userTyped ? normalized : ''
  const rows: CollectionOption[] = []
  if (allowUncategorized) rows.push({ kind: 'uncategorized', value: '', label: 'Uncategorized' })
  for (const option of options) {
    if (!filter || option.toLowerCase().includes(filter)) {
      rows.push({ kind: 'existing', value: option, label: option })
    }
  }
  const exactMatch = options.some((option) => option.toLowerCase() === normalized)
  if (userTyped && normalized && !exactMatch) {
    rows.push({ kind: 'create', value: normalized, label: `+ Create "${normalized}"` })
  }
  return rows
}

/**
 * What Enter commits with no row active: the option the text names, a new collection, or
 * Uncategorized for an empty field. Null when there is nothing to commit.
 */
export function typedValue(
  options: string[],
  query: string,
  allowUncategorized: boolean
): string | null {
  const trimmed = query.trim()
  if (!trimmed) return allowUncategorized ? '' : null
  return (
    options.find((option) => option.toLowerCase() === trimmed.toLowerCase()) ??
    trimmed.toLowerCase()
  )
}

/** The row an arrow key moves to, wrapping at both ends. -1 is no active row. */
export function moveActive(active: number, key: 'ArrowDown' | 'ArrowUp', count: number): number {
  if (count === 0) return -1
  if (key === 'ArrowDown') return active < 0 || active >= count - 1 ? 0 : active + 1
  return active <= 0 ? count - 1 : active - 1
}

export type KeyAction = 'open' | 'move' | 'commit-active' | 'commit-typed' | 'close' | 'pass'

/**
 * What a key does in the field. The arrow keys open a closed list and move through an open one;
 * Enter commits the active row, or with none what was typed; Escape closes the list and puts the
 * value back, and passes through to the dialog around the field once there is nothing to undo.
 */
export function keyAction(
  key: string,
  state: { isOpen: boolean; hasActiveRow: boolean; query: string; value: string }
): KeyAction {
  switch (key) {
    case 'ArrowDown':
    case 'ArrowUp':
      return state.isOpen ? 'move' : 'open'
    case 'Enter':
      return state.hasActiveRow ? 'commit-active' : 'commit-typed'
    case 'Escape':
      return !state.isOpen && state.query === state.value ? 'pass' : 'close'
    default:
      return 'pass'
  }
}

/**
 * What leaving the field commits: with commitOnBlur, what was typed, under Enter's rule.
 * Null puts the current value back.
 */
export function blurValue(
  options: string[],
  query: string,
  userTyped: boolean,
  allowUncategorized: boolean,
  commitOnBlur: boolean
): string | null {
  if (!commitOnBlur || !userTyped) return null
  return typedValue(options, query, allowUncategorized)
}

/** Where the fixed list sits: below its field, or above it, anchored by its bottom edge. */
export type ListPosition = {
  left: number
  top?: number
  bottom?: number
  width: number
  maxHeight: number
}

const LIST_MAX_HEIGHT = 224 // matches max-h-56
const LIST_GAP = 4

/**
 * The list's place for a field at `rect` in a viewport `viewportHeight` tall. It flips above the
 * field when it would run off the bottom and there is more room above. A flipped list is anchored
 * by its bottom edge, so a short list sits on its field instead of floating as high as a full one,
 * and its height is capped to the room above.
 */
export function listPosition(
  rect: { left: number; top: number; bottom: number; width: number },
  viewportHeight: number
): ListPosition {
  const spaceBelow = viewportHeight - rect.bottom
  const flipUp = spaceBelow < LIST_MAX_HEIGHT + LIST_GAP && rect.top > spaceBelow
  return flipUp
    ? {
        left: rect.left,
        bottom: viewportHeight - rect.top + LIST_GAP,
        width: rect.width,
        maxHeight: Math.min(LIST_MAX_HEIGHT, rect.top - 2 * LIST_GAP),
      }
    : { left: rect.left, top: rect.bottom + LIST_GAP, width: rect.width, maxHeight: LIST_MAX_HEIGHT }
}

/**
 * A creatable combobox for collection tags, in the ARIA combobox pattern: the field is the
 * combobox, the list is a listbox, and the arrow keys move the active row while focus stays in
 * the field. Enter commits the active row, or with none what was typed; Escape closes the list
 * and puts the current value back. A name that matches no collection is offered as "+ Create".
 *
 * The list renders in a Headless UI portal with fixed positioning. Inside a dialog that portal
 * belongs to the dialog, so a click in the list is not a click outside it and the list is not
 * made inert; and no ancestor with overflow other than visible (a table cell's `truncate`, the
 * Knowledge Base table's scroller, the dialog body) can clip it.
 */
export default function CollectionCombobox({
  value,
  onChange,
  options,
  placeholder = 'Uncategorized',
  allowUncategorized = true,
  className = '',
  disabled = false,
  ariaLabel,
  commitOnBlur = false,
}: CollectionComboboxProps) {
  const [query, setQuery] = useState(value)
  const [isOpen, setIsOpen] = useState(false)
  // Whether the user has typed since the list opened.
  const [userTyped, setUserTyped] = useState(false)
  const [active, setActive] = useState(-1)
  const containerRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<ListPosition | null>(null)
  const listId = useId()

  useEffect(() => {
    setQuery(value)
  }, [value])

  const rows = collectionOptions(options, query, userTyped, allowUncategorized)
  const expanded = isOpen && !disabled && rows.length > 0
  const optionId = (index: number) => `${listId}-option-${index}`

  const open = () => {
    if (disabled) return
    setIsOpen(true)
    // Start on the current value, so the arrow keys move on from it.
    setActive(
      collectionOptions(options, query, false, allowUncategorized).findIndex(
        (row) => row.kind !== 'create' && row.value === value
      )
    )
  }

  const close = () => {
    setIsOpen(false)
    setQuery(value)
    setUserTyped(false)
    setActive(-1)
  }

  const commit = (next: string) => {
    onChange(next)
    setQuery(next)
    setIsOpen(false)
    setUserTyped(false)
    setActive(-1)
  }

  const reposition = useCallback(() => {
    const input = containerRef.current
    if (!input) return
    setPosition(listPosition(input.getBoundingClientRect(), window.innerHeight))
  }, [])

  useLayoutEffect(() => {
    if (!expanded) return
    reposition()
    // Capture, so scrolling in any ancestor scroller keeps the list attached to its field.
    window.addEventListener('scroll', reposition, true)
    window.addEventListener('resize', reposition)
    return () => {
      window.removeEventListener('scroll', reposition, true)
      window.removeEventListener('resize', reposition)
    }
  }, [expanded, reposition])

  useEffect(() => {
    if (expanded && active !== -1) {
      document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' })
    }
    // optionId only depends on listId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, active])

  // The active row, while the list shows one.
  const activeRow = expanded ? rows[active] : undefined

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return
    const action = keyAction(e.key, { isOpen, hasActiveRow: !!activeRow, query, value })
    if (action === 'pass') return
    e.preventDefault()
    switch (action) {
      case 'open':
        open()
        return
      case 'move':
        setActive(moveActive(active, e.key as 'ArrowDown' | 'ArrowUp', rows.length))
        return
      case 'commit-active':
        commit(activeRow!.value)
        return
      case 'commit-typed': {
        const typed = typedValue(options, query, allowUncategorized)
        if (typed !== null) commit(typed)
        return
      }
      case 'close':
        // Closes the list only; the dialog around the field closes on the next Escape.
        e.stopPropagation()
        close()
    }
  }

  const handleBlur = () => {
    const next = blurValue(options, query, userTyped, allowUncategorized, commitOnBlur)
    if (next === null) close()
    else commit(next)
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <input
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={activeRow ? optionId(active) : undefined}
        value={query}
        readOnly={disabled}
        onChange={(e) => {
          setQuery(e.target.value)
          setIsOpen(true)
          setUserTyped(true)
          setActive(-1)
        }}
        onFocus={open}
        onClick={() => !isOpen && open()}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className="w-full rounded border border-line-strong bg-surface-primary px-2 py-1 text-sm text-text-primary focus:outline-2 focus:-outline-offset-2 focus:outline-focus-ring read-only:bg-disabled-bg read-only:text-disabled-ink"
      />
      {expanded && position && (
        <Portal>
          <ul
            id={listId}
            role="listbox"
            aria-label={ariaLabel ?? 'Collections'}
            // Keeps focus in the field, which owns the list, through a click on a row or the
            // scrollbar.
            onMouseDown={(e) => e.preventDefault()}
            style={position}
            className="fixed z-[60] overflow-auto rounded border border-line-strong bg-surface-3 py-1 shadow-lg"
          >
            {rows.map((row, index) => (
              <li
                key={`${row.kind}:${row.value}`}
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                onMouseMove={() => index !== active && setActive(index)}
                onClick={() => commit(row.value)}
                className={[
                  'cursor-pointer px-2 py-1.5 text-sm',
                  row.kind === 'create'
                    ? 'border-t border-line font-medium text-accent-ink'
                    : row.kind === 'uncategorized'
                      ? 'text-ink-2'
                      : 'text-ink',
                  index === active
                    ? 'bg-surface-2 outline-2 -outline-offset-2 outline-focus-ring'
                    : '',
                ].join(' ')}
              >
                {row.label}
              </li>
            ))}
          </ul>
        </Portal>
      )}
    </div>
  )
}
