import type { Bilingual } from '../../domain/types'
import { minutesOff, opEvents, substationIdOf, type OpCause, type OpEvent } from './events'
import { DEPARTMENTS, OFFICES, OFFICE_BY_ID, REGIONS, TOTAL_CUSTOMERS, placeName, type OpOffice } from './org'

/** Inclusive range of days before the clock's day: today is { from: 0, to: 0 }. */
export interface Win {
  from: number
  to: number
}
export const TODAY: Win = { from: 0, to: 0 }
export const YESTERDAY: Win = { from: 1, to: 1 }
/** The daily report covers yesterday and today to the clock. */
export const REPORT: Win = { from: 0, to: 1 }
export const lastDays = (n: number): Win => ({ from: 0, to: n - 1 })

export interface OpDay {
  clockMs: number
  events: OpEvent[]
  byOffice: Map<string, OpEvent[]>
}

let memo: { key: number; day: OpDay } | undefined

/** All feeder outages to the clock, indexed by office; recomputed once a minute of clock time. */
export function opDay(clockMs: number): OpDay {
  const key = Math.floor(clockMs / 60_000)
  if (memo?.key === key) return memo.day
  const events = opEvents(clockMs)
  const byOffice = new Map<string, OpEvent[]>()
  for (const e of events) byOffice.set(e.officeId, [...(byOffice.get(e.officeId) ?? []), e])
  memo = { key, day: { clockMs, events, byOffice } }
  return memo.day
}

export const inWin = (e: OpEvent, w: Win) => e.day >= w.from && e.day <= w.to

export interface Tally {
  outages: number
  substations: number
  feeders: number
  /** Customers on the feeders that went off, summed over outages. */
  customers: number
  customerMinutes: number
  ongoing: number
  /** Customers still off at the clock. */
  customersOff: number
  longestMin: number
}

export function tally(events: OpEvent[], clockMs: number): Tally {
  let customers = 0
  let customerMinutes = 0
  let ongoing = 0
  let customersOff = 0
  let longestMin = 0
  for (const e of events) {
    const m = minutesOff(e, clockMs)
    customers += e.customers
    customerMinutes += e.customers * m
    longestMin = Math.max(longestMin, m)
    if (e.endMs === undefined) {
      ongoing++
      customersOff += e.offNow ?? e.customers
    }
  }
  return {
    outages: events.length,
    substations: new Set(events.map((e) => e.substationId)).size,
    feeders: new Set(events.map((e) => e.feederId)).size,
    customers,
    customerMinutes,
    ongoing,
    customersOff,
    longestMin,
  }
}

export type PlaceLevel = 'kingdom' | 'region' | 'department' | 'mainOffice' | 'office'

export interface Place {
  level: PlaceLevel
  key: string
  name: Bilingual
  /** Parent names, nearest first. */
  parents: string[]
  customers: number
  offices: OpOffice[]
  events: OpEvent[]
  tally: Tally
}

function place(D: OpDay, w: Win, level: PlaceLevel, key: string, offices: OpOffice[], parents: string[]): Place {
  const events = offices.flatMap((o) => (D.byOffice.get(o.id) ?? []).filter((e) => inWin(e, w)))
  return {
    level,
    key,
    name: level === 'kingdom' ? { en: 'National', ar: 'المملكة' } : placeName(key),
    parents,
    customers: level === 'kingdom' ? TOTAL_CUSTOMERS : offices.reduce((s, o) => s + o.customers, 0),
    offices,
    events,
    tally: tally(events, D.clockMs),
  }
}

export const kingdomPlace = (D: OpDay, w: Win) => place(D, w, 'kingdom', 'SE', OFFICES, [])
export const regionPlace = (D: OpDay, w: Win, region: string) => place(D, w, 'region', region, OFFICES.filter((o) => o.region === region), [])
export function departmentPlace(D: OpDay, w: Win, department: string): Place {
  const offices = OFFICES.filter((o) => o.department === department)
  return place(D, w, 'department', department, offices, offices[0] ? [offices[0].region] : [])
}
export function mainOfficePlace(D: OpDay, w: Win, department: string, mainOffice: string): Place {
  const offices = OFFICES.filter((o) => o.department === department && o.mainOffice === mainOffice)
  return place(D, w, 'mainOffice', mainOffice, offices, [department, ...(offices[0] ? [offices[0].region] : [])])
}
export function officePlace(D: OpDay, w: Win, officeId: string): Place {
  const o = OFFICE_BY_ID.get(officeId)!
  return place(D, w, 'office', o.office, [o], [...(o.mainOffice !== o.office ? [o.mainOffice] : []), o.department, o.region])
}

