import { SNAPSHOT } from '../data/snapshot'
import { regionSummaries } from './analytics'
import { IDX, PLANNING_PEAK_FACTOR, substationCondition, telemetrySeries } from './network'
import { DAY, HOUR, RIYADH_OFFSET_MS, displayCalendar, displayDayStart, displayOffset, formatMonthYear, formatShortDate, toMs } from './time'
import type { Bilingual, IncidentSeverity, Transformer } from './types'

/**
 * Twelve months of reference operating history behind the snapshot day.
 * Earlier days are generated from a fixed seed per calendar date with a Saudi seasonal profile;
 * today is always read from the live snapshot, so history and the operating view agree.
 * Day 0 is the displayed day containing the clock, day 364 the oldest.
 */

export const HISTORY_DAYS = 365

const L = (en: string, ar: string): Bilingual => ({ en, ar })
const round1 = (v: number) => Math.round(v * 10) / 10

export type Cause = 'overtemperature' | 'cable' | 'overhead' | 'protection' | 'rain'
export const CAUSES: Cause[] = ['overtemperature', 'overhead', 'cable', 'protection', 'rain']
export const CAUSE_LABEL: Record<Cause, Bilingual> = {
  overtemperature: L('transformer overtemperature', 'ارتفاع حرارة المحولات'),
  overhead: L('overhead line and dust', 'الخطوط الهوائية والغبار'),
  cable: L('underground cable', 'الكابلات الأرضية'),
  protection: L('protection and breakers', 'الحماية والقواطع'),
  rain: L('rain and flash floods', 'الأمطار والسيول'),
}

/** Peak demand relative to the August peak, by calendar month. */
export const DEMAND_SEASON = [0.58, 0.57, 0.63, 0.72, 0.84, 0.95, 0.99, 1, 0.94, 0.8, 0.66, 0.6]
/** Daily peak ambient temperature (°C) by calendar month. */
export const AMBIENT_PEAK = [21, 24, 29, 35, 41, 45, 46, 47, 43, 37, 29, 23]

/** Expected incidents per day across the network, by cause and calendar month. */
const RATE: Record<Cause, number[]> = {
  overtemperature: [0.01, 0.01, 0.02, 0.04, 0.12, 0.35, 0.45, 0.48, 0.3, 0.08, 0.02, 0.01],
  overhead: [0.08, 0.12, 0.45, 0.55, 0.5, 0.25, 0.22, 0.22, 0.15, 0.1, 0.08, 0.08],
  rain: [0.22, 0.12, 0.06, 0.04, 0.02, 0.01, 0.01, 0.01, 0.02, 0.06, 0.2, 0.26],
  cable: [0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 0.28],
  protection: [0.45, 0.45, 0.48, 0.5, 0.55, 0.6, 0.62, 0.62, 0.58, 0.52, 0.47, 0.45],
}

const SUBS_BY_REGION = new Map<string, string[]>()
for (const s of SNAPSHOT.substations) SUBS_BY_REGION.set(s.regionId, [...(SUBS_BY_REGION.get(s.regionId) ?? []), s.id])

const REGION_WEIGHT: Record<Cause, Record<string, number>> = {
  overtemperature: { riyadh: 4, eastern: 3, makkah: 2, qassim: 1.5, madinah: 1, hail: 0.5, jawf: 0.5 },
  overhead: { riyadh: 2.5, eastern: 2, asir: 1.5, qassim: 1, najran: 1, jazan: 1, hail: 1, jawf: 1, northern: 1, tabuk: 0.8, madinah: 0.8 },
  rain: { makkah: 3, asir: 2.5, jazan: 1.5, bahah: 1.5, madinah: 1, tabuk: 0.5 },
  cable: { riyadh: 3, makkah: 3, eastern: 2.5, madinah: 1, qassim: 0.5 },
  protection: Object.fromEntries([...SUBS_BY_REGION].map(([r, s]) => [r, s.length])),
}

/** Restoration cost per incident (SAR M) by cause: [low, high]. */
const COST: Record<Cause, [number, number]> = {
  overtemperature: [0.35, 0.7],
  cable: [0.25, 0.45],
  overhead: [0.12, 0.3],
  protection: [0.03, 0.08],
  rain: [0.15, 0.35],
}

/* ---------- seeded randomness ---------- */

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

