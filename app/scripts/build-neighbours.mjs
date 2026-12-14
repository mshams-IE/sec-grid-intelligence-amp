// Builds src/data/geo/neighbours.json: land around the Kingdom for map context.
// Natural Earth (public domain) via world-atlas. Saudi Arabia is left out: its provinces come from geoBoundaries.
// Countries near the Kingdom use the 50m outlines, the rest of the world 110m. Coordinates are rounded to 0.01°.
import { readFileSync, writeFileSync } from 'node:fs'
import { feature } from 'topojson-client'

const SAUDI = '682'
const NEAR = [24, 6, 66, 42]
const load = (res) => {
  const topo = JSON.parse(readFileSync(new URL(`../node_modules/world-atlas/countries-${res}.json`, import.meta.url)))
  return feature(topo, topo.objects.countries).features
}
const round = (c) => (typeof c[0] === 'number' ? [Math.round(c[0] * 100) / 100, Math.round(c[1] * 100) / 100] : c.map(round))
const bbox = (g) => {
  const pts = JSON.stringify(g.coordinates).match(/-?\d+(\.\d+)?,-?\d+(\.\d+)?/g).map((s) => s.split(',').map(Number))
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))]
}
const near = (g) => {
  const [x0, y0, x1, y1] = bbox(g)
  return x1 >= NEAR[0] && x0 <= NEAR[2] && y1 >= NEAR[1] && y0 <= NEAR[3] && x1 - x0 < 60
}

const fine = load('50m').filter((f) => f.id !== SAUDI && f.geometry && near(f.geometry))
const fineIds = new Set(fine.map((f) => f.id))
const coarse = load('110m').filter((f) => f.id !== SAUDI && f.geometry && !fineIds.has(f.id))
const features = [...fine, ...coarse].map((f) => ({ type: 'Feature', properties: { near: fineIds.has(f.id) ? 1 : 0 }, geometry: { type: f.geometry.type, coordinates: round(f.geometry.coordinates) } }))
const out = { type: 'FeatureCollection', attribution: 'Natural Earth (public domain)', features }
writeFileSync(new URL('../src/data/geo/neighbours.json', import.meta.url), JSON.stringify(out))
console.log(`${features.length} countries, ${fine.length} at 50m`)
