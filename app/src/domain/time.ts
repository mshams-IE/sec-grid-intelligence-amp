import type { Locale } from './types'

export const RIYADH_TZ = 'Asia/Riyadh'
export const RIYADH_OFFSET_MS = 3 * 3600_000
export const HOUR = 3600_000
export const MINUTE = 60_000

export type TimeWindow = 'today' | '6h' | '24h'

export const toMs = (iso: string) => Date.parse(iso)
export const toIso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z')

/**
 * Shift applied to every displayed time. In real-time mode the snapshot's default moment is shown
 * as the viewer's current time, so all times and dates move together and stay consistent.
 */
let displayOffsetMs = 0
export const setDisplayOffset = (ms: number) => {
  displayOffsetMs = ms
}
export const displayOffset = () => displayOffsetMs

/** Snapshot time of a wall-clock reading typed or chosen by the viewer. */
export const fromDisplay = (ms: number) => ms - displayOffsetMs

/** Start of the displayed Riyadh day containing a snapshot moment, in snapshot time. */
export const displayDayStart = (clockMs: number) => startOfRiyadhDay(clockMs + displayOffsetMs) - displayOffsetMs

/** Start of the Riyadh calendar day containing the clock, as UTC ms. */
export function startOfRiyadhDay(clockMs: number): number {
  const local = clockMs + RIYADH_OFFSET_MS
  return Math.floor(local / 86_400_000) * 86_400_000 - RIYADH_OFFSET_MS
}

export function windowStartMs(clockMs: number, window: TimeWindow): number {
  if (window === 'today') return startOfRiyadhDay(clockMs)
  if (window === '6h') return clockMs - 6 * HOUR
  return clockMs - 24 * HOUR
}

/** Riyadh local hour of day as a fractional number (0–24). */
export function riyadhHour(ms: number): number {
  const local = (ms + RIYADH_OFFSET_MS) % 86_400_000
  return local / HOUR
}

const fmtCache = new Map<string, Intl.DateTimeFormat>()
function fmt(locale: Locale, opts: Intl.DateTimeFormatOptions) {
  const key = locale + JSON.stringify(opts)
  let f = fmtCache.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { timeZone: RIYADH_TZ, ...opts })
    fmtCache.set(key, f)
  }
  return f
}

export const zoneLabel = (locale: Locale) => (locale === 'ar' ? 'بتوقيت الرياض' : 'AST')

export function formatTime(iso: string | number, locale: Locale, withZone = true): string {
  const ms = (typeof iso === 'number' ? iso : toMs(iso)) + displayOffsetMs
  const s = fmt(locale, { hour: '2-digit', minute: '2-digit', hour12: false }).format(ms)
  return withZone ? `${s} ${zoneLabel(locale)}` : s
}

export function formatDateTime(iso: string | number, locale: Locale): string {
  const ms = typeof iso === 'number' ? iso : toMs(iso)
  const d = fmt(locale, { day: 'numeric', month: 'short' }).format(ms + displayOffsetMs)
  return `${d} · ${formatTime(ms, locale)}`
}

export function formatDate(iso: string | number, locale: Locale): string {
  const ms = (typeof iso === 'number' ? iso : toMs(iso)) + displayOffsetMs
  return fmt(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(ms)
}

/** Displayed calendar date in Riyadh as YYYY-MM-DD. */
export function formatIsoDate(iso: string | number): string {
  const ms = (typeof iso === 'number' ? iso : toMs(iso)) + displayOffsetMs + RIYADH_OFFSET_MS
  return new Date(ms).toISOString().slice(0, 10)
}

export const DAY = 86_400_000

/** Displayed Riyadh calendar fields of a snapshot moment (month 0–11, weekday 0 = Sunday). */
export function displayCalendar(ms: number) {
  const d = new Date(ms + displayOffsetMs + RIYADH_OFFSET_MS)
  return { year: d.getUTCFullYear(), month: d.getUTCMonth(), date: d.getUTCDate(), weekday: d.getUTCDay() }
}

/** "13 Nov" */
export function formatShortDate(ms: number, locale: Locale): string {
  return fmt(locale, { day: 'numeric', month: 'short' }).format(ms + displayOffsetMs)
}

/** "Nov 2026" */
export function formatMonthYear(ms: number, locale: Locale): string {
  return fmt(locale, { month: 'short', year: 'numeric' }).format(ms + displayOffsetMs)
}

/** "November" */
export function formatMonthName(ms: number, locale: Locale): string {
  return fmt(locale, { month: 'long' }).format(ms + displayOffsetMs)
}

export function formatDuration(ms: number, locale: Locale): string {
  const totalMin = Math.max(0, Math.round(ms / MINUTE))
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  if (locale === 'ar') return h > 0 ? `${h} س ${m} د` : `${m} د`
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

export function formatHoursRange(range: [number, number], locale: Locale): string {
  const [a, b] = range
  if (a >= 336) {
    const wa = Math.round(a / 168)
    const wb = Math.round(b / 168)
    return locale === 'ar' ? `${wa}–${wb} أسبوعاً` : `${wa}–${wb} weeks`
  }
  return locale === 'ar' ? `${a}–${b} ساعة` : `${a}–${b} h`
}
