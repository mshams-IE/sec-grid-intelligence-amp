import { SNAPSHOT } from '../data/snapshot'
import { interruptedCustomers } from '../domain/analytics'
import {
  CAUSE_LABEL,
  HISTORY_DAYS,
  METRIC_DOMAIN,
  MONTHLY_METRICS,
  autoGranularity,
  breakdown,
  bucketValue,
  buckets,
  budgetMonths,
  calendarOf,
  dailyAverage,
  dayStartMs,
  dgaHistory,
  eventsIn,
  isEventMetric,
  peakDay,
  sameMonthAverage,
  transformersFor,
  type BreakdownBy,
  type Granularity,
  type HistDomain,
  type HistFilter,
  type HistMetric,
} from '../domain/history'
import { IDX, telemetrySeries } from '../domain/network'
import { MINUTE, displayDayStart, formatMonthName, formatShortDate, formatTime } from '../domain/time'
import type { Bilingual, KeyValue, Locale } from '../domain/types'
import type { AnswerChart, ExpertAnswer, ExpertContext, ExpertTurnMemory } from './expert'
import { leadIncidentSubstation, type FamilyArgs } from './families'
import type { HistWindowSpec, Slots } from './nlu'

const L = (en: string, ar: string): Bilingual => ({ en, ar })
const n0 = (v: number) => Math.round(v).toLocaleString('en-US')
const r1 = (v: number) => Math.round(v * 10) / 10
const f1 = (v: number) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : r1(v).toFixed(1))

/** A history question resolved against the conversation and workspace. */
export interface HistAsk {
  metric: HistMetric
  windows: HistWindowSpec[]
  today: boolean
  by?: BreakdownBy
  granularity?: Granularity
  filter: HistFilter
  /** Named regions, substations or transformers to set side by side. */
  among?: string[]
  clipped?: boolean
}

export const FROM_METRIC: Partial<Record<NonNullable<Slots['metric']>, HistMetric>> = {
  loading: 'loading',
  top_oil: 'top_oil',
  customers: 'connections',
  unserved: 'customer_hours',
  health: 'health',
  reserve: 'demand',
  incidents: 'incidents',
  feeders: 'incidents',
}

const LAST_30: HistWindowSpec = { from: 29, to: 0, label: L('the last 30 days', 'آخر 30 يوماً') }
const LAST_12M: HistWindowSpec = { from: HISTORY_DAYS - 1, to: 0, label: L('the last 12 months', 'آخر 12 شهراً') }

export const HISTORY_TOOL: Record<HistDomain, string> = {
  outages: 'get_outage_history',
  asset: 'get_asset_history',
  customer: 'get_customer_history',
  budget: 'get_budget_history',
  demand: 'get_demand_history',
}

export function resolveHistAsk(slots: Slots, ctx: ExpertContext, previous?: ExpertTurnMemory): HistAsk {
  const prev = previous?.hist
  const metric = slots.histMetric ?? (slots.metric ? FROM_METRIC[slots.metric] : undefined) ?? prev?.metric ?? 'incidents'
  const sameDomain = prev && METRIC_DOMAIN[prev.metric] === METRIC_DOMAIN[metric]
  const named = slots.transformerIds.length || slots.substationIds.length || slots.regionIds.length || slots.transformerLetter
  let filter: HistFilter = {}
  let among: string[] | undefined
  let byNamed: BreakdownBy | undefined
  if (slots.transformerIds.length > 1) [among, byNamed] = [slots.transformerIds, 'transformer']
  else if (slots.substationIds.length > 1) [among, byNamed] = [slots.substationIds, 'substation']
  else if (slots.regionIds.length > 1) [among, byNamed] = [slots.regionIds, 'region']
  else if (slots.transformerIds[0]) filter = { transformerId: slots.transformerIds[0] }
  else if (slots.transformerLetter) {
    const ss = slots.substationIds[0] ?? ctx.substationId ?? previous?.substationId ?? leadIncidentSubstation(ctx.clockMs)
    const id = ss ? `${ss.replace('SS-', 'TX-')}-${slots.transformerLetter}` : undefined
    if (id && IDX.transformer.has(id)) filter = { transformerId: id }
  } else if (slots.substationIds[0]) filter = { substationId: slots.substationIds[0] }
  else if (slots.regionIds[0]) filter = { regionId: slots.regionIds[0] }
  if (!named && sameDomain && prev) [filter, among] = [prev.filter, prev.among]
  if (!filter.transformerId && !filter.substationId && (metric === 'health' || metric === 'dga') && !among && !(slots.breakdownBy || filter.regionId)) {
    const ss = ctx.substationId ?? previous?.substationId ?? leadIncidentSubstation(ctx.clockMs)
    if (ss && metric === 'health') filter = { substationId: ss }
  }
  const rankBy = slots.rank && slots.grouping && ['region', 'substation', 'transformer'].includes(slots.grouping) ? (slots.grouping as BreakdownBy) : undefined
  const reuse = !slots.hist && prev
  const monthly = MONTHLY_METRICS.includes(metric)
  return {
    metric,
    windows: slots.hist?.windows.length ? slots.hist.windows : reuse ? prev.windows : [monthly ? LAST_12M : LAST_30],
    today: slots.hist?.today ?? (reuse ? prev.today : false),
    by: slots.breakdownBy ?? byNamed ?? rankBy ?? (reuse && !named ? prev.by : undefined),
    granularity: slots.granularity ?? (reuse ? prev.granularity : undefined),
    filter,
    among,
    clipped: slots.hist?.beyond,
  }
}

/* ---------- metric wording ---------- */

