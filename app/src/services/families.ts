import { SNAPSHOT } from '../data/snapshot'
import { facilityStatus, interruptedCustomers, isIncidentActive, regionSummaries, unservedLoad } from '../domain/analytics'
import { IDX, activeInterruptions, feederStatus, policyLimitMva, substationCondition, telemetryAt, telemetrySeries, transformerState, type SubstationStatus } from '../domain/network'
import { HOUR, formatIsoDate, formatTime, toMs } from '../domain/time'
import type { Bilingual, KeyValue, Transformer } from '../domain/types'
import type { ExpertAnswer, ExpertContext, ExpertTurnMemory, Intent } from './expert'
import type { Metric, Slots } from './nlu'

const L = (en: string, ar: string): Bilingual => ({ en, ar })
const n0 = (v: number) => Math.round(v).toLocaleString('en-US')
const r1 = (v: number) => (Math.round(v * 10) / 10).toFixed(1)
const SUB = (id: string) => IDX.substation.get(id)!
const REG = (id: string) => SNAPSHOT.regions.find((r) => r.id === id)!

export const STATUS_LABEL: Record<SubstationStatus, Bilingual> = {
  outage: L('outage', 'انقطاع'),
  constrained: L('constrained', 'مقيدة'),
  elevated: L('elevated', 'مرتفعة'),
  normal: L('normal', 'طبيعية'),
}
const DGA_LABEL = { normal: L('normal', 'طبيعي'), caution: L('caution', 'تحذير'), alert: L('alert', 'إنذار') }
const METRIC_LABEL: Record<Metric, Bilingual> = {
  loading: L('loading', 'التحميل'),
  top_oil: L('top-oil temperature', 'حرارة الزيت العلوي'),
  customers: L('interrupted connections', 'التوصيلات المنقطعة'),
  unserved: L('unserved load', 'الحمل غير المخدوم'),
  health: L('health index (heuristic)', 'مؤشر الصحة (تقديري)'),
  reserve: L('regional reserve', 'الاحتياطي الإقليمي'),
  incidents: L('active incidents', 'الحوادث النشطة'),
  feeders: L('interrupted feeders', 'المغذيات المنقطعة'),
}

export type Mem = (e?: Partial<ExpertTurnMemory>) => ExpertTurnMemory
export interface FamilyArgs {
  intent: Intent
  question: string
  ctx: ExpertContext
  slots: Slots
  previous?: ExpertTurnMemory
  basis: Bilingual
  mem: Mem
}

const inService = (tx: Transformer, ms: number) => transformerState(tx, ms) === 'in_service'
const fmtVal = (m: Metric, v: number) =>
  m === 'loading' ? `${r1(v)}%` : m === 'top_oil' ? `${r1(v)} °C` : m === 'health' ? `${Math.round(v)}/100` : m === 'reserve' ? `${r1(v)}%` : m === 'unserved' ? `${r1(v)} MW` : n0(v)

/** Substation in focus: named, then a transformer's, then the workspace, then the conversation. */
export function focusSubstation(a: Pick<FamilyArgs, 'slots' | 'ctx' | 'previous'>) {
  const tx = a.slots.transformerIds[0] ?? a.previous?.transformerId
  return (
    a.slots.substationIds[0] ??
    (a.slots.transformerIds[0] ? IDX.transformer.get(a.slots.transformerIds[0])!.substationId : undefined) ??
    a.ctx.substationId ??
    a.previous?.substationId ??
    (tx ? IDX.transformer.get(tx)!.substationId : undefined) ??
    (a.slots.transformerLetter ? leadIncidentSubstation(a.ctx.clockMs) : undefined)
  )
}

/** Substation of the most severe active incident, the default subject when none is named. */
export function leadIncidentSubstation(ms: number) {
  const rank = { critical: 3, major: 2, minor: 1 }
  return SNAPSHOT.incidents.filter((i) => isIncidentActive(i, ms)).sort((x, y) => rank[y.severity] - rank[x.severity])[0]?.substationId
}

/** Transformers the question is about, resolving "transformer B" against the substation in focus. */
export function focusTransformers(a: Pick<FamilyArgs, 'slots' | 'ctx' | 'previous'>): string[] {
  if (a.slots.transformerIds.length) return a.slots.transformerIds
  const ssId = focusSubstation(a)
  if (a.slots.transformerLetter && ssId) {
    const id = `${ssId.replace('SS-', 'TX-')}-${a.slots.transformerLetter}`
    if (IDX.transformer.has(id)) return [id]
  }
  if (a.previous?.transformerId && !a.slots.substationIds.length) return [a.previous.transformerId]
  return ssId ? SUB(ssId).transformerIds : []
}

function substationValue(id: string, m: Metric, ms: number) {
  const c = substationCondition(id, ms)
  switch (m) {
    case 'top_oil':
      return Math.max(0, ...SUB(id).transformerIds.map((t) => IDX.transformer.get(t)!).filter((t) => inService(t, ms)).map((t) => telemetryAt(t.id, ms).topOilC))
    case 'health':
      return c.healthIndex
    case 'customers':
      return interruptedCustomers(ms, { substationId: id }).connections
    case 'unserved':
      return unservedLoad(ms, { substationId: id }).mw
    case 'feeders':
      return c.interruptedFeeders
    case 'incidents':
      return SNAPSHOT.incidents.filter((i) => i.substationId === id && isIncidentActive(i, ms)).length
    default:
      return c.maxLoadPct
  }
}

function regionValue(id: string, m: Metric, ms: number) {
  const r = regionSummaries(ms).find((x) => x.regionId === id)!
  switch (m) {
    case 'reserve':
      return r.reservePct
    case 'incidents':
      return r.activeIncidents
    case 'unserved':
      return unservedLoad(ms, { regionId: id }).mw
    case 'loading':
    case 'top_oil':
    case 'health':
      return Math.max(0, ...SNAPSHOT.substations.filter((s) => s.regionId === id).map((s) => substationValue(s.id, m, ms)))
    default:
      return r.interrupted
  }
}

function feederCustomers(fid: string, ms: number) {
  const f = IDX.feeder.get(fid)!
  const st = feederStatus(fid, ms)
  const total = f.customerGroupIds.reduce((a, g) => a + IDX.group.get(g)!.connections, 0)
  const outGroups = new Set(activeInterruptions(ms).filter((r) => r.feederId === fid).map((r) => r.customerGroupId))
  const out = [...outGroups].reduce((a, g) => a + IDX.group.get(g)!.connections, 0)
  return { st, total, out }
}

// ---------------------------------------------------------------- rank

