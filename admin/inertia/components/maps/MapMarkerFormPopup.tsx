import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react'
import {Popup} from 'react-map-gl/maplibre'
import {IconPalette} from '@tabler/icons-react'

import {IconIcons} from '@tabler/icons-react'
import IconSelectorPopover from './IconSelectorPopover'

import {PIN_COLORS} from '~/hooks/useMapMarkers'
import type {MapMarker, PinColorId} from '~/hooks/useMapMarkers'

const MAX_MARKER_NOTES_LENGTH = 500

const inputClass =
    'block w-full rounded border border-line-strong bg-transparent px-2 py-1 text-sm text-ink leading-normal placeholder:text-ink-3 focus:outline-2 focus:-outline-offset-2 focus:outline-focus-ring'

type MapMarkerFormPopupProps = {
    longitude: number
    latitude: number
    initialMarker?: MapMarker
    onSave: (values: {
        id?: number
        name: string
        notes: string
        color: PinColorId
        customColor: string | null
        icon: string | null
    }) => Promise<void> | void
    onCancel: () => void
    onDirtyChange?: (dirty: boolean) => void
    onMouseEnter?: () => void
}

export default function MapMarkerFormPopup({
                                               longitude,
                                               latitude,
                                               initialMarker,
                                               onSave,
                                               onCancel,
                                               onDirtyChange,
                                               onMouseEnter,
                                           }: MapMarkerFormPopupProps) {
    const [name, setName] = useState(initialMarker?.name ?? '')
    const [notes, setNotes] = useState(initialMarker?.notes ?? '')
    const [color, setColor] = useState<PinColorId>(initialMarker?.color ?? 'orange')
    const [customColor, setCustomColor] = useState<string | null>(initialMarker?.customColor ?? null)
    const [isSaving, setIsSaving] = useState(false)

    const textareaRef = useRef<HTMLTextAreaElement | null>(null)
    const nameInputRef = useRef<HTMLInputElement | null>(null)
    const colorInputRef = useRef<HTMLInputElement | null>(null)

    const resizeTextarea = useCallback(() => {
        const textarea = textareaRef.current
        if (!textarea) return

        textarea.style.height = 'auto'
        textarea.style.height = `${textarea.scrollHeight}px`
    }, [])

    const [icon, setIcon] = useState<string | null>(initialMarker?.icon ?? null)
    const [showIconSelector, setShowIconSelector] = useState(false)

    useLayoutEffect(() => {
        resizeTextarea()
    }, [resizeTextarea])

    useLayoutEffect(() => {
        nameInputRef.current?.focus()
        nameInputRef.current?.select()
    }, [])

    const isDirty =
        name !== (initialMarker?.name ?? '') ||
        notes !== (initialMarker?.notes ?? '') ||
        color !== (initialMarker?.color ?? 'orange') ||
        customColor !== (initialMarker?.customColor ?? null) ||
        icon !== (initialMarker?.icon ?? null)

    useEffect(() => {
        onDirtyChange?.(isDirty)
    }, [isDirty, onDirtyChange])

    const handleSave = async () => {
        if (!name.trim() || isSaving) return

        try {
            setIsSaving(true)

            await onSave({
                id: initialMarker?.id,
                name: name.trim(),
                notes: notes.trim(),
                color,
                customColor,
                icon,
            })
        } finally {
            setIsSaving(false)
        }
    }

    return (
        <Popup
            longitude={longitude}
            latitude={latitude}
            anchor="bottom"
            offset={[0, -36] as [number, number]}
            onClose={onCancel}
            closeOnClick={false}
            closeButton={false}
        >
            <div
                className="p-1"
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseEnter={onMouseEnter}
            >
                <input
                    ref={nameInputRef}
                    autoFocus
                    type="text"
                    placeholder="Name this location"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSave()
                        if (e.key === 'Escape') onCancel()
                    }}
                    className={inputClass}
                />

                <textarea
                    ref={textareaRef}
                    placeholder="Add notes (optional)"
                    value={notes}
                    rows={2}
                    maxLength={MAX_MARKER_NOTES_LENGTH}
                    onChange={(e) => {
                        setNotes(e.target.value)
                        requestAnimationFrame(resizeTextarea)
                    }}
                    className={`mt-1 min-h-[64px] max-h-[240px] resize-none overflow-y-auto themed-scrollbar ${inputClass}`}
                />

                <div className="mt-1 text-[11px] text-ink-3">
                    {notes.length}/{MAX_MARKER_NOTES_LENGTH}
                </div>

                {/* 6px apart: a focus ring 4 to 6px out stops at the next button, and the row still
                    fits the popup's 240px. */}
                <div className="mt-1.5 flex gap-1.5 items-center">
                    {PIN_COLORS.map((pinColor) => (
                        <button
                            key={pinColor.id}
                            type="button"
                            onClick={() => {
                                setColor(pinColor.id)
                                setCustomColor(null)
                            }}
                            title={pinColor.label}
                            aria-label={pinColor.label}
                            aria-pressed={!customColor && color === pinColor.id}
                            className="rounded-full p-0.5 transition-transform focus-visible:focus-ring focus-visible:outline-offset-4"
                            // The selection ring is a box-shadow, which leaves the outline to show
                            // keyboard focus; an inline outline would hide the focus ring. It is
                            // ink, which reads on both popups, where the swatch's own colour could
                            // match the focus ring or the dark popup. The focus ring sits 4px out.
                            style={{
                                boxShadow:
                                    !customColor && color === pinColor.id
                                        ? '0 0 0 2px var(--color-ink)'
                                        : undefined,
                            }}
                        >
                            <div className="w-4 h-4 rounded-full" style={{backgroundColor: pinColor.hex}}/>
                        </button>
                    ))}

                    <button
                        type="button"
                        title="Choose custom marker color"
                        aria-label="Choose custom marker color"
                        onClick={() => colorInputRef.current?.click()}
                        className="rounded-full p-0.5 transition-transform focus-visible:focus-ring focus-visible:outline-offset-4"
                        style={{boxShadow: customColor ? '0 0 0 2px var(--color-ink)' : undefined}}
                    >
            <span
                className="flex h-5 w-5 items-center justify-center rounded-full border border-line"
                style={{backgroundColor: customColor ?? 'var(--color-accent)'}}
            >
              <IconPalette size={16} fill="currentColor" stroke={1.5} className="text-on-accent"/>
            </span>
                    </button>

                    <div className="relative">
                        <button
                            type="button"
                            title="Choose custom marker icon"
                            aria-label="Choose custom marker icon"
                            onClick={() => setShowIconSelector((prev) => !prev)}
                            className="rounded-full p-0.5 transition-transform focus-visible:focus-ring focus-visible:outline-offset-4"
                            style={{boxShadow: icon ? '0 0 0 2px var(--color-ink)' : undefined}}
                        >
    <span
        className="flex h-5 w-5 items-center justify-center rounded-full border border-line bg-accent text-on-accent">
      <IconIcons size={16} fill="currentColor" stroke={1.5}/>
    </span>
                        </button>

                        {showIconSelector && (
                            <IconSelectorPopover
                                selectedIcon={icon}
                                onSelect={setIcon}
                                onClose={() => setShowIconSelector(false)}
                            />
                        )}
                    </div>

                    {/* The "Choose custom marker color" button above opens this picker. The input
                        itself stays out of the tab order and the accessibility tree, where it was
                        a second, invisible stop. */}
                    <input
                        ref={colorInputRef}
                        type="color"
                        value={customColor ?? '#a84a12'}
                        onChange={(e) => setCustomColor(e.target.value)}
                        className="sr-only"
                        tabIndex={-1}
                        aria-hidden="true"
                    />
                </div>

                <div className="mt-1.5 flex gap-1.5 justify-end">
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={isSaving}
                        className="text-xs bg-accent text-on-accent rounded px-2.5 py-1 hover:bg-accent-hover disabled:opacity-40 transition-[color,background-color] focus-visible:focus-ring"
                    >
                        Cancel
                    </button>

                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={!name.trim() || isSaving}
                        className="text-xs bg-accent text-on-accent rounded px-2.5 py-1 hover:bg-accent-hover disabled:opacity-40 transition-[color,background-color] focus-visible:focus-ring"
                    >
                        {isSaving ? 'Saving...' : 'Save'}
                    </button>
                </div>
            </div>
        </Popup>
    )
}
