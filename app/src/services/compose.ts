import { SNAPSHOT } from '../data/snapshot'
import { facilityStatus, regionSummaries } from '../domain/analytics'
import { IDX, OFFICE_SIGNAL, substationCondition, telemetryAt, transformerState } from '../domain/network'
import { formatIsoDate, formatTime } from '../domain/time'
import type { Bilingual } from '../domain/types'
import { placeName } from '../data/synthetic/org'
import type { ExpertAnswer, ExpertRequest, Intent } from './expert'
import { METRIC_DOMAIN, type HistDomain } from '../domain/history'
import { HISTORY_TOOL } from './historyAnswers'
import { topicOwner } from './routing'

const L = (en: string, ar: string): Bilingual => ({ en, ar })
const r1 = (v: number) => (Math.round(v * 10) / 10).toFixed(1)
const subName = (id: string) => IDX.substation.get(id)?.name
const regName = (id: string) => SNAPSHOT.regions.find((r) => r.id === id)?.name

/** Intents answered without data: no opener, insight or provenance. */
const QUIET: Intent[] = ['architecture', 'clarify', 'limit', 'why', 'other_option', 'unknown']

/* ---------- Voice ---------- */

const OPENERS: Record<string, Bilingual[]> = {
  grid: [L('', ''), L('Short answer:', 'باختصار:'), L('From the control-room view,', 'من منظور غرفة التحكم،'), L('Here is where it stands.', 'هذا هو الوضع.')],
  asset: [L('', ''), L('Looking at the asset data,', 'بالنظر إلى بيانات الأصول،'), L('From the telemetry,', 'من القياسات،'), L('On the equipment side,', 'من جهة المعدات،')],
  customer: [L('', ''), L('For customers,', 'بالنسبة للعملاء،'), L('On the customer side,', 'من جهة العملاء،'), L('Put simply,', 'ببساطة،')],
  planning: [L('', ''), L('On the numbers,', 'بالأرقام،'), L('In planning terms,', 'من منظور التخطيط،'), L('Weighing it up,', 'بالموازنة،')],
}

const opener = (expertId: string | undefined, turn: number) => {
  const set = OPENERS[expertId ?? 'grid'] ?? OPENERS.grid
  return set[turn % set.length]
}

const NOTICE: Bilingual[] = [L('I also noticed', 'لاحظت أيضاً'), L('Worth knowing:', 'من المفيد معرفة أن'), L('One more thing:', 'أمر آخر:')]

/* ---------- Insights: checks over the snapshot at the current clock ---------- */

interface Insight {
  key: string
  mentions: string[]
  text: Bilingual
}