export function answerRank(a: FamilyArgs): ExpertAnswer {
  const { slots, ctx } = a
  const ms = ctx.clockMs
  const grouping = slots.grouping === 'region' || slots.metric === 'reserve' ? 'region' : slots.grouping === 'transformer' ? 'transformer' : slots.grouping === 'feeder' ? 'feeder' : 'substation'
  const metric: Metric = slots.metric ?? (grouping === 'region' || grouping === 'feeder' ? 'customers' : 'loading')
  const regionId = slots.regionIds[0]
  const worstMeansLow = metric === 'health' || metric === 'reserve'
  const wantsWorst = /worst|اسوا|الاسوا|weakest|اضعف/.test(slots.text)
  let high = slots.rank?.dir !== 'asc'
  if (worstMeansLow && wantsWorst) high = false
  const n = slots.rank?.explicitN ? slots.rank.n : grouping === 'region' ? 3 : 3

  let rows: { id: string; name: Bilingual; value: number; note?: Bilingual }[] = []
  if (grouping === 'region') {
    rows = SNAPSHOT.regions.map((r) => ({ id: r.id, name: r.name, value: regionValue(r.id, metric, ms) }))
  } else if (grouping === 'transformer') {
    const txs = SNAPSHOT.transformers.filter((t) => (!regionId || SUB(t.substationId).regionId === regionId) && inService(t, ms))
    rows = txs.map((t) => {
      const tel = telemetryAt(t.id, ms)
      return { id: t.id, name: L(t.id, t.id), value: metric === 'top_oil' ? tel.topOilC : tel.loadPct, note: L(SUB(t.substationId).name.en, SUB(t.substationId).name.ar) }
    })
  } else if (grouping === 'feeder') {
    const feeders = SNAPSHOT.feeders.filter((f) => !regionId || SUB(f.substationId).regionId === regionId)
    rows = feeders.map((f) => {
      const fc = feederCustomers(f.id, ms)
      const value = metric === 'loading' ? f.loadMw : fc.out
      return { id: f.id, name: L(f.id, f.id), value, note: L(SUB(f.substationId).name.en, SUB(f.substationId).name.ar) }
    })
  } else {
    rows = SNAPSHOT.substations.filter((s) => !regionId || s.regionId === regionId).map((s) => ({ id: s.id, name: s.name, value: substationValue(s.id, metric, ms) }))
  }
  rows.sort((x, y) => (high ? y.value - x.value : x.value - y.value))
  const meaningful = metric === 'customers' || metric === 'unserved' || metric === 'feeders' || metric === 'incidents' ? rows.filter((r) => r.value > 0) : rows
  const top = (meaningful.length ? meaningful : rows).slice(0, n)
  const where = regionId ? L(` in ${REG(regionId).name.en}`, ` في ${REG(regionId).name.ar}`) : L(' nationally', ' على المستوى الوطني')
  const kind = { region: L('region', 'المنطقة'), transformer: L('transformer', 'المحول'), feeder: L('feeder', 'المغذي'), substation: L('substation', 'المحطة') }[grouping]
  const kinds = { region: L('regions', 'المناطق'), transformer: L('transformers', 'المحولات'), feeder: L('feeders', 'المغذيات'), substation: L('substations', 'المحطات') }[grouping]
  const first = top[0]
  const label = METRIC_LABEL[metric]
  const dirEn = high ? 'highest' : 'lowest'
  const dirAr = high ? 'الأعلى' : 'الأدنى'
  const unit = (v: number) => (grouping === 'feeder' && metric === 'loading' ? `${r1(v)} MW` : fmtVal(metric, v))
  if (!first || (meaningful.length === 0 && (metric === 'customers' || metric === 'unserved'))) {
    return {
      intent: 'rank',
      conclusion: L(`No ${kinds.en}${where.en} currently show any ${label.en}.`, `لا توجد ${kinds.ar}${where.ar} تسجل ${label.ar} حالياً.`),
      points: [],
      metrics: [],
      actions: [],
      basis: a.basis,
      memory: a.mem({ regionId }),
    }
  }
  const items = top.map((r, i) => L(`${i + 1}. ${r.name.en}${r.note ? ` (${r.note.en})` : ''}: ${unit(r.value)}`, `${i + 1}. ${r.name.ar}${r.note ? ` (${r.note.ar})` : ''}: ${unit(r.value)}`))
  return {
    intent: 'rank',
    conclusion:
      top.length === 1
        ? L(`${first.name.en} has the ${dirEn} ${label.en}${where.en}: ${unit(first.value)}.`, `${first.name.ar} صاحبة ${label.ar} ${dirAr}${where.ar}: ${unit(first.value)}.`)
        : L(
            `By ${label.en}${where.en}, the ${dirEn} ${top.length} ${kinds.en} are led by ${first.name.en} at ${unit(first.value)}.`,
            `حسب ${label.ar}${where.ar}، تتصدر ${first.name.ar} ${kinds.ar} الـ${top.length} ${dirAr} بقيمة ${unit(first.value)}.`,
          ),
    points: top.length > 1 ? items : [],
    metrics: grouping === 'feeder' && metric === 'loading' ? [{ label: L('Basis', 'الأساس'), value: L('Feeder demand in MW at the declared 0.95 power factor', 'طلب المغذي بالميجاواط عند معامل قدرة 0.95 المعلن') }] : [],
    actions:
      grouping === 'substation'
        ? [{ kind: 'open_substation', substationId: first.id, label: L(`Open ${first.name.en}`, `فتح ${first.name.ar}`) }]
        : grouping === 'region'
          ? [{ kind: 'focus_region', regionId: first.id, label: L(`Focus ${first.name.en}`, `التركيز على ${first.name.ar}`) }]
          : [],
    basis: a.basis,
    memory: a.mem({
      substationId: grouping === 'substation' ? first.id : grouping === 'transformer' || grouping === 'feeder' ? IDX.transformer.get(first.id)?.substationId ?? IDX.feeder.get(first.id)?.substationId : a.previous?.substationId,
      transformerId: grouping === 'transformer' ? first.id : undefined,
      regionId: grouping === 'region' ? first.id : regionId,
      ranked: top.map((r) => r.id),
      kind: kind.en,
    }),
  }
}

// ---------------------------------------------------------------- compare

