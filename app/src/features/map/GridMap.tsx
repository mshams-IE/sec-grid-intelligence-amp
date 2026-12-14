import * as maplibregl from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { ExpressionSpecification } from 'maplibre-gl'
import type { FeatureCollection, LineString, Point, Polygon } from 'geojson'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { SNAPSHOT } from '../../data/snapshot'
import { Crosshair, Minus, Plus } from 'lucide-react'
import { GEO_ATTRIBUTION, KSA_BBOX, NEIGHBOURS_GEO, REGION_ANCHOR, REGION_BBOX, REGIONS_GEO } from '../../data/geo'
import { activeInterruptions, statusRank } from '../../domain/network'
import { fmtInt, useT } from '../../app/i18n'
import { useApp } from '../../app/store'
import { STATUS_COLOR, healthColor } from '../shared/ui'
import { prefersReducedMotion } from '../shared/motion'
import { BackToKingdom, Breadcrumb, FacilityPin, LayerSwitch, Legend, Map3dToggle, SubstationPopover } from './MapOverlays'
import { SvgMap } from './SvgMap'
import { useMapData, type MapData } from './useMapData'

function resolveWorkerUrl(url: string) {
  if (!url.startsWith('data:')) return url
  const [, meta, body] = url.match(/^data:([^,]*),(.*)$/s) ?? []
  const isB64 = meta?.includes('base64')
  const text = isB64 ? atob(body) : decodeURIComponent(body)
  const bytes = isB64 ? Uint8Array.from(text, (c) => c.charCodeAt(0)) : new TextEncoder().encode(text)
  return URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }))
}
maplibregl.setWorkerUrl(resolveWorkerUrl(workerUrl))

export function webglAvailable() {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

const PAD = { top: 70, bottom: 40, left: 40, right: 40 }
const KSA = KSA_BBOX as [number, number, number, number]

const INTRO_KEY = 'se-grid-intel:intro'
/** The globe-to-Kingdom flight plays once a session for people; never for tests, reduced motion or ?intro=0. */
function wantsIntro(compact: boolean) {
  try {
    const st = useApp.getState()
    if (compact || st.regionId || st.substationId || navigator.webdriver || prefersReducedMotion()) return false
    if (/[?&]intro=0\b/.test(window.location.hash + window.location.search)) return false
    return !sessionStorage.getItem(INTRO_KEY)
  } catch {
    return false
  }
}

const SEAS = [
  { id: 'red', at: [38.6, 20.6] as [number, number], rotate: 58, name: { en: 'Red Sea', ar: 'البحر الأحمر' } },
  { id: 'gulf', at: [51.0, 27.6] as [number, number], rotate: -32, name: { en: 'Arabian Gulf', ar: 'الخليج العربي' } },
]

function haloGeo(data: MapData): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: data.substations.filter((s) => s.interrupted > 0).map(({ ss, interrupted }) => ({ type: 'Feature', properties: { id: ss.id, w: Math.min(1, 0.45 + interrupted / 20000) }, geometry: { type: 'Point', coordinates: ss.coordinates } })),
  }
}

function regionLevel(layer: string, r: MapData['regions'][number]) {
  if (layer === 'customer') return r.interrupted >= 10000 ? 3 : r.interrupted >= 2000 ? 2 : r.interrupted > 0 ? 1 : 0
  return statusRank[r.worst]
}

const FILL_OUTAGE: ExpressionSpecification = ['match', ['coalesce', ['feature-state', 'level'], 0], 3, '#FBE1DE', 2, '#FBE7C7', 1, '#FDF3DC', '#FFFFFF']
const FILL_CUSTOMER: ExpressionSpecification = ['match', ['coalesce', ['feature-state', 'level'], 0], 3, '#7FB5EC', 2, '#BBD9F7', 1, '#E6F2FF', '#FFFFFF']

