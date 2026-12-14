import { describe, expect, it } from 'vitest'
import { SNAPSHOT } from '../data/snapshot'
import geo from '../data/geo/sau-adm1.json'
import { computeKpis, interruptedCustomers, isIncidentActive, regionSummaries, restorationProgress, unservedLoad } from './analytics'
import { IDX, firstCrossing, substationCondition, telemetryAt, transformerLoadMva, transformerState } from './network'
import { evaluatePlan } from './planning'
import { formatTime, startOfRiyadhDay, toMs, windowStartMs } from './time'

const CLOCK = toMs(SNAPSHOT.defaultClockUtc)
const plan = (budgetSarM: number, demandGrowthPct = 0, windowHours = 12) =>
  evaluatePlan({ incidentId: 'INC-RYD-0812-01', budgetSarM, demandGrowthPct, windowHours, clockMs: CLOCK })

function pointInRing(pt: [number, number], ring: number[][]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function inFeature(pt: [number, number], f: GeoJSON.Feature): boolean {
  const g = f.geometry
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
  return polys.some((p) => pointInRing(pt, p[0]))
}

describe('snapshot integrity', () => {
  it('has 13 regions with real boundaries and every substation inside its region', () => {
    const fc = geo as unknown as GeoJSON.FeatureCollection
    expect(fc.features).toHaveLength(13)
    for (const ss of SNAPSHOT.substations) {
      const f = fc.features.find((x) => x.properties?.id === ss.regionId)
      expect(f, ss.regionId).toBeTruthy()
      expect(inFeature(ss.coordinates, f!), `${ss.id} in ${ss.regionId}`).toBe(true)
    }
  })

  it('uses [lng, lat] ordering within the Kingdom bounds', () => {
    for (const ss of SNAPSHOT.substations) {
      expect(ss.coordinates[0]).toBeGreaterThan(34)
      expect(ss.coordinates[0]).toBeLessThan(56)
      expect(ss.coordinates[1]).toBeGreaterThan(16)
      expect(ss.coordinates[1]).toBeLessThan(33)
    }
  })

  it('references only declared records', () => {
    for (const f of SNAPSHOT.feeders) for (const g of f.customerGroupIds) expect(IDX.group.has(g), g).toBe(true)
    for (const t of SNAPSHOT.ties) {
      expect(IDX.feeder.has(t.fromFeederId), t.fromFeederId).toBe(true)
      expect(IDX.feeder.has(t.toFeederId), t.toFeederId).toBe(true)
    }
    for (const r of SNAPSHOT.interruptions) expect(IDX.feeder.get(r.feederId)!.customerGroupIds).toContain(r.customerGroupId)
    const ids = SNAPSHOT.substations.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('orders each incident timeline chronologically', () => {
    for (const inc of SNAPSHOT.incidents) {
      const times = inc.timeline.map((t) => toMs(t.atUtc))
      expect([...times].sort((a, b) => a - b)).toEqual(times)
    }
  })
})

describe('time handling', () => {
  it('formats in Asia/Riyadh with zone label', () => {
    expect(formatTime('2026-08-12T11:30:00Z', 'en')).toBe('14:30 AST')
    expect(formatTime('2026-08-12T11:30:00Z', 'ar')).toContain('بتوقيت الرياض')
  })
  it('computes the Riyadh calendar day', () => {
    expect(new Date(startOfRiyadhDay(CLOCK)).toISOString()).toBe('2026-08-11T21:00:00.000Z')
    expect(windowStartMs(CLOCK, '6h')).toBe(CLOCK - 6 * 3600_000)
  })
})

describe('telemetry and condition', () => {
  it('TX-A trips at its declared time and its alarm matches the simulated crossing', () => {
    const txA = IDX.transformer.get('TX-RYD-247-A')!
    expect(transformerState(txA, toMs('2026-08-12T10:04:00Z'))).toBe('in_service')
    expect(transformerState(txA, toMs('2026-08-12T10:05:00Z'))).toBe('tripped')
    expect(Math.abs(firstCrossing('TX-RYD-247-A', 90)! - toMs('2026-08-12T09:30:00Z'))).toBeLessThanOrEqual(5 * 60_000)
    expect(firstCrossing('TX-RYD-247-A', 105)! <= toMs(txA.trippedAtUtc!)).toBe(true)
    expect(Math.abs(firstCrossing('TX-RYD-247-B', 90)! - toMs('2026-08-12T10:35:00Z'))).toBeLessThanOrEqual(5 * 60_000)
  })

  it('reports TX-B near the 90% policy limit and above top-oil alarm at the default clock', () => {
    const tel = telemetryAt('TX-RYD-247-B', CLOCK)
    expect(tel.loadPct).toBeGreaterThanOrEqual(90)
    expect(tel.topOilC).toBeGreaterThan(90)
    expect(transformerLoadMva(IDX.transformer.get('TX-RYD-247-A')!, CLOCK)).toBe(0)
  })

  it('derives substation status rather than storing it', () => {
    expect(substationCondition('SS-RYD-247', CLOCK).status).toBe('outage')
    expect(substationCondition('SS-RYD-247', toMs('2026-08-12T09:00:00Z')).status).not.toBe('outage')
    expect(substationCondition('SS-TBK-024', CLOCK).status).toBe('normal')
    expect(substationCondition('SS-RYD-247', CLOCK).nMinus1).toBe(false)
  })
})

describe('KPIs', () => {
  it('counts the dual-fed hospital once', () => {
    const c = interruptedCustomers(CLOCK, {}, 'INC-RYD-0812-01')
    expect(c.records).toBe(c.groups + 1)
    expect(c.rawRecordConnections - c.connections).toBe(1)
    expect(c.connections).toBe(13032)
  })

  it('computes national KPIs at 14:30 AST', () => {
    const k = computeKpis(CLOCK, 'today')
    expect(k.activeIncidents).toBe(3)
    expect(k.interrupted.connections).toBe(13032 + 1461 + 3554)
    expect(k.attention).toBe(7)
    expect(k.attentionIds).toContain('SS-KHB-052')
    expect(k.progress.pct).toBeGreaterThan(0)
    expect(k.progress.pct).toBeLessThan(100)
  })

  it('raises Al Khobar 052 to elevated once the Al Khobar salt cluster has been restored', () => {
    const c = substationCondition('SS-KHB-052', CLOCK)
    expect(c.status).toBe('elevated')
    expect(c.reasons.map((r) => r.en)).toContain('17 feeder trips today from insulator salt, all restored')
    expect(c.interruptedFeeders).toBe(0)
    const dawn = substationCondition('SS-KHB-052', Date.parse('2026-08-11T23:30:00Z'))
    expect(dawn.status).toBe('normal')
    expect(substationCondition('SS-DMM-077', CLOCK).reasons.some((r) => /feeder trips today/.test(r.en))).toBe(false)
  })

  it('respects the window: yesterday’s Madinah incident is outside today but inside 24h', () => {
    const today = restorationProgress(CLOCK, 'today', { regionId: 'madinah' })
    const day = restorationProgress(CLOCK, '24h', { regionId: 'madinah' })
    expect(today.affected).toBe(0)
    expect(day.affected).toBeGreaterThan(0)
    expect(day.pct).toBe(100)
  })

  it('shows nothing interrupted before the Riyadh trip', () => {
    const before = toMs('2026-08-12T10:00:00Z')
    expect(interruptedCustomers(before, { regionId: 'riyadh' }).connections).toBe(0)
    expect(isIncidentActive(IDX.incident.get('INC-RYD-0812-01')!, before)).toBe(false)
  })

  it('reports unserved load in MW and energy in MWh', () => {
    const u = unservedLoad(CLOCK, {}, 'INC-RYD-0812-01')
    expect(u.mw).toBeCloseTo(46.6, 1)
    expect(u.mwh).toBe(Math.round(46.6 * (85 / 60)))
  })

  it('reconciles the regional stress event at regional level', () => {
    const r = regionSummaries(CLOCK).find((x) => x.regionId === 'riyadh')!
    expect(r.demandMw).toBe(21180 + 220)
    expect(r.capacityMw).toBe(22400 - 380)
  })
})

describe('restoration planning', () => {
  it('restores all interrupted customers within 12 h at SAR 5M using two transfers and the mobile substation', () => {
    const e = plan(5)
    expect(e.plan.optionIds.sort()).toEqual(['OPT-RYD-MSS', 'OPT-RYD-T118', 'OPT-RYD-T305'])
    expect(e.plan.costSarM).toBeLessThanOrEqual(5)
    expect(e.plan.restoredInWindow).toBe(13032)
    expect(e.plan.exposureConnections).toBeGreaterThan(0)
  })

  it('uses SAR 7M to remove residual exposure without restoring more customers', () => {
    const five = plan(5)
    const seven = plan(7)
    expect(seven.plan.restoredInWindow).toBe(five.plan.restoredInWindow)
    expect(seven.plan.exposureConnections).toBeLessThan(five.plan.exposureConnections)
    expect(seven.plan.optionIds).toContain('OPT-RYD-DR')
  })

  it('explains when extra budget adds nothing', () => {
    const ten = plan(10)
    expect(ten.plan.costSarM).toBe(plan(7).plan.costSarM)
    expect(ten.marginalNote).toBeDefined()
    expect(ten.plan.optionIds).not.toContain('OPT-RYD-PROC')
  })

  it('makes transfers infeasible when demand rises 8%', () => {
    const e = plan(5, 8)
    const t = e.assessments.filter((a) => a.option.kind === 'transfer')
    expect(t.every((a) => !a.feasible)).toBe(true)
    expect(t[0].checks.find((c) => c.id === 'headroom')!.passed).toBe(false)
    expect(e.plan.restoredInWindow).toBeLessThan(13032)
  })

  it('compares baseline with plan', () => {
    const e = plan(5)
    expect(e.baseline.restoredInWindow).toBe(0)
    expect(e.baseline.optionIds).toHaveLength(0)
    expect(e.plan.curve.at(-1)!.restored).toBe(13032)
  })

  it('never exceeds the budget across the curve', () => {
    for (const p of plan(5).budgetCurve) expect(p.cost).toBeLessThanOrEqual(p.budgetSarM)
  })
})
