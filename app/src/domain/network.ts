import { SNAPSHOT } from '../data/snapshot'
import type { CustomerGroup, Feeder, Incident, OperationalSnapshot, Substation, Transformer, TransformerState } from './types'
import { MINUTE, riyadhHour, toMs } from './time'
import { restoredTripsToday } from '../data/synthetic/events'

/**
 * Network state derived from the snapshot at an application clock.
 * Nothing here is stored state: every value is recomputed from records.
 */

export interface Index {
  snap: OperationalSnapshot
  substation: Map<string, Substation>
  transformer: Map<string, Transformer>
  feeder: Map<string, Feeder>
  group: Map<string, CustomerGroup>
  incident: Map<string, Incident>
}

function buildIndex(snap: OperationalSnapshot): Index {
  return {
    snap,
    substation: new Map(snap.substations.map((s) => [s.id, s])),
    transformer: new Map(snap.transformers.map((t) => [t.id, t])),
    feeder: new Map(snap.feeders.map((f) => [f.id, f])),
    group: new Map(snap.customerGroups.map((g) => [g.id, g])),
    incident: new Map(snap.incidents.map((i) => [i.id, i])),
  }
}

export const IDX = buildIndex(SNAPSHOT)

/* ---------- Daily load and ambient profiles (Riyadh local hour) ---------- */

const LOAD_CURVE: [number, number][] = [
  [0, 0.8], [5, 0.72], [9, 0.84], [12, 0.95], [14.5, 1.0], [16, 1.02], [19, 0.96], [22, 0.88], [24, 0.8],
]
const AMBIENT_CURVE: [number, number][] = [
  [0, 36], [6, 33], [12, 44], [15, 47], [18, 45], [24, 38],
]

function interp(curve: [number, number][], x: number) {
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i]
    const [x0, y0] = curve[i - 1]
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
  }
  return curve[curve.length - 1][1]
}

/** Load relative to the 14:30 AST reference values stored on feeders. */
export const loadFactor = (ms: number) => interp(LOAD_CURVE, riyadhHour(ms))
export const ambientC = (ms: number) => interp(AMBIENT_CURVE, riyadhHour(ms))
/** Planning basis: forecast daily peak relative to the reference values. */
export const PLANNING_PEAK_FACTOR = 1.02

/* ---------- Asset state at clock ---------- */

export function transformerState(tx: Transformer, clockMs: number): TransformerState {
  if (tx.plannedOutage) return 'planned_outage'
  if (tx.trippedAtUtc && toMs(tx.trippedAtUtc) <= clockMs) return 'tripped'
  return 'in_service'
}

export function activeInterruptions(clockMs: number, snap = SNAPSHOT) {
  return snap.interruptions.filter((r) => toMs(r.startUtc) <= clockMs && (!r.endUtc || toMs(r.endUtc) > clockMs))
}

export type FeederStatus = 'energised' | 'partial' | 'interrupted'

export function feederStatus(feederId: string, clockMs: number): FeederStatus {
  const f = IDX.feeder.get(feederId)
  if (!f) return 'energised'
  const active = new Set(activeInterruptions(clockMs).filter((r) => r.feederId === feederId).map((r) => r.customerGroupId))
  if (active.size === 0) return 'energised'
  return f.customerGroupIds.every((g) => active.has(g)) ? 'interrupted' : 'partial'
}

export function busTransformer(substationId: string, bus: string, clockMs: number): Transformer | undefined {
  const ss = IDX.substation.get(substationId)
  return ss?.transformerIds
    .map((id) => IDX.transformer.get(id)!)
    .find((t) => t.busSection === bus && transformerState(t, clockMs) === 'in_service')
}

/** Apparent power drawn through a transformer at the clock (MVA). */
export function transformerLoadMva(tx: Transformer, clockMs: number, scale = loadFactor(clockMs)): number {
  if (transformerState(tx, clockMs) !== 'in_service') return 0
  const ss = IDX.substation.get(tx.substationId)!
  let mva = 0
  for (const fid of ss.feederIds) {
    const f = IDX.feeder.get(fid)!
    if (f.busSection !== tx.busSection) continue
    if (feederStatus(fid, clockMs) === 'interrupted') continue
    mva += (f.loadMw * scale) / f.powerFactor
  }
  return mva
}