function weighted<T extends string>(r: () => number, weights: Record<T, number>): T {
  const entries = Object.entries(weights) as [T, number][]
  const total = entries.reduce((a, [, w]) => a + w, 0)
  let x = r() * total
  for (const [k, w] of entries) {
    x -= w
    if (x <= 0) return k
  }
  return entries[entries.length - 1][0]
}

const between = (r: () => number, [lo, hi]: [number, number]) => lo + (hi - lo) * r()

/* ---------- calendar ---------- */

/** Start of the displayed day `d` days before the clock's day, in snapshot time. */
export const dayStartMs = (clockMs: number, d: number) => displayDayStart(clockMs) - d * DAY
/** Calendar day number of day `d`, stable across loads for the same displayed date. */
const dateNumber = (clockMs: number, d: number) => Math.round((displayDayStart(clockMs) + displayOffset() + RIYADH_OFFSET_MS) / DAY) - d
export const calendarOf = (clockMs: number, d: number) => displayCalendar(dayStartMs(clockMs, d) + 12 * HOUR)
/** Day index of a displayed calendar date (month 0–11; overflow and day 0 follow Date.UTC). */
export const dayIndexOf = (clockMs: number, year: number, month: number, date: number) => dateNumber(clockMs, 0) - Date.UTC(year, month, date) / DAY
const dayOfEpoch = (clockMs: number, ms: number) => Math.round((displayDayStart(clockMs) - displayDayStart(ms)) / DAY)

/* ---------- incidents ---------- */

export interface HistEvent {
  id: string
  day: number
  substationId: string
  regionId: string
  cause: Cause
  severity: IncidentSeverity
  connections: number
  hours: number
  customerHours: number
  facility: boolean
  transformerId?: string
  costSarM: number
  resolved: boolean
  /** Read from today's operating snapshot rather than the reference history. */
  snapshot: boolean
}

const SNAPSHOT_CAUSE: Record<string, Cause> = {
  'INC-RYD-0812-01': 'overtemperature',
  'INC-JED-0812-02': 'cable',
  'INC-ABH-0812-03': 'overhead',
  'INC-DMM-0812-04': 'protection',
  'INC-MED-0811-05': 'protection',
}

const groupConnections = (gid: string) => IDX.group.get(gid)?.connections ?? 0

function syntheticEvent(r: () => number, cause: Cause, day: number, id: string): HistEvent {
  const regionId = weighted(r, REGION_WEIGHT[cause])
  const subs = SUBS_BY_REGION.get(regionId)!
  const ss = IDX.substation.get(subs[Math.floor(r() * subs.length)])!
  const feeders = ss.feederIds.map((f) => IDX.feeder.get(f)!)
  const bus = r() < 0.5 ? 'A' : 'B'
  const onBus = feeders.filter((f) => f.busSection === bus)
  const pool = onBus.length ? onBus : feeders
  const take = cause === 'overtemperature' ? 2 + Math.floor(r() * 3) : cause === 'overhead' ? 1 + Math.floor(r() * 2) : cause === 'rain' ? 1 + Math.floor(r() * 3) : 1
  const start = Math.floor(r() * pool.length)
  const chosen = Array.from({ length: Math.min(take, pool.length) }, (_, i) => pool[(start + i) % pool.length])
  const groups = [...new Set(chosen.flatMap((f) => f.customerGroupIds))]
  const share = cause === 'cable' ? 0.6 + 0.4 * r() : 1
  const connections = Math.round(groups.reduce((a, g) => a + groupConnections(g), 0) * share)
  const hours = round1(between(r, { overtemperature: [2, 10], cable: [4, 30], overhead: [2, 14], protection: [0.3, 1.5], rain: [1, 8] }[cause] as [number, number]))
  const severity: IncidentSeverity =
    cause === 'overtemperature' ? (connections > 8000 ? 'critical' : 'major') : cause === 'cable' ? 'major' : cause === 'protection' ? 'minor' : r() < 0.6 ? 'major' : 'minor'
  const tx = cause === 'overtemperature' ? ss.transformerIds.map((t) => IDX.transformer.get(t)!).find((t) => t.busSection === bus) : undefined
  return {
    id,
    day,
    substationId: ss.id,
    regionId,
    cause,
    severity,
    connections,
    hours,
    customerHours: Math.round(connections * hours * 0.7),
    facility: groups.some((g) => IDX.group.get(g)?.category === 'critical'),
    transformerId: tx?.id,
    costSarM: Math.round(between(r, COST[cause]) * 100) / 100,
    resolved: true,
    snapshot: false,
  }
}