const META: Record<HistMetric, { label: Bilingual; kind: 'sum' | 'avg' | 'peak' | 'level' }> = {
  incidents: { label: L('incidents', 'الحوادث'), kind: 'sum' },
  connections: { label: L('interrupted connections', 'التوصيلات المنقطعة'), kind: 'sum' },
  customer_hours: { label: L('customer-hours without supply', 'ساعات انقطاع العملاء'), kind: 'sum' },
  facility_events: { label: L('critical-facility supply events', 'أحداث انقطاع التغذية عن المنشآت الحرجة'), kind: 'sum' },
  restoration_hours: { label: L('average restoration time', 'متوسط زمن الاستعادة'), kind: 'avg' },
  trips: { label: L('transformer overtemperature trips', 'حالات فصل المحولات بسبب ارتفاع الحرارة'), kind: 'sum' },
  demand: { label: L('peak demand', 'ذروة الطلب'), kind: 'peak' },
  top_oil: { label: L('peak top-oil temperature', 'ذروة حرارة الزيت العلوي'), kind: 'peak' },
  loading: { label: L('peak loading', 'ذروة التحميل'), kind: 'peak' },
  health: { label: L('health index (heuristic)', 'مؤشر الصحة (تقديري)'), kind: 'level' },
  dga: { label: L('dissolved-gas samples', 'عينات تحليل الغازات'), kind: 'level' },
  spend: { label: L('restoration and maintenance spend', 'إنفاق الاستعادة والصيانة'), kind: 'sum' },
  actions: { label: L('actions approved', 'الإجراءات المعتمدة'), kind: 'sum' },
}

export const METRIC_UNIT: Record<HistMetric, string> = {
  incidents: '',
  connections: '',
  customer_hours: '',
  facility_events: '',
  restoration_hours: ' h',
  trips: '',
  demand: ' MW',
  top_oil: ' °C',
  loading: '%',
  health: '/100',
  dga: ' ppm',
  spend: ' SAR M',
  actions: '',
}

export function fmtValue(metric: HistMetric, v: number, l: Locale): string {
  const ar = l === 'ar'
  switch (metric) {
    case 'restoration_hours':
      return ar ? `${f1(v)} ساعة` : `${f1(v)} h`
    case 'demand':
      return ar ? `${n0(v)} ميجاواط` : `${n0(v)} MW`
    case 'top_oil':
      return ar ? `${f1(v)} °م` : `${f1(v)} °C`
    case 'loading':
      return `${f1(v)}%`
    case 'health':
      return `${Math.round(v)}/100`
    case 'dga':
      return ar ? `${v} جزء في المليون` : `${v} ppm`
    case 'spend':
      return ar ? `${f1(v)} مليون ريال` : `SAR ${f1(v)}M`
    default:
      return n0(v)
  }
}
const V = (metric: HistMetric, v: number) => L(fmtValue(metric, v, 'en'), fmtValue(metric, v, 'ar'))

function scopeLabel(f: HistFilter): Bilingual {
  if (f.transformerId) return L(f.transformerId, f.transformerId)
  if (f.substationId) return IDX.substation.get(f.substationId)!.name
  if (f.regionId) return SNAPSHOT.regions.find((r) => r.id === f.regionId)!.name
  return L('the network', 'الشبكة')
}

const among = <T extends { key: string }>(rows: T[], ids?: string[]): T[] => (ids ? rows.filter((r) => ids.includes(r.key)) : rows)
const dayLabel = (ctx: ExpertContext, d: number) => L(formatShortDate(dayStartMs(ctx.clockMs, d), 'en'), formatShortDate(dayStartMs(ctx.clockMs, d), 'ar'))

/* ---------- results: every figure an answer may quote ---------- */

export interface SeriesPoint {
  label: Bilingual
  value?: number
  second?: number
}

export interface HistResult {
  metric: HistMetric
  scope: Bilingual
  shape: 'series' | 'breakdown' | 'compare' | 'today' | 'dga'
  windows: { label: Bilingual; from: number; to: number; days: number; total?: number; perDay?: number; peak?: number; average?: number }[]
  granularity?: Granularity
  series: SeriesPoint[]
  secondLabel?: Bilingual
  peakBucket?: SeriesPoint
  rows?: { key: string; label: Bilingual; value: number; sharePct?: number }[]
  total?: number
  secondTotal?: number
  today?: number
  dailyAverage?: number
  sameMonthAverage?: number
  sameMonthDiff?: number
  monthName?: Bilingual
  seasons?: { summerPerDay: number; winterPerDay: number }
  thresholdDays?: { threshold: number; days: number }
  topCauses?: { label: Bilingual; value: number }[]
  allocation?: number
  overMonths?: number
  monthsCount?: number
  dga?: { txId: string; samples: { date: Bilingual; ppm: number; status: string; gas: string }[] }[]
  intraday?: { txIds: string[]; times: Bilingual[]; values: Record<string, (number | undefined)[]>; peaks: Record<string, { value: number; time: Bilingual }>; now: Record<string, number | undefined>; first: Record<string, number | undefined> }
  incidentsToday?: number
  earliest: Bilingual
  clipped: boolean
}

function seasonAverages(ctx: ExpertContext, metric: HistMetric, from: number, to: number, f: HistFilter) {
  const summer: number[] = []
  const winter: number[] = []
  for (let d = to; d <= from; d++) {
    const m = calendarOf(ctx.clockMs, d).month
    if (m >= 5 && m <= 8) summer.push(d)
    else if (m === 11 || m <= 1) winter.push(d)
  }
  if (summer.length < 20 || winter.length < 20) return undefined
  const avg = (days: number[]) => {
    if (isEventMetric(metric)) {
      const set = new Set(days)
      const evs = eventsIn(ctx.clockMs, from, to, f).filter((e) => set.has(e.day))
      return metric === 'incidents' ? evs.length / days.length : evs.reduce((a, e) => a + (metric === 'connections' ? e.connections : metric === 'customer_hours' ? e.customerHours : 0), 0) / days.length
    }
    const vals = days.map((d) => peakDay(ctx.clockMs, metric, d, f)).filter((v): v is number => v !== undefined)
    return vals.reduce((a, v) => a + v, 0) / Math.max(1, vals.length)
  }
  return { summerPerDay: r1(avg(summer)), winterPerDay: r1(avg(winter)) }
}

