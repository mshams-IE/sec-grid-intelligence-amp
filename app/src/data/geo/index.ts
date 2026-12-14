import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import raw from './sau-adm1.json'
import neighbours from './neighbours.json'
import { SNAPSHOT } from '../snapshot'

export interface RegionProps {
  id: string
  iso: string
  nameEn: string
  nameAr: string
}

export const REGIONS_GEO = raw as unknown as FeatureCollection<Polygon | MultiPolygon, RegionProps> & { attribution: string }
export const GEO_ATTRIBUTION = REGIONS_GEO.attribution
/** Land outside the Kingdom, for context only: it carries no outage data and no assets. */
export const NEIGHBOURS_GEO = neighbours as unknown as FeatureCollection<Polygon | MultiPolygon, { near: number }> & { attribution: string }

export type BBox = [number, number, number, number]

function ringsOf(f: Feature<Polygon | MultiPolygon>): number[][][] {
  return f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map((p) => p[0])
}

export function featureBBox(f: Feature<Polygon | MultiPolygon>): BBox {
  let [a, b, c, d] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const ring of ringsOf(f))
    for (const [x, y] of ring) {
      a = Math.min(a, x)
      b = Math.min(b, y)
      c = Math.max(c, x)
      d = Math.max(d, y)
    }
  return [a, b, c, d]
}

export const KSA_BBOX: BBox = REGIONS_GEO.features.reduce<BBox>(
  (acc, f) => {
    const bb = featureBBox(f)
    return [Math.min(acc[0], bb[0]), Math.min(acc[1], bb[1]), Math.max(acc[2], bb[2]), Math.max(acc[3], bb[3])]
  },
  [Infinity, Infinity, -Infinity, -Infinity],
)

export const REGION_BBOX: Record<string, BBox> = Object.fromEntries(REGIONS_GEO.features.map((f) => [f.properties.id, featureBBox(f)]))

/** Anchor for region aggregate bubbles: mean of the region's substations, else the bbox centre. */
export const REGION_ANCHOR: Record<string, [number, number]> = Object.fromEntries(
  SNAPSHOT.regions.map((r) => {
    const subs = SNAPSHOT.substations.filter((s) => s.regionId === r.id)
    if (subs.length) {
      const main = subs[0].coordinates
      return [r.id, main]
    }
    const bb = REGION_BBOX[r.id]
    return [r.id, [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2]]
  }),
)