const syntheticCache = new Map<number, HistEvent[]>()

function syntheticEvents(clockMs: number): HistEvent[] {
  const key = dateNumber(clockMs, 0)
  const hit = syntheticCache.get(key)
  if (hit) return hit
  const out: HistEvent[] = []
  for (let d = 1; d < HISTORY_DAYS; d++) {
    const dn = dateNumber(clockMs, d)
    const month = calendarOf(clockMs, d).month
    const r = rng(dn * 7919 + 17)
    for (const cause of CAUSES) {
      const n = poisson(r, RATE[cause][month])
      for (let k = 0; k < n; k++) out.push(syntheticEvent(r, cause, d, `H${dn}-${cause[0]}${k}`))
    }
  }
  syntheticCache.set(key, out)
  return out
}

function snapshotEvents(clockMs: number): HistEvent[] {
  return SNAPSHOT.incidents
    .filter((i) => toMs(i.eventAtUtc) <= clockMs)
    .map((i) => {
      const eventMs = toMs(i.eventAtUtc)
      const recs = SNAPSHOT.interruptions.filter((x) => x.incidentId === i.id && toMs(x.startUtc) <= clockMs)
      const outHours = new Map<string, number>()
      for (const x of recs) {
        const h = (Math.min(clockMs, x.endUtc ? toMs(x.endUtc) : clockMs) - toMs(x.startUtc)) / HOUR
        outHours.set(x.customerGroupId, Math.max(outHours.get(x.customerGroupId) ?? 0, h))
      }
      const resolved = !!i.resolvedAtUtc && toMs(i.resolvedAtUtc) <= clockMs
      const cause = SNAPSHOT_CAUSE[i.id] ?? 'protection'
      const ss = IDX.substation.get(i.substationId)!
      const [lo, hi] = COST[cause]
      return {
        id: i.id,
        day: dayOfEpoch(clockMs, eventMs),
        substationId: ss.id,
        regionId: ss.regionId,
        cause,
        severity: i.severity,
        connections: [...outHours.keys()].reduce((a, g) => a + groupConnections(g), 0),
        hours: round1(((resolved ? toMs(i.resolvedAtUtc!) : clockMs) - eventMs) / HOUR),
        customerHours: Math.round([...outHours].reduce((a, [g, h]) => a + groupConnections(g) * h, 0)),
        facility: [...outHours.keys()].some((g) => IDX.group.get(g)?.category === 'critical'),
        transformerId: cause === 'overtemperature' ? i.assetIds.find((a) => a.startsWith('TX-')) : undefined,
        costSarM: Math.round(((lo + hi) / 2) * 100) / 100,
        resolved,
        snapshot: true,
      }
    })
    .filter((e) => e.day >= 0 && e.day < HISTORY_DAYS)
}

export function historyEvents(clockMs: number): HistEvent[] {
  return [...snapshotEvents(clockMs), ...syntheticEvents(clockMs)]
}

/* ---------- demand ---------- */

/** Monthly profile value for a calendar day, eased between mid-month points so months do not step. */
function seasonal(profile: number[], cal: { month: number; date: number }) {
  const pos = cal.month + (cal.date - 15.5) / 30.4
  const lo = Math.floor(pos)
  const t = pos - lo
  return profile[(lo + 12) % 12] * (1 - t) + profile[(lo + 13) % 12] * t
}

const weekdayFactor = (weekday: number) => (weekday === 5 ? 0.93 : weekday === 6 ? 0.96 : 1)

/** Daily peak demand (MW), national or for one region. Today is the live regional demand. */
export function demandPeakMw(clockMs: number, d: number, regionId?: string): number {
  if (d === 0) return Math.round(regionSummaries(clockMs).filter((r) => !regionId || r.regionId === regionId).reduce((a, r) => a + r.demandMw, 0))
  const cal = calendarOf(clockMs, d)
  const r = rng(dateNumber(clockMs, d) * 104729 + 3)
  const f = seasonal(DEMAND_SEASON, cal) * weekdayFactor(cal.weekday) * (0.95 + 0.04 * r())
  return Math.round(SNAPSHOT.regions.filter((x) => !regionId || x.id === regionId).reduce((a, x) => a + x.peakDemandMw, 0) * f)
}

