import { describe, expect, it } from 'vitest'
import { SNAPSHOT } from '../data/snapshot'
import { telemetrySeries } from '../domain/network'
import { toMs } from '../domain/time'
import { withLead } from './compose'
import { LocalExpertProvider, type ExpertAnswer, type ExpertContext, type ExpertRequest, type Intent } from './expert'
import { LLM_TOOLS, runLlmTool, ungroundedNumbers } from './llmTools'
import { historyEvidence } from './historyAnswers'
import { parseSlots } from './nlu'

/**
 * Evaluation bank: realistic executive questions in English and Arabic, including paraphrases,
 * Gulf dialect, typos, multi-part and out-of-scope requests. Each names the answer family it
 * should reach and, where it applies, an entity and a figure the answer must contain.
 */
interface Case {
  q: string
  intent: Intent
  entity?: string
  figure?: string
  /** Workspace scope the question is asked in. */
  scope?: Partial<ExpertContext>
}

const RYD = { substationId: 'SS-RYD-247', incidentId: 'INC-RYD-0812-01', regionId: 'riyadh' }

export const BANK: Case[] = [
  // ranking
  { q: 'Top 3 substations by loading in Riyadh', intent: 'rank', entity: 'SS-RYD-247', figure: '90.1%' },
  { q: 'Which transformer is the hottest?', intent: 'rank', entity: 'TX-RYD-247-B', figure: '92.4 °C' },
  { q: 'which substaton has the higest loadng', intent: 'rank', entity: 'SS-RYD-247', figure: '90.1%' },
  { q: 'Which region has the lowest reserve?', intent: 'rank', figure: '2.8%' },
  { q: 'Rank regions by interrupted customers', intent: 'rank', figure: '13,032' },
  { q: 'Top 5 transformers by loading', intent: 'rank', entity: 'TX-RYD-247-B' },
  { q: 'Which feeders have the most customers out?', intent: 'rank', entity: 'FD-247' },
  { q: 'Which substation has the worst health index?', intent: 'rank', entity: 'SS-RYD-247' },
  { q: 'whats the most loaded transformr right now', intent: 'rank', entity: 'TX-RYD-247-B' },
  { q: 'Give me the top three substations by customers out', intent: 'rank', figure: '13,032' },
  // comparison
  { q: 'Compare Riyadh and Makkah', intent: 'compare', figure: '13,032' },
  { q: 'Compare Riyadh North 247 with Jeddah North 133', intent: 'compare', entity: 'SS-JED-133', figure: '1,461' },
  { q: 'Compare TX-RYD-247-B and TX-JUB-019-A', intent: 'compare', figure: '90.1%' },
  { q: 'Riyadh vs Asir, which is worse?', intent: 'compare', figure: '3,554' },
  // value at a past time
  { q: 'What was TX-RYD-247-B top-oil at 13:00?', intent: 'metric_at_time', figure: '88.5 °C' },
  { q: 'How many customers were out at 12:00?', intent: 'metric_at_time', figure: '3,652' },
  { q: 'What was the loading on transformer B at 1pm?', intent: 'metric_at_time', entity: 'TX-RYD-247-B', figure: '87.4%' },
  { q: 'TX-RYD-247-B temperature 2 hours ago', intent: 'metric_at_time', entity: 'TX-RYD-247-B' },
  // trend
  { q: 'Is TX-RYD-247-B loading rising?', intent: 'trend', figure: '1.8 %/h' },
  { q: 'How has top-oil changed over the last 3 hours at Riyadh North 247?', intent: 'trend', entity: 'TX-RYD-247-B' },
  { q: 'Is the temperature still going up on transformer B?', intent: 'trend', entity: 'TX-RYD-247-B' },
  // asset detail
  { q: 'Tell me about TX-RYD-247-A', intent: 'asset_detail', figure: '13:05' },
  { q: 'Tell me about FD-247-02', intent: 'asset_detail', figure: '1,981' },
  { q: 'How is Asir doing?', intent: 'asset_detail', figure: '3,554' },
  { q: 'What about transformer B?', intent: 'asset_detail', entity: 'TX-RYD-247-B', figure: '90.1%' },
  { q: 'Tell me about North District Hospital', intent: 'asset_detail', entity: 'North District Hospital' },
  // counts
  { q: 'How many hospitals are on backup?', intent: 'count', figure: '2 of 2' },
  { q: 'How many feeders are interrupted?', intent: 'count', figure: '9 of 182' },
  { q: 'How many active incidents are there?', intent: 'count', figure: '3' },
  { q: 'How many substations are in outage?', intent: 'count' },
  { q: 'How many transformers are in service at Riyadh North 247?', intent: 'count', entity: 'TX-RYD-247-B' },
  { q: 'how many hospitls on backup', intent: 'count', figure: '2 of 2' },
  // situation, cause, customers, planning
  { q: 'What should I be concerned about right now?', intent: 'concern_now', figure: '18,047' },
  { q: "What's the situation now?", intent: 'concern_now', figure: '18,047' },
  { q: 'Which substations need attention?', intent: 'attention', entity: 'Riyadh North 247' },
  { q: 'What happened at this substation?', intent: 'substation_status', entity: 'Riyadh North 247', scope: RYD },
  { q: 'Why did the transformer trip?', intent: 'cause', entity: 'TX-RYD-247-A', scope: RYD },
  { q: 'What is the risk of a second trip?', intent: 'second_trip', entity: 'TX-RYD-247-B', scope: RYD },
  { q: 'Which customers are affected?', intent: 'customers', figure: '13,032', scope: RYD },
  { q: 'Is the hospital supplied?', intent: 'critical_facility', entity: 'North District Hospital', scope: RYD },
  { q: 'When will customers be restored?', intent: 'restoration_eta', figure: '13,032', scope: RYD },
  { q: 'Compare options within SAR 5 million', intent: 'compare_options', figure: '4.8M', scope: RYD },
  { q: 'What changes with SAR 7 million?', intent: 'budget_change', scope: RYD },
  { q: 'What if demand rises by 8%?', intent: 'demand_scenario', scope: RYD },
  // multi-part
  { q: 'Why did the transformer trip and when will customers be restored?', intent: 'multi', entity: 'TX-RYD-247-A', scope: RYD },
  { q: 'Top 3 transformers by loading? And how many hospitals are on backup?', intent: 'multi', figure: '90.1%' },
  { q: 'Which region is worst hit, and what was TX-RYD-247-B top-oil at 13:00?', intent: 'multi', figure: '88.5' },
  // clarifying
  { q: 'How is the Jeddah substation doing?', intent: 'clarify', entity: 'Jeddah Al-Safa 219' },
  // honest limits
  { q: 'Dispatch a crew to 247', intent: 'limit' },
  { q: 'What is the SAIDI?', intent: 'limit' },
  { q: "What's the weather tomorrow?", intent: 'limit' },
  { q: 'Who won the football match?', intent: 'limit' },
  { q: 'What will demand be next week?', intent: 'limit' },
  { q: 'What is the bill for this customer?', intent: 'limit' },

  // Arabic (formal and Gulf dialect)
  { q: 'كم عدد المستشفيات على الاحتياطي؟', intent: 'count', figure: '2' },
  { q: 'ليش طاح المحول؟', intent: 'cause', entity: 'TX-RYD-247-A' },
  { q: 'وش الوضع الحين؟', intent: 'concern_now', figure: '18,047' },
  { q: 'قارن الرياض ومكة', intent: 'compare', figure: '13,032' },
  { q: 'اعلى 3 محطات تحميلا في الرياض', intent: 'rank', figure: '90.1%' },
  { q: 'كيف الوضع في المنطقة الشرقية؟', intent: 'asset_detail' },
  { q: 'كم كانت حرارة الزيت في TX-RYD-247-B الساعة 13:00؟', intent: 'metric_at_time', figure: '88.5' },
  { q: 'هل يرتفع تحميل TX-RYD-247-B؟', intent: 'trend', figure: '1.8' },
  { q: 'أخبرني عن FD-247-02', intent: 'asset_detail', figure: '1,981' },
  { q: 'كم عدد المغذيات المنقطعة؟', intent: 'count', figure: '9' },
  { q: 'أي المحطات تحتاج انتباهاً؟', intent: 'attention' },
  { q: 'ما خطر حدوث فصل ثانٍ؟', intent: 'second_trip', entity: 'TX-RYD-247-B', scope: RYD },
  { q: 'متى تعود الخدمة للعملاء؟', intent: 'restoration_eta', scope: RYD },
  { q: 'قارن الخيارات ضمن 5 مليون ريال', intent: 'compare_options', scope: RYD },
  { q: 'ماذا لو ارتفع الطلب 8%؟', intent: 'demand_scenario', scope: RYD },
  { q: 'أعد ملخصي التنفيذي', intent: 'brief', scope: RYD },
  { q: 'لماذا فصل المحول ومتى تعود الخدمة؟', intent: 'multi', scope: RYD },
  { q: 'كيف حال محطة جدة؟', intent: 'clarify' },
  { q: 'أرسل فريق صيانة إلى المحطة', intent: 'limit' },
  { q: 'ما هو مؤشر SAIDI؟', intent: 'limit' },
  { q: 'وش أكثر محول حار؟', intent: 'rank', entity: 'TX-RYD-247-B' },
  { q: 'أي منطقة احتياطيها أقل؟', intent: 'rank', figure: '2.8' },
  { q: 'كم عميل منقطع الحين؟', intent: 'customers', figure: '18,047' },
  { q: 'هل المستشفى شغال على الكهرباء؟', intent: 'critical_facility', scope: RYD },
  { q: 'كم حادثة نشطة؟', intent: 'count', figure: '3' },
  { q: 'قارن TX-RYD-247-B مع TX-JUB-019-A', intent: 'compare', figure: '90.1' },
  { q: 'كم كان عدد المنقطعين الساعة 12:00؟', intent: 'metric_at_time', figure: '3,652' },
  { q: 'حالة المحول B', intent: 'asset_detail', entity: 'TX-RYD-247-B' },
  { q: 'وش الطقس بكرة؟', intent: 'limit' },
  { q: 'عطني نظرة على عسير', intent: 'asset_detail', figure: '3,554' },
  // reference history and charts
  { q: 'Generate a visualization graph for the last 30 days outages', intent: 'visualize', figure: '45' },
  { q: 'chart outages by region this month', intent: 'visualize', entity: 'Riyadh', figure: '22%' },
  { q: 'plot TX-RYD-247-B top-oil over the last 30 days', intent: 'visualize', entity: 'TX-RYD-247-B', figure: '92.4 °C' },
  { q: 'customer-hours last week', intent: 'history', figure: '110,695' },
  { q: 'budget spend over the last 12 months', intent: 'history', figure: 'SAR 164.9M' },
  { q: 'compare summer and winter outages', intent: 'history', figure: '1.7' },
  { q: 'peak demand in June', intent: 'history', figure: '67,206 MW' },
  { q: 'this month against the 12-month average', intent: 'history', figure: '1.9' },
  { q: 'DGA trend for TX-RYD-247-A', intent: 'visualize', entity: 'TX-RYD-247-A', figure: '3.4 ppm' },
  { q: 'outages over the last 2 years', intent: 'limit' },
  { q: 'آخر 30 يوم انقطاعات رسم بياني', intent: 'visualize', figure: '45' },
  { q: 'رسم بياني للإنفاق خلال آخر 12 شهرا', intent: 'visualize', figure: '164.9' },
  { q: 'ذروة الطلب في الصيف مقارنة بالشتاء', intent: 'history', figure: '65,091' },
  { q: 'ساعات انقطاع العملاء الأسبوع الماضي', intent: 'history', figure: '110,695' },
  { q: 'كم عدد الحوادث في يونيو؟', intent: 'history' },
  { q: 'أي منطقة سجلت أكثر انقطاعات خلال الشهر الماضي؟', intent: 'history', entity: 'الرياض' },
  { q: 'الانقطاعات خلال السنتين الماضيتين', intent: 'limit' },
]

