import { describe, expect, it } from 'vitest'
import { SNAPSHOT } from '../data/snapshot'
import { interruptedCustomers, regionSummaries } from './analytics'
import {
  HISTORY_DAYS,
  breakdown,
  bucketValue,
  buckets,
  budgetMonths,
  calendarOf,
  demandPeakMw,
  dgaHistory,
  eventsIn,
  historyEvents,
  transformerDay,
} from './history'
import { setDisplayOffset, toMs } from './time'

const clock = toMs(SNAPSHOT.defaultClockUtc)
const avg = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length
const daysIn = (months: number[]) => Array.from({ length: HISTORY_DAYS }, (_, d) => d).filter((d) => months.includes(calendarOf(clock, d).month))

describe('reference history', () => {
  it('takes today from the operating snapshot', () => {
    const today = eventsIn(clock, 0, 0)
    expect(today.every((e) => e.snapshot)).toBe(true)
    const riyadh = breakdown(clock, 'connections', 0, 0, 'region').find((r) => r.key === 'riyadh')
    expect(riyadh?.value).toBe(interruptedCustomers(clock, { regionId: 'riyadh' }).connections)
    expect(demandPeakMw(clock, 0)).toBeCloseTo(regionSummaries(clock).reduce((a, r) => a + r.demandMw, 0), 0)
  })

  it('follows the Saudi season: summer is hotter, busier and loads higher than winter', () => {
    const summer = daysIn([5, 6, 7])
    const winter = daysIn([11, 0, 1])
    expect(avg(summer.map((d) => demandPeakMw(clock, d)))).toBeGreaterThan(avg(winter.map((d) => demandPeakMw(clock, d))) * 1.4)
    const oil = (days: number[]) => avg(days.map((d) => transformerDay(clock, 'TX-JUB-019-A', d)?.topOilC ?? 0))
    expect(oil(summer)).toBeGreaterThan(oil(winter) + 10)
    const perDay = (days: number[]) => historyEvents(clock).filter((e) => days.includes(e.day)).length / days.length
    expect(perDay(summer)).toBeGreaterThan(perDay(winter))
  })

  it('ends each DGA series at the snapshot sample', () => {
    for (const tx of SNAPSHOT.transformers.filter((t) => t.dga !== 'normal')) {
      const latest = dgaHistory(clock, tx.id)[0]
      expect(latest.atMs, tx.id).toBe(toMs(tx.dgaSampledAtUtc))
      expect(latest.status, tx.id).toBe(tx.dga)
    }
  })

  it('is deterministic and covers exactly 12 months', () => {
    const a = historyEvents(clock).map((e) => `${e.id}:${e.connections}`)
    const b = historyEvents(clock).map((e) => `${e.id}:${e.connections}`)
    expect(a).toEqual(b)
    expect(Math.max(...historyEvents(clock).map((e) => e.day))).toBeLessThan(HISTORY_DAYS)
    expect(buckets(clock, HISTORY_DAYS - 1, 0, 'month').length).toBe(12)
    expect(budgetMonths(clock).length).toBe(12)
  })

  it('totals agree whichever way they are grouped', () => {
    const total = bucketValue(clock, 'incidents', { from: 89, to: 0 })
    const weekly = buckets(clock, 89, 0, 'week').reduce((a, b) => a + (bucketValue(clock, 'incidents', b) ?? 0), 0)
    const byCause = breakdown(clock, 'incidents', 89, 0, 'cause').reduce((a, r) => a + r.value, 0)
    expect(weekly).toBe(total)
    expect(byCause).toBe(total)
  })

  it('dates follow the displayed clock', () => {
    setDisplayOffset(90 * 86_400_000)
    try {
      expect(calendarOf(clock, 0).month).toBe(10)
    } finally {
      setDisplayOffset(0)
    }
    expect(calendarOf(clock, 0).month).toBe(7)
  })
})