/* ---------- transformers ---------- */

function plannedOutageFrom(tx: Transformer) {
  const wo = SNAPSHOT.maintenance.find((m) => m.assetId === tx.id && m.status === 'open' && m.id.startsWith('WO-'))
  return wo ? toMs(wo.atUtc) : -Infinity
}

function busMva(ssId: string, bus: string) {
  const ss = IDX.substation.get(ssId)!
  return ss.feederIds.map((f) => IDX.feeder.get(f)!).filter((f) => f.busSection === bus).reduce((a, f) => a + f.loadMw / f.powerFactor, 0)
}

/** Reference peak-hour load as a fraction of rating on a given day, or undefined when out of service. */
function referenceLoad(tx: Transformer, dayMs: number): number | undefined {
  const ss = IDX.substation.get(tx.substationId)!
  const txs = ss.transformerIds.map((id) => IDX.transformer.get(id)!)
  const inSvc = (t: Transformer) => !(t.plannedOutage && dayMs >= plannedOutageFrom(t))
  if (!inSvc(tx)) return undefined
  const own = busMva(ss.id, tx.busSection)
  const heaviest = txs.filter((t) => busMva(ss.id, t.busSection) > 0).sort((a, b) => busMva(ss.id, b.busSection) - busMva(ss.id, a.busSection))[0]
  // A spare on a bus without feeders runs in parallel with the most heavily loaded transformer until its planned outage.
  if (own === 0) return heaviest && heaviest !== tx ? busMva(ss.id, heaviest.busSection) / 2 / tx.ratingMva : 0
  const helper = txs.find((t) => t !== tx && busMva(ss.id, t.busSection) === 0 && inSvc(t) && heaviest === tx)
  return (helper ? own / 2 : own) / tx.ratingMva
}

export interface TransformerDay {
  loadPct: number
  topOilC: number
}

/** Daily peak loading and top-oil temperature. Today is the peak of the live telemetry up to the clock. */
export function transformerDay(clockMs: number, txId: string, d: number): TransformerDay | undefined {
  const tx = IDX.transformer.get(txId)!
  const start = dayStartMs(clockMs, d)
  if (d === 0) {
    if (tx.plannedOutage) return undefined
    const pts = telemetrySeries(txId).filter((p) => p.atMs >= start && p.atMs <= clockMs)
    if (pts.length) return { loadPct: round1(Math.max(...pts.map((p) => p.loadPct))), topOilC: round1(Math.max(...pts.map((p) => p.topOilC))) }
  }
  const ref = referenceLoad(tx, start)
  if (ref === undefined) return undefined
  const cal = calendarOf(clockMs, d)
  const r = rng(dateNumber(clockMs, d) * 31337 + tx.id.length * 977 + tx.id.charCodeAt(tx.id.length - 1) * 131 + Number(tx.id.replace(/\D/g, '')))
  const k = ref * PLANNING_PEAK_FACTOR * seasonal(DEMAND_SEASON, cal) * weekdayFactor(cal.weekday) * (0.95 + 0.05 * r())
  const topOil = seasonal(AMBIENT_PEAK, cal) + (r() - 0.5) * 2 + tx.ratedTopOilRiseK * Math.pow(k, 1.6) * 0.93
  return { loadPct: round1(k * 100), topOilC: round1(topOil) }
}

/* ---------- condition ---------- */

/** Heuristic health index of a substation `m` months ago, using the same weights as today's. */
export function healthIndexMonth(clockMs: number, ssId: string, m: number): number {
  if (m === 0) return substationCondition(ssId, clockMs).healthIndex
  const ss = IDX.substation.get(ssId)!
  const txs = ss.transformerIds.map((id) => IDX.transformer.get(id)!)
  const at = dayStartMs(clockMs, 30 * m)
  let hi = 100
  for (const tx of txs) {
    hi -= (Math.max(0, tx.ageYears - m / 12 - 15) * 0.8) / txs.length
    if (tx.dga !== 'normal' && toMs(tx.dgaSampledAtUtc) <= at) hi -= tx.dga === 'alert' ? 25 : 12
    hi -= Math.min(15, Math.max(0, tx.maintenanceOverdueDays - 30 * m) / 3)
  }
  return Math.max(5, Math.round(hi))
}