function intraday(ask: HistAsk, ctx: ExpertContext, txIds: string[]): HistResult['intraday'] {
  const start = displayDayStart(ctx.clockMs)
  const step = 30 * MINUTE
  const series = txIds.map((id) => telemetrySeries(id))
  const first = series[0]?.[0]?.atMs ?? start
  const from = Math.max(start, first)
  const times: number[] = []
  for (let ms = Math.ceil(from / step) * step; ms <= ctx.clockMs; ms += step) times.push(ms)
  const at = (k: number, ms: number) => {
    let best: number | undefined
    for (const p of series[k]) {
      if (p.atMs > ms) break
      best = ask.metric === 'loading' ? p.loadPct : p.topOilC
    }
    return best
  }
  const values: Record<string, (number | undefined)[]> = {}
  const peaks: Record<string, { value: number; time: Bilingual }> = {}
  const now: Record<string, number | undefined> = {}
  const firstVal: Record<string, number | undefined> = {}
  txIds.forEach((id, k) => {
    values[id] = times.map((ms) => at(k, ms))
    const pts = series[k].filter((p) => p.atMs >= from && p.atMs <= ctx.clockMs)
    const best = pts.reduce<(typeof pts)[number] | undefined>((b, p) => (!b || (ask.metric === 'loading' ? p.loadPct > b.loadPct : p.topOilC > b.topOilC) ? p : b), undefined)
    if (best) peaks[id] = { value: ask.metric === 'loading' ? best.loadPct : best.topOilC, time: L(formatTime(best.atMs, 'en'), formatTime(best.atMs, 'ar')) }
    now[id] = at(k, ctx.clockMs)
    firstVal[id] = values[id][0]
  })
  return { txIds, times: times.map((ms) => L(formatTime(ms, 'en', false), formatTime(ms, 'ar', false))), values, peaks, now, first: firstVal }
}

export function runHistory(ask: HistAsk, ctx: ExpertContext): HistResult {
  const c = ctx.clockMs
  const { metric, filter: f } = ask
  const w0 = ask.windows[0]
  const base: HistResult = {
    metric,
    scope: scopeLabel(f),
    shape: 'series',
    windows: [],
    series: [],
    earliest: dayLabel(ctx, HISTORY_DAYS - 1),
    clipped: !!ask.clipped,
  }
  const kind = META[metric].kind

  if (ask.today && (metric === 'top_oil' || metric === 'loading')) {
    const txIds = transformersFor(f.transformerId || f.substationId ? f : { substationId: leadIncidentSubstation(c) ?? SNAPSHOT.substations[0].id }).filter((id) => !IDX.transformer.get(id)!.plannedOutage)
    return { ...base, shape: 'today', intraday: intraday(ask, ctx, txIds) }
  }
  if (ask.today && (isEventMetric(metric) || metric === 'demand')) {
    const start = displayDayStart(c)
    const scope = f.substationId ? { substationId: f.substationId } : f.regionId ? { regionId: f.regionId } : {}
    const pts: SeriesPoint[] = []
    for (let ms = start; ms <= c; ms += 3600_000) pts.push({ label: L(formatTime(ms, 'en', false), formatTime(ms, 'ar', false)), value: interruptedCustomers(ms, scope).connections })
    pts.push({ label: L(formatTime(c, 'en', false), formatTime(c, 'ar', false)), value: interruptedCustomers(c, scope).connections })
    const peak = pts.reduce((b, p) => ((p.value ?? 0) > (b.value ?? 0) ? p : b), pts[0])
    return { ...base, metric: 'connections', shape: 'today', series: pts, peakBucket: peak, today: pts[pts.length - 1].value, incidentsToday: eventsIn(c, 0, 0, f).length }
  }

  if (metric === 'dga') {
    const ids = f.transformerId ? [f.transformerId] : f.substationId ? IDX.substation.get(f.substationId)!.transformerIds : SNAPSHOT.transformers.filter((t) => t.dga !== 'normal').map((t) => t.id)
    const dga = ids.map((txId) => ({
      txId,
      samples: dgaHistory(c, txId)
        .filter((s) => s.atMs >= dayStartMs(c, w0.from))
        .map((s) => ({ date: dayLabelMs(s.atMs), ppm: s.ppm, status: s.status, gas: s.gas })),
    }))
    return { ...base, shape: 'dga', dga, windows: [{ label: w0.label, from: w0.from, to: w0.to, days: w0.from - w0.to + 1 }] }
  }

  const windowStats = (w: HistWindowSpec) => {
    const days = w.from - w.to + 1
    const total = kind === 'sum' ? bucketValue(c, metric, w, f) : undefined
    return {
      label: w.label,
      from: w.from,
      to: w.to,
      days,
      total: total === undefined ? undefined : r1(total),
      perDay: kind === 'sum' && total !== undefined && !MONTHLY_METRICS.includes(metric) ? r1(total / days) : undefined,
      peak: kind === 'peak' ? bucketValue(c, metric, w, f) : undefined,
      average: kind === 'peak' || kind === 'avg' ? (() => { const v = dailyAverage(c, metric, w.from, w.to, f); return v === undefined ? undefined : r1(v) })() : undefined,
    }
  }

  if (ask.windows.length > 1 && !ask.by) {
    const windows = ask.windows.slice(0, 3).map(windowStats)
    const topCauses = metric === 'incidents' ? ask.windows.slice(0, 3).map((w) => breakdown(c, 'incidents', w.from, w.to, 'cause', f)[0]).filter(Boolean).map((r) => ({ label: r.label, value: r.value })) : undefined
    return { ...base, shape: 'compare', windows, topCauses }
  }

  if (ask.by) {
    const rows = among(breakdown(c, metric, w0.from, w0.to, ask.by, f), ask.among)
    const total = kind === 'sum' ? r1(rows.reduce((a, r) => a + r.value, 0)) : undefined
    return {
      ...base,
      shape: 'breakdown',
      windows: [windowStats(w0)],
      rows: rows.slice(0, 10).map((r) => ({ key: r.key, label: r.label, value: r1(r.value), sharePct: total ? Math.round((r.value / total) * 100) : undefined })),
      total,
    }
  }

  const days = w0.from - w0.to + 1
  const gran: Granularity = MONTHLY_METRICS.includes(metric) ? 'month' : ask.granularity ?? autoGranularity(days)
  const bs = buckets(c, w0.from, w0.to, gran)
  const months = metric === 'spend' || metric === 'actions' ? budgetMonths(c) : []
  const series: SeriesPoint[] = bs.map((b) => {
    const value = bucketValue(c, metric, b, f)
    const second =
      metric === 'incidents' ? bucketValue(c, 'connections', b, f) : metric === 'spend' ? months.filter((m) => m.to <= b.from && m.from >= b.to).reduce((a, m) => a + m.allocationSarM, 0) : undefined
    return { label: b.label, value: value === undefined ? undefined : r1(value), second }
  })
  const valued = series.filter((p) => p.value !== undefined)
  const peakBucket = valued.reduce<SeriesPoint | undefined>((best, p) => (!best || (metric === 'health' ? p.value! < best.value! : p.value! > best.value!) ? p : best), undefined)
  const out: HistResult = { ...base, windows: [windowStats(w0)], granularity: gran, series, peakBucket }
  if (metric === 'incidents') {
    out.secondLabel = L('interrupted connections', 'التوصيلات المنقطعة')
    out.secondTotal = bucketValue(c, 'connections', w0, f)
    out.topCauses = breakdown(c, 'incidents', w0.from, w0.to, 'cause', f).slice(0, 2).map((r) => ({ label: r.label, value: r.value }))
  }
  if (metric === 'spend') {
    out.secondLabel = L('allocation', 'المخصص')
    out.allocation = r1(series.reduce((a, p) => a + (p.second ?? 0), 0))
    out.overMonths = series.filter((p) => p.value !== undefined && p.second !== undefined && p.value > p.second).length
    out.monthsCount = series.length
    out.topCauses = breakdown(c, 'spend', w0.from, w0.to, 'cause', f).slice(0, 3).map((r) => ({ label: r.label, value: r.value }))
  }
  if (w0.to === 0 && !MONTHLY_METRICS.includes(metric)) {
    const today = isEventMetric(metric) ? bucketValue(c, metric, { from: 0, to: 0 }, f) : peakDay(c, metric, 0, f)
    const sameMonth = sameMonthAverage(c, metric, f)
    out.today = today === undefined ? undefined : r1(today)
    out.sameMonthAverage = sameMonth === undefined ? undefined : r1(sameMonth)
    out.sameMonthDiff = today !== undefined && sameMonth !== undefined ? r1(today - sameMonth) : undefined
    out.monthName = L(formatMonthName(c, 'en'), formatMonthName(c, 'ar'))
  }
  const avg = dailyAverage(c, metric, w0.from, w0.to, f)
  out.dailyAverage = avg === undefined ? undefined : r1(avg)
  if (days >= 120 && !['restoration_hours', 'trips', 'facility_events'].includes(metric)) out.seasons = seasonAverages(ctx, metric, w0.from, w0.to, f)
  if ((metric === 'top_oil' || metric === 'loading') && f.transformerId) {
    const tx = IDX.transformer.get(f.transformerId)!
    const threshold = metric === 'top_oil' ? tx.topOilAlarmC : tx.policyLimitFraction * 100
    let n = 0
    for (let d = w0.to; d <= w0.from; d++) if ((peakDay(c, metric, d, f) ?? 0) >= threshold) n++
    out.thresholdDays = { threshold, days: n }
  }
  return out
}