export function answerCompare(a: FamilyArgs): ExpertAnswer {
  const { slots, ctx } = a
  const ms = ctx.clockMs
  if (slots.transformerIds.length >= 2) {
    const rows = slots.transformerIds.slice(0, 3).map((id) => {
      const tx = IDX.transformer.get(id)!
      const tel = telemetryAt(id, ms)
      const st = transformerState(tx, ms)
      return { id, tx, tel, st }
    })
    const live = rows.filter((r) => r.st === 'in_service').sort((x, y) => y.tel.loadPct - x.tel.loadPct)
    const lead = live[0]
    return {
      intent: 'compare',
      conclusion: lead
        ? L(`${lead.id} is the more stressed of the two, at ${r1(lead.tel.loadPct)}% loading and ${r1(lead.tel.topOilC)} °C top-oil.`, `${lead.id} هو الأكثر إجهاداً، بتحميل ${r1(lead.tel.loadPct)}% وحرارة زيت ${r1(lead.tel.topOilC)} °م.`)
        : L('Neither transformer is in service.', 'لا يعمل أي من المحولين.'),
      points: rows.map((r) =>
        r.st === 'in_service'
          ? L(`${r.id}: ${r1(r.tel.loadMva)} of ${r.tx.ratingMva} MVA (${r1(r.tel.loadPct)}%), top-oil ${r1(r.tel.topOilC)} °C (alarm ${r.tx.topOilAlarmC} °C), DGA ${DGA_LABEL[r.tx.dga].en}`, `${r.id}: ${r1(r.tel.loadMva)} من ${r.tx.ratingMva} م.ف.أ (${r1(r.tel.loadPct)}%)، حرارة الزيت ${r1(r.tel.topOilC)} °م (الإنذار ${r.tx.topOilAlarmC} °م)، تحليل الغازات ${DGA_LABEL[r.tx.dga].ar}`)
          : L(`${r.id}: ${r.st === 'tripped' ? 'tripped' : 'planned outage'}`, `${r.id}: ${r.st === 'tripped' ? 'مفصول' : 'صيانة مخططة'}`),
      ),
      metrics: [],
      actions: [],
      basis: a.basis,
      memory: a.mem({ transformerId: lead?.id }),
    }
  }
  const useRegions = slots.regionIds.length >= 2 || (slots.regionIds.length >= 1 && slots.substationIds.length === 0)
  if (useRegions) {
    const ids = slots.regionIds.length >= 2 ? slots.regionIds.slice(0, 3) : [slots.regionIds[0], ctx.regionId && ctx.regionId !== slots.regionIds[0] ? ctx.regionId : slots.regionIds[0] === 'riyadh' ? 'makkah' : 'riyadh']
    const sums = regionSummaries(ms)
    const rows = ids.map((id) => ({ r: REG(id), s: sums.find((x) => x.regionId === id)! }))
    const worse = rows.slice().sort((x, y) => y.s.interrupted - x.s.interrupted || x.s.reservePct - y.s.reservePct)[0]
    const tighter = rows.slice().sort((x, y) => x.s.reservePct - y.s.reservePct)[0]
    return {
      intent: 'compare',
      conclusion:
        worse.s.interrupted > 0
          ? L(
              `${worse.r.name.en} is under more pressure: ${n0(worse.s.interrupted)} interrupted connections${tighter === worse ? ` and the tighter reserve (${r1(worse.s.reservePct)}%)` : `, while ${tighter.r.name.en} has the tighter reserve (${r1(tighter.s.reservePct)}%)`}.`,
              `${worse.r.name.ar} تحت ضغط أكبر: ${n0(worse.s.interrupted)} توصيلة منقطعة${tighter === worse ? ` واحتياطي أضيق (${r1(worse.s.reservePct)}%)` : `، بينما لدى ${tighter.r.name.ar} احتياطي أضيق (${r1(tighter.s.reservePct)}%)`}.`,
            )
          : L(`Neither region has interrupted customers; ${tighter.r.name.en} has the tighter reserve at ${r1(tighter.s.reservePct)}%.`, `لا توجد انقطاعات في المنطقتين؛ احتياطي ${tighter.r.name.ar} أضيق عند ${r1(tighter.s.reservePct)}%.`),
      points: rows.map(({ r, s }) =>
        L(
          `${r.name.en}: ${n0(s.interrupted)} interrupted, ${s.activeIncidents} active incident(s), ${s.attention} substation(s) needing attention, reserve ${n0(s.reserveMw)} MW (${r1(s.reservePct)}%)`,
          `${r.name.ar}: ${n0(s.interrupted)} منقطعة، ${s.activeIncidents} حادث نشط، ${s.attention} محطة تحتاج انتباهاً، احتياطي ${n0(s.reserveMw)} ميجاواط (${r1(s.reservePct)}%)`,
        ),
      ),
      metrics: [],
      actions: [{ kind: 'focus_region', regionId: worse.r.id, label: L(`Focus ${worse.r.name.en}`, `التركيز على ${worse.r.name.ar}`) }],
      basis: a.basis,
      memory: a.mem({ regionId: worse.r.id, compared: ids }),
    }
  }
  const ids = slots.substationIds.length >= 2 ? slots.substationIds.slice(0, 3) : [slots.substationIds[0] ?? focusSubstation(a) ?? 'SS-RYD-247', a.previous?.substationId && a.previous.substationId !== slots.substationIds[0] ? a.previous.substationId : 'SS-JED-133']
  const rows = [...new Set(ids)].map((id) => ({ ss: SUB(id), c: substationCondition(id, ms), cust: interruptedCustomers(ms, { substationId: id }).connections }))
  const worse = rows.slice().sort((x, y) => y.cust - x.cust || y.c.maxLoadPct - x.c.maxLoadPct)[0]
  return {
    intent: 'compare',
    conclusion: L(
      `${worse.ss.name.en} is in the worse position: ${STATUS_LABEL[worse.c.status].en}, ${n0(worse.cust)} interrupted connections and ${r1(worse.c.maxLoadPct)}% peak transformer loading.`,
      `${worse.ss.name.ar} في وضع أسوأ: ${STATUS_LABEL[worse.c.status].ar}، ${n0(worse.cust)} توصيلة منقطعة وأقصى تحميل محولات ${r1(worse.c.maxLoadPct)}%.`,
    ),
    points: rows.map(({ ss, c, cust }) =>
      L(
        `${ss.name.en}: ${STATUS_LABEL[c.status].en}, ${c.interruptedFeeders} feeder(s) interrupted, ${n0(cust)} connections, max loading ${r1(c.maxLoadPct)}%, health index ${c.healthIndex}/100 (heuristic), ${c.nMinus1 ? 'N-1 secure' : 'not N-1 secure'}`,
        `${ss.name.ar}: ${STATUS_LABEL[c.status].ar}، ${c.interruptedFeeders} مغذٍ منقطع، ${n0(cust)} توصيلة، أقصى تحميل ${r1(c.maxLoadPct)}%، مؤشر الصحة ${c.healthIndex}/100 (تقديري)، ${c.nMinus1 ? 'آمنة وفق N-1' : 'غير آمنة وفق N-1'}`,
      ),
    ),
    metrics: [],
    actions: rows.slice(0, 2).map(({ ss }) => ({ kind: 'open_substation' as const, substationId: ss.id, label: L(`Open ${ss.name.en}`, `فتح ${ss.name.ar}`) })),
    basis: a.basis,
    memory: a.mem({ substationId: worse.ss.id, compared: rows.map((r) => r.ss.id) }),
  }
}