export function snapshotInsights(clockMs: number): Insight[] {
  const out: Insight[] = []
  for (const tx of SNAPSHOT.transformers) {
    if (transformerState(tx, clockMs) !== 'in_service') continue
    const t = telemetryAt(tx.id, clockMs)
    const ss = IDX.substation.get(tx.substationId)!
    const siblingsOut = ss.transformerIds.filter((id) => id !== tx.id && transformerState(IDX.transformer.get(id)!, clockMs) !== 'in_service').length
    if (t.loadPct >= 90 || t.topOilC >= tx.topOilAlarmC) {
      const alone = siblingsOut === ss.transformerIds.length - 1
      out.push({
        key: `hot:${tx.id}`,
        mentions: [tx.id, `${r1(t.topOilC)} °C`],
        text: L(
          `${tx.id}${alone ? `, the only transformer still in service at ${ss.name.en},` : ''} is at ${r1(t.loadPct)}% loading with top-oil ${r1(t.topOilC)} °C against a ${tx.topOilAlarmC} °C alarm.`,
          `${tx.id}${alone ? `، المحول الوحيد العامل في ${ss.name.ar}،` : ''} عند تحميل ${r1(t.loadPct)}% وحرارة زيت علوي ${r1(t.topOilC)} °م مقابل إنذار ${tx.topOilAlarmC} °م.`,
        ),
      })
    }
  }
  for (const tx of SNAPSHOT.transformers) {
    if (tx.dga === 'normal' || transformerState(tx, clockMs) !== 'in_service') continue
    out.push({
      key: `dga:${tx.id}`,
      mentions: [tx.id, 'DGA'],
      text: L(
        `the last DGA sample for ${tx.id} is at ${tx.dga}, taken ${formatTime(tx.dgaSampledAtUtc, 'en')} on ${formatIsoDate(tx.dgaSampledAtUtc)}.`,
        `آخر عينة تحليل غازات لـ ${tx.id} بمستوى ${tx.dga === 'alert' ? 'إنذار' : 'تحذير'}، أُخذت ${formatTime(tx.dgaSampledAtUtc, 'ar')} في ${formatIsoDate(tx.dgaSampledAtUtc)}.`,
      ),
    })
  }
  for (const cf of SNAPSHOT.criticalFacilities) {
    if (!facilityStatus(cf.id, clockMs).onBackup) continue
    out.push({
      key: `backup:${cf.id}`,
      mentions: [cf.name.en, cf.name.ar],
      text: L(`${cf.name.en} is on backup supply, with ${cf.backupHours} h of declared autonomy.`, `${cf.name.ar} على التغذية الاحتياطية، باستقلالية معلنة ${cf.backupHours} ساعة.`),
    })
  }
  for (const r of regionSummaries(clockMs).filter((x) => x.reservePct < 5)) {
    const name = regName(r.regionId)!
    out.push({
      key: `reserve:${r.regionId}`,
      mentions: [`reserve ${Math.round(r.reserveMw)}`, `${r1(r.reservePct)}%`],
      text: L(
        `${name.en} reserve is down to ${Math.round(r.reserveMw).toLocaleString('en-US')} MW (${r1(r.reservePct)}%).`,
        `احتياطي ${name.ar} انخفض إلى ${Math.round(r.reserveMw).toLocaleString('en-US')} ميجاواط (${r1(r.reservePct)}%).`,
      ),
    })
  }
  return out
}

/* ---------- Follow-ups built from the answer ---------- */

const q = (en: string, ar: string) => L(en, ar)

