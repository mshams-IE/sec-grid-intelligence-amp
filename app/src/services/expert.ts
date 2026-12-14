import { composeAnswer } from './compose'
import { SNAPSHOT } from '../data/snapshot'
import { computeKpis, facilityStatus, incidentsInScope, interruptedCustomers, isIncidentActive, regionSummaries } from '../domain/analytics'
import { IDX, substationCondition, telemetryAt, transformerState } from '../domain/network'
import { evaluatePlan, type PlanEvaluation } from '../domain/planning'
import { formatTime, type TimeWindow } from '../domain/time'
import type { AgentRun, AgentStepId, Bilingual, KeyValue, Locale } from '../domain/types'
import { toMs } from '../domain/time'
import { REGION_ALIASES, SUBSTATION_ALIASES, parseSlots, splitParts, type Slots } from './nlu'
import { answerHistory, type HistAsk } from './historyAnswers'
import { STATUS_LABEL, SUBSTATION_INTENTS, answerAsset, answerAtTime, answerClarify, answerCompare, answerCount, answerLimit, answerRank, answerTrend, nearestQuestions } from './families'

export type Intent =
  | 'concern_now'
  | 'region_impact'
  | 'attention'
  | 'substation_status'
  | 'cause'
  | 'customers'
  | 'critical_facility'
  | 'second_trip'
  | 'restoration_eta'
  | 'compare_options'
  | 'budget_change'
  | 'demand_scenario'
  | 'brief'
  | 'recommend'
  | 'architecture'
  | 'other_option'
  | 'why'
  | 'rank'
  | 'compare'
  | 'metric_at_time'
  | 'trend'
  | 'asset_detail'
  | 'count'
  | 'visualize'
  | 'history'
  | 'multi'
  | 'clarify'
  | 'limit'
  | 'unknown'

export interface ExpertContext {
  clockMs: number
  window: TimeWindow
  regionId?: string
  substationId?: string
  incidentId?: string
  budgetSarM: number
  windowHours: number
  demandGrowthPct: number
  /** The slice of today's report on screen, as a place key. */
  reportFocus?: string
}

export interface ExpertTurnMemory {
  intent: Intent
  substationId?: string
  incidentId?: string
  optionIds?: string[]
  alternativeIds?: string[]
  budgetSarM?: number
  transformerId?: string
  regionId?: string
  /** Offices or departments: the last one discussed and the last ranking. */
  op?: { place?: string; ranked?: string[] }
  /** Ids from the last ranking, so "the second one" can be resolved. */
  ranked?: string[]
  compared?: string[]
  kind?: string
  atMs?: number
  /** Observations already offered, so they are not repeated. */
  noticed?: string[]
  /** Last history query, so "show it as a chart" or "by cause" can reuse it. */
  hist?: HistAsk
}

export interface AnswerChart {
  kind: 'line' | 'bar'
  title: Bilingual
  x: Bilingual[]
  series: { key: string; label: Bilingual; values: (number | null)[]; unit: string; kind?: 'line' | 'bar'; axis?: 'left' | 'right' }[]
  refs?: { value: number; label: Bilingual }[]
  horizontal?: boolean
}

export type ExpertAction =
  | { kind: 'run_investigation'; label: Bilingual }
  | { kind: 'open_substation'; substationId: string; label: Bilingual }
  | { kind: 'open_planning'; budgetSarM?: number; demandGrowthPct?: number; label: Bilingual }
  | { kind: 'open_brief'; label: Bilingual }
  | { kind: 'focus_region'; regionId: string; label: Bilingual }
  | { kind: 'open_architecture'; trace?: 'incident'; label: Bilingual }
  | { kind: 'simulate_second_trip'; label: Bilingual }
  | { kind: 'handoff'; expertId: string; question: string; label: Bilingual }
  | { kind: 'ask'; question: Bilingual; label: Bilingual }

export interface ExpertAnswer {
  intent: Intent
  conclusion: Bilingual
  points: Bilingual[]
  metrics: KeyValue[]
  actions: ExpertAction[]
  basis: Bilingual
  memory: ExpertTurnMemory
  /** Scope changes the expert asks the workspace to apply (e.g. resolved substation). */
  scopePatch?: Partial<ExpertContext>
  source?: 'local' | 'model'
  model?: string
  toolCalls?: { name: string; ms: number }[]
  grounding?: { verified: boolean; unverified: string[]; checked: number }
  /** Answers to each part of a multi-part question. */
  parts?: ExpertAnswer[]
  /** Persona opener shown before the conclusion. */
  lead?: Bilingual
  /** One further observation from the snapshot that the question did not ask about. */
  insight?: Bilingual
  /** Suggested next questions built from this answer. */
  followUps?: Bilingual[]
  chart?: AnswerChart
  /** Answered from the office outage records rather than the reference substations. */
  layer?: 'report' | 'office'
  /** The place a report answer is about, as a place key, so the map and table can follow it. */
  focus?: string
  /** Where the answer came from. */
  howIKnow?: { specialists: AgentStepId[]; tools: string[]; evidence: string[]; notes: Bilingual[] }
}

export interface ExpertHooks {
  onToken?: (text: string) => void
  /** Discard streamed text (tool round started, or the answer failed grounding). */
  onReset?: () => void
  onTool?: (name: string, step: AgentStepId | undefined, state: 'running' | 'done') => void
}

export interface ExpertRequest {
  question: string
  locale: Locale
  context: ExpertContext
  previous?: ExpertTurnMemory
  latestRun?: AgentRun
  /** Persona answering, for voice and focus. */
  expertId?: string
  /** Position in the conversation, used to vary phrasing. */
  turn?: number
}

/** Model-provider boundary. A hosted model can implement this interface later. */
export interface ExpertProvider {
  readonly id: string
  answer(req: ExpertRequest, hooks?: ExpertHooks): Promise<ExpertAnswer>
}

const L = (en: string, ar: string): Bilingual => ({ en, ar })
const n0 = (v: number) => Math.round(v).toLocaleString('en-US')
const r1 = (v: number) => (Math.round(v * 10) / 10).toFixed(1)

export function normalise(q: string) {
  return q
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .trim()
}

const has = (q: string, terms: string[]) => terms.some((t) => q.includes(normalise(t)))

export function parseBudget(q: string): number | undefined {
  const s = normalise(q)
  const m = s.match(/(\d+(?:\.\d+)?)\s*(m\b|million|mn|مليون|ملايين|م\b)/) ?? s.match(/(?:sar|ريال)\s*(\d+(?:\.\d+)?)/)
  return m ? Number(m[1]) : undefined
}

export function parsePercent(q: string): number | undefined {
  const m = normalise(q).match(/(\d+(?:\.\d+)?)\s*(%|٪|percent|بالمئه|في المئه)/)
  return m ? Number(m[1]) : undefined
}

const DEFAULT_CLOCK = toMs(SNAPSHOT.defaultClockUtc)
const KEEP: Intent[] = ['why', 'other_option', 'architecture', 'brief', 'recommend', 'budget_change', 'demand_scenario', 'compare_options']

