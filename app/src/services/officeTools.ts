import { TODAY, causeMix, lastDays, officeOptions, opDay, perThousand, rankedDepartments, rankedOffices, rankedRegions, repeatFeeders, substationConditions, type Place, type RankBy, type Win } from '../data/synthetic/day'
import { OP_CAUSES, OP_CAUSE_LABEL, minutesOff, type OpCause } from '../data/synthetic/events'
import { OFFICES } from '../data/synthetic/org'
import { formatTime } from '../domain/time'
import type { ExpertRequest } from './expert'
import { findPlaces, resolve } from './officePlaces'
import type { ToolSchema } from './llmTools'

const fn = (name: string, description: string, properties: Record<string, unknown> = {}, required?: string[]): ToolSchema => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } },
})
const daysArg = { days: { type: 'number', description: 'Days ending today, 1 to 365; 1 is today only (default).' } }
const winOf = (v: unknown): Win => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(365, Math.max(1, v))) : 1
  return n === 1 ? TODAY : lastDays(n)
}

export const OFFICE_TOOLS: ToolSchema[] = [
  fn('get_office', 'One office, department or region: customers served, outages, feeders and substations, customers interrupted, customer-minutes, customers still off, leading causes, repeat feeders, substation insulator condition and costed insulator options.', { name: { type: 'string', description: 'Office, department or region name, e.g. Al Khobar, Riyadh North, Dammam, Eastern.' }, ...daysArg }, ['name']),
  fn('list_outage_events', 'Individual feeder outages, newest first: office, substation, feeder, start time (Asia/Riyadh), minutes off, customers and recorded cause.', { name: { type: 'string', description: 'Office, department or region; omit for national.' }, cause: { type: 'string', enum: OP_CAUSES }, ...daysArg, limit: { type: 'number', description: 'Rows, 1 to 40 (default 15).' } }),
  fn('rank_offices', 'Offices, departments or regions ranked by outages, customers interrupted or customer-minutes.', { by: { type: 'string', enum: ['outages', 'customers', 'minutes'] }, level: { type: 'string', enum: ['office', 'department', 'region'] }, ...daysArg, limit: { type: 'number', description: 'Rows, 1 to 20 (default 8).' } }),
]

const summary = (p: Place, l: 'en' | 'ar') => ({
  name: p.name[l],
  level: p.level,
  customersServed: p.customers,
  outages: p.tally.outages,
  feeders: p.tally.feeders,
  substations: p.tally.substations,
  customersInterrupted: p.tally.customers,
  customerMinutes: Math.round(p.tally.customerMinutes),
  customersStillOff: p.tally.customersOff,
  feedersStillOff: p.tally.ongoing,
  interruptionsPer1000Customers: Math.round(perThousand(p) * 100) / 100,
})

export function runOfficeTool(name: string, args: Record<string, unknown>, req: ExpertRequest): unknown {
  if (!['get_office', 'list_outage_events', 'rank_offices'].includes(name)) return undefined
  const l = req.locale
  const D = opDay(req.context.clockMs)
  const w = winOf(args.days)
  const ref = typeof args.name === 'string' ? findPlaces(args.name)[0] : undefined
  if (name !== 'rank_offices' && typeof args.name === 'string' && !ref) return { error: `Unknown place ${args.name}`, offices: OFFICES.length }
  if (name === 'get_office') {
    if (!ref) return { error: 'Name an office, department or region.' }
    const p = resolve(D, w, ref!)
    const m30 = resolve(D, lastDays(30), ref!)
    const officeId = p.level === 'office' ? p.offices[0].id : undefined
    const opts = officeId ? officeOptions(D, officeId) : undefined
    return {
      ...summary(p, l),
      window: w.to === 0 ? `today to ${formatTime(D.clockMs, l)}` : `last ${w.to + 1} days`,
      causesLast30Days: causeMix(m30.events).map((c) => ({ cause: OP_CAUSE_LABEL[c.cause][l], outages: c.outages })),
      repeatFeedersLast30Days: repeatFeeders(m30.events).slice(0, 6),
      substations: officeId ? substationConditions(D, officeId).slice(0, 6) : undefined,
      options: opts && { saltOutagesLast12Months: opts.saltOutages12m, options: opts.options.map((o) => ({ id: o.id, name: o.name[l], costSarM: o.costSarM, scope: o.scope[l] })), plans: opts.plans },
      note: 'Operating measures from the outage records; not SAIDI/SAIFI and not a failure probability.',
    }
  }
  if (name === 'list_outage_events') {
    const p = ref ? resolve(D, w, ref) : undefined
    const cause = OP_CAUSES.includes(args.cause as OpCause) ? (args.cause as OpCause) : undefined
    const events = (p ? p.events : D.events.filter((e) => e.day >= w.from && e.day <= w.to)).filter((e) => !cause || e.cause === cause)
    const limit = Math.min(40, Math.max(1, Number(args.limit) || 15))
    return {
      total: events.length,
      events: [...events]
        .sort((a, b) => b.startMs - a.startMs)
        .slice(0, limit)
        .map((e) => ({ office: OFFICES.find((o) => o.id === e.officeId)!.office, substation: e.substationId, feeder: e.feederId, start: formatTime(e.startMs, l), minutesOff: minutesOff(e, D.clockMs), stillOff: e.endMs === undefined, customers: e.customers, cause: OP_CAUSE_LABEL[e.cause][l] })),
    }
  }
  const by: RankBy = args.by === 'customers' || args.by === 'minutes' ? args.by : 'outages'
  const list = args.level === 'region' ? rankedRegions(D, w, by) : args.level === 'department' ? rankedDepartments(D, w, by) : rankedOffices(D, w, by)
  return { by, rows: list.slice(0, Math.min(20, Math.max(1, Number(args.limit) || 8))).map((p) => summary(p, l)) }
}
