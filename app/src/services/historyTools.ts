import { SNAPSHOT } from '../data/snapshot'
import { HISTORY_DAYS, METRIC_DOMAIN, type BreakdownBy, type Granularity, type HistMetric } from '../domain/history'
import { IDX } from '../domain/network'
import type { Bilingual, Locale } from '../domain/types'
import type { ExpertRequest } from './expert'
import { HISTORY_TOOL, METRIC_UNIT, resolveHistAsk, runHistory, type HistAsk } from './historyAnswers'
import { parseSlots } from './nlu'

export const HIST_TOOL_METRICS: Record<string, HistMetric[]> = {
  get_outage_history: ['incidents', 'connections', 'restoration_hours'],
  get_asset_history: ['top_oil', 'loading', 'health', 'trips', 'dga'],
  get_customer_history: ['connections', 'customer_hours', 'facility_events', 'restoration_hours'],
  get_budget_history: ['spend', 'actions'],
  get_demand_history: ['demand'],
}

/** The history query the question itself asks, before any tool arguments. */
export function historyAskFor(req: ExpertRequest): HistAsk {
  return resolveHistAsk(parseSlots(req.question, req.context.clockMs), req.context, req.previous)
}

const isBilingual = (v: unknown): v is Bilingual => !!v && typeof v === 'object' && 'en' in v && 'ar' in v && Object.keys(v).length === 2

function localise(v: unknown, l: Locale): unknown {
  if (isBilingual(v)) return v[l]
  if (Array.isArray(v)) return v.map((x) => localise(x, l))
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, localise(x, l)]))
  return v
}

const GROUPS: Record<string, Granularity | BreakdownBy> = { day: 'day', week: 'week', month: 'month', cause: 'cause', region: 'region', substation: 'substation', transformer: 'transformer' }

export function runHistoryTool(name: string, args: Record<string, unknown>, req: ExpertRequest): unknown {
  const metrics = HIST_TOOL_METRICS[name]
  const base = historyAskFor(req)
  const ask: HistAsk = { ...base, filter: { ...base.filter } }
  const wanted = typeof args.metric === 'string' ? (args.metric as HistMetric) : undefined
  if (wanted && metrics.includes(wanted)) ask.metric = wanted
  else if (!metrics.includes(ask.metric)) ask.metric = metrics[0]
  if (METRIC_DOMAIN[ask.metric] !== METRIC_DOMAIN[base.metric]) [ask.filter, ask.among] = [{}, undefined]
  if (typeof args.days === 'number' && Number.isFinite(args.days)) {
    const days = Math.min(HISTORY_DAYS, Math.max(1, Math.round(args.days)))
    ask.windows = [{ from: days - 1, to: 0, label: { en: `the last ${days} days`, ar: `آخر ${days} يوماً` } }]
    ask.today = false
    ask.clipped = args.days > HISTORY_DAYS
  } else if (typeof args.period === 'string' && args.period.trim()) {
    const h = parseSlots(args.period, req.context.clockMs).hist
    if (h?.beyond && !h.windows.length) return { error: 'Only 12 months of reference history are held.', earliestDay: HISTORY_DAYS - 1 }
    if (h?.windows.length) [ask.windows, ask.today, ask.clipped] = [h.windows, false, h.beyond]
    else if (h?.today) ask.today = true
  }
  const g = typeof args.group_by === 'string' ? GROUPS[args.group_by] : undefined
  if (g === 'day' || g === 'week' || g === 'month') [ask.granularity, ask.by] = [g, undefined]
  else if (g) ask.by = g
  for (const [key, field] of [['region_id', 'regionId'], ['substation_id', 'substationId'], ['transformer_id', 'transformerId']] as const) {
    const id = args[key]
    if (typeof id !== 'string' || !id) continue
    const known = key === 'region_id' ? SNAPSHOT.regions.some((r) => r.id === id) : key === 'substation_id' ? IDX.substation.has(id) : IDX.transformer.has(id)
    if (!known) return { error: `Unknown ${key.replace('_id', '')} ${id}` }
    ask.filter = { [field]: id }
    ask.among = undefined
  }
  const r = runHistory(ask, req.context)
  return {
    source: 'Reference history, 12 months (daily); today comes from the live operating snapshot.',
    tool: HISTORY_TOOL[METRIC_DOMAIN[ask.metric]],
    unit: METRIC_UNIT[ask.metric].trim() || 'count',
    ...(localise(r, req.locale) as object),
  }
}
