import { SNAPSHOT } from '../../data/snapshot'
import { interruptedCustomers } from '../../domain/analytics'
import { IDX, feederStatus, telemetryAt } from '../../domain/network'
import { formatTime, toMs } from '../../domain/time'
import type { AgentRun, AgentStepId, Bilingual } from '../../domain/types'
import { classify } from '../../services/expert'
import { STEP_TOOL } from '../../services/orchestrator'

const L = (en: string, ar: string): Bilingual => ({ en, ar })

export interface TraceHop {
  nodes: string[]
  edges: string[]
  title: Bilingual
  detail: Bilingual
  code?: string
  ms: number
  /** Measured duration from an actual run, when available. */
  measuredMs?: number
}

export interface Trace {
  id: 'incident' | 'question'
  title: Bilingual
  hops: TraceHop[]
  finale?: { label: Bilingual; value: number }
}

const INCIDENT_ID = 'INC-RYD-0812-01'
const SS = 'SS-RYD-247'
const TX = 'TX-RYD-247-A'

export function incidentTrace(): Trace {
  const tx = IDX.transformer.get(TX)!
  const trip = toMs(tx.trippedAtUtc!)
  const after = trip + 60_000
  const tel = telemetryAt(TX, trip)
  const cust = interruptedCustomers(after, { substationId: SS }, INCIDENT_ID)
  const ss = IDX.substation.get(SS)!
  const feedersOut = ss.feederIds.filter((f) => feederStatus(f, after) !== 'energised').length
  const at = (l: 'en' | 'ar') => formatTime(trip, l)
  return {
    id: 'incident',
    title: L('Trace the 13:05 transformer trip', 'تتبع فصل المحول الساعة 13:05'),
    finale: { label: L('connections interrupted, deduplicated', 'توصيلة منقطعة دون تكرار'), value: cust.connections },
    hops: [
      {
        nodes: ['scada'],
        edges: [],
        title: L('Breaker opens at Riyadh North 247', 'فتح القاطع في شمال الرياض 247'),
        detail: L(`${TX} overtemperature protection at ${at('en')}; top-oil ${tel.topOilC.toFixed(1)} °C.`, `حماية الحرارة للمحول ${TX} الساعة ${at('ar')}؛ الزيت العلوي ${tel.topOilC.toFixed(1)} °م.`),
        code: `52-${TX} OPEN`,
        ms: 1500,
      },
      {
        nodes: ['nifi'],
        edges: ['scada-nifi'],
        title: L('Ingested with provenance', 'استيعاب مع تتبع المصدر'),
        detail: L('The SCADA flow normalises the event and stamps its source and time.', 'يوحد تدفق سكادا الحدث ويختمه بمصدره ووقته.'),
        code: 'flow: scada-events',
        ms: 1300,
      },
      {
        nodes: ['kafka'],
        edges: ['nifi-kafka'],
        title: L('Published to the event backbone', 'نشر إلى عمود الأحداث'),
        detail: L('Ordered and durable, so the investigation can replay it exactly.', 'مرتب ومتين لتتمكن عملية التحقيق من إعادة تشغيله بدقة.'),
        code: 'topic: grid.scada.events',
        ms: 1300,
      },
      {
        nodes: ['flink'],
        edges: ['kafka-flink'],
        title: L('Streaming rule opens the incident', 'قاعدة التدفق تفتح الحادث'),
        detail: L(`Breaker open + top-oil above trip setting → ${INCIDENT_ID}, critical.`, `قاطع مفتوح + زيت علوي فوق حد الفصل ← ${INCIDENT_ID}، حرج.`),
        code: 'rule: transformer_thermal_trip',
        ms: 1600,
      },
      {
        nodes: ['oms', 'iceberg'],
        edges: ['flink-iceberg', 'oms-nifi', 'kafka-iceberg'],
        title: L('Incident and interruptions recorded', 'تسجيل الحادث والانقطاعات'),
        detail: L(`${feedersOut} feeders interrupted; OMS records joined to the incident in Iceberg.`, `انقطاع ${feedersOut} مغذيات؛ دمج سجلات إدارة الانقطاعات مع الحادث في Iceberg.`),
        code: 'ops.incidents · ops.interruptions',
        ms: 1600,
      },
      {
        nodes: ['gis', 'cdw'],
        edges: ['gis-nifi', 'iceberg-cdw'],
        title: L('Customer impact calculated', 'حساب أثر العملاء'),
        detail: L(`Feeder-to-customer mapping from GIS; ${cust.groups} customer groups, ${cust.critical} critical, counted once each.`, `ربط المغذيات بالعملاء من نظم المعلومات الجغرافية؛ ${cust.groups} مجموعات عملاء، ${cust.critical} حرجة، تُحسب مرة واحدة.`),
        code: 'view: customer_impact',
        ms: 1600,
      },
      {
        nodes: ['agents', 'models', 'rag'],
        edges: ['flink-agents', 'cdw-agents', 'models-agents', 'rag-agents'],
        title: L('Operations agents start investigating', 'وكلاء العمليات يبدأون التحقيق'),
        detail: L('Topology, diagnostics and customer agents work in parallel with the thermal model and procedures.', 'يعمل وكلاء الطوبولوجيا والتشخيص والعملاء بالتوازي مع النموذج الحراري والإجراءات.'),
        code: 'getIncidentContext → 3 specialists',
        ms: 1800,
      },
      {
        nodes: ['inference', 'expert'],
        edges: ['agents-inference', 'agents-expert'],
        title: L('Executive screen updates', 'تحديث الشاشة التنفيذية'),
        detail: L('The incident, KPIs and map update; the expert is ready to answer.', 'تتحدث بيانات الحادث والمؤشرات والخريطة؛ والخبير جاهز للإجابة.'),
        ms: 1600,
      },
    ],
  }
}