export interface DgaSample {
  atMs: number
  gas: 'acetylene' | 'ethylene'
  ppm: number
  status: 'normal' | 'caution' | 'alert'
}

const ACETYLENE_RISING = [3.4, 1.8, 1.3, 1.0, 0.8, 0.7, 0.6, 0.6, 0.5, 0.5, 0.4, 0.4]
const ETHYLENE_RISING = [62, 47, 41, 37, 34, 31, 29, 28, 27, 26, 25, 25]

/** Monthly dissolved-gas samples, newest first; the latest matches the transformer's recorded sample. */
export function dgaHistory(clockMs: number, txId: string): DgaSample[] {
  const tx = IDX.transformer.get(txId)!
  const last = toMs(tx.dgaSampledAtUtc)
  const oldest = dayStartMs(clockMs, HISTORY_DAYS - 1)
  const ethylene = tx.dga !== 'normal' && !SNAPSHOT.maintenance.some((m) => m.assetId === tx.id && /acetylene/.test(m.text.en))
  const r = rng(Number(tx.id.replace(/\D/g, '')) * 7 + tx.id.charCodeAt(tx.id.length - 1))
  const out: DgaSample[] = []
  for (let k = 0; k < 12; k++) {
    const atMs = last - k * 30 * DAY
    if (atMs > clockMs || atMs < oldest) continue
    const ppm = tx.dga === 'normal' ? round1(0.1 + 0.3 * r()) : ethylene ? ETHYLENE_RISING[k] : ACETYLENE_RISING[k]
    const status = k === 0 ? tx.dga : (ethylene ? ppm >= 50 : ppm >= 2) ? 'caution' : 'normal'
    out.push({ atMs, gas: ethylene ? 'ethylene' : 'acetylene', ppm, status })
  }
  return out
}

/* ---------- buckets ---------- */

export type Granularity = 'day' | 'week' | 'month'

export interface Bucket {
  /** Oldest day index in the bucket. */
  from: number
  /** Newest day index in the bucket. */
  to: number
  label: Bilingual
  partial?: boolean
}

export const autoGranularity = (days: number): Granularity => (days <= 45 ? 'day' : days <= 183 ? 'week' : 'month')

/** Calendar months overlapping days `from`..`to`, oldest first. Over the full year the oldest partial month is dropped. */
export function monthBuckets(clockMs: number, from: number, to: number): Bucket[] {
  const today = calendarOf(clockMs, 0)
  const todayDn = dateNumber(clockMs, 0)
  const out: Bucket[] = []
  for (let m = 0; m < 14; m++) {
    const start = todayDn - Date.UTC(today.year, today.month - m, 1) / DAY
    const end = Math.max(0, todayDn - (Date.UTC(today.year, today.month - m + 1, 1) / DAY - 1))
    if (end > from) break
    if (start < to) continue
    const clipped = start > from
    if (clipped && m > 0 && from >= HISTORY_DAYS - 1) break
    out.push({ from: Math.min(start, from), to: Math.max(end, to), label: monthLabel(clockMs, end), partial: m === 0 || clipped || end < to })
  }
  return out.reverse()
}

const monthLabel = (clockMs: number, d: number) => L(formatMonthYear(dayStartMs(clockMs, d), 'en'), formatMonthYear(dayStartMs(clockMs, d), 'ar'))
const dayLabel = (clockMs: number, d: number) => L(formatShortDate(dayStartMs(clockMs, d), 'en'), formatShortDate(dayStartMs(clockMs, d), 'ar'))

export function buckets(clockMs: number, from: number, to: number, g: Granularity): Bucket[] {
  if (g === 'month') return monthBuckets(clockMs, from, to)
  const out: Bucket[] = []
  const step = g === 'week' ? 7 : 1
  for (let end = to; end <= from; end += step) {
    const start = Math.min(from, end + step - 1)
    out.push({ from: start, to: end, label: g === 'week' ? L(`w/e ${dayLabel(clockMs, end).en}`, `أسبوع ${dayLabel(clockMs, end).ar}`) : dayLabel(clockMs, end), partial: g === 'week' && start - end < 6 })
  }
  return out.reverse()
}