// ---------------------------------------------------------------- metric at a time

export function answerAtTime(a: FamilyArgs): ExpertAnswer {
  const { slots, ctx } = a
  const at = slots.atMs ?? ctx.clockMs
  const tEn = formatTime(at, 'en')
  const tAr = formatTime(at, 'ar')
  if (slots.metric === 'customers' && !slots.transformerIds.length && !slots.transformerLetter) {
    const scope = slots.substationIds[0] ? { substationId: slots.substationIds[0] } : slots.regionIds[0] ? { regionId: slots.regionIds[0] } : {}
    const then = interruptedCustomers(at, scope).connections
    const now = interruptedCustomers(ctx.clockMs, scope).connections
    return {
      intent: 'metric_at_time',
      conclusion: L(`At ${tEn}, ${n0(then)} connections were without supply; now ${n0(now)}.`, `الساعة ${tAr} كانت ${n0(then)} توصيلة دون تغذية؛ والآن ${n0(now)}.`),
      points: [],
      metrics: [
        { label: L(`Interrupted at ${formatTime(at, 'en', false)}`, `المنقطعة الساعة ${formatTime(at, 'ar', false)}`), value: n0(then) },
        { label: L('Interrupted now', 'المنقطعة الآن'), value: n0(now), tone: now > then ? 'critical' : 'neutral' },
      ],
      actions: [],
      basis: a.basis,
      memory: a.mem({ atMs: at }),
    }
  }
  const txIds = focusTransformers(a)
  if (!txIds.length) return answerRank({ ...a, slots: { ...slots, rank: { dir: 'desc', n: 3, explicitN: false } } })
  const rows = txIds.map((id) => {
    const tx = IDX.transformer.get(id)!
    return { tx, st: transformerState(tx, at), then: telemetryAt(id, at), now: telemetryAt(id, ctx.clockMs), stNow: transformerState(tx, ctx.clockMs) }
  })
  const pick = rows.find((r) => r.st === 'in_service') ?? rows[0]
  const wantOil = slots.metric === 'top_oil'
  const lead = pick.st !== 'in_service'
    ? L(`${pick.tx.id} was out of service at ${tEn} (${pick.st === 'tripped' ? 'tripped' : 'planned outage'}).`, `كان ${pick.tx.id} خارج الخدمة الساعة ${tAr} (${pick.st === 'tripped' ? 'مفصول' : 'صيانة مخططة'}).`)
    : wantOil
      ? L(`At ${tEn}, ${pick.tx.id} top-oil was ${r1(pick.then.topOilC)} °C, ${pick.then.topOilC >= pick.tx.topOilTripC ? 'at or above its trip setting' : pick.then.topOilC >= pick.tx.topOilAlarmC ? 'above its alarm setting' : 'below its alarm setting'} (alarm ${pick.tx.topOilAlarmC} °C, trip ${pick.tx.topOilTripC} °C).`, `الساعة ${tAr} كانت حرارة الزيت في ${pick.tx.id} ${r1(pick.then.topOilC)} °م، ${pick.then.topOilC >= pick.tx.topOilTripC ? 'عند حد الفصل أو أعلى' : pick.then.topOilC >= pick.tx.topOilAlarmC ? 'فوق حد الإنذار' : 'دون حد الإنذار'} (الإنذار ${pick.tx.topOilAlarmC} °م، الفصل ${pick.tx.topOilTripC} °م).`)
      : L(`At ${tEn}, ${pick.tx.id} carried ${r1(pick.then.loadMva)} MVA, ${r1(pick.then.loadPct)}% of its ${pick.tx.ratingMva} MVA rating.`, `الساعة ${tAr} حمل ${pick.tx.id} ${r1(pick.then.loadMva)} م.ف.أ، أي ${r1(pick.then.loadPct)}% من قدرته ${pick.tx.ratingMva} م.ف.أ.`)
  const points = rows.map((r) =>
    r.st === 'in_service'
      ? L(`${r.tx.id} at ${formatTime(at, 'en', false)}: ${r1(r.then.loadPct)}% loading, ${r1(r.then.topOilC)} °C top-oil, ambient ${r1(r.then.ambientC)} °C`, `${r.tx.id} الساعة ${formatTime(at, 'ar', false)}: تحميل ${r1(r.then.loadPct)}%، حرارة زيت ${r1(r.then.topOilC)} °م، حرارة محيطة ${r1(r.then.ambientC)} °م`)
      : L(`${r.tx.id} at ${formatTime(at, 'en', false)}: out of service`, `${r.tx.id} الساعة ${formatTime(at, 'ar', false)}: خارج الخدمة`),
  )
  if (pick.stNow === 'in_service' && at !== ctx.clockMs)
    points.push(L(`Now (${formatTime(ctx.clockMs, 'en', false)}): ${r1(pick.now.loadPct)}% loading, ${r1(pick.now.topOilC)} °C top-oil`, `الآن (${formatTime(ctx.clockMs, 'ar', false)}): تحميل ${r1(pick.now.loadPct)}%، حرارة زيت ${r1(pick.now.topOilC)} °م`))
  else if (pick.stNow !== 'in_service' && pick.st === 'in_service') points.push(L(`Now: ${pick.stNow === 'tripped' ? 'tripped' : 'out of service'}`, `الآن: ${pick.stNow === 'tripped' ? 'مفصول' : 'خارج الخدمة'}`))
  return {
    intent: 'metric_at_time',
    conclusion: lead,
    points: rows.length > 1 || at !== ctx.clockMs ? points : [],
    metrics: [],
    actions: [{ kind: 'open_substation', substationId: pick.tx.substationId, label: L('Open telemetry', 'فتح القياسات') }],
    basis: a.basis,
    memory: a.mem({ substationId: pick.tx.substationId, transformerId: pick.tx.id, atMs: at }),
  }
}

// ---------------------------------------------------------------- trend

