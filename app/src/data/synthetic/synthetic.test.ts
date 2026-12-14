import { describe, expect, it } from 'vitest'
import { SNAPSHOT } from '../snapshot'
import { calendarOf } from '../../domain/history'
import { HOUR, toMs } from '../../domain/time'
import { REPORT, TODAY, YESTERDAY, departmentPlace, kingdomPlace, lastDays, officeOptions, officePlace, opDay, rankedOffices, regionPlace, substationConditions } from './day'
import { opEvents } from './events'
import { DEPARTMENTS, OFFICES, REGIONS, TOTAL_CUSTOMERS, officeByName } from './org'

const clockMs = toMs(SNAPSHOT.defaultClockUtc)
const D = opDay(clockMs)
const id = (name: string) => officeByName(name)!.id

describe('organisation', () => {
  it('sums office customers to the national total, in round hundreds', () => {
    expect(OFFICES.reduce((s, o) => s + o.customers, 0)).toBe(TOTAL_CUSTOMERS)
    expect(REGIONS.map((r) => regionPlace(D, TODAY, r).customers).reduce((a, b) => a + b, 0)).toBe(TOTAL_CUSTOMERS)
    for (const o of OFFICES) expect(o.customers % 100, o.office).toBe(0)
  })

  it('gives every office a unique id and code, and sizes the network from its customers', () => {
    expect(new Set(OFFICES.map((o) => o.id)).size).toBe(OFFICES.length)
    expect(new Set(OFFICES.map((o) => o.code)).size).toBe(OFFICES.length)
    expect(REGIONS).toEqual(['Central', 'Western', 'Eastern', 'Southern'])
    expect(DEPARTMENTS.length).toBeGreaterThanOrEqual(16)
    for (const o of OFFICES) expect(o.feeders).toBeGreaterThanOrEqual(Math.max(2, Math.floor(o.customers / 2200)))
  })
})

describe('outage events', () => {
  it('is deterministic and never runs ahead of the clock', () => {
    const a = opEvents(clockMs)
    const b = opEvents(clockMs)
    expect(a.map((e) => e.id)).toEqual(b.map((e) => e.id))
    expect(a.every((e) => e.startMs <= clockMs)).toBe(true)
    expect(a.every((e) => e.endMs === undefined || e.endMs <= clockMs)).toBe(true)
    const earlier = opEvents(clockMs - 3 * HOUR)
    expect(earlier.length).toBeLessThan(a.length)
    expect(new Set(a.map((e) => e.id)).size).toBe(a.length)
  })

  it('runs at a realistic daily volume with a summer peak', () => {
    const year = kingdomPlace(D, lastDays(365)).tally.outages
    expect(year / 365).toBeGreaterThan(20)
    expect(year / 365).toBeLessThan(45)
    const byMonth = new Map<number, number>()
    for (const e of D.events) {
      const m = calendarOf(e.startMs, 0).month
      byMonth.set(m, (byMonth.get(m) ?? 0) + 1)
    }
    expect(byMonth.get(7)!).toBeGreaterThan(byMonth.get(1)!)
  })

  it('makes Al Khobar the count leader today and over the year, with salt the main cause', () => {
    expect(rankedOffices(D, TODAY)[0].key).toBe('Al Khobar')
    expect(rankedOffices(D, lastDays(365))[0].key).toBe('Al Khobar')
    const kh = officePlace(D, TODAY, id('Al Khobar'))
    expect(kh.events.filter((e) => e.cause === 'salt').length).toBe(kh.tally.outages)
    expect(kh.tally.ongoing).toBe(0)
  })

  it('keeps Riyadh North as the acute incident: fewer outages, more customers still off and more customer-minutes', () => {
    const rn = officePlace(D, TODAY, id('Riyadh North'))
    const kh = officePlace(D, TODAY, id('Al Khobar'))
    expect(rn.tally.outages).toBeLessThan(kh.tally.outages)
    expect(rn.tally.ongoing).toBe(6)
    expect(rn.tally.customersOff).toBeGreaterThan(10_000)
    expect(rn.tally.customerMinutes).toBeGreaterThan(kh.tally.customerMinutes)
    expect(rankedOffices(D, TODAY, 'minutes')[0].key).toBe('Riyadh North')
    expect(new Set(rn.events.map((e) => e.feederId))).toEqual(new Set(['FD-247-01', 'FD-247-02', 'FD-247-03', 'FD-247-04', 'FD-247-05', 'FD-247-06']))
  })
})

describe('report aggregates', () => {
  it('adds offices to departments to the national total for each report day', () => {
    for (const w of [TODAY, YESTERDAY, REPORT]) {
      const k = kingdomPlace(D, w).tally
      const byDept = DEPARTMENTS.map((d) => departmentPlace(D, w, d).tally)
      expect(byDept.reduce((s, t) => s + t.outages, 0)).toBe(k.outages)
      expect(byDept.reduce((s, t) => s + t.customers, 0)).toBe(k.customers)
      expect(OFFICES.map((o) => officePlace(D, w, o.id).tally.outages).reduce((a, b) => a + b, 0)).toBe(k.outages)
    }
    expect(kingdomPlace(D, REPORT).tally.outages).toBe(kingdomPlace(D, TODAY).tally.outages + kingdomPlace(D, YESTERDAY).tally.outages)
  })

  it('matches the 12-month history to the same events', () => {
    const year = kingdomPlace(D, lastDays(365))
    expect(year.tally.outages).toBe(D.events.length)
    expect(lastDays(365).to).toBe(364)
  })
})

describe('assets and options', () => {
  it('ranks the hotspot substations by recent trips with pollution context, not a probability', () => {
    const subs = substationConditions(D, id('Al Khobar'))
    expect(subs[0].trips30).toBeGreaterThanOrEqual(subs[subs.length - 1].trips30)
    expect(subs.some((s) => s.pollution === 'very heavy')).toBe(true)
    expect(Object.keys(subs[0])).not.toContain('probability')
  })

  it('prices options within the budget and buys more at SAR 7M than at SAR 5M', () => {
    const o = officeOptions(D, id('Al Khobar'))
    const at5 = o.bestWithin(5)!
    const at7 = o.bestWithin(7)!
    expect(at5.costSarM).toBeLessThanOrEqual(5)
    expect(at7.costSarM).toBeLessThanOrEqual(7)
    expect(at7.avoidedOutages).toBeGreaterThan(at5.avoidedOutages)
    expect(at7.avoidedOutages).toBeLessThan(o.saltOutages12m)
  })
})