function followUpsFor(a: ExpertAnswer, clockMs: number, asked = ''): Bilingual[] {
  const m = a.memory
  const ss = m.substationId ? subName(m.substationId) : undefined
  const tx = m.transformerId ?? (m.substationId ? IDX.substation.get(m.substationId)?.transformerIds.find((id) => transformerState(IDX.transformer.get(id)!, clockMs) === 'in_service') : undefined)
  const ranked = m.ranked ?? []
  const label = (id: string) => (IDX.substation.get(id) ? subName(id)! : regName(id) ?? L(id, id))
  const out: Bilingual[] = []
  const hourBefore = formatTime(clockMs - 3600_000, 'en', false)
  switch (a.intent) {
    case 'rank':
      if (ranked[0]) out.push(q(`Tell me about ${label(ranked[0]).en}`, `أخبرني عن ${label(ranked[0]).ar}`))
      if (ranked[0] && ranked[1]) out.push(q(`Compare ${label(ranked[0]).en} with ${label(ranked[1]).en}`, `قارن ${label(ranked[0]).ar} مع ${label(ranked[1]).ar}`))
      if (ranked[0]?.startsWith('TX-')) out.push(q(`Is ${ranked[0]} loading rising?`, `هل يرتفع تحميل ${ranked[0]}؟`))
      break
    case 'compare':
      for (const id of (m.compared ?? []).slice(0, 2)) out.push(q(`Tell me about ${label(id).en}`, `أخبرني عن ${label(id).ar}`))
      break
    case 'metric_at_time':
    case 'trend':
      if (tx) out.push(q(`Is ${tx} loading rising?`, `هل يرتفع تحميل ${tx}؟`))
      if (tx && a.intent === 'trend') out.push(q(`What was ${tx} top-oil at ${hourBefore}?`, `كم كانت حرارة الزيت في ${tx} الساعة ${hourBefore}؟`))
      out.push(q('What is the risk of a second trip?', 'ما خطر حدوث فصل ثانٍ؟'))
      break
    case 'asset_detail':
      if (tx) out.push(q(`Is ${tx} loading rising?`, `هل يرتفع تحميل ${tx}؟`), q(`What was ${tx} top-oil at ${hourBefore}?`, `كم كانت حرارة الزيت في ${tx} الساعة ${hourBefore}؟`))
      if (m.regionId && !tx) out.push(q(`Top 3 substations by loading in ${regName(m.regionId)!.en}`, `أعلى 3 محطات تحميلاً في ${regName(m.regionId)!.ar}`))
      if (ss) out.push(q('Which customers are affected?', 'من هم العملاء المتأثرون؟'))
      break
    case 'count':
      out.push(q('Which customers are affected?', 'من هم العملاء المتأثرون؟'), q('When will customers be restored?', 'متى تعود الخدمة للعملاء؟'), q('Which region has the greatest outage impact?', 'أي منطقة لديها أكبر أثر للانقطاع؟'))
      break
    case 'concern_now':
    case 'substation_status':
    case 'attention': {
      const signal = (a.intent === 'substation_status' ? (m.substationId ? [m.substationId] : []) : Object.keys(OFFICE_SIGNAL))
        .map((id) => substationCondition(id, clockMs).repeatTrips)
        .find((r) => r)
      const own = a.intent === 'substation_status' && signal
      if (!own) out.push(q('Why did the transformer trip?', 'لماذا فصل المحول؟'))
      if (signal) out.push(q(`Why does ${signal.office} keep tripping?`, `لماذا يتكرر الفصل في ${placeName(signal.office).ar}؟`))
      out.push(q('Top 3 transformers by loading', 'أعلى 3 محولات تحميلاً'))
      if (tx) out.push(q(`Is ${tx} loading rising?`, `هل يرتفع تحميل ${tx}؟`))
      break
    }
    case 'cause':
      out.push(q('What is the risk of a second trip?', 'ما خطر حدوث فصل ثانٍ؟'), q('When will customers be restored?', 'متى تعود الخدمة للعملاء؟'))
      break
    case 'second_trip':
      if (tx) out.push(q(`Is ${tx} loading rising?`, `هل يرتفع تحميل ${tx}؟`))
      out.push(q('Compare options within SAR 5 million', 'قارن الخيارات ضمن 5 مليون ريال'))
      break
    case 'customers':
    case 'critical_facility':
    case 'region_impact':
      out.push(q('How many hospitals are on backup?', 'كم عدد المستشفيات على الاحتياطي؟'), q('When will customers be restored?', 'متى تعود الخدمة للعملاء؟'))
      break
    case 'restoration_eta':
    case 'compare_options':
    case 'budget_change':
    case 'demand_scenario':
      out.push(q('Why?', 'لماذا؟'), q('What about the other option?', 'وماذا عن الخيار الآخر؟'), q('What if demand rises by 8%?', 'ماذا لو ارتفع الطلب 8%؟'))
      break
    case 'visualize':
    case 'history': {
      const h = m.hist
      if (!h) break
      const dom = METRIC_DOMAIN[h.metric]
      if (a.intent === 'history') out.push(q('Show this as a chart', 'اعرض ذلك في رسم بياني'))
      if (!h.by && (h.metric === 'incidents' || h.metric === 'connections' || h.metric === 'customer_hours')) out.push(q('Break it down by cause', 'قسّمها حسب السبب'), q('Break it down by region', 'قسّمها حسب المنطقة'))
      if (h.metric === 'spend') out.push(q('Break it down by cause', 'قسّمها حسب السبب'))
      if (h.windows.length === 1 && h.windows[0].from - h.windows[0].to < 120) out.push(q(`Compare summer and winter ${dom === 'asset' ? 'top-oil' : dom === 'budget' ? 'spend' : dom === 'demand' ? 'peak demand' : 'outages'}`, `قارن ${dom === 'asset' ? 'حرارة الزيت' : dom === 'budget' ? 'الإنفاق' : dom === 'demand' ? 'ذروة الطلب' : 'الانقطاعات'} بين الصيف والشتاء`))
      if (dom === 'asset' && h.metric !== 'dga') out.push(q('Plot the DGA trend for TX-RYD-247-A', 'ارسم اتجاه تحليل الغازات لـ TX-RYD-247-A'))
      if (h.windows[0]?.from !== 364) out.push(q('Show the last 12 months', 'اعرض آخر 12 شهراً'))
      break
    }
    case 'multi':
      for (const p of a.parts ?? []) out.push(...followUpsFor(p, clockMs, asked))
      break
  }
  const norm = (t: string) => t.toLowerCase().replace(/[?؟.!\s]+/g, ' ').trim()
  const seen = new Set<string>([norm(asked)])
  return out.filter((f) => !seen.has(norm(f.en)) && !seen.has(norm(f.ar)) && seen.add(norm(f.en))).slice(0, 3)
}

