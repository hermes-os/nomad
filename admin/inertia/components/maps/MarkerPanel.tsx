import { resolveMarkerIcon } from './marker_icons'
import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  IconEye,
  IconEyeOff,
  IconMapPin,
  IconMapPinFilled,
  IconTrash,
  IconX,
} from '@tabler/icons-react'

import { PIN_COLORS } from '~/hooks/useMapMarkers'
import type { MapMarker } from '~/hooks/useMapMarkers'

interface MarkerPanelProps {
  markers: MapMarker[]
  /** Resolves once the delete is done, whether the server removed the pin or refused. */
  onDelete: (id: number) => Promise<void> | void
  onFlyTo: (longitude: number, latitude: number) => void
  onSelect: (id: number | null) => void
  onToggleVisibility: (id: number, visible: boolean) => void
  selectedMarkerId: number | null
}

type SortField = 'name' | 'color' | 'visibility' | 'icon'
type SortDirection = 'asc' | 'desc'

type ColorSortValue = {
  bucket: number
  hue: number
  lightness: number
}

const normalizeColorHex = (color: string, customColor?: string | null) => {
  if (customColor) return customColor

  const preset = PIN_COLORS.find((pinColor) => pinColor.id === color)
  return preset?.hex ?? color
}

const getColorSortValue = (color: string, customColor?: string | null): ColorSortValue => {
  const hex = normalizeColorHex(color, customColor).replace('#', '')

  if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
    return { bucket: 2, hue: 0, lightness: 0 }
  }

  const r = parseInt(hex.slice(0, 2), 16) / 255
  const g = parseInt(hex.slice(2, 4), 16) / 255
  const b = parseInt(hex.slice(4, 6), 16) / 255

  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  const lightness = (max + min) / 2

  if (delta === 0) {
    return { bucket: 0, hue: 0, lightness }
  }

  let hue = 0

  if (max === r) {
    hue = ((g - b) / delta) % 6
  } else if (max === g) {
    hue = (b - r) / delta + 2
  } else {
    hue = (r - g) / delta + 4
  }

  return {
    bucket: 1,
    hue: Math.round(hue * 60 + 360) % 360,
    lightness,
  }
}