export const policyLimitMva = (tx: Transformer) => tx.ratingMva * tx.policyLimitFraction

/* ---------- Telemetry (5-minute series with first-order thermal lag) ---------- */

export interface TelemetryPoint {
  atMs: number
  loadMva: number
  loadPct: number
  topOilC: number
  ambientC: number
}

const THERMAL_TAU_MIN = 35
const SERIES_STEP = 5 * MINUTE
const seriesCache = new Map<string, TelemetryPoint[]>()

function ultimateTopOil(tx: Transformer, ms: number, loadMva: number) {
  const k = loadMva / tx.ratingMva
  let rise = tx.ratedTopOilRiseK * Math.pow(Math.max(k, 0), 1.6)
  if (tx.coolingFault && ms >= toMs(tx.coolingFault.fromUtc)) rise *= tx.coolingFault.factor
  return ambientC(ms) + rise
}

/** Full-day telemetry series for a transformer across the replay day. */
export function telemetrySeries(txId: string): TelemetryPoint[] {
  const cached = seriesCache.get(txId)
  if (cached) return cached
  const tx = IDX.transformer.get(txId)!
  const start = toMs(SNAPSHOT.replayStartUtc) - 6 * 3600_000
  const end = toMs(SNAPSHOT.replayEndUtc) + 2 * 3600_000
  const out: TelemetryPoint[] = []
  let theta: number | undefined
  for (let ms = start; ms <= end; ms += MINUTE) {
    const load = transformerLoadMva(tx, ms)
    const target = load > 0 ? ultimateTopOil(tx, ms, load) : ambientC(ms) + 4
    theta = theta === undefined ? target : theta + (target - theta) * (1 - Math.exp(-1 / THERMAL_TAU_MIN))
    if ((ms - start) % SERIES_STEP === 0) {
      out.push({
        atMs: ms,
        loadMva: Math.round(load * 10) / 10,
        loadPct: Math.round((load / tx.ratingMva) * 1000) / 10,
        topOilC: Math.round(theta * 10) / 10,
        ambientC: Math.round(ambientC(ms) * 10) / 10,
      })
    }
  }
  seriesCache.set(txId, out)
  return out
}

export function telemetryAt(txId: string, clockMs: number): TelemetryPoint {
  const s = telemetrySeries(txId)
  let best = s[0]
  for (const p of s) {
    if (p.atMs <= clockMs) best = p
    else break
  }
  return best
}

/** First time the simulated top-oil temperature reaches a threshold. */
export function firstCrossing(txId: string, thresholdC: number): number | undefined {
  return telemetrySeries(txId).find((p) => p.topOilC >= thresholdC)?.atMs
}

/* ---------- Substation status & heuristic health index ---------- */

export type SubstationStatus = 'outage' | 'constrained' | 'elevated' | 'normal'

export interface SubstationCondition {
  status: SubstationStatus
  reasons: { en: string; ar: string }[]
  maxLoadPct: number
  healthIndex: number
  nMinus1: boolean
  interruptedFeeders: number
  /** Restored feeder trips today in the office that shares the substation's city, when they raise its status. */
  repeatTrips?: { office: string; trips: number; reason: { en: string; ar: string } }
}

/** Grid substations that share a city with a distribution office; repeat trips in that office today raise the substation to elevated. */
export const OFFICE_SIGNAL: Record<string, string> = { 'SS-KHB-052': 'Al Khobar' }
const REPEAT_TRIPS = 5

