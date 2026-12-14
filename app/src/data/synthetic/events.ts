import { calendarOf, dayStartMs, HISTORY_DAYS } from '../../domain/history'
import { IDX } from '../../domain/network'
import { DAY, toMs } from '../../domain/time'
import type { Bilingual } from '../../domain/types'
import { SNAPSHOT } from '../snapshot'
import { OFFICES, officeByName, type OpOffice } from './org'

/**
 * Feeder outages per office: one record per feeder trip, for the 365 days behind the clock and today up to the clock.
 * Earlier days come from a fixed seed per calendar date; today's reference incidents are read from the snapshot.
 */

const L = (en: string, ar: string): Bilingual => ({ en, ar })

export type OpCause = 'salt' | 'cable' | 'overload' | 'transformer' | 'animal' | 'equipment' | 'thirdParty' | 'weather'
export const OP_CAUSES: OpCause[] = ['salt', 'cable', 'overload', 'transformer', 'equipment', 'animal', 'thirdParty', 'weather']
export const OP_CAUSE_LABEL: Record<OpCause, Bilingual> = {
  salt: L('insulator salt contamination', 'تلوث العوازل بالأملاح'),
  cable: L('underground cable fault', 'عطل كابل أرضي'),
  overload: L('feeder overload', 'حمل زائد على المغذي'),
  transformer: L('transformer trip', 'فصل محول'),
  equipment: L('switchgear or equipment failure', 'عطل في المعدات أو المفاتيح'),
  animal: L('animal or bird contact', 'تلامس طيور أو حيوانات'),
  thirdParty: L('third-party damage', 'أضرار من طرف ثالث'),
  weather: L('dust, wind or rain', 'غبار أو رياح أو أمطار'),
}

export interface OpEvent {
  id: string
  /** Days before the clock's day; 0 is today. */
  day: number
  officeId: string
  substationId: string
  feederId: string
  startMs: number
  /** Undefined while the feeder is still off. */
  endMs?: number
  customers: number
  /** Customers on the feeder still off at the clock, when that is fewer than went off. */
  offNow?: number
  cause: OpCause
  /** One of the reference incidents, read from the live interruption records. */
  reference?: boolean
}

/** National feeder outages per day, by calendar month. */
const DAILY = [24, 23, 25, 28, 32, 37, 40, 42, 37, 30, 26, 25]
/** Humid summer and winter fog build salt on coastal insulators. */
const SALT_SEASON = [1.4, 1.3, 1.0, 0.8, 0.9, 1.3, 1.7, 1.9, 1.7, 1.1, 1.0, 1.3]
const SUMMER = (m: number) => m >= 5 && m <= 8
/** Al Khobar carries a recurring insulator problem on its coastal feeders. */
const CHRONIC: Record<string, number> = { 'Al Khobar': 2.4, 'Ad Dammam West': 1.4, Qatif: 1.3 }

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function poisson(r: () => number, lambda: number) {
  const limit = Math.exp(-lambda)
  let k = 0
  let p = 1
  do {
    k++
    p *= r()
  } while (p > limit)
  return k - 1
}

function pick<T>(r: () => number, items: T[], weight: (t: T) => number): T {
  const total = items.reduce((s, x) => s + weight(x), 0)
  let x = r() * total
  for (const it of items) {
    x -= weight(it)
    if (x <= 0) return it
  }
  return items[items.length - 1]
}

const between = (r: () => number, lo: number, hi: number) => lo + (hi - lo) * r()

export const substationIdOf = (o: OpOffice, i: number) => `${o.code}-S${String(i + 1).padStart(2, '0')}`
export const feederIdOf = (o: OpOffice, f: number) => `${substationIdOf(o, Math.min(o.substations - 1, Math.floor(f / 11)))}-F${String((f % 11) + 1).padStart(2, '0')}`
const customersOnFeeder = (o: OpOffice) => o.customers / o.feeders

function causeWeights(o: OpOffice, month: number): Record<OpCause, number> {
  const southernRain = (o.region === 'Southern' || o.region === 'Western') && (month <= 1 || month >= 10) ? 0.25 : 0.06
  return {
    salt: o.coastal ? 0.34 * SALT_SEASON[month] * (CHRONIC[o.office] ? 1.6 : 1) : 0.01,
    cable: 0.22,
    overload: SUMMER(month) ? 0.26 : 0.06,
    transformer: SUMMER(month) ? 0.05 : 0.02,
    equipment: 0.16,
    animal: 0.08,
    thirdParty: 0.09,
    weather: month >= 2 && month <= 4 ? 0.2 : southernRain,
  }
}