const ctx: ExpertContext = { clockMs: toMs(SNAPSHOT.defaultClockUtc), window: 'today', budgetSarM: 5, windowHours: 12, demandGrowthPct: 0 }
const provider = new LocalExpertProvider()
const isAr = (q: string) => /[\u0600-\u06FF]/.test(q)

async function ask(c: Case) {
  const req: ExpertRequest = { question: c.q, locale: isAr(c.q) ? 'ar' : 'en', context: { ...ctx, ...c.scope }, expertId: 'grid', turn: 1 }
  return { req, a: await provider.answer(req) }
}

const textOf = (a: ExpertAnswer, l: 'en' | 'ar'): string =>
  [withLead(a)[l], ...a.points.map((p) => p[l]), ...(a.parts ?? []).map((p) => textOf(p, l)), a.insight?.[l] ?? '', ...a.metrics.map((m) => (typeof m.value === 'string' ? m.value : m.value[l]))].join(' \n ')

/** Everything a figure may legitimately come from: the snapshot, every tool's output and the telemetry series. */
const sourceCache = new Map<string, string[]>()
function governedSources(req: ExpertRequest): string[] {
  const key = `${req.locale}|${JSON.stringify(req.context)}`
  const pct = Number(/(\d+(?:\.\d+)?)\s*%/.exec(req.question)?.[1])
  const scenario = Number.isFinite(pct) ? [JSON.stringify(runLlmTool('what_if_plan', { demand_growth_pct: pct }, req)), JSON.stringify(runLlmTool('validate_recommendation', { demand_growth_pct: pct }, req))] : []
  const hit = sourceCache.get(key)
  if (hit) return [...hit, ...scenario, ...historyOf(req), req.question]
  const out = [JSON.stringify(SNAPSHOT)]
  for (const t of LLM_TOOLS) out.push(JSON.stringify(runLlmTool(t.function.name, {}, req)))
  for (const sort of ['loading', 'customers', 'health', 'status']) out.push(JSON.stringify(runLlmTool('list_substations', { sort_by: sort, limit: 30 }, req)))
  for (const s of SNAPSHOT.substations) out.push(JSON.stringify(runLlmTool('get_substation', { substation_id: s.id }, req)), JSON.stringify(runLlmTool('what_if_second_trip', { substation_id: s.id }, req)))
  for (const f of SNAPSHOT.feeders) out.push(JSON.stringify(runLlmTool('get_feeder', { feeder_id: f.id }, req)))
  for (const tx of SNAPSHOT.transformers) {
    for (const hours of [1, 2, 3, 4, 6, 8]) out.push(JSON.stringify(runLlmTool('get_transformer_telemetry', { transformer_id: tx.id, hours }, req)))
    out.push(JSON.stringify(telemetrySeries(tx.id).map((p) => [p.loadMva, p.loadPct, p.topOilC, p.ambientC])))
  }
  sourceCache.set(key, out)
  return [...out, ...scenario, ...historyOf(req), req.question]
}