export function classify(question: string, previous?: ExpertTurnMemory, clockMs = DEFAULT_CLOCK): Intent {
  const parts = splitParts(question)
  if (parts.length > 1) {
    const kinds = parts.map((p) => classifyOne(p, previous, clockMs))
    if (kinds.filter((k) => k !== 'unknown').length >= 2 && new Set(kinds).size > 1) return 'multi'
  }
  return classifyOne(question, previous, clockMs)
}

function classifyOne(question: string, previous: ExpertTurnMemory | undefined, clockMs: number): Intent {
  const slots = parseSlots(question, clockMs)
  return refineIntent(classifyBase(slots.text, previous), slots, previous)
}

const REUSE_HIST = /\b(by|per|each|across)\s+(cause|region|substation|transformer|day|week|month)|حسب|لكل/

const RANK_METRICS = ['loading', 'top_oil', 'health', 'reserve', 'unserved']

/** Moves a question to a data-driven answer family when its slots ask for one. */
export function refineIntent(base: Intent, s: Slots, previous?: ExpertTurnMemory): Intent {
  const histQ = s.chart || !!s.hist?.windows.length || s.histMetric === 'dga' || s.histMetric === 'customer_hours'
  if (s.outOfScope && !(s.outOfScope === 'weather' && histQ)) return 'limit'
  if (histQ) return s.chart || s.trend ? 'visualize' : 'history'
  const named = s.regionIds.length + s.substationIds.length + s.transformerIds.length
  if (s.compare && (named >= 2 || (named === 1 && /\b(with|to|against|versus|vs)\b| مع /.test(s.text))) && !/option|خيار|بدائل|sar|ريال|million|مليون/.test(s.text)) return 'compare'
  if (KEEP.includes(base)) return base
  if (previous?.hist && (s.granularity || REUSE_HIST.test(s.text))) return previous.intent === 'visualize' ? 'visualize' : 'history'
  if (s.ambiguousSubstations.length > 1 && !s.substationIds.length && !s.transformerIds.length && SUBSTATION_INTENTS.includes(base)) return 'clarify'
  const entities = s.regionIds.length + s.substationIds.length + s.transformerIds.length
  if (s.compare && entities >= 2) return 'compare'
  if (s.compare && entities === 1 && (s.regionIds.length || s.substationIds.length) && /\b(with|to|against)\b| مع /.test(s.text)) return 'compare'
  if (s.atMs !== undefined && (s.transformerIds.length || s.transformerLetter || s.substationIds.length || s.metric === 'loading' || s.metric === 'top_oil' || s.metric === 'customers')) return 'metric_at_time'
  if (s.trend) return 'trend'
  if (s.rank && (s.rank.explicitN || (s.metric && RANK_METRICS.includes(s.metric)) || s.grouping === 'transformer' || s.grouping === 'feeder' || (s.metric === 'customers' && (s.grouping === 'region' || s.grouping === 'substation')))) return 'rank'
  if (s.count && (s.facilityCategory || (s.grouping && s.grouping !== 'region') || s.metric === 'incidents') && !(s.metric === 'customers' && (!s.grouping || s.grouping === 'substation' || s.grouping === 'region'))) return 'count'
  if ((s.transformerIds.length || s.feederIds.length || s.facilityIds.length || s.transformerLetter) && ['unknown', 'substation_status', 'attention', 'concern_now', 'customers', ...(s.facilityIds.length ? (['critical_facility'] as Intent[]) : [])].includes(base) && !(base === 'customers' && !s.feederIds.length)) return 'asset_detail'
  if (base === 'unknown' && s.substationIds.length) return 'substation_status'
  if ((base === 'unknown' || base === 'region_impact') && s.regionIds.length === 1 && !s.rank) return 'asset_detail'
  if (base === 'unknown' && s.regionIds.length) return 'asset_detail'
  if (base === 'unknown' && s.ambiguousSubstations.length > 1) return 'clarify'
  if (base === 'unknown' && s.metric === 'customers') return 'customers'
  return base
}