export type DaySpan = 'today' | 'yesterday' | 'both'
export const spanWin = (d: DaySpan): Win => (d === 'today' ? TODAY : d === 'yesterday' ? YESTERDAY : REPORT)

/** The narrowest place a report slice names: an office, else a department, else a region, else the kingdom. */
export function slicePlace(D: OpDay, w: Win, f: { region?: string; department?: string; officeId?: string }): Place {
  if (f.officeId && OFFICE_BY_ID.has(f.officeId)) return officePlace(D, w, f.officeId)
  if (f.department) return departmentPlace(D, w, f.department)
  if (f.region) return regionPlace(D, w, f.region)
  return kingdomPlace(D, w)
}

export type RankBy = 'outages' | 'customers' | 'minutes'
const score = (t: Tally, by: RankBy) => (by === 'customers' ? t.customers : by === 'minutes' ? t.customerMinutes : t.outages)
const order = (by: RankBy) => (a: Place, b: Place) => score(b.tally, by) - score(a.tally, by) || b.tally.feeders - a.tally.feeders || b.customers - a.customers || a.key.localeCompare(b.key)

/** Offices with outages in the window, highest first. */
export function rankedOffices(D: OpDay, w: Win, by: RankBy = 'outages'): Place[] {
  return OFFICES.filter((o) => (D.byOffice.get(o.id) ?? []).some((e) => inWin(e, w)))
    .map((o) => officePlace(D, w, o.id))
    .sort(order(by))
}
export const rankedDepartments = (D: OpDay, w: Win, by: RankBy = 'outages') =>
  DEPARTMENTS.map((d) => departmentPlace(D, w, d))
    .filter((p) => p.tally.outages > 0)
    .sort(order(by))
export const rankedRegions = (D: OpDay, w: Win, by: RankBy = 'outages') => REGIONS.map((r) => regionPlace(D, w, r)).sort(order(by))

export const officeOf = (p: Place) => (p.level === 'office' ? p.offices[0] : undefined)

/** Customers interrupted per 1,000 customers served, in the window. */
export const perThousand = (p: Place) => (p.customers ? (p.tally.customers / p.customers) * 1000 : 0)

export function causeMix(events: OpEvent[]): { cause: OpCause; outages: number }[] {
  const m = new Map<OpCause, number>()
  for (const e of events) m.set(e.cause, (m.get(e.cause) ?? 0) + 1)
  return [...m].map(([cause, outages]) => ({ cause, outages })).sort((a, b) => b.outages - a.outages)
}

/** Feeders that tripped at least `min` times in the window. */
export function repeatFeeders(events: OpEvent[], min = 3): { feederId: string; trips: number }[] {
  const m = new Map<string, number>()
  for (const e of events) m.set(e.feederId, (m.get(e.feederId) ?? 0) + 1)
  return [...m]
    .filter(([, n]) => n >= min)
    .map(([feederId, trips]) => ({ feederId, trips }))
    .sort((a, b) => b.trips - a.trips || a.feederId.localeCompare(b.feederId))
}

/* ---------- asset condition ---------- */

export type Pollution = 'light' | 'medium' | 'heavy' | 'very heavy'
export const POLLUTION_LABEL: Record<Pollution, Bilingual> = {
  light: { en: 'light', ar: 'خفيف' },
  medium: { en: 'medium', ar: 'متوسط' },
  heavy: { en: 'heavy', ar: 'شديد' },
  'very heavy': { en: 'very heavy', ar: 'شديد جداً' },
}

export interface SubstationCondition {
  substationId: string
  pollution: Pollution
  insulators: 'porcelain' | 'polymer'
  daysSinceWash: number
  trips30: number
  saltTrips30: number
}

function seeded(s: string) {
  let h = 2166136261
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return ((h >>> 0) % 1000) / 1000
}