export function substationCondition(ssId: string, clockMs: number): SubstationCondition {
  const ss = IDX.substation.get(ssId)!
  const reasons: { en: string; ar: string }[] = []
  const txs = ss.transformerIds.map((id) => IDX.transformer.get(id)!)
  const interruptedFeeders = ss.feederIds.filter((f) => feederStatus(f, clockMs) !== 'energised').length
  let maxLoadPct = 0
  let atLimit = false
  let tripped = false
  let alarm = false
  for (const tx of txs) {
    const st = transformerState(tx, clockMs)
    if (st === 'tripped') tripped = true
    if (st !== 'in_service') continue
    const pct = (transformerLoadMva(tx, clockMs) / tx.ratingMva) * 100
    maxLoadPct = Math.max(maxLoadPct, pct)
    if (pct >= tx.policyLimitFraction * 100) atLimit = true
    if (telemetryAt(tx.id, clockMs).topOilC >= tx.topOilAlarmC) alarm = true
  }
  const inService = txs.filter((t) => transformerState(t, clockMs) === 'in_service')
  const totalLoad = inService.reduce((a, t) => a + transformerLoadMva(t, clockMs), 0)
  const firmCapacity = inService.length > 1
    ? inService.slice().sort((a, b) => a.ratingMva - b.ratingMva).slice(1).reduce((a, t) => a + policyLimitMva(t), 0)
    : 0
  const nMinus1 = totalLoad <= firmCapacity
  const dgaCaution = txs.some((t) => t.dga !== 'normal')
  const office = OFFICE_SIGNAL[ssId]
  const repeat = office ? restoredTripsToday(office, clockMs) : { trips: 0, salt: 0 }
  const repeatTrips = repeat.trips >= REPEAT_TRIPS

  if (interruptedFeeders > 0) reasons.push({ en: `${interruptedFeeders} feeder(s) interrupted`, ar: `${interruptedFeeders} مغذٍ منقطع` })
  if (tripped) reasons.push({ en: 'Transformer tripped', ar: 'فصل محول' })
  if (atLimit) reasons.push({ en: 'Transformer at or above 90% policy limit', ar: 'محول عند حد السياسة 90% أو أعلى' })
  if (alarm) reasons.push({ en: 'Top-oil temperature alarm', ar: 'إنذار حرارة الزيت العلوي' })
  if (dgaCaution) reasons.push({ en: 'DGA caution', ar: 'تحذير تحليل الغازات' })
  if (maxLoadPct >= 80 && !atLimit) reasons.push({ en: 'Loading above 80%', ar: 'تحميل فوق 80%' })
  let repeatReason: { en: string; ar: string } | undefined
  if (repeatTrips) {
    const salt = repeat.salt * 2 > repeat.trips
    repeatReason = {
      en: `${repeat.trips} feeder trips today${salt ? ' from insulator salt' : ''}, all restored`,
      ar: `${repeat.trips} فصلاً للمغذيات اليوم${salt ? ' بسبب أملاح العوازل' : ''}، أعيدت جميعها`,
    }
    reasons.push(repeatReason)
  }

  let status: SubstationStatus = 'normal'
  if (interruptedFeeders > 0) status = 'outage'
  else if (tripped || atLimit || alarm) status = 'constrained'
  else if (maxLoadPct >= 80 || dgaCaution || repeatTrips) status = 'elevated'

  // Heuristic health index (0–100): documented weights, not a failure probability.
  let hi = 100
  for (const tx of txs) {
    hi -= Math.max(0, tx.ageYears - 15) * 0.8 / txs.length
    if (tx.dga === 'caution') hi -= 12
    if (tx.dga === 'alert') hi -= 25
    hi -= Math.min(15, tx.maintenanceOverdueDays / 3)
  }
  if (atLimit) hi -= 10
  if (alarm) hi -= 8
  if (tripped) hi -= 10
  return { status, reasons, maxLoadPct, healthIndex: Math.max(5, Math.round(hi)), nMinus1, interruptedFeeders, ...(repeatReason && office ? { repeatTrips: { office, trips: repeat.trips, reason: repeatReason } } : {}) }
}

export const statusRank: Record<SubstationStatus, number> = { outage: 3, constrained: 2, elevated: 1, normal: 0 }