/* ---------- budget ---------- */

export interface BudgetMonth extends Bucket {
  allocationSarM: number
  spendSarM: number
  actions: number
  byCategory: { key: 'preventive' | 'capital' | Cause; spendSarM: number }[]
}

const PREVENTIVE_SAR_M = 5.2
const CAPITAL_STEP: Record<number, number> = { 3: 7.6, 4: 8.2 }
/** Monthly allocation (SAR M): summer readiness from June to September, capital works in April and May. */
const ALLOCATION = [11, 11, 11, 18, 18, 20, 20, 20, 20, 11, 11, 11]

/** Restoration and maintenance budget by calendar month over the last 12 months, oldest first. */
export function budgetMonths(clockMs: number): BudgetMonth[] {
  const events = historyEvents(clockMs)
  return monthBuckets(clockMs, HISTORY_DAYS - 1, 0).map((b) => {
    const month = calendarOf(clockMs, b.to).month
    const days = b.from - b.to + 1
    const daysInMonth = new Date(Date.UTC(2001, month + 1, 0)).getUTCDate()
    const share = b.to === 0 ? days / daysInMonth : 1
    const r = rng(dateNumber(clockMs, b.from) * 613 + 5)
    const inMonth = events.filter((e) => e.day <= b.from && e.day >= b.to)
    const byCause = CAUSES.map((c) => ({ key: c, spendSarM: inMonth.filter((e) => e.cause === c).reduce((a, e) => a + e.costSarM, 0) }))
    const preventive = PREVENTIVE_SAR_M * (0.96 + 0.08 * r()) * share
    const capital = (CAPITAL_STEP[month] ?? 0) * share
    const byCategory = [{ key: 'preventive' as const, spendSarM: preventive }, ...(capital ? [{ key: 'capital' as const, spendSarM: capital }] : []), ...byCause].map((x) => ({ ...x, spendSarM: Math.round(x.spendSarM * 100) / 100 }))
    return {
      ...b,
      allocationSarM: ALLOCATION[month],
      spendSarM: round1(byCategory.reduce((a, x) => a + x.spendSarM, 0)),
      actions: inMonth.filter((e) => e.severity !== 'minor').length + Math.round(2 * share),
      byCategory,
    }
  })
}

/* ---------- metrics over windows ---------- */

export type HistMetric =
  | 'incidents'
  | 'connections'
  | 'customer_hours'
  | 'facility_events'
  | 'restoration_hours'
  | 'trips'
  | 'demand'
  | 'top_oil'
  | 'loading'
  | 'health'
  | 'dga'
  | 'spend'
  | 'actions'

export type HistDomain = 'outages' | 'asset' | 'customer' | 'budget' | 'demand'

export const METRIC_DOMAIN: Record<HistMetric, HistDomain> = {
  incidents: 'outages',
  connections: 'customer',
  customer_hours: 'customer',
  facility_events: 'customer',
  restoration_hours: 'customer',
  trips: 'asset',
  top_oil: 'asset',
  loading: 'asset',
  health: 'asset',
  dga: 'asset',
  demand: 'demand',
  spend: 'budget',
  actions: 'budget',
}

const EVENT_METRICS: HistMetric[] = ['incidents', 'connections', 'customer_hours', 'facility_events', 'restoration_hours', 'trips']
const PEAK_METRICS: HistMetric[] = ['demand', 'top_oil', 'loading']
/** Metrics only held per calendar month. */
export const MONTHLY_METRICS: HistMetric[] = ['health', 'spend', 'actions', 'dga']
export const isEventMetric = (m: HistMetric) => EVENT_METRICS.includes(m)
export const isPeakMetric = (m: HistMetric) => PEAK_METRICS.includes(m)

export interface HistFilter {
  regionId?: string
  substationId?: string
  transformerId?: string
}

function matches(e: HistEvent, f: HistFilter) {
  if (f.transformerId) return e.transformerId === f.transformerId
  if (f.substationId) return e.substationId === f.substationId
  if (f.regionId) return e.regionId === f.regionId
  return true
}

export function eventsIn(clockMs: number, from: number, to: number, f: HistFilter = {}) {
  return historyEvents(clockMs).filter((e) => e.day <= from && e.day >= to && matches(e, f))
}