function classifyBase(q: string, previous?: ExpertTurnMemory): Intent {
  if (has(q, ['الوضع الان', 'الوضع العام', 'ما الوضع', "what's the situation", 'what is the situation', 'how are things', 'overall situation', 'big picture', 'الصوره العامه'])) return 'concern_now'
  if (/^(why\??|لماذا\??|ليش\??|why is that\??|why not\??)$/.test(q) || (q.length < 10 && has(q, ['why', 'لماذا']) && previous)) return 'why'
  if (has(q, ['other option', 'alternative', 'the other', 'الخيار الاخر', 'البديل', 'الخيار الثاني'])) return 'other_option'
  if (has(q, ['architecture', 'how does this work', 'how does it work', 'how it works', 'technology behind', 'which platform', 'cloudera', 'البنيه', 'كيف يعمل', 'المنصه', 'التقنيه خلف', 'التقنيه وراء'])) return 'architecture'
  if (has(q, ['brief', 'summary', 'ملخص', 'احاطه', 'موجز'])) return 'brief'
  if (has(q, ['what should we do', 'what do we do', 'what do you recommend', 'your recommendation', 'recommend', 'investigate', 'ماذا يجب ان نفعل', 'ماذا نفعل', 'ما توصيتك', 'بماذا توصي', 'توصيه', 'حقق في', 'تحقيق في'])) return 'recommend'
  if (has(q, ['demand rise', 'demand increase', 'demand grows', 'if demand', '% demand', 'ارتفع الطلب', 'زاد الطلب', 'زياده الطلب', 'نمو الطلب']) || (parsePercent(q) !== undefined && has(q, ['demand', 'الطلب']))) return 'demand_scenario'
  if (has(q, ['what changes', 'with sar', 'more budget', 'extra budget', '10 million', '7 million', 'ما الذي يتغير', 'ميزانيه اكبر', 'ماذا يتغير', 'ميزانيه اضافيه']) && parseBudget(q) !== undefined && !has(q, ['compare', 'قارن'])) return 'budget_change'
  if (has(q, ['compare', 'options', 'option', 'within sar', 'قارن', 'خيارات', 'الخيارات', 'بدائل'])) return 'compare_options'
  if (has(q, ['when will', 'restored', 'restoration time', 'متي', 'استعاده', 'عوده الخدمه', 'تعود الخدمه'])) return 'restoration_eta'
  if (has(q, ['second trip', 'trip again', 'next transformer', 'remaining transformer', 'فصل ثان', 'المحول الاخر', 'فصل اخر', 'المحول المتبقي'])) return 'second_trip'
  if (has(q, ['hospital', 'critical facilit', 'water', 'civil defence', 'مستشفي', 'منشات حرجه', 'المنشات الحرجه', 'الدفاع المدني', 'المياه'])) return 'critical_facility'
  if (has(q, ['customers', 'customer', 'affected', 'عملاء', 'العملاء', 'المتاثرين', 'متاثر'])) return 'customers'
  if (has(q, ['why did', 'cause', 'driver', 'root', 'trip', 'سبب', 'لماذا', 'فصل'])) return 'cause'
  if (has(q, ['need attention', 'attention', 'which substations', 'at risk', 'تحتاج', 'انتباه', 'اي المحطات', 'المحطات'])) return 'attention'
  if (has(q, ['region', 'greatest', 'largest impact', 'worst', 'منطقه', 'اكبر تاثير', 'الاكثر تاثرا'])) return 'region_impact'
  if (has(q, ['this substation', 'happened', 'substation', 'status of', 'هذه المحطه', 'ماذا حدث', 'ما الذي حدث', 'المحطه', 'وضع'])) return 'substation_status'
  if (has(q, ['concern', 'worry', 'priority', 'focus', 'قلق', 'اولويه', 'يهمني']) || /^(what'?s happening|what is happening)?\s*(right now|now)\??$/.test(q)) return 'concern_now'
  return 'unknown'
}

/** Resolve explicit entity mentions; otherwise fall back to workspace or conversation context. */
export function resolveEntities(question: string, ctx: ExpertContext, previous?: ExpertTurnMemory) {
  const q = normalise(question)
  let substationId: string | undefined
  for (const s of SNAPSHOT.substations) {
    const num = s.id.slice(-3)
    if (q.includes(s.id.toLowerCase()) || q.includes(normalise(s.name.en)) || q.includes(normalise(s.name.ar)) || new RegExp(`\\b${num}\\b`).test(q) || (SUBSTATION_ALIASES[s.id] ?? []).some((a) => /\d/.test(a) && q.includes(a))) {
      substationId = s.id
      break
    }
  }
  let regionId: string | undefined
  for (const r of SNAPSHOT.regions) if (q.includes(normalise(r.name.en)) || q.includes(normalise(r.name.ar)) || (REGION_ALIASES[r.id] ?? []).some((a) => a.includes(' ') && q.includes(a))) regionId = r.id
  const deictic = has(q, ['this substation', 'this one', 'هذه المحطه', 'هذه', 'هنا'])
  substationId = substationId ?? (deictic ? ctx.substationId ?? previous?.substationId : undefined) ?? ctx.substationId ?? previous?.substationId
  let incidentId = ctx.incidentId
  if (substationId) {
    const inc = SNAPSHOT.incidents.find((i) => i.substationId === substationId && isIncidentActive(i, ctx.clockMs))
    if (inc) incidentId = inc.id
  }
  incidentId = incidentId ?? previous?.incidentId
  return { substationId, regionId, incidentId }
}

function topIncident(ctx: ExpertContext) {
  return incidentsInScope(ctx.clockMs, ctx.regionId ? { regionId: ctx.regionId } : {}, ctx.window).find((i) => isIncidentActive(i, ctx.clockMs))
}

function planFor(ctx: ExpertContext, incidentId: string, overrides: Partial<{ budget: number; growth: number }> = {}): PlanEvaluation {
  return evaluatePlan({
    incidentId,
    budgetSarM: overrides.budget ?? ctx.budgetSarM,
    windowHours: ctx.windowHours,
    demandGrowthPct: overrides.growth ?? ctx.demandGrowthPct,
    clockMs: ctx.clockMs,
  })
}

const optTitle = (id: string) => SNAPSHOT.options.find((o) => o.id === id)!.title

export function answerLocally(req: ExpertRequest): ExpertAnswer {
  const { context: ctx, previous } = req
  const intent = classify(req.question, previous, ctx.clockMs)
  if (intent === 'multi') return answerMulti(req)
  const slots = parseSlots(req.question, ctx.clockMs)
  const ent = resolveEntities(req.question, ctx, previous)
  const basis = L(
    `Based on ${SNAPSHOT.version} at ${formatTime(ctx.clockMs, 'en')}${ent.incidentId ? ` · ${ent.incidentId}` : ''}${req.latestRun ? ` · run ${req.latestRun.id}` : ''}`,
    `استناداً إلى ${SNAPSHOT.version} الساعة ${formatTime(ctx.clockMs, 'ar')}${ent.incidentId ? ` · ${ent.incidentId}` : ''}${req.latestRun ? ` · التشغيل ${req.latestRun.id}` : ''}`,
  )
  const mem = (extra: Partial<ExpertTurnMemory> = {}): ExpertTurnMemory => ({ intent, substationId: ent.substationId, incidentId: ent.incidentId, ...extra })
  const incId = ent.incidentId ?? topIncident(ctx)?.id
  const inc = incId ? IDX.incident.get(incId) : undefined
  const fam = { intent, question: req.question, ctx, slots, previous, basis, mem }

  switch (intent) {
    case 'rank':
      return answerRank(fam)
    case 'compare':
      return answerCompare(fam)
    case 'metric_at_time':
      return answerAtTime(fam)
    case 'trend':
      return answerTrend(fam)
    case 'asset_detail':
      return answerAsset(fam)
    case 'count':
      return answerCount(fam)
    case 'clarify':
      return answerClarify(fam)
    case 'limit':
      return answerLimit(fam)
    case 'visualize':
    case 'history':
      return answerHistory(fam)

    case 'concern_now': {
      const k = computeKpis(ctx.clockMs, ctx.window)
      const top = topIncident({ ...ctx, regionId: undefined })
      const ss = top && IDX.substation.get(top.substationId)!
      const cond = ss && substationCondition(ss.id, ctx.clockMs)
      const txB = ss && ss.transformerIds.map((id) => IDX.transformer.get(id)!).find((t) => transformerState(t, ctx.clockMs) === 'in_service')
      const telB = txB && telemetryAt(txB.id, ctx.clockMs)
      return {
        intent,
        conclusion: top
          ? L(
              `Priority is ${ss!.name.en}: ${top.title.en.split(' — ')[0].toLowerCase()} has left ${n0(k.interrupted.connections)} connections without supply nationally, and the remaining transformer is ${telB ? `at ${r1(telB.loadPct)}% load with top-oil ${r1(telB.topOilC)} °C` : 'under stress'}.`,
              `الأولوية هي ${ss!.name.ar}: ${top.title.ar.split(' — ')[0]} ترك ${n0(k.interrupted.connections)} توصيلة دون تغذية على المستوى الوطني، والمحول المتبقي ${telB ? `عند ${r1(telB.loadPct)}% وحرارة زيت ${r1(telB.topOilC)} °م` : 'تحت ضغط'}.`,
            )
          : L('No active incident in scope.', 'لا توجد حوادث نشطة ضمن النطاق.'),
        points: [
          L(`${k.activeIncidents} active incidents; ${k.attention} of ${SNAPSHOT.substations.length} grid substations need attention`, `${k.activeIncidents} حوادث نشطة؛ ${k.attention} من ${SNAPSHOT.substations.length} محطة نقل تحتاج انتباهاً`),
          L('North District Hospital is running on backup generation', 'مستشفى الحي الشمالي يعمل على المولدات الاحتياطية'),
          L('Riyadh regional reserve is reduced by a 220 MW demand increase and 380 MW capacity reduction', 'الاحتياطي الإقليمي في الرياض انخفض بزيادة طلب 220 ميجاواط وانخفاض سعة 380 ميجاواط'),
          ...(cond && !cond.nMinus1 ? [L('Substation is not N-1 secure', 'المحطة غير آمنة وفق N-1')] : []),
        ],
        metrics: [
          { label: L('Interrupted connections', 'توصيلات منقطعة'), value: n0(k.interrupted.connections), tone: 'critical' },
          { label: L('Active incidents', 'حوادث نشطة'), value: String(k.activeIncidents) },
          { label: L('Restoration progress', 'تقدم الاستعادة'), value: `${Math.round(k.progress.pct)}%` },
        ],
        actions: ss
          ? [
              { kind: 'open_substation', substationId: ss.id, label: L(`Open ${ss.name.en}`, `فتح ${ss.name.ar}`) },
              { kind: 'run_investigation', label: L('Run investigation', 'تشغيل التحقيق') },
            ]
          : [],
        basis,
        memory: mem({ substationId: ss?.id, incidentId: top?.id }),
      }
    }

    case 'region_impact': {
      const regs = regionSummaries(ctx.clockMs).sort((a, b) => b.interrupted - a.interrupted)
      const top = regs[0]
      const reg = SNAPSHOT.regions.find((r) => r.id === top.regionId)!
      return {
        intent,
        conclusion: L(
          `${reg.name.en} has the greatest current outage impact with ${n0(top.interrupted)} interrupted connections and a regional reserve of ${n0(top.reserveMw)} MW (${r1(top.reservePct)}%).`,
          `${reg.name.ar} صاحبة أكبر أثر انقطاع حالي بـ ${n0(top.interrupted)} توصيلة منقطعة واحتياطي إقليمي ${n0(top.reserveMw)} ميجاواط (${r1(top.reservePct)}%).`,
        ),
        points: regs.filter((r) => r.interrupted > 0).map((r) => {
          const rr = SNAPSHOT.regions.find((x) => x.id === r.regionId)!
          return L(`${rr.name.en}: ${n0(r.interrupted)} connections, ${r.activeIncidents} active incident(s)`, `${rr.name.ar}: ${n0(r.interrupted)} توصيلة، ${r.activeIncidents} حادث نشط`)
        }),
        metrics: [
          { label: L('Interrupted', 'منقطعة'), value: n0(top.interrupted), tone: 'critical' },
          { label: L('Regional demand', 'الطلب الإقليمي'), value: `${n0(top.demandMw)} MW` },
          { label: L('Available capacity', 'السعة المتاحة'), value: `${n0(top.capacityMw)} MW` },
        ],
        actions: [{ kind: 'focus_region', regionId: top.regionId, label: L(`Focus ${reg.name.en}`, `التركيز على ${reg.name.ar}`) }],
        basis,
        memory: mem(),
        scopePatch: { regionId: top.regionId },
      }
    }

    case 'attention': {
      const k = computeKpis(ctx.clockMs, ctx.window, ent.regionId ? { regionId: ent.regionId } : {})
      const list = k.attentionIds.map((id) => ({ ss: IDX.substation.get(id)!, c: substationCondition(id, ctx.clockMs) }))
      return {
        intent,
        conclusion: L(
          `${list.length} of the ${ent.regionId ? `${SNAPSHOT.substations.filter((x) => x.regionId === ent.regionId).length} monitored grid substations in ${SNAPSHOT.regions.find((r) => r.id === ent.regionId)!.name.en}` : `${SNAPSHOT.substations.length} monitored grid substations`} require attention: ${list.filter((x) => x.c.status === 'outage').length} with interrupted feeders, the rest with loading, temperature, DGA or repeat-trip concerns.`,
          `${list.length} من ${ent.regionId ? `${SNAPSHOT.substations.filter((x) => x.regionId === ent.regionId).length} محطة نقل مراقبة في ${SNAPSHOT.regions.find((r) => r.id === ent.regionId)!.name.ar}` : `${SNAPSHOT.substations.length} محطة نقل مراقبة`} تحتاج انتباهاً: ${list.filter((x) => x.c.status === 'outage').length} بمغذيات منقطعة، والباقي بسبب التحميل أو الحرارة أو تحليل الغازات أو تكرار الفصل.`,
        ),
        points: list.map(({ ss, c }) => L(`${ss.name.en} — ${c.reasons.map((r) => r.en).join('; ')}`, `${ss.name.ar} — ${c.reasons.map((r) => r.ar).join('؛ ')}`)),
        metrics: [{ label: L('Requiring attention', 'تحتاج انتباهاً'), value: String(list.length), tone: 'warning' }],
        actions: list.slice(0, 2).map(({ ss }) => ({ kind: 'open_substation' as const, substationId: ss.id, label: L(`Open ${ss.name.en}`, `فتح ${ss.name.ar}`) })),
        basis,
        memory: mem(),
      }
    }

    case 'substation_status': {
      const sid = ent.substationId ?? inc?.substationId ?? 'SS-RYD-247'
      const ss = IDX.substation.get(sid)!
      const c = substationCondition(sid, ctx.clockMs)
      const txs = ss.transformerIds.map((id) => ({ tx: IDX.transformer.get(id)!, tel: telemetryAt(id, ctx.clockMs), st: transformerState(IDX.transformer.get(id)!, ctx.clockMs) }))
      const sInc = SNAPSHOT.incidents.find((i) => i.substationId === sid && isIncidentActive(i, ctx.clockMs))
      return {
        intent,
        conclusion: sInc
          ? L(`${ss.name.en}: ${sInc.title.en.split(' — ')[0]} at ${formatTime(sInc.eventAtUtc, 'en')}. ${c.interruptedFeeders} feeders are interrupted and the substation is ${c.nMinus1 ? '' : 'not '}N-1 secure.`, `${ss.name.ar}: ${sInc.title.ar.split(' — ')[0]} الساعة ${formatTime(sInc.eventAtUtc, 'ar')}. ${c.interruptedFeeders} مغذيات منقطعة والمحطة ${c.nMinus1 ? '' : 'غير '}آمنة وفق N-1.`)
          : L(
              `${ss.name.en} is ${STATUS_LABEL[c.status].en}${c.reasons.length ? ` (${c.reasons.map((r) => r.en.charAt(0).toLowerCase() + r.en.slice(1)).join('; ')})` : ''}; maximum transformer loading ${r1(c.maxLoadPct)}%.`,
              `${ss.name.ar} في حالة ${STATUS_LABEL[c.status].ar}${c.reasons.length ? ` (${c.reasons.map((r) => r.ar).join('؛ ')})` : ''}؛ أقصى تحميل للمحولات ${r1(c.maxLoadPct)}%.`,
            ),
        points: txs.map(({ tx, tel, st }) =>
          st === 'in_service'
            ? L(`${tx.id}: ${r1(tel.loadMva)} MVA of ${tx.ratingMva} MVA (${r1(tel.loadPct)}%), top-oil ${r1(tel.topOilC)} °C`, `${tx.id}: ${r1(tel.loadMva)} من ${tx.ratingMva} م.ف.أ (${r1(tel.loadPct)}%)، حرارة الزيت ${r1(tel.topOilC)} °م`)
            : L(`${tx.id}: ${st === 'tripped' ? 'tripped' : 'planned outage'}`, `${tx.id}: ${st === 'tripped' ? 'مفصول' : 'صيانة مخططة'}`),
        ),
        metrics: [
          { label: L('Status', 'الحالة'), value: c.status, tone: c.status === 'normal' ? 'positive' : 'critical' },
          { label: L('Health index (heuristic)', 'مؤشر الصحة (تقديري)'), value: `${c.healthIndex}/100` },
          { label: L('Interrupted feeders', 'مغذيات منقطعة'), value: String(c.interruptedFeeders) },
        ],
        actions: [{ kind: 'open_substation', substationId: sid, label: L('Open substation detail', 'فتح تفاصيل المحطة') }, { kind: 'run_investigation', label: L('Run investigation', 'تشغيل التحقيق') }],
        basis,
        memory: mem({ substationId: sid, incidentId: sInc?.id }),
        scopePatch: { substationId: sid, incidentId: sInc?.id, regionId: ss.regionId },
      }
    }

    case 'cause':
    case 'why': {
      if (intent === 'why' && previous && previous.intent !== 'cause' && previous.intent !== 'why') return explainWhy(req, previous, basis, mem)
      if (!inc) return fallback(req, basis, mem)
      return {
        intent: 'cause',
        conclusion: L(`${inc.driverConfirmed ? 'Confirmed cause' : 'Suspected driver'}: ${inc.suspectedDriver.en}`, `${inc.driverConfirmed ? 'السبب المؤكد' : 'السبب المشتبه'}: ${inc.suspectedDriver.ar}`),
        points: [...inc.evidence, L(`Uncertainty: ${inc.uncertainty.en}`, `عدم اليقين: ${inc.uncertainty.ar}`)],
        metrics: [{ label: L('Cause status', 'حالة السبب'), value: inc.driverConfirmed ? L('confirmed', 'مؤكد') : L('suspected', 'مشتبه به'), tone: inc.driverConfirmed ? 'positive' : 'warning' }],
        actions: [{ kind: 'open_substation', substationId: inc.substationId, label: L('View timeline and telemetry', 'عرض الجدول الزمني والقياسات') }],
        basis,
        memory: mem({ intent: 'cause' }),
      }
    }

    case 'customers':
    case 'critical_facility': {
      if (intent === 'customers' && !ent.incidentId && !ent.substationId && !slots.regionIds.length) {
        const total = interruptedCustomers(ctx.clockMs).connections
        const byIncident = SNAPSHOT.incidents
          .filter((i) => isIncidentActive(i, ctx.clockMs))
          .map((i) => ({ i, n: interruptedCustomers(ctx.clockMs, {}, i.id).connections }))
          .filter((x) => x.n > 0)
          .sort((a, b) => b.n - a.n)
        const ss = (id: string) => IDX.substation.get(id)!.name
        return {
          intent,
          conclusion: L(
            `${n0(total)} connections are without supply nationally, across ${byIncident.length} active incident(s); the largest is at ${ss(byIncident[0].i.substationId).en}.`,
            `${n0(total)} توصيلة دون تغذية على المستوى الوطني عبر ${byIncident.length} حوادث نشطة؛ الأكبر في ${ss(byIncident[0].i.substationId).ar}.`,
          ),
          points: byIncident.map(({ i, n }) => L(`${ss(i.substationId).en} (${i.id}): ${n0(n)}`, `${ss(i.substationId).ar} (${i.id}): ${n0(n)}`)),
          metrics: [
            { label: L('Interrupted connections', 'توصيلات منقطعة'), value: n0(total), tone: 'critical' },
            { label: L('Active incidents', 'حوادث نشطة'), value: String(byIncident.length) },
          ],
          actions: [{ kind: 'open_substation', substationId: byIncident[0].i.substationId, label: L(`Open ${ss(byIncident[0].i.substationId).en}`, `فتح ${ss(byIncident[0].i.substationId).ar}`) }],
          basis,
          memory: mem({ substationId: byIncident[0].i.substationId, incidentId: byIncident[0].i.id }),
        }
      }
      if (!inc) return fallback(req, basis, mem)
      const k = computeKpis(ctx.clockMs, ctx.window, { substationId: inc.substationId })
      const facilities = SNAPSHOT.criticalFacilities.filter((cf) => IDX.feeder.get(cf.feederIds[0])!.substationId === inc.substationId).map((cf) => facilityStatus(cf.id, ctx.clockMs))
      return {
        intent,
        conclusion: L(
          `${n0(k.interrupted.connections)} connections are interrupted at ${IDX.substation.get(inc.substationId)!.name.en}, counted once each; ${facilities.filter((f) => f.onBackup).length} critical facilities are on backup supply.`,
          `${n0(k.interrupted.connections)} توصيلة منقطعة في ${IDX.substation.get(inc.substationId)!.name.ar}، كل منها محتسبة مرة واحدة؛ ${facilities.filter((f) => f.onBackup).length} منشآت حرجة على التغذية الاحتياطية.`,
        ),
        points: facilities.map((f) =>
          L(
            `${f.facility.name.en}: ${f.onBackup ? `on backup (${f.facility.backupHours} h autonomy)` : f.atRisk ? 'supplied, at risk on constrained bus' : 'supplied'}${f.facility.feederIds.length > 1 ? ` · dual-fed ${f.facility.feederIds.join(' / ')}, counted once` : ''}`,
            `${f.facility.name.ar}: ${f.onBackup ? `على الاحتياطي (استقلالية ${f.facility.backupHours} ساعة)` : f.atRisk ? 'مغذاة، معرضة للخطر على قضيب مقيد' : 'مغذاة'}${f.facility.feederIds.length > 1 ? ` · تغذية مزدوجة ${f.facility.feederIds.join(' / ')}، محتسبة مرة واحدة` : ''}`,
          ),
        ),
        metrics: [
          { label: L('Interrupted connections', 'توصيلات منقطعة'), value: n0(k.interrupted.connections), tone: 'critical' },
          { label: L('Records → groups', 'السجلات ← المجموعات'), value: `${k.interrupted.records} → ${k.interrupted.groups}` },
          { label: L('Unserved load', 'حمل غير مخدوم'), value: `${r1(k.unserved.mw)} MW` },
        ],
        actions: [{ kind: 'open_planning', label: L('Compare restoration options', 'مقارنة خيارات الاستعادة') }],
        basis,
        memory: mem(),
      }
    }

    case 'second_trip': {
      const sid = inc?.substationId ?? 'SS-RYD-247'
      const ss = IDX.substation.get(sid)!
      const tx = ss.transformerIds.map((id) => IDX.transformer.get(id)!).find((t) => transformerState(t, ctx.clockMs) === 'in_service')
      if (!tx) return fallback(req, basis, mem)
      const tel = telemetryAt(tx.id, ctx.clockMs)
      const busConn = ss.feederIds.map((f) => IDX.feeder.get(f)!).filter((f) => f.busSection === tx.busSection).reduce((a, f) => a + f.customerGroupIds.reduce((b, g) => b + IDX.group.get(g)!.connections, 0), 0)
      return {
        intent,
        conclusion: L(
          `${tx.id} is carrying ${r1(tel.loadMva)} MVA (${r1(tel.loadPct)}%) with top-oil ${r1(tel.topOilC)} °C against a ${tx.topOilAlarmC} °C alarm. A second trip would interrupt a further ${n0(busConn)} connections, including the water pumping station.`,
          `${tx.id} يحمل ${r1(tel.loadMva)} م.ف.أ (${r1(tel.loadPct)}%) بحرارة زيت ${r1(tel.topOilC)} °م مقابل حد إنذار ${tx.topOilAlarmC} °م. الفصل الثاني سيقطع ${n0(busConn)} توصيلة إضافية بما فيها محطة ضخ المياه.`,
        ),
        points: [
          L('Demand response on bus B lowers loading below the 90% policy limit at forecast peak', 'الاستجابة للطلب على القضيب B تخفض التحميل دون حد 90% عند الذروة المتوقعة'),
          L('This is an exposure assessment, not a probability of failure', 'هذا تقييم للتعرض وليس احتمال عطل'),
        ],
        metrics: [
          { label: L('Loading', 'التحميل'), value: `${r1(tel.loadPct)}%`, tone: tel.loadPct >= 90 ? 'critical' : 'warning' },
          { label: L('Top-oil', 'حرارة الزيت'), value: `${r1(tel.topOilC)} °C`, tone: tel.topOilC >= tx.topOilAlarmC ? 'critical' : 'neutral' },
          { label: L('Connections exposed', 'توصيلات معرضة'), value: n0(busConn), tone: 'warning' },
        ],
        actions: [
          { kind: 'simulate_second_trip', label: L('Simulate the second trip', 'محاكاة الفصل الثاني') },
          { kind: 'open_planning', budgetSarM: 7, label: L('See plan with demand response', 'عرض الخطة مع الاستجابة للطلب') },
        ],
        basis,
        memory: mem(),
      }
    }

    case 'restoration_eta':
    case 'compare_options':
    case 'budget_change':
    case 'demand_scenario':
    case 'other_option': {
      if (!inc) return fallback(req, basis, mem)
      const budget = parseBudget(req.question) ?? (intent === 'budget_change' ? 7 : ctx.budgetSarM)
      const growth = intent === 'demand_scenario' ? parsePercent(req.question) ?? 8 : ctx.demandGrowthPct
      const ev = planFor(ctx, inc.id, { budget, growth })
      if (intent === 'other_option') return otherOption(ev, previous, basis, mem)
      const base = intent === 'budget_change' || intent === 'demand_scenario' ? planFor(ctx, inc.id) : undefined
      const planTitles = ev.plan.optionIds.map((id) => optTitle(id))
      const lastH = Math.max(0, ...ev.plan.feeders.filter((f) => (f.restoredAtHours ?? 99) <= ctx.windowHours).map((f) => f.restoredAtHours ?? 0))
      let conclusion: Bilingual
      if (intent === 'budget_change' && base) {
        const sameRestore = ev.plan.restoredInWindow === base.plan.restoredInWindow
        conclusion = sameRestore
          ? L(
              `At SAR ${budget}M the plan restores the same ${n0(ev.plan.restoredInWindow)} connections as at SAR ${ctx.budgetSarM}M. ${ev.plan.exposureConnections < base.plan.exposureConnections ? `The extra spend (SAR ${r1(ev.plan.costSarM - base.plan.costSarM)}M) reduces residual exposure from ${n0(base.plan.exposureConnections)} to ${n0(ev.plan.exposureConnections)} connections.` : 'Additional budget adds no benefit within the window.'}`,
              `عند ${budget} مليون ريال تستعيد الخطة نفس ${n0(ev.plan.restoredInWindow)} توصيلة كما عند ${ctx.budgetSarM} مليون. ${ev.plan.exposureConnections < base.plan.exposureConnections ? `الإنفاق الإضافي (${r1(ev.plan.costSarM - base.plan.costSarM)} مليون ريال) يخفض التعرض المتبقي من ${n0(base.plan.exposureConnections)} إلى ${n0(ev.plan.exposureConnections)} توصيلة.` : 'الميزانية الإضافية لا تضيف فائدة ضمن النافذة.'}`,
            )
          : L(`At SAR ${budget}M the plan restores ${n0(ev.plan.restoredInWindow)} connections within ${ctx.windowHours} h versus ${n0(base.plan.restoredInWindow)} at SAR ${ctx.budgetSarM}M.`, `عند ${budget} مليون ريال تستعيد الخطة ${n0(ev.plan.restoredInWindow)} توصيلة خلال ${ctx.windowHours} ساعة مقابل ${n0(base.plan.restoredInWindow)} عند ${ctx.budgetSarM} مليون.`)
      } else if (intent === 'demand_scenario' && base) {
        const lost = ev.assessments.filter((a) => !a.feasible && base.assessments.find((b) => b.option.id === a.option.id)?.feasible)
        conclusion = L(
          `With demand +${growth}%, ${lost.length ? `${lost.map((a) => a.option.id).join(' and ')} become infeasible because receiving headroom is exceeded; ` : ''}the best plan restores ${n0(ev.plan.restoredInWindow)} of ${n0(ev.totalInterrupted)} connections within ${ctx.windowHours} h (baseline assumptions: ${n0(base.plan.restoredInWindow)}).`,
          `مع زيادة الطلب +${growth}%، ${lost.length ? `يصبح ${lost.map((a) => a.option.id).join(' و')} غير ممكن لتجاوز هامش المحول المستقبل؛ ` : ''}أفضل خطة تستعيد ${n0(ev.plan.restoredInWindow)} من ${n0(ev.totalInterrupted)} توصيلة خلال ${ctx.windowHours} ساعة (الافتراضات الأساسية: ${n0(base.plan.restoredInWindow)}).`,
        )
      } else if (intent === 'restoration_eta') {
        conclusion = L(
          `Without intervention, supply returns in ${inc.estimatedRestoration?.fromHours}–${inc.estimatedRestoration?.toHours} h (${inc.estimatedRestoration?.basis.en}). With the SAR ${ev.plan.costSarM}M plan, ${n0(ev.plan.restoredInWindow)} connections are restored within about ${lastH} h.`,
          `دون تدخل تعود التغذية خلال ${inc.estimatedRestoration?.fromHours}–${inc.estimatedRestoration?.toHours} ساعة (${inc.estimatedRestoration?.basis.ar}). مع خطة ${ev.plan.costSarM} مليون ريال تُستعاد ${n0(ev.plan.restoredInWindow)} توصيلة خلال نحو ${lastH} ساعة.`,
        )
      } else {
        conclusion = L(
          `Within SAR ${budget}M, the best combination is ${planTitles.map((t) => t.en).join(' + ')} for SAR ${ev.plan.costSarM}M, restoring ${n0(ev.plan.restoredInWindow)} of ${n0(ev.totalInterrupted)} connections within ${ctx.windowHours} h.`,
          `ضمن ${budget} مليون ريال، أفضل تركيبة هي ${planTitles.map((t) => t.ar).join(' + ')} بتكلفة ${ev.plan.costSarM} مليون ريال، وتستعيد ${n0(ev.plan.restoredInWindow)} من ${n0(ev.totalInterrupted)} توصيلة خلال ${ctx.windowHours} ساعة.`,
        )
      }
      return {
        intent,
        conclusion,
        points: [
          ...ev.excluded.slice(0, 4).map((e) => L(`${optTitle(e.optionId).en} — ${e.detail.en}`, `${optTitle(e.optionId).ar} — ${e.detail.ar}`)),
          ...(ev.marginalNote ? [ev.marginalNote] : []),
          L('Transfer figures are indicative and require operational review; they are not a switching plan', 'أرقام النقل استرشادية وتتطلب مراجعة تشغيلية؛ وليست خطة تحويل'),
        ],
        metrics: [
          { label: L('Plan cost', 'تكلفة الخطة'), value: `SAR ${ev.plan.costSarM}M` },
          { label: L('Restored in window', 'مستعاد ضمن النافذة'), value: `${n0(ev.plan.restoredInWindow)}`, tone: ev.plan.remainingInterrupted ? 'warning' : 'positive' },
          { label: L('Residual exposure', 'التعرض المتبقي'), value: n0(ev.plan.exposureConnections), tone: ev.plan.exposureConnections ? 'warning' : 'positive' },
        ],
        actions: [{ kind: 'open_planning', budgetSarM: budget, demandGrowthPct: growth, label: L('Open response planning', 'فتح تخطيط الاستجابة') }],
        basis,
        memory: mem({ optionIds: ev.plan.optionIds, alternativeIds: ev.excluded.map((e) => e.optionId), budgetSarM: budget }),
        scopePatch: { budgetSarM: budget, demandGrowthPct: growth, incidentId: inc.id },
      }
    }

    case 'brief': {
      const run = req.latestRun
      const ok = run && run.state === 'completed' && run.outputs.brief
      return {
        intent,
        conclusion: ok
          ? L(`Your brief ${run!.outputs.brief!.id} is ready from run ${run!.id}. ${run!.recommendation ? run!.recommendation.headline.en + '.' : 'The recommendation was withheld.'}`, `ملخصك ${run!.outputs.brief!.id} جاهز من التشغيل ${run!.id}. ${run!.recommendation ? run!.recommendation.headline.ar + '.' : 'حُجبت التوصية.'}`)
          : L('I will run the operations team to assemble a validated brief for the current scope.', 'سأشغل فريق العمليات لإعداد ملخص تم التحقق منه للنطاق الحالي.'),
        points: ok ? [run!.outputs.brief!.situation, run!.outputs.brief!.impact] : [],
        metrics: [],
        actions: ok ? [{ kind: 'open_brief', label: L('Open executive brief', 'فتح الملخص التنفيذي') }] : [{ kind: 'run_investigation', label: L('Run investigation', 'تشغيل التحقيق') }],
        basis,
        memory: mem(),
      }
    }

    case 'recommend': {
      const run = req.latestRun
      if (run && run.state === 'completed' && run.recommendation) {
        const rec = run.recommendation
        return {
          intent,
          conclusion: L(`My team has validated a recommendation: ${rec.headline.en}.`, `تحقق فريقي من توصية: ${rec.headline.ar}.`),
          points: [rec.narrative, ...rec.unresolved.slice(0, 2), ...rec.alternatives.slice(0, 1)],
          metrics: [],
          actions: [
            { kind: 'open_planning', label: L('Open response planning', 'فتح تخطيط الاستجابة') },
            ...(run.outputs.brief ? [{ kind: 'open_brief' as const, label: L('Open executive brief', 'فتح الملخص التنفيذي') }] : []),
          ],
          basis,
          memory: mem({ optionIds: rec.planOptionIds }),
        }
      }
      if (run && run.state === 'failed')
        return {
          intent,
          conclusion: L('I am withholding a recommendation: my team could not complete the evidence it needs.', 'أحجب التوصية: لم يتمكن فريقي من استكمال الأدلة المطلوبة.'),
          points: run.events.filter((e) => e.type === 'step.failed').map((e) => e.message),
          metrics: [],
          actions: [{ kind: 'run_investigation', label: L('Run again', 'إعادة التشغيل') }],
          basis,
          memory: mem(),
        }
      return {
        intent,
        conclusion: L('I will bring in the full operations team to build and validate a recommendation for the current scope.', 'سأستدعي فريق العمليات كاملاً لبناء توصية والتحقق منها للنطاق الحالي.'),
        points: [],
        metrics: [],
        actions: [{ kind: 'run_investigation', label: L('Run investigation', 'تشغيل التحقيق') }],
        basis,
        memory: mem(),
      }
    }

    case 'architecture':
      return {
        intent,
        conclusion: L(
          'Every answer here follows one governed path on Cloudera: grid events are ingested by DataFlow, detected in real time by Streaming, stored once in open Iceberg tables, and analysed by agents that call audited tools before the language model writes a word.',
          'كل إجابة هنا تتبع مساراً واحداً محكوماً على Cloudera: تُستوعب أحداث الشبكة عبر DataFlow، وتُكتشف لحظياً عبر Streaming، وتُحفظ مرة واحدة في جداول Iceberg المفتوحة، ويحللها وكلاء يستدعون أدوات مدققة قبل أن يكتب النموذج اللغوي أي كلمة.',
        ),
        points: [
          L('Numbers come from tools over governed data, never from the language model', 'الأرقام تأتي من أدوات على بيانات محكومة، وليس من النموذج اللغوي'),
          L('SDX applies one set of security policies and lineage across every engine', 'تطبق SDX مجموعة واحدة من سياسات الأمن وتتبع الأصل عبر كل المحركات'),
          L('The same stack runs on private cloud inside the Kingdom, a public cloud region, or both', 'تعمل المنظومة نفسها على سحابة خاصة داخل المملكة أو منطقة سحابية عامة أو كليهما'),
        ],
        metrics: [],
        actions: [
          { kind: 'open_architecture', trace: 'incident', label: L('Show the 13:05 incident path', 'اعرض مسار حادث 13:05') },
          { kind: 'open_architecture', label: L('Open the architecture', 'افتح البنية التقنية') },
        ],
        basis,
        memory: mem(),
      }

    default:
      return fallback(req, basis, mem)
  }
}

function explainWhy(req: ExpertRequest, previous: ExpertTurnMemory, basis: Bilingual, mem: (e?: Partial<ExpertTurnMemory>) => ExpertTurnMemory): ExpertAnswer {
  const ctx = req.context
  const incId = previous.incidentId ?? ctx.incidentId
  if (incId && previous.optionIds?.length) {
    const ev = planFor(ctx, incId, { budget: previous.budgetSarM })
    const pts: Bilingual[] = []
    for (const id of ev.plan.optionIds) {
      const a = ev.assessments.find((x) => x.option.id === id)!
      const restored = ev.plan.feeders.filter((f) => f.source === id).map((f) => f.feederId)
      pts.push(
        L(
          `${a.option.title.en}: ${restored.length ? `restores ${restored.join(', ')} by ${a.option.durationHours[1]} h` : a.exposureMitigation ? `reduces ${a.exposureMitigation.transformerId} to ${a.exposureMitigation.afterMva} MVA` : a.riskReduction?.en ?? ''} — ${a.checks.map((c) => c.detail.en).join('; ')}`,
          `${a.option.title.ar}: ${restored.length ? `يستعيد ${restored.join('، ')} خلال ${a.option.durationHours[1]} ساعة` : a.exposureMitigation ? `يخفض ${a.exposureMitigation.transformerId} إلى ${a.exposureMitigation.afterMva} م.ف.أ` : a.riskReduction?.ar ?? ''} — ${a.checks.map((c) => c.detail.ar).join('؛ ')}`,
        ),
      )
    }
    return {
      intent: 'why',
      conclusion: L(
        'The planner first maximises customers restored within the window, then minimises residual exposure, then cost. Each selected measure passed its declared prerequisites:',
        'يعطي المخطط الأولوية أولاً لعدد العملاء المستعادين ضمن النافذة، ثم لتقليل التعرض المتبقي، ثم للتكلفة. اجتاز كل إجراء مختار شروطه المعلنة:',
      ),
      points: pts,
      metrics: [],
      actions: [{ kind: 'open_planning', label: L('Inspect calculations', 'فحص الحسابات') }],
      basis,
      memory: { ...previous, intent: 'why' },
    }
  }
  if (incId) {
    const inc = IDX.incident.get(incId)!
    return {
      intent: 'why',
      conclusion: L(`The assessment rests on this evidence (${inc.driverConfirmed ? 'confirmed' : 'not yet confirmed'}):`, `يستند التقييم إلى هذه الأدلة (${inc.driverConfirmed ? 'مؤكدة' : 'غير مؤكدة بعد'}):`),
      points: [...inc.evidence, inc.uncertainty],
      metrics: [],
      actions: [],
      basis,
      memory: mem(),
    }
  }
  return fallback(req, basis, mem)
}

function otherOption(ev: PlanEvaluation, previous: ExpertTurnMemory | undefined, basis: Bilingual, mem: (e?: Partial<ExpertTurnMemory>) => ExpertTurnMemory): ExpertAnswer {
  const altId = previous?.alternativeIds?.find((id) => ev.excluded.some((e) => e.optionId === id)) ?? ev.excluded[0]?.optionId
  if (!altId) {
    return { intent: 'other_option', conclusion: L('All declared options are already in the plan.', 'جميع الخيارات المعلنة ضمن الخطة بالفعل.'), points: [], metrics: [], actions: [], basis, memory: mem() }
  }
  const a = ev.assessments.find((x) => x.option.id === altId)!
  const ex = ev.excluded.find((e) => e.optionId === altId)!
  const reasonEn = { over_budget: 'exceeds the remaining budget', infeasible: 'fails a feasibility check', outside_window: 'delivers no benefit within the window', no_benefit: 'adds cost without improving the outcome', not_selected: 'was not selected' }[ex.reason]
  const reasonAr = { over_budget: 'يتجاوز الميزانية المتبقية', infeasible: 'لا يجتاز فحص الإمكانية', outside_window: 'لا يحقق فائدة ضمن النافذة', no_benefit: 'يضيف تكلفة دون تحسين النتيجة', not_selected: 'لم يتم اختياره' }[ex.reason]
  const nextAlt = (previous?.alternativeIds ?? []).filter((id) => id !== altId)
  return {
    intent: 'other_option',
    conclusion: L(`${a.option.title.en} (SAR ${a.option.costSarM}M, ${a.option.durationHours[0]}–${a.option.durationHours[1]} h) ${reasonEn}: ${ex.detail.en}.`, `${a.option.title.ar} (${a.option.costSarM} مليون ريال، ${a.option.durationHours[0]}–${a.option.durationHours[1]} ساعة) ${reasonAr}: ${ex.detail.ar}.`),
    points: [...a.option.constraints, ...(a.riskReduction ? [a.riskReduction] : [])],
    metrics: [{ label: L('Cost', 'التكلفة'), value: `SAR ${a.option.costSarM}M` }],
    actions: [{ kind: 'open_planning', label: L('Open response planning', 'فتح تخطيط الاستجابة') }],
    basis,
    memory: { ...(previous ?? mem()), intent: 'other_option', alternativeIds: [...nextAlt, altId] },
  }
}

function fallback(req: ExpertRequest, basis: Bilingual, mem: (e?: Partial<ExpertTurnMemory>) => ExpertTurnMemory): ExpertAnswer {
  const near = nearestQuestions(req.context, parseSlots(req.question, req.context.clockMs))
  return {
    intent: 'unknown',
    conclusion: L(
      'I could not tie that to the operating data I hold. I cover outages, substations and transformers, customers and critical facilities, telemetry over today, restoration options and the executive brief.',
      'لم أتمكن من ربط ذلك ببيانات التشغيل المتوفرة لدي. أغطي الانقطاعات والمحطات والمحولات، والعملاء والمنشآت الحرجة، والقياسات خلال اليوم، وخيارات الاستعادة، والملخص التنفيذي.',
    ),
    points: [],
    metrics: [],
    actions: near.map((q) => ({ kind: 'ask' as const, question: q, label: q })),
    basis,
    memory: mem(),
  }
}

/** Answers each part of a compound question in one turn. */
function answerMulti(req: ExpertRequest): ExpertAnswer {
  const parts: ExpertAnswer[] = []
  let previous = req.previous
  for (const q of splitParts(req.question).slice(0, 3)) {
    const a = answerLocally({ ...req, question: q, previous })
    parts.push(a)
    previous = a.memory
  }
  const actions: ExpertAction[] = []
  for (const a of parts) for (const ac of a.actions) if (actions.length < 3 && !actions.some((x) => x.kind === ac.kind)) actions.push(ac)
  const last = parts[parts.length - 1]
  return {
    intent: 'multi',
    conclusion: parts.length === 3 ? L('Three questions there; taking them in turn.', 'ثلاثة أسئلة، وسأجيب عنها بالترتيب.') : L('Two questions there; taking them in turn.', 'سؤالان، وسأجيب عنهما بالترتيب.'),
    points: [],
    metrics: [],
    actions,
    basis: last.basis,
    memory: last.memory,
    scopePatch: parts.find((a) => a.scopePatch)?.scopePatch,
    parts,
  }
}

export class LocalExpertProvider implements ExpertProvider {
  readonly id = 'local-rules-v1'
  async answer(req: ExpertRequest): Promise<ExpertAnswer> {
    return composeAnswer({ ...answerLocally(req), source: 'local' }, req)
  }
}

export const SUGGESTED_PROMPTS: Bilingual[] = [
  L('What should I be concerned about right now?', 'بماذا يجب أن أقلق الآن؟'),
  L('Which region has the greatest outage impact?', 'أي منطقة لديها أكبر أثر للانقطاع؟'),
  L('Which substations need attention?', 'أي المحطات تحتاج انتباهاً؟'),
  L('What happened at this substation?', 'ما الذي حدث في هذه المحطة؟'),
  L('Why did the transformer trip?', 'لماذا فصل المحول؟'),
  L('Which customers are affected?', 'من هم العملاء المتأثرون؟'),
  L('Is the hospital supplied?', 'هل المستشفى مغذى بالكهرباء؟'),
  L('What is the risk of a second trip?', 'ما خطر حدوث فصل ثانٍ؟'),
  L('When will customers be restored?', 'متى تعود الخدمة للعملاء؟'),
  L('Compare options within SAR 5 million', 'قارن الخيارات ضمن 5 مليون ريال'),
  L('What changes with SAR 7 million?', 'ما الذي يتغير مع 7 مليون ريال؟'),
  L('What if demand rises by 8%?', 'ماذا لو ارتفع الطلب 8%؟'),
  L('Prepare my executive brief', 'أعد ملخصي التنفيذي'),
  L('How does this work behind the scenes?', 'كيف يعمل النظام من الداخل؟'),
]

export const FOLLOW_UPS: Bilingual[] = [L('Why?', 'لماذا؟'), L('What about the other option?', 'وماذا عن الخيار الآخر؟')]