export function answerTrend(a: FamilyArgs): ExpertAnswer {
  const { slots, ctx } = a
  const to = ctx.clockMs
  const from = slots.sinceMs ?? to - 2 * HOUR
  const hours = (to - from) / HOUR
  if (slots.metric === 'customers') {
    const scope = slots.substationIds[0] ? { substationId: slots.substationIds[0] } : slots.regionIds[0] ? { regionId: slots.regionIds[0] } : {}
    const then = interruptedCustomers(from, scope).connections
    const now = interruptedCustomers(to, scope).connections
    const dir = now > then ? L('rising', 'في ارتفاع') : now < then ? L('falling', 'في انخفاض') : L('unchanged', 'دون تغيير')
    return {
      intent: 'trend',
      conclusion: L(`Interrupted connections are ${dir.en}: ${n0(then)} at ${formatTime(from, 'en')} versus ${n0(now)} now.`, `التوصيلات المنقطعة ${dir.ar}: ${n0(then)} الساعة ${formatTime(from, 'ar')} مقابل ${n0(now)} الآن.`),
      points: [],
      metrics: [],
      actions: [],
      basis: a.basis,
      memory: a.mem(),
    }
  }
  const txIds = focusTransformers(a).filter((id) => inService(IDX.transformer.get(id)!, to))
  if (!txIds.length)
    return {
      intent: 'trend',
      conclusion: L('No transformer in service in that scope to trend.', 'لا يوجد محول في الخدمة ضمن هذا النطاق لعرض اتجاهه.'),
      points: [],
      metrics: [],
      actions: [],
      basis: a.basis,
      memory: a.mem(),
    }
  const rows = txIds.map((id) => {
    const tx = IDX.transformer.get(id)!
    const s = telemetrySeries(id).filter((p) => p.atMs >= from && p.atMs <= to)
    const first = s[0]
    const last = s[s.length - 1]
    const loadSlope = (last.loadPct - first.loadPct) / hours
    const oilSlope = (last.topOilC - first.topOilC) / hours
    const peak = s.reduce((m, p) => (p.topOilC > m.topOilC ? p : m), first)
    const toAlarm = oilSlope > 0.2 && last.topOilC < tx.topOilAlarmC ? (tx.topOilAlarmC - last.topOilC) / oilSlope : undefined
    return { tx, first, last, loadSlope, oilSlope, peak, toAlarm }
  })
  rows.sort((x, y) => y.oilSlope - x.oilSlope)
  const lead = rows[0]
  const word = (v: number, unitEn: string) => (Math.abs(v) < 0.3 ? L('stable', 'مستقر') : v > 0 ? L(`rising ${r1(v)} ${unitEn}/h`, `يرتفع ${r1(v)} ${unitEn === '%' ? '%' : '°م'}/ساعة`) : L(`falling ${r1(-v)} ${unitEn}/h`, `ينخفض ${r1(-v)} ${unitEn === '%' ? '%' : '°م'}/ساعة`))
  const metric = slots.metric === 'loading' ? 'loading' : 'top_oil'
  const main = metric === 'loading' ? word(lead.loadSlope, '%') : word(lead.oilSlope, '°C')
  return {
    intent: 'trend',
    conclusion: L(
      `Over the last ${r1(hours)} h, ${lead.tx.id} ${metric === 'loading' ? 'loading' : 'top-oil'} is ${main.en}: ${metric === 'loading' ? `${r1(lead.first.loadPct)}% to ${r1(lead.last.loadPct)}%` : `${r1(lead.first.topOilC)} °C to ${r1(lead.last.topOilC)} °C`}.`,
      `خلال آخر ${r1(hours)} ساعة، ${metric === 'loading' ? 'تحميل' : 'حرارة زيت'} ${lead.tx.id} ${main.ar}: ${metric === 'loading' ? `من ${r1(lead.first.loadPct)}% إلى ${r1(lead.last.loadPct)}%` : `من ${r1(lead.first.topOilC)} °م إلى ${r1(lead.last.topOilC)} °م`}.`,
    ),
    points: [
      ...rows.map((r) =>
        L(
          `${r.tx.id}: loading ${word(r.loadSlope, '%').en}, top-oil ${word(r.oilSlope, '°C').en}, peak ${r1(r.peak.topOilC)} °C at ${formatTime(r.peak.atMs, 'en', false)}`,
          `${r.tx.id}: التحميل ${word(r.loadSlope, '%').ar}، حرارة الزيت ${word(r.oilSlope, '°C').ar}، الذروة ${r1(r.peak.topOilC)} °م الساعة ${formatTime(r.peak.atMs, 'ar', false)}`,
        ),
      ),
      ...(lead.toAlarm !== undefined && lead.toAlarm < 6
        ? [L(`At this rate ${lead.tx.id} would reach its ${lead.tx.topOilAlarmC} °C alarm in about ${r1(lead.toAlarm)} h (linear extrapolation, not a forecast).`, `بهذا المعدل قد يصل ${lead.tx.id} إلى حد الإنذار ${lead.tx.topOilAlarmC} °م خلال نحو ${r1(lead.toAlarm)} ساعة (استقراء خطي وليس توقعاً).`)]
        : []),
    ],
    metrics: [],
    actions: [{ kind: 'open_substation', substationId: lead.tx.substationId, label: L('Open telemetry', 'فتح القياسات') }],
    basis: a.basis,
    memory: a.mem({ substationId: lead.tx.substationId, transformerId: lead.tx.id }),
  }
}

// ---------------------------------------------------------------- asset detail