const historyOf = (req: ExpertRequest) => [JSON.stringify(historyEvidence(parseSlots(req.question, req.context.clockMs), req.context, req.previous))]

describe('question bank', () => {
  it('has around 80 questions in both languages', () => {
    expect(BANK.length).toBeGreaterThanOrEqual(80)
    expect(BANK.filter((c) => isAr(c.q)).length).toBeGreaterThanOrEqual(25)
  })

  it('answers at least 90% with the expected specific family, entity and figure', async () => {
    const misses: string[] = []
    for (const c of BANK) {
      const { req, a } = await ask(c)
      const text = textOf(a, req.locale) + ' ' + (a.howIKnow?.evidence ?? []).join(' ') + ' ' + JSON.stringify(a.memory)
      const ok = a.intent === c.intent && (!c.entity || text.includes(c.entity)) && (!c.figure || text.includes(c.figure))
      if (!ok) misses.push(`${c.q} → ${a.intent}: ${a.conclusion[req.locale].slice(0, 90)}`)
    }
    const rate = 1 - misses.length / BANK.length
    expect(rate, misses.join('\n')).toBeGreaterThanOrEqual(0.9)
    expect(misses, misses.join('\n')).toEqual([])
  })

  it('never falls back to a generic answer for an in-scope question', async () => {
    for (const c of BANK.filter((x) => x.intent !== 'limit')) {
      const { a } = await ask(c)
      expect(a.intent, c.q).not.toBe('unknown')
    }
  })

  it('traces every figure to the governed snapshot or a tool result', async () => {
    const bad: string[] = []
    for (const c of BANK) {
      const { req, a } = await ask(c)
      const sources = governedSources(req)
      for (const l of ['en', 'ar'] as const) {
        const u = ungroundedNumbers(textOf(a, l), sources)
        if (u.length) bad.push(`${c.q} [${l}]: ${u.join(', ')}`)
      }
    }
    expect(bad, bad.join('\n')).toEqual([])
  }, 60_000)

  it('meets out-of-scope questions with an honest limit and somewhere to go next', async () => {
    for (const c of BANK.filter((x) => x.intent === 'limit')) {
      const { a } = await ask(c)
      expect(a.actions.some((x) => x.kind === 'ask'), c.q).toBe(true)
      expect(a.conclusion.en, c.q).not.toMatch(/\d+(\.\d+)?\s?%\s*(confidence|probability)/i)
    }
  })

  it('keeps executive guardrails in every answer', async () => {
    for (const c of BANK) {
      const { a } = await ask(c)
      const en = textOf(a, 'en')
      expect(en, c.q).not.toMatch(/confidence|probability of \d|SAIFI \d|SAIDI \d/i)
      expect(en, c.q).not.toMatch(/\b(dispatched|have sent|switched|opened the breaker)\b/i)
      if (/health index/.test(en)) expect(en, c.q).toMatch(/heuristic/)
    }
  })

  it('gives follow-ups and provenance with each data answer', async () => {
    for (const c of BANK.filter((x) => !['limit', 'clarify'].includes(x.intent))) {
      const { a } = await ask(c)
      expect(a.howIKnow?.notes.length, c.q).toBeGreaterThan(0)
      expect(a.howIKnow?.tools.length, c.q).toBeGreaterThan(0)
    }
  })
})