const DURATION: Record<OpCause, [number, number]> = {
  salt: [35, 140],
  cable: [120, 420],
  overload: [30, 170],
  transformer: [180, 600],
  equipment: [60, 300],
  animal: [20, 90],
  thirdParty: [90, 360],
  weather: [45, 240],
}

function startMinute(r: () => number, cause: OpCause) {
  if (cause === 'salt') return Math.round(between(r, 150, 480))
  if (cause === 'overload' || cause === 'transformer') return Math.round(between(r, 690, 1020))
  return Math.round(between(r, 0, 1439))
}

function event(r: () => number, o: OpOffice, day: number, dayStart: number, cause: OpCause, id: string, feeder?: number, startMin?: number): OpEvent {
  const f = feeder ?? Math.floor(r() * o.feeders)
  const start = dayStart + (startMin ?? startMinute(r, cause)) * 60_000
  const [lo, hi] = DURATION[cause]
  return {
    id,
    day,
    officeId: o.id,
    substationId: substationIdOf(o, Math.min(o.substations - 1, Math.floor(f / 11))),
    feederId: feederIdOf(o, f),
    startMs: start,
    endMs: start + Math.round(between(r, lo, hi)) * 60_000,
    customers: Math.round(customersOnFeeder(o) * between(r, 0.35, 1)),
    cause,
  }
}

/** Offices whose today is written by hand: the reference incidents and the Al Khobar cluster. */
const SCRIPTED_TODAY = new Set(['Al Khobar', 'Riyadh North', 'Jeddah North', 'Abha', 'Ad Dammam'])

const SNAPSHOT_OFFICE: Record<string, string> = {
  'SS-RYD-247': 'Riyadh North',
  'SS-JED-133': 'Jeddah North',
  'SS-ABH-027': 'Abha',
  'SS-DMM-077': 'Ad Dammam',
  'SS-MED-091': 'Almadinah',
}
const SNAPSHOT_CAUSE: Record<string, OpCause> = {
  'INC-RYD-0812-01': 'transformer',
  'INC-JED-0812-02': 'cable',
  'INC-ABH-0812-03': 'weather',
  'INC-DMM-0812-04': 'equipment',
  'INC-MED-0811-05': 'equipment',
}

const connections = (groups: Iterable<string>) => [...groups].reduce((s, g) => s + (IDX.group.get(g)?.connections ?? 0), 0)

/**
 * One event per interrupted feeder in the reference incidents, read from the interruption records at the clock.
 * A customer group on two feeders counts once, on the first, as the reference network counts it.
 */
function snapshotEvents(clockMs: number): OpEvent[] {
  const out: OpEvent[] = []
  const seen = new Set<string>()
  const live = (r: (typeof SNAPSHOT.interruptions)[number]) => !r.endUtc || toMs(r.endUtc) > clockMs
  for (const inc of SNAPSHOT.incidents) {
    const office = officeByName(SNAPSHOT_OFFICE[inc.substationId] ?? '')
    if (!office) continue
    const recs = SNAPSHOT.interruptions.filter((x) => x.incidentId === inc.id && toMs(x.startUtc) <= clockMs)
    for (const fid of [...new Set(recs.map((x) => x.feederId))]) {
      const mine = recs.filter((x) => x.feederId === fid)
      const groups = new Set(mine.map((x) => x.customerGroupId).filter((g) => !seen.has(g)))
      for (const g of groups) seen.add(g)
      const active = mine.filter(live)
      const start = Math.min(...mine.map((x) => toMs(x.startUtc)))
      out.push({
        id: `${inc.id}-${fid}`,
        day: Math.round((dayStartMs(clockMs, 0) - dayStartMs(start, 0)) / DAY),
        officeId: office.id,
        substationId: inc.substationId,
        feederId: fid,
        startMs: start,
        endMs: active.length ? undefined : Math.max(...mine.map((x) => toMs(x.endUtc!))),
        customers: connections(groups),
        offNow: active.length ? connections(new Set(active.map((x) => x.customerGroupId).filter((g) => groups.has(g)))) : undefined,
        cause: SNAPSHOT_CAUSE[inc.id] ?? 'equipment',
        reference: true,
      })
    }
  }
  return out
}

