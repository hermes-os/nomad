import { useState } from 'react'
import { Head, router } from '@inertiajs/react'

import MapsLayout from '~/layouts/MapsLayout'
import MapComponent from '~/components/maps/MapComponent'
import StyledButton from '~/components/StyledButton'
import { IconCrosshair, IconMapPin, IconPlaneTilt } from '@tabler/icons-react'
import { FileEntry } from '../../types/files'
import Alert from '~/components/Alert'

type MapCommand = {
  id: number
  lat: number
  lng: number
  action: 'fly' | 'marker'
}

export default function Maps(props: {
  maps: { baseAssetsExist: boolean; worldBasemapExists: boolean; regionFiles: FileEntry[] }
}) {
  const [coordinateSearch, setCoordinateSearch] = useState('')
  const [mapCommand, setMapCommand] = useState<MapCommand | null>(null)
  const [showCoordinatesEnabled, setShowCoordinatesEnabled] = useState(true)

  const parseCoordinates = () => {
    const [latRaw, lngRaw] = coordinateSearch.split(',').map((value) => value.trim())
    const lat = Number(latRaw)
    const lng = Number(lngRaw)

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return null
    }

    return { lat, lng }
  }

  const handleCoordinateAction = (action: 'fly' | 'marker') => {
    const coordinates = parseCoordinates()
    if (!coordinates) return

    setMapCommand({
      id: Date.now(),
      ...coordinates,
      action,
    })
  }

  const alertMessage = !props.maps.baseAssetsExist
    ? 'The base map assets have not been installed. Please download them first to enable map functionality.'
    : !props.maps.worldBasemapExists
    ? 'The world base map has not been downloaded yet, so the map may appear blank outside downloaded regions. Connect this Nomad to the internet and download it (~15 MB) from Map Settings.'
    : props.maps.regionFiles.length === 0
    ? 'No map regions have been downloaded yet. Please download some regions to enable map functionality.'
    : null

  return (
    <MapsLayout>
      <Head title="Maps" />

      {/* The page fills the space under the app bar: the toolbar on top, the map in the rest. */}
      <div className="flex h-full w-full flex-col">
        {/* The app bar shows the page's name but is not a heading; this is the one a screen
            reader jumps to. */}
        <h1 className="sr-only">Maps</h1>

        {/* Toolbar. It sits above the map, not over it, and wraps onto a second row on a phone. */}
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-2">
          {/* The coordinate controls act on the map, which is not there without the base
              assets. */}
          {props.maps.baseAssetsExist && (
            <>
              <input
                type="text"
                placeholder="lat,lng"
                aria-label="Coordinates (latitude, longitude)"
                value={coordinateSearch}
                onChange={(event) => setCoordinateSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') handleCoordinateAction('fly')
                }}
                className="min-w-0 flex-1 basis-32 rounded border border-line-strong bg-surface-primary px-2 py-1 text-sm text-text-primary placeholder:text-text-muted focus-visible:focus-ring sm:w-52 sm:flex-none"
              />

              <button
                type="button"
                onClick={() => handleCoordinateAction('fly')}
                className="rounded border border-border-default bg-surface-primary p-2 text-text-secondary hover:bg-surface-secondary focus-visible:focus-ring"
                title="Fly to coordinates"
                aria-label="Fly to coordinates"
              >
                <IconPlaneTilt size={18} aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => handleCoordinateAction('marker')}
                className="rounded border border-border-default bg-surface-primary p-2 text-text-secondary hover:bg-surface-secondary focus-visible:focus-ring"
                title="Add marker at coordinates"
                aria-label="Add marker at coordinates"
              >
                <IconMapPin size={18} aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setShowCoordinatesEnabled((prev) => !prev)}
                className={`rounded border border-border-default p-2 transition-[color,background-color] focus-visible:focus-ring ${
                  showCoordinatesEnabled
                    ? 'bg-accent text-on-accent'
                    : 'bg-surface-primary text-text-secondary hover:bg-surface-secondary'
                }`}
                title={showCoordinatesEnabled ? 'Hide coordinates' : 'Show coordinates'}
                aria-label="Show coordinates under the pointer"
                aria-pressed={showCoordinatesEnabled}
              >
                <IconCrosshair size={18} aria-hidden="true" />
              </button>
            </>
          )}

          {/* One control: a button inside a link was two Tab stops, and the link had no ring. */}
          <StyledButton
            variant="primary"
            icon="IconSettings"
            className="sm:ml-auto"
            onClick={() => router.visit('/settings/maps')}
          >
            Manage Map Regions
          </StyledButton>
        </div>

        {alertMessage && (
          <div className="shrink-0 px-4 pt-4">
            <Alert
              title={alertMessage}
              type="warning"
              variant="solid"
              className="w-full"
              buttonProps={{
                variant: 'secondary',
                children: 'Go to Map Settings',
                icon: 'IconSettings',
                onClick: () => router.visit('/settings/maps'),
              }}
            />
          </div>
        )}

        {/* Without the base assets the style request fails, and the map would be an empty
            canvas under the alert that says so. */}
        {props.maps.baseAssetsExist && (
          <div className="relative min-h-0 flex-1">
            <MapComponent mapCommand={mapCommand} showCoordinatesEnabled={showCoordinatesEnabled} />
          </div>
        )}
      </div>
    </MapsLayout>
  )
}
