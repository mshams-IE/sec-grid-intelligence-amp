import { useMemo, useState } from 'react'
import { SNAPSHOT } from '../../data/snapshot'
import { KSA_BBOX, REGION_BBOX, REGIONS_GEO, type BBox } from '../../data/geo'
import { statusRank } from '../../domain/network'
import { useT } from '../../app/i18n'
import { useApp } from '../../app/store'
import { STATUS_COLOR, healthColor } from '../shared/ui'
import { BackToKingdom, Breadcrumb, LayerSwitch, Legend, SubstationPopover } from './MapOverlays'
import { useMapData } from './useMapData'

const W = 1000
const H = 760

function projector(bb: BBox) {
  const [x0, y0, x1, y1] = bb
  const midLat = ((y0 + y1) / 2) * (Math.PI / 180)
  const kx = Math.cos(midLat)
  const sx = W / ((x1 - x0) * kx)
  const sy = H / (y1 - y0)
  const s = Math.min(sx, sy) * 0.92
  const ox = (W - (x1 - x0) * kx * s) / 2
  const oy = (H - (y1 - y0) * s) / 2
  return ([lng, lat]: number[]) => [ox + (lng - x0) * kx * s, oy + (y1 - lat) * s] as [number, number]
}

const fillFor = (layer: string, level: number) =>
  layer === 'customer' ? ['#FFFFFF', '#E6F2FF', '#BBD9F7', '#7FB5EC'][level] : ['#FFFFFF', '#FDF3DC', '#FBE7C7', '#FBE1DE'][level]

/** Offline fallback: real ADM1 geometry rendered as SVG without WebGL or tiles. */
export function SvgMap({ compact = false }: { compact?: boolean }) {
  const { p, locale } = useT()
  const data = useMapData()
  const layer = useApp((s) => s.layer)
  const regionId = useApp((s) => s.regionId)
  const substationId = useApp((s) => s.substationId)
  const [popup, setPopup] = useState<string | null>(null)

  const view: BBox = useMemo(() => {
    if (substationId) {
      const c = SNAPSHOT.substations.find((s) => s.id === substationId)!.coordinates
      return [c[0] - 0.35, c[1] - 0.25, c[0] + 0.35, c[1] + 0.25]
    }
    if (regionId) return REGION_BBOX[regionId]
    return KSA_BBOX
  }, [regionId, substationId])
  const proj = useMemo(() => projector(view), [view])

  const paths = useMemo(
    () =>
      REGIONS_GEO.features.map((f) => {
        const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
        const d = polys.map((poly) => poly.map((ring) => 'M' + ring.map((pt) => proj(pt).map((v) => v.toFixed(1)).join(',')).join('L') + 'Z').join('')).join('')
        return { id: f.properties.id, d }
      }),
    [proj],
  )

  const zoomed = !!regionId || !!substationId
  return (
    <div className="relative h-full w-full overflow-hidden rounded-[inherit] bg-[#DCEAF8]" data-testid="grid-map" data-renderer="svg">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" preserveAspectRatio="xMidYMid meet" role="img" aria-label="map">
        {paths.map(({ id, d }) => {
          const r = data.regions.find((x) => x.regionId === id)!
          const level = layer === 'customer' ? (r.interrupted >= 10000 ? 3 : r.interrupted >= 2000 ? 2 : r.interrupted > 0 ? 1 : 0) : statusRank[r.worst]
          return (
            <path
              key={id}
              d={d}
              fill={fillFor(layer, level)}
              opacity={regionId && regionId !== id ? 0.55 : 1}
              stroke={regionId === id ? '#0066CC' : '#9FB3D1'}
              strokeWidth={regionId === id ? 2.5 : 1}
              className="cursor-pointer"
              onClick={() => useApp.getState().selectRegion(id)}
            />
          )
        })}
        {substationId &&
          data.feeders
            .filter(({ f }) => f.substationId === substationId)
            .map(({ f, status }) => {
              const a = proj(SNAPSHOT.substations.find((s) => s.id === f.substationId)!.coordinates)
              const b = proj(f.serviceArea)
              const c = status === 'interrupted' ? '#D92D20' : status === 'partial' ? '#E08A00' : '#1FBC8E'
              return (
                <g key={f.id}>
                  <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={c} strokeWidth={3} />
                  <circle cx={b[0]} cy={b[1]} r={5} fill={c} stroke="#fff" strokeWidth={1.5} />
                </g>
              )
            })}
        {substationId &&
          data.ties
            .filter(({ from }) => from.substationId === substationId)
            .map(({ t, from, to }) => {
              const a = proj(from.serviceArea)
              const b = proj(to.serviceArea)
              return <line key={t.id} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#0066CC" strokeWidth={2.5} strokeDasharray="8 6" />
            })}
        {SNAPSHOT.cities
          .filter((c) => c.rank === 1 || zoomed)
          .map((c, i) => {
            const [x, y] = proj(c.coordinates)
            return (
              <text key={i} x={x} y={y + 22} textAnchor="middle" fontSize={zoomed ? 15 : 13} fontWeight={600} fill="#33476E" stroke="#fff" strokeWidth={3} paintOrder="stroke" style={{ pointerEvents: 'none' }}>
                {p(c.name)}
              </text>
            )
          })}
        {data.substations.map(({ ss, cond, interrupted }) => {
          const [x, y] = proj(ss.coordinates)
          if (x < -20 || y < -20 || x > W + 20 || y > H + 20) return null
          const color = layer === 'health' ? healthColor(cond.healthIndex) : layer === 'customer' ? (interrupted ? '#0066CC' : '#9FB3D1') : STATUS_COLOR[cond.status]
          const r = layer === 'customer' && interrupted ? 7 + Math.min(14, Math.sqrt(interrupted) / 8) : substationId === ss.id ? 11 : 8
          return (
            <g
              key={ss.id}
              className="cursor-pointer"
              data-testid={`ss-marker-${ss.id}`}
              onClick={() => {
                useApp.getState().selectSubstation(ss.id)
                if (!compact) useApp.getState().openReport(ss.id)
                setPopup(ss.id)
              }}
            >
              {cond.status === 'outage' && <circle cx={x} cy={y} r={r + 6} fill="none" stroke={color} strokeWidth={2} opacity={0.5} />}
              <circle cx={x} cy={y} r={r} fill={color} stroke={substationId === ss.id ? '#001F5E' : '#fff'} strokeWidth={3} />
              {zoomed && (
                <text x={x} y={y - r - 6} textAnchor="middle" fontSize={13} fontWeight={600} fill="#001F5E" stroke="#fff" strokeWidth={3} paintOrder="stroke">
                  {p(ss.name)}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      {popup && !compact && (
        <div className="absolute end-4 top-20 z-20">
          <SubstationPopover data={data} substationId={popup} onClose={() => setPopup(null)} />
        </div>
      )}
      {!compact && (
        <>
          <div className="pointer-events-none absolute inset-x-4 top-4 z-10 flex flex-wrap items-start justify-between gap-2" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
            <div className="pointer-events-auto flex items-center gap-2">
              <Breadcrumb />
              <BackToKingdom />
            </div>
            <div className="pointer-events-auto">
              <LayerSwitch />
            </div>
          </div>
          <div className="pointer-events-none absolute bottom-4 right-4 z-10">
            <Legend />
          </div>
          <div className="absolute bottom-1 end-2 text-[10px] text-muted">geoBoundaries (ODbL)</div>
        </>
      )}
    </div>
  )
}