export function answerAsset(a: FamilyArgs): ExpertAnswer {
  const { slots, ctx } = a
  const ms = ctx.clockMs
  const txId = slots.transformerIds[0] ?? (slots.transformerLetter ? focusTransformers(a)[0] : undefined)
  if (txId) {
    const tx = IDX.transformer.get(txId)!
    const st = transformerState(tx, ms)
    const tel = telemetryAt(txId, ms)
    const limit = policyLimitMva(tx)
    const ss = SUB(tx.substationId)
    const metrics: KeyValue[] = [
      { label: L('Rating', 'القدرة الاسمية'), value: `${tx.ratingMva} MVA` },
      { label: L('Age', 'العمر'), value: L(`${tx.ageYears} years`, `${tx.ageYears} سنة`) },
      { label: L('DGA', 'تحليل الغازات'), value: DGA_LABEL[tx.dga], tone: tx.dga === 'normal' ? 'positive' : 'warning' },
      { label: L('Maintenance overdue', 'تأخر الصيانة'), value: L(`${tx.maintenanceOverdueDays} days`, `${tx.maintenanceOverdueDays} يوماً`), tone: tx.maintenanceOverdueDays > 30 ? 'warning' : 'neutral' },
    ]
    return {
      intent: 'asset_detail',
      conclusion:
        st === 'in_service'
          ? L(
              `${tx.id} at ${ss.name.en} is in service at ${r1(tel.loadMva)} MVA (${r1(tel.loadPct)}% of nameplate, policy limit ${r1(limit)} MVA) with top-oil ${r1(tel.topOilC)} °C.`,
              `${tx.id} في ${ss.name.ar} يعمل بحمل ${r1(tel.loadMva)} م.ف.أ (${r1(tel.loadPct)}% من القدرة، حد السياسة ${r1(limit)} م.ف.أ) وحرارة زيت ${r1(tel.topOilC)} °م.`,
            )
          : L(`${tx.id} at ${ss.name.en} is ${st === 'tripped' ? `tripped since ${formatTime(tx.trippedAtUtc!, 'en')}` : 'out for planned maintenance'}.`, `${tx.id} في ${ss.name.ar} ${st === 'tripped' ? `مفصول منذ ${formatTime(tx.trippedAtUtc!, 'ar')}` : 'خارج الخدمة لصيانة مخططة'}.`),
      points: [
        L(`Alarm ${tx.topOilAlarmC} °C, trip ${tx.topOilTripC} °C`, `الإنذار ${tx.topOilAlarmC} °م، الفصل ${tx.topOilTripC} °م`),
        ...(tx.coolingFault && toMs(tx.coolingFault.fromUtc) <= ms ? [L(`Cooling degraded since ${formatTime(tx.coolingFault.fromUtc, 'en')}`, `تراجع التبريد منذ ${formatTime(tx.coolingFault.fromUtc, 'ar')}`)] : []),
        L(`DGA sampled ${formatTime(tx.dgaSampledAtUtc, 'en', false)} on ${formatIsoDate(tx.dgaSampledAtUtc)}`, `آخر عينة لتحليل الغازات ${formatIsoDate(tx.dgaSampledAtUtc)}`),
      ],
      metrics,
      actions: [{ kind: 'open_substation', substationId: ss.id, label: L(`Open ${ss.name.en}`, `فتح ${ss.name.ar}`) }],
      basis: a.basis,
      memory: a.mem({ substationId: ss.id, transformerId: tx.id }),
    }
  }
  const fid = slots.feederIds[0]
  if (fid) {
    const f = IDX.feeder.get(fid)!
    const fc = feederCustomers(fid, ms)
    const ties = SNAPSHOT.ties.filter((t) => t.fromFeederId === fid || t.toFeederId === fid)
    const facilities = SNAPSHOT.criticalFacilities.filter((c) => c.feederIds.includes(fid))
    const stL = { energised: L('energised', 'مغذى'), partial: L('partly interrupted', 'منقطع جزئياً'), interrupted: L('interrupted', 'منقطع') }[fc.st]
    return {
      intent: 'asset_detail',
      conclusion: L(
        `${fid} (${SUB(f.substationId).name.en}) is ${stL.en}. It serves ${n0(fc.total)} connections and carries ${r1(f.loadMw)} MW at a ${f.powerFactor} power factor.`,
        `${fid} (${SUB(f.substationId).name.ar}) ${stL.ar}. يخدم ${n0(fc.total)} توصيلة ويحمل ${r1(f.loadMw)} ميجاواط عند معامل قدرة ${f.powerFactor}.`,
      ),
      points: [
        ...ties.map((t) => {
          const other = t.fromFeederId === fid ? t.toFeederId : t.fromFeederId
          return L(`Normally-open tie ${t.id} to ${other} (${t.ratingMva} MVA)`, `ربط مفتوح عادةً ${t.id} إلى ${other} (${t.ratingMva} م.ف.أ)`)
        }),
        ...facilities.map((c) => L(`Supplies ${c.name.en}`, `يغذي ${c.name.ar}`)),
      ],
      metrics: [{ label: L('Cable rating', 'قدرة الكابل'), value: `${f.cableRatingMva} MVA` }],
      actions: [{ kind: 'open_substation', substationId: f.substationId, label: L('Open substation', 'فتح المحطة') }],
      basis: a.basis,
      memory: a.mem({ substationId: f.substationId }),
    }
  }
  const cfId = slots.facilityIds[0]
  if (cfId) {
    const fs = facilityStatus(cfId, ms)
    return {
      intent: 'asset_detail',
      conclusion: fs.onBackup
        ? L(`${fs.facility.name.en} has lost grid supply and is on backup, declared for ${fs.facility.backupHours} h.`, `فقدت ${fs.facility.name.ar} التغذية من الشبكة وتعمل على الاحتياطي المعلن لمدة ${fs.facility.backupHours} ساعة.`)
        : L(`${fs.facility.name.en} is supplied from the grid${fs.atRisk ? ', but a feeding substation is constrained' : ''}.`, `${fs.facility.name.ar} مغذاة من الشبكة${fs.atRisk ? '، لكن إحدى محطات التغذية مقيدة' : ''}.`),
      points: [L(`Fed by ${fs.facility.feederIds.join(', ')}; priority ${fs.facility.priority}`, `مغذاة من ${fs.facility.feederIds.join('، ')}؛ الأولوية ${fs.facility.priority}`)],
      metrics: [],
      actions: [],
      basis: a.basis,
      memory: a.mem(),
    }
  }
  const rid = slots.regionIds[0]
  if (rid) {
    const s = regionSummaries(ms).find((x) => x.regionId === rid)!
    const r = REG(rid)
    const subs = SNAPSHOT.substations.filter((x) => x.regionId === rid).map((x) => ({ x, c: substationCondition(x.id, ms) })).filter((y) => y.c.status !== 'normal')
    return {
      intent: 'asset_detail',
      conclusion:
        s.interrupted > 0
          ? L(`${r.name.en}: ${n0(s.interrupted)} connections interrupted across ${s.activeIncidents} active incident(s); reserve ${n0(s.reserveMw)} MW (${r1(s.reservePct)}%).`, `${r.name.ar}: ${n0(s.interrupted)} توصيلة منقطعة عبر ${s.activeIncidents} حادث نشط؛ الاحتياطي ${n0(s.reserveMw)} ميجاواط (${r1(s.reservePct)}%).`)
          : L(`${r.name.en} has no interrupted customers; reserve ${n0(s.reserveMw)} MW (${r1(s.reservePct)}%).`, `لا توجد انقطاعات في ${r.name.ar}؛ الاحتياطي ${n0(s.reserveMw)} ميجاواط (${r1(s.reservePct)}%).`),
      points: subs.map(({ x, c }) => L(`${x.name.en}: ${STATUS_LABEL[c.status].en} — ${c.reasons.map((q) => q.en).join('; ')}`, `${x.name.ar}: ${STATUS_LABEL[c.status].ar} — ${c.reasons.map((q) => q.ar).join('؛ ')}`)),
      metrics: [
        { label: L('Regional demand', 'الطلب الإقليمي'), value: `${n0(s.demandMw)} MW` },
        { label: L('Available capacity', 'السعة المتاحة'), value: `${n0(s.capacityMw)} MW` },
      ],
      actions: [{ kind: 'focus_region', regionId: rid, label: L(`Focus ${r.name.en}`, `التركيز على ${r.name.ar}`) }],
      basis: a.basis,
      memory: a.mem({ regionId: rid }),
      scopePatch: { regionId: rid },
    }
  }
  return answerRank({ ...a, slots: { ...slots, rank: { dir: 'desc', n: 3, explicitN: false } } })
}

// ---------------------------------------------------------------- count

