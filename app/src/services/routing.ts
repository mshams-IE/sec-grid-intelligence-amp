import { METRIC_DOMAIN, type HistDomain } from '../domain/history'
import { EXPERTS, expertById, type ExpertDef, type ExpertId } from '../features/experts/catalog'
import type { ExpertTurnMemory, Intent } from './expert'
import { FROM_METRIC } from './historyAnswers'
import { fold, parseSlots } from './nlu'

/** Reference-history domain a chart or history question is about. */
export function historyDomainOf(question: string, previous?: ExpertTurnMemory, clockMs?: number): HistDomain {
  const s = parseSlots(question, clockMs ?? Date.now())
  const metric = s.histMetric ?? (s.metric ? FROM_METRIC[s.metric] : undefined) ?? previous?.hist?.metric ?? 'incidents'
  return METRIC_DOMAIN[metric]
}

export function takes(expert: ExpertDef, intent: Intent, domain?: HistDomain): boolean {
  if (expert.intents !== 'all' && !expert.intents.includes(intent)) return false
  if ((intent === 'visualize' || intent === 'history') && domain) return expert.historyDomains === 'all' || expert.historyDomains.includes(domain)
  return true
}

const DOMAIN_OWNER: Record<HistDomain, ExpertId> = { outages: 'grid', asset: 'asset', customer: 'customer', budget: 'planning', demand: 'planning' }

const INTENT_OWNER: Partial<Record<Intent, ExpertId>> = {
  attention: 'asset',
  substation_status: 'asset',
  cause: 'asset',
  second_trip: 'asset',
  metric_at_time: 'asset',
  trend: 'asset',
  asset_detail: 'asset',
  customers: 'customer',
  critical_facility: 'customer',
  region_impact: 'customer',
  restoration_eta: 'customer',
  compare_options: 'planning',
  budget_change: 'planning',
  demand_scenario: 'planning',
  brief: 'planning',
  recommend: 'planning',
}

const TOPICS: [ExpertId, string[]][] = [
  ['field', ['crew', 'crews', 'dispatch', 'technician', 'work order', 'الفرق', 'فريق ميداني', 'فني', 'امر عمل', 'اوامر العمل', 'طاقم']],
  ['forecast', ['forecast', 'next month', 'next year', 'next week', 'tomorrow', 'توقع', 'الشهر القادم', 'العام القادم', 'الاسبوع القادم', 'غدا']],
  ['planning', ['budget', 'spend', 'spending', 'cost', 'allocation', 'option', 'options', 'demand', 'brief', 'الميزانيه', 'الانفاق', 'التكلفه', 'المخصص', 'الخيارات', 'الطلب', 'الملخص']],
  ['asset', ['dga', 'dissolved gas', 'top-oil', 'top oil', 'health index', 'transformer', 'transformers', 'oil', 'تحليل الغازات', 'الزيت', 'مؤشر الصحه', 'المحول', 'المحولات']],
  ['customer', ['customer', 'customers', 'hospital', 'critical facilit', 'restored', 'restoration', 'العملاء', 'المستشفي', 'المنشات الحرجه', 'الاستعاده', 'عوده الخدمه']],
  ['grid', ['outage', 'outages', 'incident', 'incidents', 'substation', 'region', 'الانقطاعات', 'انقطاع', 'الحوادث', 'المحطه', 'المنطقه']],
]

/** Expert whose subject the question is about, by its words alone; may be one available on request. */
export function topicOwner(question: string): ExpertDef | undefined {
  const q = fold(question)
  const hit = TOPICS.find(([, words]) => words.some((w) => new RegExp(`(^|[^\\p{L}\\d])${fold(w)}`, 'u').test(q)))
  return hit ? expertById(hit[0]) : undefined
}

/** The available expert best placed to answer, never the one already asked unless nobody else can. */
export function bestExpertFor(intent: Intent, question: string, current: ExpertId, previous?: ExpertTurnMemory, clockMs?: number): ExpertDef {
  const domain = intent === 'visualize' || intent === 'history' ? historyDomainOf(question, previous, clockMs) : undefined
  const candidates = [
    domain ? DOMAIN_OWNER[domain] : INTENT_OWNER[intent],
    intent === 'unknown' || intent === 'limit' ? topicOwner(question)?.id : undefined,
    'grid' as ExpertId,
  ]
  for (const id of candidates) {
    const e = id ? expertById(id) : undefined
    if (e && e.available && e.id !== current && takes(e, intent, domain)) return e
  }
  return EXPERTS.find((e) => e.available && e.id !== current && takes(e, intent, domain)) ?? expertById('grid')
}