/* ---------- Provenance ---------- */

const INTENT_TOOLS: Partial<Record<Intent, string[]>> = {
  rank: ['list_substations', 'get_transformer_telemetry'],
  compare: ['compare_regions', 'list_substations'],
  metric_at_time: ['get_transformer_telemetry'],
  trend: ['get_transformer_telemetry'],
  asset_detail: ['get_substation', 'get_feeder', 'get_transformer_telemetry'],
  count: ['list_facilities', 'list_incidents'],
  concern_now: ['get_national_situation'],
  region_impact: ['compare_regions'],
  attention: ['list_substations'],
  substation_status: ['get_substation'],
  cause: ['get_event_timeline', 'get_transformer_telemetry'],
  second_trip: ['what_if_second_trip'],
  customers: ['calculate_customer_impact'],
  critical_facility: ['list_facilities'],
  restoration_eta: ['what_if_plan'],
  compare_options: ['what_if_plan'],
  budget_change: ['what_if_plan'],
  demand_scenario: ['what_if_plan'],
  brief: ['get_national_situation', 'what_if_plan'],
  recommend: ['get_national_situation', 'what_if_plan'],
}

const ID_RE = /\b(?:SS|TX|FD|INC|TIE|MSS|CF|FAC)-[A-Z0-9]+(?:-[A-Z0-9]+)*\b/g

const textOf = (a: ExpertAnswer): string[] => [a.conclusion.en, ...a.points.map((p) => p.en), ...(a.parts ?? []).flatMap(textOf)]

function evidenceOf(a: ExpertAnswer): string[] {
  const ids = new Set<string>()
  for (const t of textOf(a)) for (const m of t.matchAll(ID_RE)) ids.add(m[0])
  for (const id of [a.memory.substationId, a.memory.transformerId, a.memory.incidentId, ...(a.memory.ranked ?? []), ...(a.memory.compared ?? [])]) if (id) ids.add(id)
  return [...ids].slice(0, 8)
}

function notesOf(a: ExpertAnswer, insight: boolean): Bilingual[] {
  const all = textOf(a).join(' ')
  const notes: Bilingual[] = [L(`Operating snapshot ${SNAPSHOT.version}; times in Asia/Riyadh.`, `اللقطة التشغيلية ${SNAPSHOT.version}؛ الأوقات بتوقيت الرياض.`)]
  if (/health index/.test(all)) notes.push(L('The health index is a heuristic, not a condition assessment.', 'مؤشر الصحة تقديري وليس تقييماً للحالة.'))
  if (/\bMW\b/.test(all) && /feeder|FD-/.test(all)) notes.push(L('Feeder MW uses a 0.95 power factor.', 'ميجاواط المغذي بمعامل قدرة 0.95.'))
  if (a.intent === 'trend') notes.push(L('Trends are straight-line extrapolations, not forecasts.', 'الاتجاهات استقراء خطي وليست تنبؤات.'))
  if (a.memory.hist && (a.intent === 'history' || a.intent === 'visualize'))
    notes.push(L(`${HIST_SOURCE[METRIC_DOMAIN[a.memory.hist.metric]].en} (reference data, 12 months); today comes from the operating snapshot.`, `${HIST_SOURCE[METRIC_DOMAIN[a.memory.hist.metric]].ar} (بيانات مرجعية، 12 شهراً)؛ وقيم اليوم من اللقطة التشغيلية.`))
  if (insight) notes.push(L('“I also noticed” is an observation from the snapshot, not a prediction.', '«لاحظت أيضاً» ملاحظة من اللقطة وليست تنبؤاً.'))
  return notes
}

