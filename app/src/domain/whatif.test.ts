import { describe, expect, it } from 'vitest'
import { SNAPSHOT } from '../data/snapshot'
import { toMs } from './time'
import { secondTrip } from './whatif'

const clockMs = toMs(SNAPSHOT.defaultClockUtc)

describe('second-trip what-if', () => {
  it('loses bus B at Riyadh North 247 and counts the added connections once', () => {
    const w = secondTrip({ incidentId: 'INC-RYD-0812-01', clockMs, demandGrowthPct: 0, ambientDeltaC: 0 })!
    expect(w.transformerId).toBe('TX-RYD-247-B')
    expect(w.addedConnections).toBe(9567)
    expect(w.addedCriticalFacilities.map((f) => f.id).length).toBe(1)
    expect(w.before.interrupted).toBe(13032)
    expect(w.after.interrupted).toBe(13032 + 9567)
    expect(w.mitigations.map((m) => m.optionId)).toContain('OPT-RYD-DR')
  })

  it('heat and demand raise loading and the top-oil estimate', () => {
    const base = secondTrip({ incidentId: 'INC-RYD-0812-01', clockMs, demandGrowthPct: 0, ambientDeltaC: 0 })!
    const hot = secondTrip({ incidentId: 'INC-RYD-0812-01', clockMs, demandGrowthPct: 8, ambientDeltaC: 4 })!
    expect(hot.loadMva).toBeGreaterThan(base.loadMva)
    expect(hot.topOilC).toBeGreaterThan(base.topOilC + 4)
    expect(hot.addedMw).toBeGreaterThan(base.addedMw)
  })
})