/** Insulator condition of each substation in an office, with its trips over the last 30 days. */
export function substationConditions(D: OpDay, officeId: string): SubstationCondition[] {
  const o = OFFICE_BY_ID.get(officeId)!
  const recent = (D.byOffice.get(officeId) ?? []).filter((e) => inWin(e, lastDays(30)))
  return Array.from({ length: o.substations }, (_, i): SubstationCondition => {
    const id = substationIdOf(o, i)
    const mine = recent.filter((e) => e.substationId === id)
    const salt = mine.filter((e) => e.cause === 'salt').length
    const x = seeded(id)
    const pollution: Pollution = !o.coastal ? (x < 0.7 ? 'light' : 'medium') : salt >= 6 || x > 0.75 ? 'very heavy' : salt >= 2 || x > 0.35 ? 'heavy' : 'medium'
    return {
      substationId: id,
      pollution,
      insulators: (o.coastal ? x < 0.8 : x < 0.4) ? 'porcelain' : 'polymer',
      daysSinceWash: Math.round(o.coastal ? 40 + x * 140 : 120 + x * 250),
      trips30: mine.length,
      saltTrips30: salt,
    }
  }).sort((a, b) => b.trips30 - a.trips30 || a.substationId.localeCompare(b.substationId))
}

/* ---------- costed options ---------- */

export interface OfficeOption {
  id: 'wash' | 'coating' | 'polymer'
  name: Bilingual
  short: Bilingual
  costSarM: number
  /** Feeders or substations the option covers. */
  scope: Bilingual
  /** Share of the office's salt outages over the last 12 months it would have prevented. */
  avoidedShare: number
}

export interface OptionPlan {
  ids: OfficeOption['id'][]
  costSarM: number
  avoidedOutages: number
  avoidedCustomerMinutes: number
}

const r1 = (v: number) => Math.round(v * 10) / 10

/** Insulator programmes for an office, priced and set against its last 12 months of salt outages. */
export function officeOptions(D: OpDay, officeId: string) {
  const year = (D.byOffice.get(officeId) ?? []).filter((e) => e.cause === 'salt')
  const byFeeder = repeatFeeders(year, 1)
  const worst = byFeeder.slice(0, 20)
  const worstShare = year.length ? worst.reduce((s, f) => s + f.trips, 0) / year.length : 0
  const dirty = substationConditions(D, officeId).filter((s) => s.pollution === 'heavy' || s.pollution === 'very heavy').length
  const options: OfficeOption[] = [
    { id: 'wash', short: { en: 'Washing', ar: 'الغسيل' }, name: { en: 'Live-line insulator washing, twice a year', ar: 'غسيل العوازل تحت الجهد مرتين سنوياً' }, costSarM: r1(0.18 * dirty), scope: { en: `${dirty} substations`, ar: `${dirty} محطات` }, avoidedShare: 0.4 },
    { id: 'coating', short: { en: 'Coating', ar: 'الطلاء' }, name: { en: 'Silicone coating on the worst feeders', ar: 'طلاء السيليكون لأسوأ المغذيات' }, costSarM: r1(0.11 * worst.length), scope: { en: `${worst.length} feeders`, ar: `${worst.length} مغذياً` }, avoidedShare: 0.7 * worstShare },
    { id: 'polymer', short: { en: 'Polymer', ar: 'البوليمر' }, name: { en: 'Polymer insulators on the worst feeders', ar: 'عوازل بوليمرية لأسوأ المغذيات' }, costSarM: r1(0.24 * worst.length), scope: { en: `${worst.length} feeders`, ar: `${worst.length} مغذياً` }, avoidedShare: 0.9 * worstShare },
  ]
  const avgMinutes = year.length ? year.reduce((s, e) => s + e.customers * minutesOff(e, D.clockMs), 0) / year.length : 0
  const plan = (ids: OfficeOption['id'][]): OptionPlan => {
    const chosen = options.filter((o) => ids.includes(o.id))
    const kept = chosen.reduce((k, o) => k * (1 - o.avoidedShare), 1)
    const avoided = Math.round(year.length * (1 - kept))
    return { ids, costSarM: r1(chosen.reduce((s, o) => s + o.costSarM, 0)), avoidedOutages: avoided, avoidedCustomerMinutes: Math.round(avoided * avgMinutes) }
  }
  const plans = [['wash'], ['coating'], ['polymer'], ['wash', 'coating'], ['wash', 'polymer']].map((ids) => plan(ids as OfficeOption['id'][]))
  const bestWithin = (budgetSarM: number) =>
    plans.filter((p) => p.costSarM <= budgetSarM).sort((a, b) => b.avoidedOutages - a.avoidedOutages || a.costSarM - b.costSarM)[0]
  return { options, plans, bestWithin, saltOutages12m: year.length }
}