export function answerCount(a: FamilyArgs): ExpertAnswer {
  const { slots, ctx } = a
  const ms = ctx.clockMs
  const rid = slots.regionIds[0]
  const where = rid ? L(` in ${REG(rid).name.en}`, ` في ${REG(rid).name.ar}`) : L('', '')
  const inRegion = (ssId: string) => !rid || SUB(ssId).regionId === rid
  if (slots.facilityCategory || slots.grouping === 'facility') {
    const all = SNAPSHOT.criticalFacilities.filter((c) => (!slots.facilityCategory || c.category === slots.facilityCategory) && inRegion(IDX.feeder.get(c.feederIds[0])!.substationId))
    const st = all.map((c) => facilityStatus(c.id, ms))
    const backup = st.filter((x) => x.onBackup)
    const risk = st.filter((x) => x.atRisk)
    const kindEn = slots.facilityCategory === 'hospital' ? 'hospitals' : slots.facilityCategory === 'water' ? 'water facilities' : slots.facilityCategory === 'clinic' ? 'clinics' : slots.facilityCategory === 'civil_defence' ? 'civil defence sites' : 'critical facilities'
    const kindAr = slots.facilityCategory === 'hospital' ? 'مستشفيات' : slots.facilityCategory === 'water' ? 'منشآت مياه' : slots.facilityCategory === 'clinic' ? 'عيادات' : slots.facilityCategory === 'civil_defence' ? 'مواقع دفاع مدني' : 'منشآت حرجة'
    return {
      intent: 'count',
      conclusion: L(`${backup.length} of ${all.length} registered ${kindEn}${where.en} are on backup supply; ${all.length - backup.length} are grid-supplied${risk.length ? `, ${risk.length} of them fed from a constrained substation` : ''}.`, `${backup.length} من ${all.length} ${kindAr} مسجلة${where.ar} على التغذية الاحتياطية؛ و${all.length - backup.length} مغذاة من الشبكة${risk.length ? `، منها ${risk.length} من محطة مقيدة` : ''}.`),
      points: st.map((x) => L(`${x.facility.name.en}: ${x.onBackup ? `on backup (${x.facility.backupHours} h declared)` : x.atRisk ? 'supplied, at risk' : 'supplied'}`, `${x.facility.name.ar}: ${x.onBackup ? `على الاحتياطي (${x.facility.backupHours} ساعة معلنة)` : x.atRisk ? 'مغذاة، معرضة للخطر' : 'مغذاة'}`)),
      metrics: [],
      actions: [],
      basis: a.basis,
      memory: a.mem(),
    }
  }
  if (slots.grouping === 'feeder') {
    const fs = SNAPSHOT.feeders.filter((f) => inRegion(f.substationId)).map((f) => ({ f, st: feederStatus(f.id, ms) }))
    const out = fs.filter((x) => x.st !== 'energised')
    return {
      intent: 'count',
      conclusion: L(`${out.length} of ${fs.length} feeders${where.en} are interrupted or partly interrupted.`, `${out.length} من ${fs.length} مغذياً${where.ar} منقطعة كلياً أو جزئياً.`),
      points: out.slice(0, 8).map((x) => L(`${x.f.id} (${SUB(x.f.substationId).name.en}): ${x.st}`, `${x.f.id} (${SUB(x.f.substationId).name.ar}): ${x.st === 'interrupted' ? 'منقطع' : 'منقطع جزئياً'}`)),
      metrics: [],
      actions: [],
      basis: a.basis,
      memory: a.mem(),
    }
  }
  if (slots.grouping === 'transformer') {
    const txs = SNAPSHOT.transformers.filter((t) => inRegion(t.substationId))
    const tripped = txs.filter((t) => transformerState(t, ms) === 'tripped')
    const planned = txs.filter((t) => transformerState(t, ms) === 'planned_outage')
    const over = txs.filter((t) => inService(t, ms) && telemetryAt(t.id, ms).loadPct >= t.policyLimitFraction * 100)
    return {
      intent: 'count',
      conclusion: L(`${txs.length} transformers${where.en}: ${tripped.length} tripped, ${planned.length} on planned outage, ${over.length} at or above the 90% policy limit.`, `${txs.length} محولاً${where.ar}: ${tripped.length} مفصول، ${planned.length} في صيانة مخططة، ${over.length} عند حد السياسة 90% أو أعلى.`),
      points: [...tripped, ...over].map((t) => L(`${t.id} (${SUB(t.substationId).name.en})`, `${t.id} (${SUB(t.substationId).name.ar})`)),
      metrics: [],
      actions: [],
      basis: a.basis,
      memory: a.mem(),
    }
  }
  if (slots.grouping === 'incident' || slots.metric === 'incidents') {
    const act = SNAPSHOT.incidents.filter((i) => inRegion(i.substationId) && isIncidentActive(i, ms))
    return {
      intent: 'count',
      conclusion: L(`${act.length} active incident(s)${where.en}.`, `${act.length} حادث نشط${where.ar}.`),
      points: act.map((i) => L(`${i.id}: ${i.title.en} (${i.severity})`, `${i.id}: ${i.title.ar}`)),
      metrics: [],
      actions: [],
      basis: a.basis,
      memory: a.mem(),
    }
  }
  const subs = SNAPSHOT.substations.filter((s) => inRegion(s.id)).map((s) => ({ s, c: substationCondition(s.id, ms) }))
  const by = (k: SubstationStatus) => subs.filter((x) => x.c.status === k).length
  return {
    intent: 'count',
    conclusion: L(`${subs.length} substations${where.en}: ${by('outage')} with an outage, ${by('constrained')} constrained, ${by('elevated')} elevated and ${by('normal')} normal.`, `${subs.length} محطة${where.ar}: ${by('outage')} بانقطاع، ${by('constrained')} مقيدة، ${by('elevated')} مرتفعة و${by('normal')} طبيعية.`),
    points: subs.filter((x) => x.c.status !== 'normal').map((x) => L(`${x.s.name.en}: ${STATUS_LABEL[x.c.status].en}`, `${x.s.name.ar}: ${STATUS_LABEL[x.c.status].ar}`)),
    metrics: [],
    actions: [],
    basis: a.basis,
    memory: a.mem(),
  }
}

// ---------------------------------------------------------------- clarify and limits

export function answerClarify(a: FamilyArgs): ExpertAnswer {
  const opts = a.slots.ambiguousSubstations.slice(0, 4).map(SUB)
  return {
    intent: 'clarify',
    conclusion: L(`Which one do you mean: ${opts.map((o) => o.name.en).join(' or ')}?`, `أي محطة تقصد: ${opts.map((o) => o.name.ar).join(' أو ')}؟`),
    points: [],
    metrics: [],
    actions: opts.map((o) => ({ kind: 'ask' as const, question: L(`${a.question.replace(/[?؟]\s*$/, '')} — ${o.name.en}`, `${a.question.replace(/[?؟]\s*$/, '')} — ${o.name.ar}`), label: o.name })),
    basis: a.basis,
    memory: a.previous ?? a.mem(),
  }
}

