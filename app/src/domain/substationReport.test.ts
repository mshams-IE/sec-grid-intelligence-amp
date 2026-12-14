import { describe, expect, it } from 'vitest'
import { SNAPSHOT } from '../data/snapshot'
import { buildSubstationReport } from './substationReport'
import { toMs } from './time'

const CLOCK = toMs(SNAPSHOT.defaultClockUtc)

describe('substation report', () => {
  it('reports the Riyadh North 247 outage from the same figures as the incident', () => {
    const r = buildSubstationReport('SS-RYD-247', CLOCK)
    expect(r.condition.status).toBe('outage')
    expect(r.incidentActive).toBe(true)
    expect(r.connections).toBe(13_032)
    expect(r.feeders.filter((f) => f.status !== 'energised')).toHaveLength(6)
    expect(r.transformers.find((t) => t.id === 'TX-RYD-247-A')!.state).toBe('tripped')
    expect(r.options.length).toBeGreaterThan(0)
    expect(r.options.every((o) => o.incidentId === r.incident!.id)).toBe(true)
    expect(r.executive[1].en).toMatch(/Suspected driver/)
    expect(r.evidence.length).toBeGreaterThan(3)
  })

  it('keeps MW tied to MVA at the 0.95 power factor and never calls the health index a probability', () => {
    const r = buildSubstationReport('SS-RYD-247', CLOCK)
    for (const t of r.transformers) expect(t.mw).toBeCloseTo(t.mva * 0.95, 6)
    const text = r.executive.map((b) => b.en).join(' ')
    expect(text).toContain('0.95 pf')
    expect(text).toContain('not a failure probability')
    expect(text).not.toMatch(/%\s*(chance|probability|likel)/i)
  })

  it('produces a condition review without options for a substation with no incident', () => {
    const r = buildSubstationReport('SS-TBK-024', CLOCK)
    expect(r.condition.status).toBe('normal')
    expect(r.incident).toBeUndefined()
    expect(r.options).toEqual([])
    expect(r.connections).toBe(0)
    expect(r.findings.orchestrator.en).toMatch(/condition review/)
    expect(r.executive.some((b) => b.en.includes('All feeders are energised'))).toBe(true)
  })

  it('has every executive line in both languages', () => {
    for (const ss of SNAPSHOT.substations) {
      const r = buildSubstationReport(ss.id, CLOCK)
      for (const b of [...r.executive, ...Object.values(r.findings)]) {
        expect(b.en.length).toBeGreaterThan(0)
        expect(b.ar.length).toBeGreaterThan(0)
      }
    }
  })
})