function feederGeo(data: MapData, focusSs?: string): FeatureCollection<LineString> {
  return {
    type: 'FeatureCollection',
    features: data.feeders
      .filter(({ f }) => !focusSs || f.substationId === focusSs || data.ties.some((t) => (t.from.substationId === focusSs && t.to.id === f.id)))
      .map(({ f, status }) => {
        const ss = SNAPSHOT.substations.find((s) => s.id === f.substationId)!
        return { type: 'Feature', properties: { id: f.id, status, focus: f.substationId === focusSs ? 1 : 0 }, geometry: { type: 'LineString', coordinates: [ss.coordinates, f.serviceArea] } }
      }),
  }
}

function tieGeo(data: MapData): FeatureCollection<LineString> {
  return {
    type: 'FeatureCollection',
    features: data.ties.map(({ t, from, to }) => ({ type: 'Feature', properties: { id: t.id }, geometry: { type: 'LineString', coordinates: [from.serviceArea, to.serviceArea] } })),
  }
}

function serviceGeo(data: MapData): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: data.feeders.map(({ f, status }) => ({ type: 'Feature', properties: { id: f.id, status }, geometry: { type: 'Point', coordinates: f.serviceArea } })),
  }
}

function ring(center: [number, number], km: number): [number, number][] {
  const [lng, lat] = center
  const dLat = km / 111
  const dLng = km / (111 * Math.cos((lat * Math.PI) / 180))
  const pts: [number, number][] = []
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2
    pts.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)])
  }
  return pts
}

/** Substation columns: height follows interrupted connections, or loading when supply is intact. */
function columnGeo(data: MapData, layer: string, focusRegion?: string): FeatureCollection<Polygon> {
  return {
    type: 'FeatureCollection',
    features: data.substations.map(({ ss, cond, interrupted }) => {
      const height = interrupted > 0 ? 6_000 + interrupted * 1.6 : 1_500 + Math.max(0, cond.maxLoadPct) * 90
      const color = layer === 'health' ? healthColor(cond.healthIndex) : layer === 'customer' ? (interrupted ? '#0066CC' : '#9FB3D1') : STATUS_COLOR[cond.status]
      return {
        type: 'Feature',
        properties: { id: ss.id, height, color, dim: focusRegion && ss.regionId !== focusRegion ? 1 : 0 },
        geometry: { type: 'Polygon', coordinates: [ring(ss.coordinates, focusRegion ? 1.6 : 6)] },
      }
    }),
  }
}

const DASH_STEPS: number[][] = [
  [0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0],
  [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5],
]

function regionFocusBounds(regionId: string): [number, number, number, number] {
  const pts = SNAPSHOT.substations.filter((s) => s.regionId === regionId).map((s) => s.coordinates)
  if (!pts.length) return REGION_BBOX[regionId] as [number, number, number, number]
  const lngs = pts.map((c) => c[0])
  const lats = pts.map((c) => c[1])
  const m = 0.12
  return [Math.min(...lngs) - m, Math.min(...lats) - m, Math.max(...lngs) + m, Math.max(...lats) + m]
}

export function GridMap({ compact = false }: { compact?: boolean }) {
  const [webgl] = useState(webglAvailable)
  const [failed, setFailed] = useState(false)
  if (!webgl || failed) return <SvgMap compact={compact} />
  return <MapLibreView compact={compact} onFail={() => setFailed(true)} />
}

interface Els {
  seas: { el: HTMLDivElement; i: number }[]
  callouts: { el: HTMLDivElement; id: string }[]
  cities: { el: HTMLDivElement; i: number }[]
  regions: { el: HTMLDivElement; id: string }[]
  subs: { el: HTMLDivElement; id: string }[]
  facs: { el: HTMLDivElement; id: string }[]
}