const TOOL_NODES: Record<AgentStepId, string[]> = {
  orchestrator: ['flink', 'iceberg'],
  topology: ['iceberg'],
  diagnostics: ['iceberg', 'models'],
  customer: ['cdw'],
  planning: ['models'],
  validation: ['sdx'],
  briefing: ['inference', 'briefs'],
}

const INTENT_LABEL: Partial<Record<ReturnType<typeof classify>, Bilingual>> = {
  concern_now: L('current concerns', 'المخاوف الحالية'),
  region_impact: L('regional impact', 'الأثر الإقليمي'),
  attention: L('substations needing attention', 'المحطات التي تحتاج انتباهاً'),
  substation_status: L('substation status', 'حالة المحطة'),
  cause: L('cause analysis', 'تحليل السبب'),
  customers: L('customer impact', 'أثر العملاء'),
  critical_facility: L('critical facilities', 'المنشآت الحرجة'),
  second_trip: L('second-trip risk', 'خطر الفصل الثاني'),
  restoration_eta: L('restoration time', 'وقت الاستعادة'),
  compare_options: L('option comparison', 'مقارنة الخيارات'),
  budget_change: L('budget change', 'تغيير الميزانية'),
  demand_scenario: L('demand scenario', 'سيناريو الطلب'),
  brief: L('executive brief', 'الملخص التنفيذي'),
}

function stepMs(run: AgentRun | undefined, ids: AgentStepId[]) {
  if (!run) return undefined
  const d = ids.map((id) => {
    const s = run.steps.find((x) => x.id === id)
    return s?.startedAtMs && s.finishedAtMs ? s.finishedAtMs - s.startedAtMs : 0
  })
  const m = Math.max(...d)
  return m > 0 ? m : undefined
}