export default function MarkerPanel({
                                      markers,
                                      onDelete,
                                      onFlyTo,
                                      onSelect,
                                      onToggleVisibility,
                                      selectedMarkerId,
                                    }: MarkerPanelProps) {
  const [open, setOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  // The pin whose delete is armed. Deleting a place is not undoable and the
  // names are short and similar, so the trash icon arms rather than deletes.
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null)
  const [sortField, setSortField] = useState<SortField>('name')
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc')

  // Opening and closing the panel, and arming or settling a delete, remove the control that has
  // keyboard focus, which would drop focus to <body>. Each of them names here the control that
  // takes focus once the next render is on screen. The render is asked for too, since a state
  // change alone may already be on screen (a deleted pin's row) and render nothing.
  const focusNext = useRef<(() => HTMLElement | null | undefined) | null>(null)
  const [, requestRender] = useReducer((count: number) => count + 1, 0)
  const moveFocus = (target: () => HTMLElement | null | undefined) => {
    focusNext.current = target
    requestRender()
  }
  const panelRef = useRef<HTMLDivElement>(null)
  const pinsButtonRef = useRef<HTMLButtonElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const deleting = useRef(false)
  const rowControl = (id: number, control: 'delete' | 'cancel') =>
    panelRef.current?.querySelector<HTMLElement>(`[data-pin-${control}="${id}"]`)

  useEffect(() => {
    const target = focusNext.current
    if (!target) return
    focusNext.current = null
    target()?.focus()
  })

  const openPanel = () => {
    moveFocus(() => searchRef.current)
    setOpen(true)
  }

  const closePanel = () => {
    moveFocus(() => pinsButtonRef.current)
    setOpen(false)
  }

  // Back to the row's trash button, from the confirmation that replaced it.
  const cancelDelete = (id: number) => {
    moveFocus(() => rowControl(id, 'delete'))
    setPendingDeleteId(null)
  }

  const sortDirectionLabel =
    sortField === 'name'
      ? sortDirection === 'asc'
        ? 'A → Z'
        : 'Z → A'
      : sortField === 'color'
        ? sortDirection === 'asc'
          ? 'Hue ↑'
          : 'Hue ↓'
        : sortField === 'icon'
          ? sortDirection === 'asc'
            ? 'A → Z'
            : 'Z → A'
          : sortDirection === 'asc'
            ? 'Hidden first'
            : 'Visible first'

  const filteredAndSortedMarkers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()

    return [...markers]
      .filter((marker) => {
        if (!query) return true
        return marker.name.toLowerCase().includes(query)
      })
      .sort((a, b) => {
        const result =
          sortField === 'name'
            ? a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
            : sortField === 'visibility'
              ? Number(a.visible) - Number(b.visible)
              : sortField === 'icon'
                ? (a.icon ? 1 : 0) - (b.icon ? 1 : 0) ||
                (a.icon ?? '').localeCompare(b.icon ?? '', undefined, { sensitivity: 'base' })
                : (() => {
                  const aColor = getColorSortValue(a.color, a.customColor)
                  const bColor = getColorSortValue(b.color, b.customColor)

                  return (
                    aColor.bucket - bColor.bucket ||
                    aColor.hue - bColor.hue ||
                    aColor.lightness - bColor.lightness
                  )
                })()

        return sortDirection === 'asc' ? result : -result
      })
  }, [markers, searchQuery, sortField, sortDirection])

  const allFilteredMarkersVisible =
    filteredAndSortedMarkers.length > 0 &&
    filteredAndSortedMarkers.every((marker) => marker.visible)

  const setAllMarkerVisibility = (visible: boolean) => {
    filteredAndSortedMarkers.forEach((marker) => {
      if (marker.visible !== visible) {
        onToggleVisibility(marker.id, visible)
      }
    })
  }

  useEffect(() => {
    if (pendingDeleteId === null) return

    const stillListed = markers.some((marker) => marker.id === pendingDeleteId)
    if (!stillListed) setPendingDeleteId(null)
  }, [markers, pendingDeleteId])

  useEffect(() => {
    if (pendingDeleteId === null) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // Focus goes back to the trash button only when it was in the panel; an Escape elsewhere
      // leaves focus where it is.
      if (panelRef.current?.contains(document.activeElement)) cancelDelete(pendingDeleteId)
      else setPendingDeleteId(null)
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [pendingDeleteId])

  const renderMarkerRow = (marker: MapMarker) => {
    const MarkerIcon = resolveMarkerIcon(marker.icon)
    const confirmingDelete = pendingDeleteId === marker.id

    return (
      <li
        key={marker.id}
        className={`group flex items-center gap-2 border-b border-border-subtle px-3 py-2 transition-[color,background-color] last:border-b-0 ${
          marker.id === selectedMarkerId ? 'bg-desert-green/10' : 'hover:bg-surface-secondary'
        } ${marker.visible ? '' : 'opacity-60'}`}
      >
        <MarkerIcon
          size={16}
          className="shrink-0"
          style={{
            color: normalizeColorHex(marker.color, marker.customColor),
          }}
        />

        <button
          type="button"
          onClick={() => {
            onSelect(marker.id)
            onFlyTo(marker.longitude, marker.latitude)
          }}
          className="min-w-0 flex-1 rounded-sm text-left focus-visible:focus-ring"
          title={marker.name}
        >
          <p className="truncate text-sm font-medium text-text-primary">{marker.name}</p>
        </button>

        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onToggleVisibility(marker.id, !marker.visible)
          }}
          className="shrink-0 rounded p-1 text-text-muted transition-[color,background-color] hover:bg-surface-secondary hover:text-text-primary focus-visible:focus-ring"
          title={marker.visible ? 'Hide pin' : 'Show pin'}
          aria-label={marker.visible ? 'Hide pin' : 'Show pin'}
        >
          {marker.visible ? <IconEye size={14} /> : <IconEyeOff size={14} />}
        </button>

        {confirmingDelete ? (
          <span className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={async () => {
                // The confirmation stays up until the server answers; a second click is ignored.
                if (deleting.current) return
                deleting.current = true
                try {
                  await onDelete(marker.id)
                } finally {
                  deleting.current = false
                }
                // A deleted pin's row is gone, so focus goes to the search field; a refused
                // delete keeps the row, and focus goes back to its trash button.
                moveFocus(() => rowControl(marker.id, 'delete') ?? searchRef.current)
                setPendingDeleteId(null)
              }}
              className="min-h-6 rounded bg-danger-solid px-1.5 py-0.5 text-[11px] font-medium text-on-accent transition-[color,background-color] hover:bg-danger-solid-hover focus-visible:focus-ring"
            >
              Delete
            </button>

            <button
              type="button"
              data-pin-cancel={marker.id}
              onClick={() => cancelDelete(marker.id)}
              className="min-h-6 rounded border border-border-default px-1.5 py-0.5 text-[11px] text-text-secondary transition-[color,background-color] hover:bg-surface-secondary focus-visible:focus-ring"
            >
              Cancel
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => {
              // Show the user what they are about to lose before asking. A pin
              // is a place, and its name alone ("Well", "Cache") is not enough
              // to tell two apart -- so fly to it and select it, then confirm.
              // The pin's popup takes focus as it opens; the confirmation takes it back, on
              // Cancel, so Enter by mistake does not delete.
              moveFocus(() => rowControl(marker.id, 'cancel'))
              setPendingDeleteId(marker.id)
              onSelect(marker.id)
              onFlyTo(marker.longitude, marker.latitude)
            }}
            data-pin-delete={marker.id}
            // Shown on row hover and whenever it has keyboard focus, and always on a touch
            // screen, which has no hover to reveal it.
            className="shrink-0 rounded p-1 text-text-muted opacity-0 transition-[color,background-color,opacity] hover:bg-surface-secondary hover:text-desert-red group-hover:opacity-100 focus-visible:opacity-100 focus-visible:focus-ring pointer-coarse:opacity-100"
            title="Delete pin"
            aria-label="Delete pin"
          >
            <IconTrash size={14} aria-hidden="true" />
          </button>
        )}
      </li>
    )
  }

  if (!open) {
    return (
      <button
        ref={pinsButtonRef}
        type="button"
        onClick={openPanel}
        aria-expanded={false}
        className="absolute left-4 top-2.5 z-40 flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-primary/95 px-3 py-2 shadow-lg backdrop-blur-sm transition-[color,background-color] hover:bg-surface-secondary focus-visible:focus-ring"
        title="Show saved locations"
      >
        <IconMapPin size={18} className="text-desert-orange" />
        <span className="text-sm font-medium text-text-primary">Pins</span>

        {markers.length > 0 && (
          <span className="ml-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-warning-solid px-1 text-[11px] font-bold text-on-accent">
            {markers.length}
          </span>
        )}
      </button>
    )
  }

  // The page's map area is the containing block, so the open panel ends 10px above its
  // bottom edge whatever sits above the map; only the pin list shrinks and scrolls. It is 18rem
  // wide where that fits, and on a narrow phone stops 5rem short of the right edge, clear of
  // the zoom and fullscreen buttons.
  return (
    <div
      ref={panelRef}
      className="absolute left-4 top-2.5 z-40 flex max-h-[calc(100%-1.25rem)] w-[min(18rem,calc(100%-6rem))] flex-col rounded-lg border border-border-subtle bg-surface-primary/95 shadow-lg backdrop-blur-sm"
    >
      {/* The whole title bar closes the panel, mirroring the "Pins" button that
          opens it -- clicking the title to open but having to find the X to
          close is the kind of asymmetry that makes a panel feel fiddly. The X
          stays as the visible affordance. */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={true}
        onClick={closePanel}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            closePanel()
          }
        }}
        title="Close panel"
        className="flex cursor-pointer items-center justify-between rounded-t-lg border-b border-border-subtle px-3 py-2.5 transition-[color,background-color] hover:bg-surface-secondary focus-visible:focus-ring"
      >
        <div className="flex items-center gap-2">
          <IconMapPin size={18} className="text-desert-orange" />

          <span className="text-sm font-semibold text-text-primary">Saved Locations</span>

          {markers.length > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-warning-solid px-1 text-[11px] font-bold text-on-accent">
              {markers.length}
            </span>
          )}
        </div>

        <span
          aria-hidden="true"
          className="rounded p-0.5 text-text-muted"
        >
          <IconX size={16} />
        </span>
      </div>

      <div className="space-y-2 border-b border-border-subtle px-3 py-2">
        <input
          ref={searchRef}
          type="search"
          placeholder="Search pins..."
          aria-label="Search pins"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="block w-full rounded border border-line-strong bg-surface-primary px-2 py-1 text-sm text-text-primary placeholder:text-text-muted focus:outline-2 focus:-outline-offset-2 focus:outline-focus-ring"
        />

        <div className="flex gap-2">
          <select
            value={sortField}
            onChange={(e) => setSortField(e.target.value as SortField)}
            aria-label="Sort pins by"
            className="min-h-11 flex-1 rounded border border-line-strong bg-surface-primary px-2 py-1 text-xs text-text-primary focus:outline-2 focus:-outline-offset-2 focus:outline-focus-ring sm:min-h-8"
          >
            <option value="name">Sort by name</option>
            <option value="color">Sort by hue</option>
            <option value="icon">Sort by icon</option>
            <option value="visibility">Sort by visibility</option>
          </select>

          <button
            type="button"
            onClick={() => setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
            className="min-h-11 rounded border border-border-default px-2 py-1 text-xs text-text-secondary transition-[color,background-color] hover:bg-surface-secondary focus-visible:focus-ring sm:min-h-8"
          >
            {sortDirectionLabel}
          </button>
        </div>

        {/* Hide all lived inside the tree view before it was removed; it is the
            one bulk control worth keeping, so it moved up here where it applies
            to whatever the list currently shows. */}
        {filteredAndSortedMarkers.length > 0 && (
          <button
            type="button"
            onClick={() => setAllMarkerVisibility(!allFilteredMarkersVisible)}
            className="w-full rounded bg-accent px-2 py-1 text-xs text-on-accent transition-[color,background-color] hover:bg-accent-hover focus-visible:focus-ring"
          >
            {allFilteredMarkersVisible ? 'Hide all' : 'Show all'}
          </button>
        )}
      </div>

      <div className="min-h-0 overflow-y-auto">
        {markers.length === 0 ? (
          <div className="px-3 py-6 text-center">
            <IconMapPinFilled size={24} className="mx-auto mb-2 text-text-muted" />
            <p className="text-sm text-text-muted">Click anywhere on the map to drop a pin</p>
          </div>
        ) : filteredAndSortedMarkers.length === 0 ? (
          <div className="px-3 py-6 text-center">
            <p className="text-sm text-text-muted">No pins match your search.</p>
          </div>
        ) : (
          <ul>{filteredAndSortedMarkers.map(renderMarkerRow)}</ul>
        )}
      </div>
    </div>
  )
}