const HIST_SOURCE: Record<HistDomain, Bilingual> = {
  outages: L('Outage history', 'سجل الانقطاعات'),
  asset: L('Asset history', 'سجل الأصول'),
  customer: L('Customer impact history', 'سجل أثر العملاء'),
  budget: L('Budget history', 'سجل الميزانية'),
  demand: L('Demand history', 'سجل الطلب'),
}

const LOWER_START = /^(Over|Today|Summer|Winter|Spring|Autumn|By|Within|At|The|There|Without|Neither|Suspected|Priority|In|On|Of|Across|Yes|No|Two|Three|None|All)\b/

/** Conclusion with the persona opener; an English opener ending in a comma runs into the sentence. */
export function withLead(a: Pick<ExpertAnswer, 'lead' | 'conclusion'>): Bilingual {
  if (!a.lead) return a.conclusion
  const en = a.lead.en.endsWith(',') && LOWER_START.test(a.conclusion.en) ? a.conclusion.en[0].toLowerCase() + a.conclusion.en.slice(1) : a.conclusion.en
  return L(`${a.lead.en} ${en}`, `${a.lead.ar} ${a.conclusion.ar}`)
}

/** An unanswerable question points to the expert whose subject it is, or names them when they are on request. */
function withReferral(a: ExpertAnswer, req: ExpertRequest): ExpertAnswer {
  if (a.intent !== 'unknown' && a.intent !== 'limit') return a
  if (a.actions.some((x) => x.kind === 'handoff')) return a
  const owner = topicOwner(req.question)
  if (!owner || owner.id === (req.expertId ?? 'grid')) return a
  if (!owner.available) {
    const said = `${a.conclusion.en} ${a.points.map((p) => p.en).join(' ')}`
    if (said.includes(owner.name.en)) return a
    return { ...a, points: [...a.points, L(`${owner.persona.en}, our ${owner.name.en}, covers this and is available on request.`, `يغطي هذا ${owner.persona.ar}، ${owner.name.ar}، وهو متاح عند الطلب.`)] }
  }
  if (a.intent === 'limit') return a
  return {
    ...a,
    actions: [{ kind: 'handoff', expertId: owner.id, question: req.question, label: L(`Ask ${owner.persona.en}, ${owner.name.en}`, `اسأل ${owner.persona.ar}، ${owner.name.ar}`) }, ...a.actions],
  }
}

/** Shapes a local answer into a conversational reply: opener, one observation, follow-ups and provenance. */
export function composeAnswer(a: ExpertAnswer, req: ExpertRequest): ExpertAnswer {
  const clockMs = req.context.clockMs
  const turn = req.turn ?? 0
  if (QUIET.includes(a.intent)) return { ...withReferral(a, req), followUps: a.followUps ?? followUpsFor(a, clockMs, req.question), memory: { ...a.memory, noticed: req.previous?.noticed } }
  const hist = a.intent === 'history' || a.intent === 'visualize'
  const said = textOf(a).join(' ')
  const noticed = req.previous?.noticed ?? []
  const pick = hist ? undefined : snapshotInsights(clockMs).find((i) => !noticed.includes(i.key) && !i.mentions.some((m) => said.includes(m)))
  const lead = opener(req.expertId, turn)
  const notice = NOTICE[turn % NOTICE.length]
  return {
    ...a,
    lead: lead.en && a.intent !== 'multi' ? lead : undefined,
    insight: pick ? L(`${notice.en} ${pick.text.en}`, `${notice.ar} ${pick.text.ar}`) : undefined,
    followUps: followUpsFor(a, clockMs, req.question),
    howIKnow: {
      specialists: [],
      tools: hist && a.memory.hist ? [HISTORY_TOOL[METRIC_DOMAIN[a.memory.hist.metric]]] : INTENT_TOOLS[a.intent] ?? [...new Set((a.parts ?? []).flatMap((p) => INTENT_TOOLS[p.intent] ?? []))],
      evidence: evidenceOf(a),
      notes: notesOf(a, !!pick),
    },
    memory: { ...a.memory, noticed: pick ? [...noticed, pick.key] : noticed },
  }
}