export function reduceEvents(metric: HistMetric, evs: HistEvent[]): number | undefined {
  switch (metric) {
    case 'incidents':
      return evs.length
    case 'connections':
      return evs.reduce((a, e) => a + e.connections, 0)
    case 'customer_hours':
      return evs.reduce((a, e) => a + e.customerHours, 0)
    case 'facility_events':
      return evs.filter((e) => e.facility).length
    case 'trips':
      return evs.filter((e) => e.cause === 'overtemperature' && e.transformerId).length
    case 'restoration_hours': {
      const done = evs.filter((e) => e.resolved)
      return done.length ? round1(done.reduce((a, e) => a + e.hours, 0) / done.length) : undefined
    }
    default:
      return undefined
  }
}

export function transformersFor(f: HistFilter): string[] {
  if (f.transformerId) return [f.transformerId]
  if (f.substationId) return IDX.substation.get(f.substationId)!.transformerIds
  return SNAPSHOT.transformers.filter((t) => !f.regionId || IDX.substation.get(t.substationId)!.regionId === f.regionId).map((t) => t.id)
}

/** Daily peak of demand, loading or top-oil for the filter. */
export function peakDay(clockMs: number, metric: HistMetric, d: number, f: HistFilter = {}): number | undefined {
  if (metric === 'demand') return demandPeakMw(clockMs, d, f.regionId)
  const vals = transformersFor(f)
    .map((id) => transformerDay(clockMs, id, d))
    .filter((x): x is TransformerDay => !!x)
    .map((x) => (metric === 'top_oil' ? x.topOilC : x.loadPct))
  return vals.length ? Math.max(...vals) : undefined
}

const monthsAgo = (d: number) => Math.round(d / 30.44)

function healthFor(clockMs: number, m: number, f: HistFilter) {
  const ssId = f.substationId ?? (f.transformerId ? IDX.transformer.get(f.transformerId)!.substationId : undefined)
  if (ssId) return healthIndexMonth(clockMs, ssId, m)
  const subs = SNAPSHOT.substations.filter((s) => !f.regionId || s.regionId === f.regionId)
  return Math.min(...subs.map((s) => healthIndexMonth(clockMs, s.id, m)))
}

/** Value of a metric over one bucket: totals for events, peaks for demand and transformers, month values otherwise. */
export function bucketValue(clockMs: number, metric: HistMetric, b: Pick<Bucket, 'from' | 'to'>, f: HistFilter = {}): number | undefined {
  if (isEventMetric(metric)) return reduceEvents(metric, eventsIn(clockMs, b.from, b.to, f))
  if (isPeakMetric(metric)) {
    let best: number | undefined
    for (let d = b.to; d <= b.from; d++) {
      const v = peakDay(clockMs, metric, d, f)
      if (v !== undefined && (best === undefined || v > best)) best = v
    }
    return best
  }
  if (metric === 'health') return healthFor(clockMs, monthsAgo(b.to), f)
  if (metric === 'spend' || metric === 'actions') {
    const months = budgetMonths(clockMs).filter((m) => m.to <= b.from && m.from >= b.to)
    if (!months.length) return undefined
    return metric === 'spend' ? round1(months.reduce((a, m) => a + m.spendSarM, 0)) : months.reduce((a, m) => a + m.actions, 0)
  }
  return undefined
}

/** Average per day over a window: daily mean of totals for events, mean daily peak for peaks. */
export function dailyAverage(clockMs: number, metric: HistMetric, from: number, to: number, f: HistFilter = {}): number | undefined {
  const days = from - to + 1
  if (metric === 'restoration_hours') return reduceEvents(metric, eventsIn(clockMs, from, to, f))
  if (isEventMetric(metric)) return (reduceEvents(metric, eventsIn(clockMs, from, to, f)) ?? 0) / days
  if (isPeakMetric(metric)) {
    const vals: number[] = []
    for (let d = to; d <= from; d++) {
      const v = peakDay(clockMs, metric, d, f)
      if (v !== undefined) vals.push(v)
    }
    return vals.length ? vals.reduce((a, v) => a + v, 0) / vals.length : undefined
  }
  return undefined
}