const LIMITS: Record<string, { why: Bilingual; nearest: Bilingual[]; expert?: Bilingual }> = {
  crews: {
    why: L('I have no crew, dispatch or work-order data, and I cannot send anyone. Field coordination needs Khalid, our Field Operations Expert, available on request.', 'لا تتوفر لدي بيانات الفرق أو الإرسال أو أوامر العمل، ولا يمكنني إرسال أحد. يحتاج التنسيق الميداني إلى خالد، خبير العمليات الميدانية، المتاح عند الطلب.'),
    nearest: [L('When will customers be restored?', 'متى تعود الخدمة للعملاء؟'), L('Compare options within SAR 5 million', 'قارن الخيارات ضمن 5 مليون ريال')],
  },
  billing: {
    why: L('Billing, tariffs and compensation are outside the operations snapshot I work from.', 'الفواتير والتعرفة والتعويضات خارج نطاق بيانات العمليات التي أعمل عليها.'),
    nearest: [L('Which customers are affected?', 'من هم العملاء المتأثرون؟'), L('Is the hospital supplied?', 'هل المستشفى مغذى بالكهرباء؟')],
  },
  reliability_index: {
    why: L('I do not report SAIDI or SAIFI: those are regulated indices calculated from the full customer base and official interruption records, which I do not hold. I can give interrupted connections and customer-hours over the last 12 months of reference history.', 'لا أقدم مؤشري SAIDI وSAIFI: فهما مؤشران تنظيميان يُحسبان من قاعدة العملاء الكاملة وسجلات الانقطاع الرسمية، وهي غير متوفرة لدي. يمكنني تقديم التوصيلات المنقطعة وساعات انقطاع العملاء خلال آخر 12 شهراً من السجل المرجعي.'),
    nearest: [L('Customer-hours over the last 12 months', 'ساعات انقطاع العملاء خلال آخر 12 شهراً'), L('Which region has the greatest outage impact?', 'أي منطقة لديها أكبر أثر للانقطاع؟')],
  },
  failure: {
    why: L('I do not give failure probabilities: there is no validated failure model behind these records. I can show which assets are most exposed today and which substations have the weakest condition.', 'لا أقدم احتمالات للعطل: لا يوجد نموذج أعطال معتمد خلف هذه السجلات. يمكنني أن أبيّن الأصول الأكثر تعرضاً اليوم والمحطات الأضعف حالة.'),
    nearest: [L('Which transformers are most heavily loaded?', 'أي المحولات الأعلى تحميلاً؟'), L('What is the condition of the Al Khobar substations?', 'ما حالة محطات الخبر؟')],
  },
  history_range: {
    why: L('I hold 12 months of daily reference history, so I cannot go further back or compare year on year. I can show the last 12 months or any window within them.', 'أحتفظ بسجل مرجعي يومي لمدة 12 شهراً، لذا لا يمكنني الرجوع أبعد من ذلك أو المقارنة سنة بسنة. يمكنني عرض آخر 12 شهراً أو أي فترة ضمنها.'),
    nearest: [L('Chart outages over the last 12 months', 'ارسم الانقطاعات خلال آخر 12 شهراً'), L('Compare summer and winter outages', 'قارن انقطاعات الصيف والشتاء')],
  },
  forecast: {
    why: L('I work on today’s operating snapshot and do not forecast future days. Mei, our Demand Forecasting Expert, is available on request. I can test a demand increase against today’s plan.', 'أعمل على بيانات تشغيل اليوم ولا أتوقع الأيام القادمة. مي، خبيرة توقع الطلب، متاحة عند الطلب. يمكنني اختبار زيادة في الطلب على خطة اليوم.'),
    nearest: [L('What if demand rises by 8%?', 'ماذا لو ارتفع الطلب 8%؟'), L('Is TX-RYD-247-B loading rising?', 'هل تحميل TX-RYD-247-B في ارتفاع؟')],
  },
  weather: {
    why: L('I have no weather feed. Ambient temperature in the transformer model follows the declared daily profile.', 'لا تتوفر لدي بيانات الطقس. تتبع الحرارة المحيطة في نموذج المحولات المنحنى اليومي المعلن.'),
    nearest: [L('What was TX-RYD-247-B top-oil at 13:00?', 'كم كانت حرارة زيت TX-RYD-247-B الساعة 13:00؟'), L('What is the risk of a second trip?', 'ما خطر حدوث فصل ثانٍ؟')],
  },
  unrelated: {
    why: L('That is outside grid operations, so I will leave it there.', 'هذا خارج نطاق عمليات الشبكة.'),
    nearest: [L('What should I be concerned about right now?', 'بماذا يجب أن أقلق الآن؟'), L('Which substations need attention?', 'أي المحطات تحتاج انتباهاً؟')],
  },
}

export function answerLimit(a: FamilyArgs): ExpertAnswer {
  const lim = LIMITS[a.slots.outOfScope ?? 'unrelated']
  return {
    intent: 'limit',
    conclusion: lim.why,
    points: [],
    metrics: [],
    actions: lim.nearest.map((q) => ({ kind: 'ask' as const, question: q, label: q })),
    basis: a.basis,
    memory: a.previous ?? a.mem(),
  }
}

/** Questions I could not place, with the two nearest ones I can answer for this scope. */
export function nearestQuestions(ctx: ExpertContext, slots: Slots): Bilingual[] {
  const ss = slots.substationIds[0] ?? ctx.substationId
  const name = ss ? SUB(ss).name : undefined
  if (slots.transformerIds[0]) return [L(`Tell me about ${slots.transformerIds[0]}`, `أخبرني عن ${slots.transformerIds[0]}`), L(`Is ${slots.transformerIds[0]} top-oil rising?`, `هل حرارة زيت ${slots.transformerIds[0]} في ارتفاع؟`)]
  if (name) return [L(`What happened at ${name.en}?`, `ما الذي حدث في ${name.ar}؟`), L(`Which customers are affected at ${name.en}?`, `من هم العملاء المتأثرون في ${name.ar}؟`)]
  if (slots.regionIds[0]) {
    const r = REG(slots.regionIds[0]).name
    return [L(`Top 3 substations by loading in ${r.en}`, `أعلى 3 محطات تحميلاً في ${r.ar}`), L(`How is ${r.en} doing?`, `كيف الوضع في ${r.ar}؟`)]
  }
  return [L('What should I be concerned about right now?', 'بماذا يجب أن أقلق الآن؟'), L('Which substations need attention?', 'أي المحطات تحتاج انتباهاً؟')]
}

export const SUBSTATION_INTENTS: Intent[] = ['substation_status', 'cause', 'customers', 'critical_facility', 'second_trip', 'restoration_eta', 'unknown', 'asset_detail', 'metric_at_time', 'trend']