export function questionTrace(question: string, run?: AgentRun): Trace {
  const intent = classify(question)
  const il = INTENT_LABEL[intent] ?? L('general question', 'سؤال عام')
  const tools = (ids: AgentStepId[]) => ids.map((id) => STEP_TOOL[id]).join(' · ')
  const usable = run && run.state === 'completed' ? run : undefined
  return {
    id: 'question',
    title: L('Trace a question', 'تتبع سؤال'),
    hops: [
      {
        nodes: ['expert'],
        edges: [],
        title: L('Question asked', 'طرح السؤال'),
        detail: L(`“${question}” with the current screen scope.`, `«${question}» مع نطاق الشاشة الحالي.`),
        ms: 1300,
      },
      {
        nodes: ['agents', 'inference'],
        edges: ['agents-expert', 'agents-inference'],
        title: L('Understood and planned', 'الفهم والتخطيط'),
        detail: L(`Intent: ${il.en}. The model chooses which tools to call; it does not produce numbers itself.`, `الغرض: ${il.ar}. يختار النموذج الأدوات المطلوبة ولا ينتج الأرقام بنفسه.`),
        code: `intent: ${intent}`,
        ms: 1500,
      },
      {
        nodes: ['agents', ...TOOL_NODES.orchestrator],
        edges: ['flink-agents'],
        title: L('Incident context', 'سياق الحادث'),
        detail: L('Live incident state and its timeline.', 'حالة الحادث الحية وجدوله الزمني.'),
        code: tools(['orchestrator']),
        ms: 1300,
        measuredMs: stepMs(usable, ['orchestrator']),
      },
      {
        nodes: ['agents', 'iceberg', 'models', 'cdw'],
        edges: ['cdw-agents', 'models-agents', 'iceberg-cdw', 'iceberg-models'],
        title: L('Specialists in parallel', 'المتخصصون بالتوازي'),
        detail: L('Network topology, transformer condition and customer impact from governed tables.', 'طوبولوجيا الشبكة وحالة المحولات وأثر العملاء من الجداول المحكومة.'),
        code: tools(['topology', 'diagnostics', 'customer']),
        ms: 1800,
        measuredMs: stepMs(usable, ['topology', 'diagnostics', 'customer']),
      },
      {
        nodes: ['agents', ...TOOL_NODES.planning, 'sdx'],
        edges: ['models-agents', 'sdx-rag'],
        title: L('Options checked against policy', 'فحص الخيارات مقابل السياسة'),
        detail: L('Budget, window and limits; prerequisites and evidence validated before anything is recommended.', 'الميزانية والنافذة والحدود؛ والتحقق من الشروط والأدلة قبل أي توصية.'),
        code: tools(['planning', 'validation']),
        ms: 1600,
        measuredMs: stepMs(usable, ['planning', 'validation']),
      },
      {
        nodes: ['inference', 'expert', 'briefs'],
        edges: ['agents-inference', 'agents-expert', 'agents-briefs'],
        title: L('Answer composed from tool results', 'صياغة الإجابة من نتائج الأدوات'),
        detail: L('Every number in the answer is checked against the tool outputs, with evidence references.', 'يُطابق كل رقم في الإجابة مع مخرجات الأدوات، مع مراجع الأدلة.'),
        code: tools(['briefing']),
        ms: 1600,
        measuredMs: stepMs(usable, ['briefing']),
      },
    ],
  }
}

export interface LineageItem {
  label: Bilingual
  detail: Bilingual
  node: string
}

export function lineageChain(clockMs: number): LineageItem[] {
  const cust = interruptedCustomers(clockMs, { substationId: SS }, INCIDENT_ID)
  const ss = IDX.substation.get(SS)!
  const feedersOut = ss.feederIds.filter((f) => feederStatus(f, clockMs) !== 'energised').length
  const tx = IDX.transformer.get(TX)!
  return [
    { node: 'briefs', label: L(`${cust.connections.toLocaleString('en-US')} connections in the executive brief`, `${cust.connections.toLocaleString('en-US')} توصيلة في الملخص التنفيذي`), detail: L('Brief section “Impact”', 'قسم «الأثر» في الملخص') },
    { node: 'agents', label: L('calculateCustomerImpact', 'calculateCustomerImpact'), detail: L(`Deduplicated ${cust.rawRecordConnections.toLocaleString('en-US')} record-connections to ${cust.connections.toLocaleString('en-US')}`, `إزالة التكرار من ${cust.rawRecordConnections.toLocaleString('en-US')} إلى ${cust.connections.toLocaleString('en-US')}`) },
    { node: 'cdw', label: L('view customer_impact', 'العرض customer_impact'), detail: L(`${cust.groups} customer groups, ${cust.critical} critical`, `${cust.groups} مجموعات عملاء، ${cust.critical} حرجة`) },
    { node: 'iceberg', label: L('ops.interruptions', 'ops.interruptions'), detail: L(`${cust.records} interruption records on ${feedersOut} feeders`, `${cust.records} سجلات انقطاع على ${feedersOut} مغذيات`) },
    { node: 'oms', label: L(`OMS ${INCIDENT_ID}`, `إدارة الانقطاعات ${INCIDENT_ID}`), detail: L('Interruption records per feeder', 'سجلات الانقطاع لكل مغذٍ') },
    { node: 'scada', label: L(`Breaker event ${TX}`, `حدث القاطع ${TX}`), detail: L(`${formatTime(toMs(tx.trippedAtUtc!), 'en')} · ${SNAPSHOT.version}`, `${formatTime(toMs(tx.trippedAtUtc!), 'ar')} · ${SNAPSHOT.version}`) },
  ]
}