/** Days in the history that fall in the same calendar month as today, excluding today. */
export function sameMonthDays(clockMs: number): number[] {
  const month = calendarOf(clockMs, 0).month
  const out: number[] = []
  for (let d = 1; d < HISTORY_DAYS; d++) if (calendarOf(clockMs, d).month === month) out.push(d)
  return out
}

/** Average daily value over this calendar month in the history, for comparing today with its season. */
export function sameMonthAverage(clockMs: number, metric: HistMetric, f: HistFilter = {}): number | undefined {
  const days = sameMonthDays(clockMs)
  if (!days.length) return undefined
  if (isEventMetric(metric)) {
    const set = new Set(days)
    const evs = historyEvents(clockMs).filter((e) => set.has(e.day) && matches(e, f))
    const v = reduceEvents(metric, evs)
    return v === undefined ? undefined : metric === 'restoration_hours' ? v : v / days.length
  }
  if (isPeakMetric(metric)) {
    const vals = days.map((d) => peakDay(clockMs, metric, d, f)).filter((v): v is number => v !== undefined)
    return vals.length ? vals.reduce((a, v) => a + v, 0) / vals.length : undefined
  }
  return undefined
}

export type BreakdownBy = 'region' | 'cause' | 'substation' | 'transformer'

export interface BreakdownRow {
  key: string
  label: Bilingual
  value: number
}

const regionLabel = (id: string) => SNAPSHOT.regions.find((r) => r.id === id)!.name
const CATEGORY_LABEL: Record<'preventive' | 'capital', Bilingual> = {
  preventive: L('preventive maintenance', 'الصيانة الوقائية'),
  capital: L('pre-summer capital works', 'أعمال رأسمالية قبل الصيف'),
}

/** A metric over a window split by region, cause, substation or transformer, largest first. */
export function breakdown(clockMs: number, metric: HistMetric, from: number, to: number, by: BreakdownBy, f: HistFilter = {}): BreakdownRow[] {
  const rows: BreakdownRow[] = []
  if (isEventMetric(metric)) {
    const evs = eventsIn(clockMs, from, to, f)
    const keyOf = (e: HistEvent) => (by === 'region' ? e.regionId : by === 'cause' ? e.cause : by === 'transformer' ? e.transformerId ?? '' : e.substationId)
    for (const key of new Set(evs.map(keyOf))) {
      if (!key) continue
      const v = reduceEvents(metric, evs.filter((e) => keyOf(e) === key))
      if (v === undefined) continue
      const label = by === 'region' ? regionLabel(key) : by === 'cause' ? CAUSE_LABEL[key as Cause] : by === 'substation' ? IDX.substation.get(key)!.name : L(key, key)
      rows.push({ key, label, value: v })
    }
  } else if (metric === 'spend') {
    const months = budgetMonths(clockMs).filter((m) => m.to <= from && m.from >= to)
    const total = new Map<string, number>()
    for (const m of months) for (const c of m.byCategory) total.set(c.key, (total.get(c.key) ?? 0) + c.spendSarM)
    for (const [key, v] of total) if (v > 0) rows.push({ key, label: key in CAUSE_LABEL ? CAUSE_LABEL[key as Cause] : CATEGORY_LABEL[key as 'preventive' | 'capital'], value: round1(v) })
  } else if (metric === 'health') {
    const subs = SNAPSHOT.substations.filter((s) => !f.regionId || s.regionId === f.regionId)
    for (const s of subs) rows.push({ key: s.id, label: s.name, value: healthIndexMonth(clockMs, s.id, monthsAgo(to)) })
    return rows.sort((a, b) => a.value - b.value)
  } else if (isPeakMetric(metric)) {
    const groups: [string, Bilingual, HistFilter][] =
      by === 'region' || metric === 'demand'
        ? SNAPSHOT.regions.filter((r) => !f.regionId || r.id === f.regionId).map((r) => [r.id, r.name, { regionId: r.id }])
        : by === 'substation'
          ? SNAPSHOT.substations.filter((s) => !f.regionId || s.regionId === f.regionId).map((s) => [s.id, s.name, { substationId: s.id }])
          : transformersFor(f).map((id) => [id, L(id, id), { transformerId: id }])
    for (const [key, label, gf] of groups) {
      const v = bucketValue(clockMs, metric, { from, to }, gf)
      if (v !== undefined) rows.push({ key, label, value: v })
    }
  }
  return rows.sort((a, b) => b.value - a.value)
}