/** Al Khobar early this morning: salt flashover on 15 coastal feeders, two of them tripping twice. */
function khobarCluster(dayStart: number): OpEvent[] {
  const o = officeByName('Al Khobar')!
  const r = rng(424242)
  const feeders = [3, 4, 7, 9, 12, 15, 16, 22, 23, 27, 31, 34, 38, 40, 44]
  const out = feeders.map((f, i) => event(r, o, 0, dayStart, 'salt', `KHB-T-${i}`, f, 185 + i * 17 + Math.floor(r() * 9)))
  out.push(event(r, o, 0, dayStart, 'salt', 'KHB-T-R1', 7, 505), event(r, o, 0, dayStart, 'salt', 'KHB-T-R2', 22, 530))
  // Flashovers clear once the feeder is re-energised after a patrol, so each is short.
  return out.map((e) => ({ ...e, endMs: e.startMs + Math.round(between(r, 18, 42)) * 60_000 }))
}

function dayEvents(clockMs: number, d: number): OpEvent[] {
  const cal = calendarOf(clockMs, d)
  const dayStart = dayStartMs(clockMs, d)
  const r = rng(Date.UTC(cal.year, cal.month, cal.date) / DAY + 911)
  const n = poisson(r, DAILY[cal.month] * (cal.weekday === 5 ? 0.9 : 1))
  const pool = d === 0 ? OFFICES.filter((o) => !SCRIPTED_TODAY.has(o.office)) : OFFICES
  const weight = (o: OpOffice) => o.feeders * (o.coastal ? 1 + SALT_SEASON[cal.month] * 0.4 : 1) * (CHRONIC[o.office] ?? 1)
  const out: OpEvent[] = []
  for (let k = 0; k < n; k++) {
    const o = pick(r, pool, weight)
    const cause = pick(r, OP_CAUSES, (c) => causeWeights(o, cal.month)[c])
    out.push(event(r, o, d, dayStart, cause, `E${cal.year}${cal.month + 1}${cal.date}-${k}`))
  }
  if (d === 0) out.push(...khobarCluster(dayStart))
  return out
}

const cache = new Map<number, OpEvent[]>()

function generated(clockMs: number): OpEvent[] {
  const key = dayStartMs(clockMs, 0)
  let all = cache.get(key)
  if (!all) {
    all = []
    for (let d = 0; d < HISTORY_DAYS; d++) all.push(...dayEvents(clockMs, d))
    cache.set(key, all)
  }
  return all
}

/** Every feeder outage in the 365 days to the clock; today's stop at the clock and may still be open. */
export function opEvents(clockMs: number): OpEvent[] {
  const all = generated(clockMs)
  // Today's other outages enter the records once restored; what is still off comes from the reference incidents.
  return all
    .filter((e) => e.startMs <= clockMs && (e.day > 0 || (e.endMs ?? Infinity) <= clockMs))
    .concat(snapshotEvents(clockMs).filter((e) => e.day >= 0 && e.day < HISTORY_DAYS))
}

const todayCache = new Map<string, OpEvent[]>()

/** An office's feeder trips today that were restored by the clock, and how many of them were salt flashovers. */
export function restoredTripsToday(officeName: string, clockMs: number): { trips: number; salt: number } {
  const o = officeByName(officeName)
  if (!o) return { trips: 0, salt: 0 }
  const key = `${dayStartMs(clockMs, 0)}|${o.id}`
  let today = todayCache.get(key)
  if (!today) {
    today = generated(clockMs).filter((e) => e.day === 0 && e.officeId === o.id)
    todayCache.set(key, today)
  }
  const done = today.filter((e) => e.startMs <= clockMs && e.endMs !== undefined && e.endMs <= clockMs)
  return { trips: done.length, salt: done.filter((e) => e.cause === 'salt').length }
}

/** Minutes the feeder has been or was off, up to the clock. */
export const minutesOff = (e: OpEvent, clockMs: number) => Math.max(0, Math.round(((e.endMs ?? clockMs) - e.startMs) / 60_000))