const dayLabelMs = (ms: number) => L(formatShortDate(ms, 'en'), formatShortDate(ms, 'ar'))

/* ---------- narrative ---------- */

function chartFor(ask: HistAsk, r: HistResult): AnswerChart | undefined {
  const label = META[r.metric].label
  const unit = METRIC_UNIT[r.metric]
  const scope = r.scope.en === 'the network' ? L('National network', 'الشبكة الوطنية') : r.scope
  const title = (w?: Bilingual) => L(`${cap(label.en)} · ${scope.en}${w ? ` · ${w.en}` : ''}`, `${label.ar} · ${scope.ar}${w ? ` · ${w.ar}` : ''}`)
  switch (r.shape) {
    case 'today':
      if (r.intraday) {
        const tx = IDX.transformer.get(r.intraday.txIds[0])
        return {
          kind: 'line',
          title: L(`${r.metric === 'top_oil' ? 'Top-oil temperature' : 'Loading'} · today`, `${r.metric === 'top_oil' ? 'حرارة الزيت العلوي' : 'التحميل'} · اليوم`),
          x: r.intraday.times,
          series: r.intraday.txIds.map((id) => ({ key: id, label: L(id, id), values: r.intraday!.values[id].map((v) => v ?? null), unit })),
          refs: tx ? (r.metric === 'top_oil' ? [{ value: tx.topOilAlarmC, label: L('Alarm', 'إنذار') }, { value: tx.topOilTripC, label: L('Trip', 'فصل') }] : [{ value: tx.policyLimitFraction * 100, label: L('Policy limit', 'حد السياسة') }]) : undefined,
        }
      }
      return { kind: 'line', title: L(`Interrupted connections · ${r.scope.en} · today`, `التوصيلات المنقطعة · ${r.scope.ar} · اليوم`), x: r.series.map((p) => p.label), series: [{ key: 'connections', label: L('Interrupted connections', 'التوصيلات المنقطعة'), values: r.series.map((p) => p.value ?? null), unit: '' }] }
    case 'breakdown':
      return { kind: 'bar', horizontal: true, title: title(r.windows[0].label), x: r.rows!.map((x) => cap2(x.label)), series: [{ key: r.metric, label: cap2(label), values: r.rows!.map((x) => x.value), unit }] }
    case 'compare':
      return {
        kind: 'bar',
        title: title(),
        x: r.windows.map((w) => w.label),
        series: [{ key: r.metric, label: compareLabel(r.metric), values: r.windows.map((w) => w.perDay ?? w.average ?? w.peak ?? w.total ?? null), unit }],
      }
    case 'dga':
      return {
        kind: 'line',
        title: L(`Dissolved-gas samples · ${r.windows[0].label.en}`, `عينات تحليل الغازات · ${r.windows[0].label.ar}`),
        x: (r.dga!.reduce((a, b) => (b.samples.length > a.samples.length ? b : a), r.dga![0]) ?? { samples: [] }).samples.map((s) => s.date).reverse(),
        series: r.dga!.map((d) => ({ key: d.txId, label: L(`${d.txId} (${d.samples[0]?.gas ?? ''})`, `${d.txId} (${d.samples[0]?.gas === 'ethylene' ? 'إيثيلين' : 'أسيتيلين'})`), values: d.samples.map((s) => s.ppm).reverse(), unit: ' ppm' })),
      }
    default: {
      const peak = META[r.metric].kind === 'peak' || r.metric === 'health'
      const tx = ask.filter.transformerId ? IDX.transformer.get(ask.filter.transformerId) : undefined
      return {
        kind: peak ? 'line' : 'bar',
        title: title(r.windows[0].label),
        x: r.series.map((p) => p.label),
        series: [
          { key: r.metric, label: cap2(label), values: r.series.map((p) => p.value ?? null), unit },
          ...(r.secondLabel ? [{ key: 'second', label: cap2(r.secondLabel), values: r.series.map((p) => p.second ?? null), unit: r.metric === 'spend' ? unit : '', kind: 'line' as const, axis: r.metric === 'spend' ? ('left' as const) : ('right' as const) }] : []),
        ],
        refs: tx && r.thresholdDays ? [{ value: r.thresholdDays.threshold, label: r.metric === 'top_oil' ? L('Alarm', 'إنذار') : L('Policy limit', 'حد السياسة') }] : undefined,
      }
    }
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const cap2 = (b: Bilingual) => L(cap(b.en), b.ar)
const compareLabel = (m: HistMetric) => (META[m].kind === 'sum' ? L(`${cap(META[m].label.en)} per day`, `${META[m].label.ar} يومياً`) : cap2(META[m].label))

function describe(r: HistResult): { conclusion: Bilingual; points: Bilingual[]; metrics: KeyValue[] } {
  const m = r.metric
  const lab = META[m].label
  const w = r.windows[0]
  const points: Bilingual[] = []
  const metrics: KeyValue[] = []
  let conclusion: Bilingual

  if (r.shape === 'today' && r.intraday) {
    const d = r.intraday
    const id = d.txIds[0]
    const p = d.peaks[id]
    conclusion = p
      ? L(
          `Today ${id} ${m === 'top_oil' ? 'top-oil' : 'loading'} went from ${fmtValue(m, d.first[id] ?? p.value, 'en')} at ${d.times[0].en} to ${fmtValue(m, d.now[id] ?? p.value, 'en')} now, with a high of ${fmtValue(m, p.value, 'en')} at ${p.time.en}.`,
          `اليوم ارتفع ${m === 'top_oil' ? 'حرارة الزيت العلوي في' : 'تحميل'} ${id} من ${fmtValue(m, d.first[id] ?? p.value, 'ar')} الساعة ${d.times[0].ar} إلى ${fmtValue(m, d.now[id] ?? p.value, 'ar')} الآن، وبلغ أعلى قيمة ${fmtValue(m, p.value, 'ar')} الساعة ${p.time.ar}.`,
        )
      : L(`I have no telemetry for ${id} today.`, `لا تتوفر قياسات لـ ${id} اليوم.`)
    for (const other of d.txIds.slice(1)) {
      const q = d.peaks[other]
      if (q) points.push(L(`${other} peaked at ${fmtValue(m, q.value, 'en')} at ${q.time.en}`, `${other} بلغ ذروة ${fmtValue(m, q.value, 'ar')} الساعة ${q.time.ar}`))
    }
    if (p) metrics.push({ label: L('High today', 'أعلى قيمة اليوم'), value: V(m, p.value), tone: 'warning' })
    return { conclusion, points, metrics }
  }

  if (r.shape === 'today') {
    const peak = r.peakBucket!
    conclusion = L(
      `Interrupted connections across ${r.scope.en} today peaked at ${n0(peak.value ?? 0)} at ${peak.label.en}; ${n0(r.today ?? 0)} are without supply now, from ${r.incidentsToday} incident(s) so far today.`,
      `بلغت التوصيلات المنقطعة في ${r.scope.ar} اليوم ذروتها ${n0(peak.value ?? 0)} الساعة ${peak.label.ar}؛ و${n0(r.today ?? 0)} دون تغذية الآن، من ${r.incidentsToday} حادث حتى الآن اليوم.`,
    )
    metrics.push({ label: L('Without supply now', 'دون تغذية الآن'), value: n0(r.today ?? 0), tone: 'critical' }, { label: L('Incidents today', 'حوادث اليوم'), value: String(r.incidentsToday) })
    return { conclusion, points, metrics }
  }

  if (r.shape === 'dga') {
    const lines = r.dga!.filter((d) => d.samples.length)
    if (!lines.length) return { conclusion: L(`No dissolved-gas samples fall within ${w.label.en}.`, `لا توجد عينات تحليل غازات ضمن ${w.label.ar}.`), points, metrics }
    const [a, ...rest] = lines
    const gas = (g: string, l: Locale) => (l === 'ar' ? (g === 'ethylene' ? 'الإيثيلين' : 'الأسيتيلين') : g)
    const line = (d: (typeof lines)[number]) => {
      const last = d.samples[0]
      const first = d.samples[d.samples.length - 1]
      return L(
        `${d.txId} ${gas(last.gas, 'en')} has gone from ${first.ppm} ppm (${first.date.en}) to ${last.ppm} ppm in the latest sample on ${last.date.en}, now at ${last.status}`,
        `${gas(last.gas, 'ar')} في ${d.txId} انتقل من ${first.ppm} جزء في المليون (${first.date.ar}) إلى ${last.ppm} في آخر عينة بتاريخ ${last.date.ar}، والحالة الآن ${last.status === 'caution' ? 'تحذير' : last.status === 'alert' ? 'إنذار' : 'طبيعية'}`,
      )
    }
    const first = line(a)
    conclusion = L(`${first.en}.`, `${first.ar}.`)
    points.push(...rest.map(line))
    metrics.push({ label: L('Samples', 'العينات'), value: String(lines.reduce((x, d) => x + d.samples.length, 0)) })
    return { conclusion, points, metrics }
  }

  if (r.shape === 'compare') {
    const [a, b] = r.windows
    const kindM = META[m].kind
    const v = (x: (typeof r.windows)[number], l: Locale) => (x.perDay !== undefined ? f1(x.perDay) : fmtValue(m, x.average ?? x.peak ?? x.total ?? 0, l))
    conclusion =
      kindM === 'sum' && a.perDay !== undefined
        ? L(`${cap(a.label.en)} averaged ${v(a, 'en')} ${lab.en} a day against ${v(b, 'en')} in ${b.label.en}.`, `بلغ متوسط ${lab.ar} في ${a.label.ar} ${v(a, 'ar')} يومياً مقابل ${v(b, 'ar')} في ${b.label.ar}.`)
        : kindM === 'peak'
          ? L(`${cap(a.label.en)} averaged a daily ${lab.en} of ${v(a, 'en')} against ${v(b, 'en')} in ${b.label.en}.`, `بلغ متوسط ${lab.ar} اليومية في ${a.label.ar} ${v(a, 'ar')} مقابل ${v(b, 'ar')} في ${b.label.ar}.`)
          : L(`${cap(lab.en)}: ${v(a, 'en')} in ${a.label.en} against ${v(b, 'en')} in ${b.label.en}.`, `${lab.ar}: ${v(a, 'ar')} في ${a.label.ar} مقابل ${v(b, 'ar')} في ${b.label.ar}.`)
    for (const x of r.windows) if (x.total !== undefined) points.push(L(`${cap(x.label.en)}: ${fmtValue(m, x.total, 'en')} ${META[m].kind === 'sum' && m !== 'spend' ? lab.en : ''} over ${x.days} days`.trim(), `${x.label.ar}: ${fmtValue(m, x.total, 'ar')} ${m !== 'spend' ? lab.ar : ''} خلال ${x.days} يوماً`.trim()))
    for (const x of r.windows) if (x.peak !== undefined) points.push(L(`${cap(x.label.en)}: highest ${fmtValue(m, x.peak, 'en')}`, `${x.label.ar}: الأعلى ${fmtValue(m, x.peak, 'ar')}`))
    r.topCauses?.forEach((cse, i) => points.push(L(`Main cause in ${r.windows[i].label.en}: ${cse.label.en} (${cse.value})`, `السبب الرئيسي في ${r.windows[i].label.ar}: ${cse.label.ar} (${cse.value})`)))
    return { conclusion, points, metrics }
  }

  if (r.shape === 'breakdown') {
    const rows = r.rows!
    if (!rows.length) return { conclusion: L(`No ${lab.en} were recorded for ${r.scope.en} in ${w.label.en}.`, `لم تُسجل ${lab.ar} في ${r.scope.ar} خلال ${w.label.ar}.`), points, metrics }
    const top = rows[0]
    const lowFirst = m === 'health'
    conclusion =
      META[m].kind === 'sum'
        ? L(
            `Over ${w.label.en}, ${top.label.en} accounts for the most ${lab.en}: ${fmtValue(m, top.value, 'en')}${top.sharePct !== undefined ? `, ${top.sharePct}% of ${fmtValue(m, r.total ?? 0, 'en')}` : ''}.`,
            `خلال ${w.label.ar}، يستحوذ ${top.label.ar} على أكبر قدر من ${lab.ar}: ${fmtValue(m, top.value, 'ar')}${top.sharePct !== undefined ? `، أي ${top.sharePct}% من ${fmtValue(m, r.total ?? 0, 'ar')}` : ''}.`,
          )
        : L(
            `Over ${w.label.en}, ${top.label.en} has the ${lowFirst ? 'lowest' : 'highest'} ${lab.en}: ${fmtValue(m, top.value, 'en')}.`,
            `خلال ${w.label.ar}، سجّل ${top.label.ar} ${lowFirst ? 'أدنى' : 'أعلى'} ${lab.ar}: ${fmtValue(m, top.value, 'ar')}.`,
          )
    for (const x of rows.slice(1, 5)) points.push(L(`${cap(x.label.en)}: ${fmtValue(m, x.value, 'en')}${x.sharePct !== undefined ? ` (${x.sharePct}%)` : ''}`, `${x.label.ar}: ${fmtValue(m, x.value, 'ar')}${x.sharePct !== undefined ? ` (${x.sharePct}%)` : ''}`))
    if (r.total !== undefined) metrics.push({ label: L('Total', 'الإجمالي'), value: V(m, r.total) })
    metrics.push({ label: L(lowFirst ? 'Lowest' : 'Highest', lowFirst ? 'الأدنى' : 'الأعلى'), value: L(`${top.label.en} · ${fmtValue(m, top.value, 'en')}`, `${top.label.ar} · ${fmtValue(m, top.value, 'ar')}`), tone: 'warning' })
    return { conclusion, points, metrics }
  }

  const unitWord = r.granularity === 'month' ? L('month', 'شهر') : r.granularity === 'week' ? L('week', 'أسبوع') : L('day', 'يوم')
  const pk = r.peakBucket
  if (m === 'spend' || m === 'actions') {
    if (m === 'spend') {
      const diff = r1((w.total ?? 0) - (r.allocation ?? 0))
      conclusion = L(
        `Over ${w.label.en}, restoration and maintenance spend was SAR ${f1(w.total ?? 0)}M against an allocation of SAR ${f1(r.allocation ?? 0)}M, ${diff > 0 ? `SAR ${f1(diff)}M over` : `SAR ${f1(-diff)}M under`}. ${r.overMonths} of ${r.monthsCount} months ran over allocation.`,
        `خلال ${w.label.ar}، بلغ إنفاق الاستعادة والصيانة ${f1(w.total ?? 0)} مليون ريال مقابل مخصص ${f1(r.allocation ?? 0)} مليون ريال، ${diff > 0 ? `بزيادة ${f1(diff)} مليون` : `بأقل ${f1(-diff)} مليون`}. تجاوز الإنفاق المخصص في ${r.overMonths} من ${r.monthsCount} أشهر.`,
      )
      if (pk) points.push(L(`Highest month: ${pk.label.en} at SAR ${f1(pk.value ?? 0)}M`, `أعلى شهر: ${pk.label.ar} بمبلغ ${f1(pk.value ?? 0)} مليون ريال`))
      for (const x of r.topCauses ?? []) points.push(L(`${cap(x.label.en)}: SAR ${f1(x.value)}M`, `${x.label.ar}: ${f1(x.value)} مليون ريال`))
      const cur = r.series[r.series.length - 1]
      if (cur && w.to === 0) points.push(L(`${cur.label.en} so far: SAR ${f1(cur.value ?? 0)}M of SAR ${f1(cur.second ?? 0)}M`, `${cur.label.ar} حتى الآن: ${f1(cur.value ?? 0)} من ${f1(cur.second ?? 0)} مليون ريال`))
      metrics.push({ label: L('Spend', 'الإنفاق'), value: V(m, w.total ?? 0) }, { label: L('Allocation', 'المخصص'), value: V(m, r.allocation ?? 0) }, { label: L('Months over', 'أشهر التجاوز'), value: `${r.overMonths}/${r.monthsCount}`, tone: (r.overMonths ?? 0) > 0 ? 'warning' : 'positive' })
    } else {
      conclusion = L(`Over ${w.label.en}, ${n0(w.total ?? 0)} restoration actions were approved; the busiest month was ${pk?.label.en} with ${n0(pk?.value ?? 0)}.`, `خلال ${w.label.ar}، اعتُمد ${n0(w.total ?? 0)} إجراء استعادة؛ وكان أكثر الأشهر ${pk?.label.ar} بعدد ${n0(pk?.value ?? 0)}.`)
      metrics.push({ label: L('Actions approved', 'الإجراءات المعتمدة'), value: n0(w.total ?? 0) })
    }
  } else if (m === 'health') {
    const first = r.series.find((p) => p.value !== undefined)
    const last = r.series[r.series.length - 1]
    conclusion = L(
      `The health index (heuristic) of ${r.scope.en} is ${Math.round(last?.value ?? 0)}/100 in ${last?.label.en}, ${(last?.value ?? 0) < (first?.value ?? 0) ? 'down' : (last?.value ?? 0) > (first?.value ?? 0) ? 'up' : 'unchanged'} from ${Math.round(first?.value ?? 0)}/100 in ${first?.label.en}.`,
      `مؤشر الصحة (تقديري) لـ ${r.scope.ar} عند ${Math.round(last?.value ?? 0)}/100 في ${last?.label.ar}، ${(last?.value ?? 0) < (first?.value ?? 0) ? 'منخفضاً' : (last?.value ?? 0) > (first?.value ?? 0) ? 'مرتفعاً' : 'دون تغيير'} من ${Math.round(first?.value ?? 0)}/100 في ${first?.label.ar}.`,
    )
    if (pk) points.push(L(`Lowest month: ${pk.label.en} at ${Math.round(pk.value ?? 0)}/100`, `أدنى شهر: ${pk.label.ar} عند ${Math.round(pk.value ?? 0)}/100`))
    points.push(L('The index weighs age, DGA, overdue maintenance and today’s loading, temperature and trips; it is not a failure probability', 'يزن المؤشر العمر وتحليل الغازات والصيانة المتأخرة وتحميل اليوم وحرارته وحالات الفصل؛ وليس احتمال عطل'))
    metrics.push({ label: L('Health index (heuristic)', 'مؤشر الصحة (تقديري)'), value: `${Math.round(last?.value ?? 0)}/100`, tone: (last?.value ?? 100) < 60 ? 'critical' : 'neutral' })
  } else if (META[m].kind === 'peak') {
    const subject = m === 'demand' ? L(`${r.scope.en === 'the network' ? 'National' : r.scope.en} peak demand`, `ذروة الطلب في ${r.scope.ar}`) : L(`${r.scope.en} ${m === 'top_oil' ? 'top-oil temperature' : 'loading'}`, `${m === 'top_oil' ? 'حرارة الزيت العلوي في' : 'تحميل'} ${r.scope.ar}`)
    conclusion = L(
      `Over ${w.label.en}, ${subject.en.replace(/^National/, 'national')} reached ${fmtValue(m, w.peak ?? 0, 'en')} at its highest${pk ? ` (${pk.label.en})` : ''}; the average daily peak was ${fmtValue(m, w.average ?? 0, 'en')}.`,
      `خلال ${w.label.ar}، بلغت ${subject.ar} أعلى مستوى ${fmtValue(m, w.peak ?? 0, 'ar')}${pk ? ` (${pk.label.ar})` : ''}؛ وكان متوسط الذروة اليومية ${fmtValue(m, w.average ?? 0, 'ar')}.`,
    )
    if (r.thresholdDays) points.push(L(`${r.thresholdDays.days} day(s) reached the ${m === 'top_oil' ? `${r.thresholdDays.threshold} °C alarm` : `${r.thresholdDays.threshold}% policy limit`}`, `${r.thresholdDays.days} يوم بلغ ${m === 'top_oil' ? `حد الإنذار ${r.thresholdDays.threshold} °م` : `حد السياسة ${r.thresholdDays.threshold}%`}`))
    if (r.seasons) points.push(L(`Summer days averaged ${fmtValue(m, r.seasons.summerPerDay, 'en')} against ${fmtValue(m, r.seasons.winterPerDay, 'en')} in winter`, `بلغ متوسط أيام الصيف ${fmtValue(m, r.seasons.summerPerDay, 'ar')} مقابل ${fmtValue(m, r.seasons.winterPerDay, 'ar')} في الشتاء`))
    metrics.push({ label: L('Highest', 'الأعلى'), value: V(m, w.peak ?? 0), tone: 'warning' }, { label: L('Average daily peak', 'متوسط الذروة اليومية'), value: V(m, w.average ?? 0) })
  } else if (m === 'restoration_hours') {
    conclusion = L(
      `Over ${w.label.en}, supply was restored in an average of ${f1(w.average ?? 0)} h per incident for ${r.scope.en}${pk ? `; the longest ${unitWord.en} was ${pk.label.en} at ${f1(pk.value ?? 0)} h` : ''}.`,
      `خلال ${w.label.ar}، أعيدت التغذية في ${r.scope.ar} خلال ${f1(w.average ?? 0)} ساعة في المتوسط لكل حادث${pk ? `؛ وأطول ${unitWord.ar} كان ${pk.label.ar} بمتوسط ${f1(pk.value ?? 0)} ساعة` : ''}.`,
    )
    metrics.push({ label: L('Average restoration', 'متوسط الاستعادة'), value: V(m, w.average ?? 0) })
  } else {
    const extra = m === 'incidents' && r.secondTotal !== undefined ? L(`, interrupting ${n0(r.secondTotal)} connections in total`, `، وانقطعت بسببها التغذية عن ${n0(r.secondTotal)} توصيلة`) : L('', '')
    const isDay = r.granularity === 'day'
    conclusion = L(
      `Over ${w.label.en}, ${r.scope.en === 'the network' ? 'the network' : r.scope.en} recorded ${fmtValue(m, w.total ?? 0, 'en')} ${lab.en}${extra.en}. ${pk && (pk.value ?? 0) > 0 ? `The busiest ${unitWord.en} was ${pk.label.en} with ${fmtValue(m, pk.value ?? 0, 'en')}${isDay ? '' : ''}.` : ''}`.trim(),
      `خلال ${w.label.ar}، بلغ إجمالي ${lab.ar} في ${r.scope.ar} ${fmtValue(m, w.total ?? 0, 'ar')}${extra.ar}. ${pk && (pk.value ?? 0) > 0 ? `وكان أعلى ${unitWord.ar} ${pk.label.ar} بقيمة ${fmtValue(m, pk.value ?? 0, 'ar')}.` : ''}`.trim(),
    )
    for (const x of r.topCauses ?? []) points.push(L(`${cap(x.label.en)}: ${x.value}`, `${x.label.ar}: ${x.value}`))
    if (r.seasons) points.push(L(`Summer days averaged ${f1(r.seasons.summerPerDay)} a day against ${f1(r.seasons.winterPerDay)} in winter`, `بلغ متوسط أيام الصيف ${f1(r.seasons.summerPerDay)} يومياً مقابل ${f1(r.seasons.winterPerDay)} في الشتاء`))
    metrics.push({ label: L('Total', 'الإجمالي'), value: V(m, w.total ?? 0) })
    if (w.perDay !== undefined) metrics.push({ label: L('Per day', 'يومياً'), value: f1(w.perDay) })
    if (m === 'incidents' && r.secondTotal !== undefined) metrics.push({ label: L('Connections interrupted', 'توصيلات انقطعت'), value: n0(r.secondTotal), tone: 'warning' })
  }

  if (r.today !== undefined && r.sameMonthAverage !== undefined && r.monthName && m !== 'restoration_hours') {
    const above = (r.sameMonthDiff ?? 0) >= 0
    const isPeak = META[m].kind === 'peak'
    const diff = Math.abs(r.sameMonthDiff ?? 0)
    points.push(
      isPeak
        ? L(
            `Today's ${fmtValue(m, r.today, 'en')} is ${fmtValue(m, diff, 'en').replace('%', ' points')} ${above ? 'above' : 'below'} the ${r.monthName.en} average daily peak of ${fmtValue(m, r.sameMonthAverage, 'en')} in this history`,
            `قيمة اليوم ${fmtValue(m, r.today, 'ar')} ${above ? 'أعلى' : 'أقل'} بمقدار ${fmtValue(m, diff, 'ar')} من متوسط ذروة ${r.monthName.ar} البالغ ${fmtValue(m, r.sameMonthAverage, 'ar')} في هذا السجل`,
          )
        : L(
            `Today has ${fmtValue(m, r.today, 'en')} against the ${r.monthName.en} average of ${f1(r.sameMonthAverage)} a day`,
            `اليوم ${fmtValue(m, r.today, 'ar')} مقابل متوسط ${f1(r.sameMonthAverage)} يومياً في ${r.monthName.ar}`,
          ),
    )
  }
  if (r.clipped) points.push(L(`I hold 12 months of history, so this starts on ${r.earliest.en}`, `أحتفظ بسجل 12 شهراً، لذا يبدأ هذا من ${r.earliest.ar}`))
  return { conclusion, points, metrics }
}

export function answerHistory(a: FamilyArgs): ExpertAnswer {
  const ask = resolveHistAsk(a.slots, a.ctx, a.previous)
  const r = runHistory(ask, a.ctx)
  const { conclusion, points, metrics } = describe(r)
  const show = a.intent === 'visualize'
  return {
    intent: a.intent,
    conclusion,
    points,
    metrics,
    actions: [],
    chart: show ? chartFor(ask, r) : undefined,
    basis: a.basis,
    memory: a.mem({
      hist: ask,
      substationId: ask.filter.substationId ?? (ask.filter.transformerId ? IDX.transformer.get(ask.filter.transformerId)!.substationId : a.previous?.substationId),
      transformerId: ask.filter.transformerId,
      regionId: ask.filter.regionId,
    }),
  }
}

/** The figures a history answer is built from, as the matching model tool would return them. */
export function historyEvidence(slots: Slots, ctx: ExpertContext, previous?: ExpertTurnMemory): HistResult {
  return runHistory(resolveHistAsk(slots, ctx, previous), ctx)
}

export { CAUSE_LABEL }