function MapLibreView({ compact, onFail }: { compact: boolean; onFail: () => void }) {
  const { p, locale } = useT()
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const [els, setEls] = useState<Els | null>(null)
  const [zoom, setZoom] = useState(4.5)
  const [popup, setPopup] = useState<{ id: string; x: number; y: number } | null>(null)
  const data = useMapData()
  const layer = useApp((s) => s.layer)
  const regionId = useApp((s) => s.regionId)
  const substationId = useApp((s) => s.substationId)
  const mapCommand = useApp((s) => s.mapCommand)
  const map3d = useApp((s) => s.map3d)
  const tilted = useRef(false)
  const [loaded, setLoaded] = useState(false)
  const [intro, setIntro] = useState(false)
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null)

  useEffect(() => {
    if (!container.current) return
    let map: maplibregl.Map
    const flyIn = wantsIntro(compact)
    try {
      map = new maplibregl.Map({
        container: container.current,
        style: {
          version: 8,
          sources: {
            neighbours: { type: 'geojson', data: NEIGHBOURS_GEO, attribution: NEIGHBOURS_GEO.attribution },
            regions: { type: 'geojson', data: REGIONS_GEO, promoteId: 'id', attribution: GEO_ATTRIBUTION },
            halo: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
            feeders: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
            ties: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
            service: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
            columns: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
          },
          layers: [
            { id: 'bg', type: 'background', paint: { 'background-color': '#DCEAF8' } },
            { id: 'land', type: 'fill', source: 'neighbours', paint: { 'fill-color': '#EEF1F6' } },
            { id: 'land-line', type: 'line', source: 'neighbours', paint: { 'line-color': '#C5CFDD', 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.3, 6, 0.9] } },
            { id: 'region-fill', type: 'fill', source: 'regions', paint: { 'fill-color': FILL_OUTAGE, 'fill-opacity': ['case', ['boolean', ['feature-state', 'dim'], false], 0.55, 1] } },
            { id: 'region-line', type: 'line', source: 'regions', paint: { 'line-color': '#9FB3D1', 'line-width': 1 } },
            {
              id: 'halo',
              type: 'circle',
              source: 'halo',
              paint: {
                'circle-color': '#D92D20',
                'circle-radius': ['interpolate', ['exponential', 1.6], ['zoom'], 3, ['*', 10, ['get', 'w']], 5, ['*', 26, ['get', 'w']], 8, ['*', 48, ['get', 'w']], 11, ['*', 80, ['get', 'w']]],
                'circle-blur': 0.85,
                'circle-opacity': 0.4,
              },
            },
            { id: 'region-hover', type: 'line', source: 'regions', paint: { 'line-color': '#0066CC', 'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 3, ['boolean', ['feature-state', 'hover'], false], 2, 0] } },
            { id: 'feeder-line', type: 'line', source: 'feeders', minzoom: 9, paint: { 'line-color': ['match', ['get', 'status'], 'interrupted', '#D92D20', 'partial', '#E08A00', '#1FBC8E'], 'line-width': ['case', ['==', ['get', 'focus'], 1], 3.5, 2], 'line-opacity': 0.9 } },
            { id: 'feeder-flow', type: 'line', source: 'feeders', minzoom: 9, filter: ['!=', ['get', 'status'], 'interrupted'], paint: { 'line-color': '#FFFFFF', 'line-width': 1.6, 'line-opacity': 0.85, 'line-dasharray': [0, 4, 3] } },
            { id: 'tie-line', type: 'line', source: 'ties', minzoom: 9, paint: { 'line-color': '#0066CC', 'line-width': 2.5, 'line-dasharray': [2, 1.5] } },
            { id: 'tie-glow', type: 'line', source: 'ties', minzoom: 9, paint: { 'line-color': '#0066CC', 'line-width': 8, 'line-blur': 4, 'line-opacity': 0.25 } },
            { id: 'service-pt', type: 'circle', source: 'service', minzoom: 9, paint: { 'circle-radius': 5, 'circle-color': ['match', ['get', 'status'], 'interrupted', '#D92D20', 'partial', '#E08A00', '#1FBC8E'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } },
            {
              id: 'region-extrude',
              type: 'fill-extrusion',
              source: 'regions',
              layout: { visibility: 'none' },
              paint: {
                'fill-extrusion-color': ['match', ['coalesce', ['feature-state', 'level'], 0], 3, '#E5533F', 2, '#F0A43A', 1, '#F6CF7A', '#D5E2F2'],
                'fill-extrusion-height': ['coalesce', ['feature-state', 'h'], 0],
                'fill-extrusion-opacity': 0.82,
              },
            },
            {
              id: 'columns',
              type: 'fill-extrusion',
              source: 'columns',
              minzoom: 6.2,
              maxzoom: 10.4,
              layout: { visibility: 'none' },
              paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-opacity': 0.88 },
            },
          ],
          projection: { type: ['interpolate', ['linear'], ['zoom'], 2.8, 'vertical-perspective', 3.8, 'mercator'] },
          sky: { 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 3, 1, 4.6, 0] },
        },
        ...(flyIn ? { center: [44, 22] as [number, number], zoom: 1.3 } : { bounds: KSA, fitBoundsOptions: { padding: compact ? 20 : PAD } }),
        minZoom: 1.2,
        maxZoom: 15,
        renderWorldCopies: false,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
      })
    } catch {
      onFail()
      return
    }
    mapRef.current = map
    map.touchZoomRotate.disableRotation()
    map.on('error', (e) => {
      if (String(e.error?.message ?? '').toLowerCase().includes('webgl')) onFail()
    })
    let raf = 0
    const onMove = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        setZoom(map.getZoom())
        setPopup((pp) => {
          if (!pp) return pp
          const ss = SNAPSHOT.substations.find((s) => s.id === pp.id)!
          const pt = map.project(ss.coordinates)
          return { ...pp, x: pt.x, y: pt.y }
        })
      })
    }
    map.on('move', onMove)
    let hoverId: string | undefined
    map.on('mousemove', 'region-fill', (e) => {
      const id = e.features?.[0]?.id as string | undefined
      setHover(id ? { id, x: e.point.x, y: e.point.y } : null)
      if (hoverId && hoverId !== id) map.setFeatureState({ source: 'regions', id: hoverId }, { hover: false })
      if (id) map.setFeatureState({ source: 'regions', id }, { hover: true })
      hoverId = id
      map.getCanvas().style.cursor = 'pointer'
    })
    map.on('mouseleave', 'region-fill', () => {
      setHover(null)
      if (hoverId) map.setFeatureState({ source: 'regions', id: hoverId }, { hover: false })
      hoverId = undefined
      map.getCanvas().style.cursor = ''
    })
    map.on('click', 'region-fill', (e) => {
      const id = e.features?.[0]?.id as string | undefined
      const st = useApp.getState()
      if (id && st.regionId !== id) st.selectRegion(id)
      setPopup(null)
    })
    map.on('load', () => {
      setLoaded(true)
      container.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
      const mk = () => {
        const el = document.createElement('div')
        return el
      }
      const seas = SEAS.map((x, i) => {
        const el = mk()
        new maplibregl.Marker({ element: el }).setLngLat(x.at).addTo(map)
        return { el, i }
      })
      const callouts = SNAPSHOT.substations.map((x) => {
        const el = mk()
        new maplibregl.Marker({ element: el, anchor: 'left', offset: [30, 0] }).setLngLat(REGION_ANCHOR[x.regionId] ?? x.coordinates).addTo(map)
        return { el, id: x.id }
      })
      const cities = SNAPSHOT.cities.map((c, i) => {
        const el = mk()
        new maplibregl.Marker({ element: el, anchor: 'top', offset: [0, 6] }).setLngLat(c.coordinates).addTo(map)
        return { el, i }
      })
      const regions = SNAPSHOT.regions.map((r) => {
        const el = mk()
        new maplibregl.Marker({ element: el }).setLngLat(REGION_ANCHOR[r.id]).addTo(map)
        return { el, id: r.id }
      })
      const facs = SNAPSHOT.criticalFacilities.map((f) => {
        const el = mk()
        new maplibregl.Marker({ element: el }).setLngLat(f.coordinates).addTo(map)
        return { el, id: f.id }
      })
      const subs = SNAPSHOT.substations.map((s) => {
        const el = mk()
        new maplibregl.Marker({ element: el }).setLngLat(s.coordinates).addTo(map)
        return { el, id: s.id }
      })
      setEls({ seas, callouts, cities, regions, subs, facs })
      setZoom(map.getZoom())
      if (flyIn) {
        flying = true
        setIntro(true)
        const done = () => {
          flying = false
          setIntro(false)
          try {
            sessionStorage.setItem(INTRO_KEY, '1')
          } catch {
            /* private mode */
          }
        }
        window.setTimeout(() => {
          map.once('moveend', done)
          map.fitBounds(KSA, { padding: compact ? 20 : PAD, duration: 2800, essential: true })
        }, 700)
      }
      let step = -1
      let last = 0
      const animate = (t: number) => {
        anim = requestAnimationFrame(animate)
        if (prefersReducedMotion() || t - last < 70) return
        last = t
        map.setPaintProperty('halo', 'circle-opacity', 0.22 + 0.28 * Math.abs(Math.sin(t / 700)))
        if (map.getZoom() < 9) return
        step = (step + 1) % DASH_STEPS.length
        map.setPaintProperty('feeder-flow', 'line-dasharray', DASH_STEPS[step])
        map.setPaintProperty('tie-glow', 'line-opacity', 0.15 + 0.2 * Math.abs(Math.sin(t / 600)))
      }
      anim = requestAnimationFrame(animate)
    })
    let anim = 0
    let userMoved = false
    let flying = flyIn
    map.on('dragstart', () => (userMoved = true))
    map.on('wheel', () => (userMoved = true))
    const ro = new ResizeObserver(() => {
      map.resize()
      const st = useApp.getState()
      if (!flying && !userMoved && !st.regionId && !st.substationId) map.fitBounds(KSA, { padding: compact ? 20 : PAD, duration: 0 })
    })
    ro.observe(container.current)
    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
      cancelAnimationFrame(anim)
      map.remove()
      mapRef.current = null
    }
    // The map instance is created once; state is read via the store inside handlers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    map.setPaintProperty('region-fill', 'fill-color', layer === 'customer' ? FILL_CUSTOMER : FILL_OUTAGE)
    for (const r of data.regions) {
      map.setFeatureState(
        { source: 'regions', id: r.regionId },
        { level: regionLevel(layer, r), selected: r.regionId === regionId, dim: !!regionId && r.regionId !== regionId, h: regionId ? 0 : r.interrupted > 0 ? 25_000 + r.interrupted * 9 : 6_000 },
      )
    }
    ;(map.getSource('feeders') as maplibregl.GeoJSONSource).setData(feederGeo(data, substationId))
    ;(map.getSource('ties') as maplibregl.GeoJSONSource).setData(tieGeo(data))
    ;(map.getSource('service') as maplibregl.GeoJSONSource).setData(serviceGeo(data))
    ;(map.getSource('columns') as maplibregl.GeoJSONSource).setData(columnGeo(data, layer, regionId))
    ;(map.getSource('halo') as maplibregl.GeoJSONSource).setData(haloGeo(data))
    map.setLayoutProperty('halo', 'visibility', layer === 'health' ? 'none' : 'visible')
  }, [data, layer, regionId, substationId, loaded])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    map.setLayoutProperty('columns', 'visibility', map3d ? 'visible' : 'none')
    map.setLayoutProperty('region-extrude', 'visibility', map3d && !regionId ? 'visible' : 'none')
    if (!tilted.current === !map3d) return
    tilted.current = map3d
    map.easeTo({ pitch: map3d ? 52 : 0, bearing: map3d ? (locale === 'ar' ? 14 : -14) : 0, duration: prefersReducedMotion() ? 0 : 1200 })
  }, [map3d, loaded, locale, regionId])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapCommand) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reducedMotion === 'true'
    const duration = reduce ? 0 : 1400
    setPopup(null)
    if (mapCommand.kind === 'kingdom') map.fitBounds(KSA, { padding: compact ? 20 : PAD, duration })
    else if (mapCommand.kind === 'region' && mapCommand.id) map.fitBounds(regionFocusBounds(mapCommand.id), { padding: compact ? 20 : { ...PAD, top: 90 }, duration, maxZoom: 10.2 })
    else if (mapCommand.kind === 'substation' && mapCommand.id) {
      const ss = SNAPSHOT.substations.find((s) => s.id === mapCommand.id)!
      map.flyTo({ center: ss.coordinates, zoom: compact ? 10.2 : 11.2, offset: compact ? [0, 0] : [0, 160], duration: reduce ? 0 : 1800, essential: true })
      if (!compact) {
        const done = () => {
          const pt = map.project(ss.coordinates)
          setPopup({ id: ss.id, x: pt.x, y: pt.y })
        }
        if (reduce) done()
        else map.once('moveend', done)
      }
    }
  }, [mapCommand, compact])

  const out = useMemo(() => new Set(activeInterruptions(data.clockMs).map((r) => r.customerGroupId)), [data.clockMs])
  const national = zoom < 6.2
  /** Below this the Kingdom is a small part of the globe: only the halos stay, so bubbles do not pile up. */
  const world = zoom < 3.1
  const showSubLabels = zoom >= 7.4
  const emergency = useMemo(() => [...data.substations].sort((a, b) => b.interrupted - a.interrupted)[0], [data])
  const hovered = hover ? data.regions.find((r) => r.regionId === hover.id) : undefined
  const hoverName = hover ? (SNAPSHOT.regions.find((r) => r.id === hover.id)?.name ?? REGIONS_GEO.features.find((f) => f.properties.id === hover.id)?.properties) : undefined

  return (
    <div className="relative h-full w-full overflow-hidden rounded-[inherit] bg-[#0B1B3F]" data-testid="grid-map" data-zoom={zoom.toFixed(2)} data-intro={intro || undefined}>
      <div ref={container} dir="ltr" style={{ position: 'absolute', inset: 0 }} />
      {els &&
        els.seas.map(({ el, i }) => {
          const x = SEAS[i]
          return createPortal(
            <div className="pointer-events-none select-none whitespace-nowrap text-[0.78rem] font-medium italic tracking-[0.18em] text-[#5A7BA8]" style={{ display: zoom >= 3.3 && zoom < 8 ? 'block' : 'none', transform: `rotate(${x.rotate}deg)` }}>
              {p(x.name)}
            </div>,
            el,
            `sea-${x.id}`,
          )
        })}
      {els &&
        emergency &&
        els.callouts.map(({ el, id }) => {
          const show = id === emergency.ss.id && emergency.interrupted > 0 && national && !world && !regionId && !intro && layer !== 'health' && !compact
          return createPortal(
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                useApp.getState().selectSubstation(id)
              }}
              className="items-center gap-2 whitespace-nowrap rounded-xl border border-sev-red/40 bg-white/95 px-2.5 py-1.5 text-start shadow-md hover:border-sev-red"
              style={{ display: show ? 'flex' : 'none' }}
              data-testid="map-emergency"
            >
              <span className="relative flex h-2.5 w-2.5">
                <span className="pulse-ring absolute inset-0 rounded-full" style={{ border: '2px solid #D92D20' }} />
                <span className="h-2.5 w-2.5 rounded-full bg-sev-red" />
              </span>
              <span className="leading-tight">
                <span className="block text-[0.78rem] font-semibold text-se-navy">{p(emergency.ss.name)}</span>
                <span className="num block text-[0.72rem] font-semibold text-sev-red">
                  {fmtInt(emergency.interrupted)} {p({ en: 'connections off', ar: 'توصيلة منقطعة' })}
                </span>
              </span>
            </button>,
            el,
            `callout-${id}`,
          )
        })}
      {els &&
        els.cities.map(({ el, i }) => {
          const c = SNAPSHOT.cities[i]
          const visible = zoom >= 3.1 && ((c.rank === 1 && zoom < 10.5) || (c.rank === 2 && zoom >= 5.6 && zoom < 10.5))
          return createPortal(
            <div className="map-label text-[0.78rem]" style={{ display: visible ? 'block' : 'none', fontSize: c.rank === 1 ? '0.82rem' : '0.72rem' }}>
              {p(c.name)}
            </div>,
            el,
            `city-${i}`,
          )
        })}
      {els &&
        els.regions.map(({ el, id }) => {
          const r = data.regions.find((x) => x.regionId === id)!
          const subs = data.substations.filter((s) => s.ss.regionId === id)
          const visible = national && !regionId && subs.length > 0 && !intro && !world
          const color = layer === 'health' ? healthColor(Math.min(...subs.map((s) => s.cond.healthIndex))) : layer === 'customer' ? '#0066CC' : STATUS_COLOR[r.worst]
          const size = layer === 'customer' ? 34 + Math.min(40, Math.sqrt(r.interrupted) / 3) : 38
          return createPortal(
            <button
              type="button"
              data-testid={`region-bubble-${id}`}
              aria-label={`${p(SNAPSHOT.regions.find((x) => x.id === id)!.name)}`}
              onClick={(e) => {
                e.stopPropagation()
                useApp.getState().selectRegion(id)
              }}
              className="relative flex items-center justify-center rounded-full border-[3px] bg-white font-bold shadow-md transition-transform hover:scale-110"
              style={{ display: visible ? 'flex' : 'none', width: size, height: size, borderColor: color, color: '#001F5E', fontSize: '0.85rem' }}
            >
              {r.worst === 'outage' && layer === 'outage' && <span className="pulse-ring absolute inset-0 rounded-full" style={{ border: `2px solid ${color}` }} />}
              <span className="num">{layer === 'customer' ? (r.interrupted ? `${Math.round(r.interrupted / 100) / 10}k` : '0') : subs.filter((s) => s.cond.status !== 'normal').length}</span>
              {r.activeIncidents > 0 && layer !== 'customer' && (
                <span className="num absolute -end-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-sev-red px-1 text-[0.68rem] text-white">{r.activeIncidents}</span>
              )}
            </button>,
            el,
            `region-${id}`,
          )
        })}
      {els &&
        els.subs.map(({ el, id }) => {
          const s = data.substations.find((x) => x.ss.id === id)!
          const visible = !national || !!regionId
          const color = layer === 'health' ? healthColor(s.cond.healthIndex) : layer === 'customer' ? (s.interrupted ? '#0066CC' : '#9FB3D1') : STATUS_COLOR[s.cond.status]
          const selected = substationId === id
          const sz = layer === 'customer' && s.interrupted ? 14 + Math.min(26, Math.sqrt(s.interrupted) / 4) : selected ? 22 : 16
          return createPortal(
            <div className="relative flex flex-col items-center" style={{ display: visible ? 'flex' : 'none' }}>
              <button
                type="button"
                data-testid={`ss-marker-${id}`}
                aria-label={p(s.ss.name)}
                onClick={(e) => {
                  e.stopPropagation()
                  useApp.getState().selectSubstation(id)
                  if (!compact) useApp.getState().openReport(id)
                }}
                className="relative rounded-full border-[3px] border-white shadow-md transition-transform hover:scale-125"
                style={{ width: sz, height: sz, background: color, outline: selected ? '3px solid #001F5E' : 'none' }}
              >
                {s.cond.status === 'outage' && layer !== 'health' && <span className="pulse-ring absolute -inset-1 rounded-full" style={{ border: `2px solid ${color}` }} />}
              </button>
              {(showSubLabels || selected) && (
                <div className="map-label absolute top-full mt-1 text-[0.74rem]" style={{ color: '#001F5E' }}>
                  {p(s.ss.name)}
                  {s.interrupted > 0 && <span className="num ms-1 text-sev-red">· {fmtInt(s.interrupted)}</span>}
                </div>
              )}
            </div>,
            el,
            `ss-${id}`,
          )
        })}
      {els &&
        els.facs.map(({ el, id }) => {
          const f = SNAPSHOT.criticalFacilities.find((x) => x.id === id)!
          return createPortal(
            <div style={{ display: zoom >= 9.5 ? 'block' : 'none' }} title={p(f.name)}>
              <FacilityPin category={f.category} out={out.has(f.customerGroupId)} />
            </div>,
            el,
            `fac-${id}`,
          )
        })}
      {popup && !compact && (
        <div className="absolute z-20" style={{ left: popup.x, top: popup.y, transform: 'translate(-50%, calc(-100% - 22px))' }}>
          <SubstationPopover data={data} substationId={popup.id} onClose={() => setPopup(null)} />
        </div>
      )}
      {!compact && (
        <div className="pointer-events-none absolute inset-x-4 top-4 z-10 flex flex-wrap items-start justify-between gap-2" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
          <div className="pointer-events-auto flex items-center gap-2">
            <Breadcrumb />
            <BackToKingdom />
          </div>
          <div className="pointer-events-auto flex items-center gap-2">
            <LayerSwitch />
            <Map3dToggle />
          </div>
        </div>
      )}
      {!compact && (
        <div className="pointer-events-none absolute bottom-9 right-3 z-10" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
          <Legend />
        </div>
      )}
      {!compact && (
        <div className="absolute bottom-9 left-3 z-10 flex flex-col overflow-hidden rounded-xl border border-se-line bg-white shadow-sm" role="group" aria-label={p({ en: 'Map zoom', ar: 'تكبير الخريطة' })}>
          {[
            { id: 'in', icon: <Plus size={16} />, label: { en: 'Zoom in', ar: 'تكبير' }, run: () => mapRef.current?.zoomIn() },
            { id: 'out', icon: <Minus size={16} />, label: { en: 'Zoom out', ar: 'تصغير' }, run: () => mapRef.current?.zoomOut() },
            { id: 'fit', icon: <Crosshair size={16} />, label: { en: 'Fit the Kingdom', ar: 'عرض المملكة كاملة' }, run: () => mapRef.current?.fitBounds(KSA, { padding: PAD, duration: prefersReducedMotion() ? 0 : 900 }) },
          ].map((b) => (
            <button key={b.id} type="button" onClick={b.run} title={p(b.label)} aria-label={p(b.label)} className="flex h-9 w-9 items-center justify-center border-b border-se-line text-se-navy last:border-b-0 hover:bg-se-pale" data-testid={`map-zoom-${b.id}`}>
              {b.icon}
            </button>
          ))}
        </div>
      )}
      {hover && hovered && hoverName && !compact && (
        <div className="pointer-events-none absolute z-20 w-56 rounded-xl border border-se-line bg-white/95 px-3 py-2 text-[0.78rem] shadow-md" style={{ left: hover.x + 16, top: hover.y + 16 }} data-testid="map-hover">
          <div className="mb-1 font-semibold text-se-navy">{'en' in hoverName ? p(hoverName) : locale === 'ar' ? hoverName.nameAr : hoverName.nameEn}</div>
          {[
            { label: { en: 'Active incidents', ar: 'الحوادث النشطة' }, value: hovered.activeIncidents, red: hovered.activeIncidents > 0 },
            { label: { en: 'Connections off', ar: 'التوصيلات المنقطعة' }, value: hovered.interrupted, red: hovered.interrupted > 0 },
            { label: { en: 'Grid substations needing attention', ar: 'محطات نقل تحتاج انتباهاً' }, value: data.substations.filter((x) => x.ss.regionId === hover.id && x.cond.status !== 'normal').length, red: false },
          ].map((r) => (
            <div key={r.label.en} className="flex items-center justify-between gap-3">
              <span className="text-muted">{p(r.label)}</span>
              <span className={`num font-semibold ${r.red ? 'text-sev-red' : 'text-ink'}`}>{fmtInt(r.value)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
