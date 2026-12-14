import type { Bilingual } from '../../domain/types'

const L = (en: string, ar: string): Bilingual => ({ en, ar })

export type LaneId = 'sources' | 'dataflow' | 'streaming' | 'lakehouse' | 'ai' | 'experience'
export type FlowKind = 'telemetry' | 'event' | 'batch' | 'ai' | 'governance'
export type Deployment = 'private' | 'public' | 'hybrid'
export type BuildStatus = 'target' | 'reference' | 'inBuild'

export interface ArchComponent {
  id: string
  lane: LaneId | 'sdx'
  y: number
  icon: string
  product: string
  tag: string
  name: Bilingual
  role: Bilingual
  inSolution: Bilingual
  data: Bilingual[]
  powers?: { route: string; label: Bilingual }
  status: BuildStatus
}

export interface ArchLane {
  id: LaneId
  index: number
  title: Bilingual
  family: string
}

export interface ArchFlow {
  id: string
  source: string
  target: string
  kind: FlowKind
  bidirectional?: boolean
  label?: Bilingual
}

export const LANES: ArchLane[] = [
  { id: 'sources', index: 0, title: L('Grid & enterprise sources', 'مصادر الشبكة والمؤسسة'), family: '' },
  { id: 'dataflow', index: 1, title: L('Ingest at the edge', 'الاستيعاب من الطرف'), family: 'Cloudera DataFlow' },
  { id: 'streaming', index: 2, title: L('Real-time detection', 'الاكتشاف اللحظي'), family: 'Cloudera Streaming' },
  { id: 'lakehouse', index: 3, title: L('Open data lakehouse', 'مستودع البيانات المفتوح'), family: 'Cloudera Lakehouse' },
  { id: 'ai', index: 4, title: L('Grounded AI', 'ذكاء اصطناعي مُسند'), family: 'Cloudera AI' },
  { id: 'experience', index: 5, title: L('Executive experience', 'التجربة التنفيذية'), family: '' },
]

export const LANE_W = 236
export const LANE_GAP = 44
export const LANE_H = 560
export const NODE_W = 206
export const SDX_Y = 600

export const COMPONENTS: ArchComponent[] = [
  {
    id: 'scada', lane: 'sources', y: 56, icon: 'radio', product: 'SCADA / EMS', tag: 'SCADA / EMS',
    name: L('SCADA / EMS', 'سكادا / إدارة الطاقة'),
    role: L('Breaker states, analogs and alarms from substations.', 'حالات القواطع والقياسات والإنذارات من المحطات.'),
    inSolution: L('Top-oil temperature, loading and the 13:05 AST breaker trip at Riyadh North 247.', 'حرارة الزيت العلوي والتحميل وفصل القاطع الساعة 13:05 في شمال الرياض 247.'),
    data: [L('Transformer telemetry, 1-minute', 'قياسات المحولات كل دقيقة'), L('Protection and alarm events', 'أحداث الحماية والإنذار')],
    powers: { route: '/outages', label: L('Substation investigation', 'التحقيق في المحطة') },
    status: 'target',
  },
  {
    id: 'oms', lane: 'sources', y: 136, icon: 'alert', product: 'OMS', tag: 'OMS',
    name: L('Outage management', 'إدارة الانقطاعات'),
    role: L('Interruption records and restoration steps.', 'سجلات الانقطاع وخطوات الاستعادة.'),
    inSolution: L('Which feeders and customer groups are off supply, and since when.', 'أي المغذيات ومجموعات العملاء خارج الخدمة ومنذ متى.'),
    data: [L('Interruption records per feeder', 'سجلات الانقطاع لكل مغذٍ'), L('Restoration events', 'أحداث الاستعادة')],
    powers: { route: '/', label: L('Interrupted customers KPI', 'مؤشر العملاء المنقطعين') },
    status: 'target',
  },
  {
    id: 'gis', lane: 'sources', y: 216, icon: 'map', product: 'GIS', tag: 'GIS',
    name: L('GIS network model', 'نموذج الشبكة الجغرافي'),
    role: L('Substations, feeders, ties and customer connectivity.', 'المحطات والمغذيات والربط وتوصيل العملاء.'),
    inSolution: L('Feeder-to-customer mapping and the declared normally-open ties used for load transfer.', 'ربط المغذيات بالعملاء والربط المفتوح المعلن لنقل الأحمال.'),
    data: [L('Topology and coordinates', 'الطوبولوجيا والإحداثيات'), L('Customer–feeder mapping', 'ربط العملاء بالمغذيات')],
    powers: { route: '/', label: L('National map', 'الخريطة الوطنية') },
    status: 'target',
  },
  {
    id: 'ami', lane: 'sources', y: 296, icon: 'gauge', product: 'AMI', tag: 'AMI',
    name: L('Smart meters', 'العدادات الذكية'),
    role: L('Last-gasp and power-restore notifications.', 'إشعارات انقطاع واستعادة التغذية.'),
    inSolution: L('Confirms restoration at customer level, feeder by feeder.', 'يؤكد الاستعادة على مستوى العميل لكل مغذٍ.'),
    data: [L('Meter events', 'أحداث العدادات')],
    status: 'target',
  },
  {
    id: 'eam', lane: 'sources', y: 376, icon: 'wrench', product: 'EAM', tag: 'EAM',
    name: L('Asset & maintenance', 'الأصول والصيانة'),
    role: L('Work orders, inspections and DGA results.', 'أوامر العمل والفحوص ونتائج تحليل الغازات.'),
    inSolution: L('The overdue cooling maintenance and DGA caution on TX-RYD-247-A.', 'صيانة التبريد المتأخرة وتحذير تحليل الغازات للمحول TX-RYD-247-A.'),
    data: [L('Work orders', 'أوامر العمل'), L('DGA samples', 'عينات تحليل الغازات')],
    powers: { route: '/outages', label: L('Maintenance and health index', 'الصيانة ومؤشر الصحة') },
    status: 'target',
  },
  {
    id: 'weather', lane: 'sources', y: 456, icon: 'sun', product: 'Weather', tag: 'Weather',
    name: L('Weather & demand forecast', 'الطقس وتوقع الطلب'),
    role: L('Ambient temperature and regional demand forecast.', 'درجة الحرارة المحيطة وتوقع الطلب الإقليمي.'),
    inSolution: L('The 47 °C peak and the 220 MW demand above forecast in Riyadh.', 'ذروة 47 °م وارتفاع الطلب 220 ميجاواط عن التوقع في الرياض.'),
    data: [L('Hourly ambient', 'الحرارة كل ساعة'), L('Demand forecast', 'توقع الطلب')],
    powers: { route: '/planning', label: L('Demand scenario', 'سيناريو الطلب') },
    status: 'target',
  },
  {
    id: 'nifi', lane: 'dataflow', y: 236, icon: 'workflow', product: 'Cloudera DataFlow', tag: 'NiFi',
    name: L('Apache NiFi flows', 'تدفقات Apache NiFi'),
    role: L('Collects, normalises and routes every source with full provenance.', 'يجمع كل مصدر ويوحده ويوجهه مع تتبع كامل للمصدر.'),
    inSolution: L('One flow per source system; real-time events go to Kafka, reference data to the lakehouse.', 'تدفق لكل نظام مصدر؛ الأحداث اللحظية إلى Kafka والبيانات المرجعية إلى المستودع.'),
    data: [L('Protocol adapters', 'محولات البروتوكولات'), L('Data provenance per record', 'تتبع مصدر كل سجل')],
    status: 'reference',
  },
  {
    id: 'kafka', lane: 'streaming', y: 146, icon: 'layers', product: 'Cloudera Streaming', tag: 'Kafka',
    name: L('Apache Kafka', 'Apache Kafka'),
    role: L('Durable, ordered event backbone.', 'عمود فقري متين ومرتب للأحداث.'),
    inSolution: L('Topics for SCADA events, telemetry and OMS changes, replayable for investigation.', 'مواضيع لأحداث سكادا والقياسات وتغييرات إدارة الانقطاعات قابلة لإعادة التشغيل للتحقيق.'),
    data: [L('grid.scada.events', 'grid.scada.events'), L('grid.telemetry', 'grid.telemetry'), L('oms.interruptions', 'oms.interruptions')],
    status: 'reference',
  },
  {
    id: 'flink', lane: 'streaming', y: 326, icon: 'zap', product: 'Cloudera Streaming', tag: 'Flink',
    name: L('Flink SQL detection', 'اكتشاف Flink SQL'),
    role: L('Continuous rules and windows over live streams.', 'قواعد ونوافذ مستمرة على التدفقات الحية.'),
    inSolution: L('Detects the overtemperature trip and opens the incident within seconds.', 'يكتشف الفصل بسبب الحرارة ويفتح الحادث خلال ثوانٍ.'),
    data: [L('Thermal threshold rules', 'قواعد حدود الحرارة'), L('Live incident state', 'حالة الحوادث الحية')],
    powers: { route: '/', label: L('Active incidents', 'الحوادث النشطة') },
    status: 'reference',
  },
  {
    id: 'cde', lane: 'lakehouse', y: 76, icon: 'cog', product: 'Cloudera Data Engineering', tag: 'Spark',
    name: L('Spark pipelines', 'خطوط Spark'),
    role: L('Curates history, topology and asset data.', 'يجهز البيانات التاريخية والطوبولوجيا والأصول.'),
    inSolution: L('Builds the governed network model and the transformer health features.', 'يبني نموذج الشبكة المحكوم وخصائص صحة المحولات.'),
    data: [L('Topology build', 'بناء الطوبولوجيا'), L('Health features', 'خصائص الصحة')],
    status: 'reference',
  },
  {
    id: 'iceberg', lane: 'lakehouse', y: 236, icon: 'database', product: 'Apache Iceberg', tag: 'Iceberg',
    name: L('Iceberg tables', 'جداول Iceberg'),
    role: L('One open, governed copy of grid data with time travel.', 'نسخة واحدة مفتوحة ومحكومة من بيانات الشبكة مع إمكانية الرجوع الزمني.'),
    inSolution: L('Incidents, interruptions, telemetry and topology as of any moment, used by every screen.', 'الحوادث والانقطاعات والقياسات والطوبولوجيا في أي لحظة، تستخدمها كل الشاشات.'),
    data: [L('ops.incidents', 'ops.incidents'), L('ops.interruptions', 'ops.interruptions'), L('grid.telemetry_history', 'grid.telemetry_history')],
    powers: { route: '/outages', label: L('Incident timeline', 'الجدول الزمني للحادث') },
    status: 'reference',
  },
  {
    id: 'cdw', lane: 'lakehouse', y: 396, icon: 'table', product: 'Cloudera Data Warehouse', tag: 'Impala',
    name: L('Impala analytics', 'تحليلات Impala'),
    role: L('Interactive SQL for KPIs and impact.', 'استعلامات تفاعلية للمؤشرات والأثر.'),
    inSolution: L('Deduplicated customer impact, restoration progress and regional reserve.', 'أثر العملاء دون تكرار وتقدم الاستعادة والاحتياطي الإقليمي.'),
    data: [L('KPI views', 'عروض المؤشرات'), L('Customer impact', 'أثر العملاء')],
    powers: { route: '/', label: L('Executive KPIs', 'المؤشرات التنفيذية') },
    status: 'reference',
  },
  {
    id: 'inference', lane: 'ai', y: 56, icon: 'sparkles', product: 'Cloudera AI Inference', tag: 'AI Inference',
    name: L('Private LLM endpoint', 'نموذج لغوي خاص'),
    role: L('Hosts the language model inside the governed environment.', 'يستضيف النموذج اللغوي داخل البيئة المحكومة.'),
    inSolution: L('Understands Arabic and English questions and drafts answers and briefs from tool results only.', 'يفهم الأسئلة بالعربية والإنجليزية ويصوغ الإجابات والملخصات من نتائج الأدوات فقط.'),
    data: [L('Prompts and tool results', 'الطلبات ونتائج الأدوات')],
    powers: { route: '/briefs', label: L('Executive brief', 'الملخص التنفيذي') },
    status: 'reference',
  },
  {
    id: 'agents', lane: 'ai', y: 186, icon: 'bot', product: 'Cloudera AI Agent Studio', tag: 'Agent Studio',
    name: L('Operations agents', 'وكلاء العمليات'),
    role: L('Orchestrates specialist agents that call typed, audited tools.', 'ينسق وكلاء متخصصين يستدعون أدوات محددة وخاضعة للتدقيق.'),
    inSolution: L('Topology, diagnostics, customer, planning, validation and briefing — the AI Operations Team.', 'الطوبولوجيا والتشخيص والعملاء والتخطيط والتحقق والإحاطة — فريق العمليات الذكي.'),
    data: [L('Seven typed tools', 'سبع أدوات محددة'), L('Run events and evidence', 'أحداث التشغيل والأدلة')],
    powers: { route: '/outages', label: L('AI Operations Team', 'فريق العمليات الذكي') },
    status: 'inBuild',
  },
  {
    id: 'models', lane: 'ai', y: 316, icon: 'activity', product: 'Cloudera AI Workbench', tag: 'AI Workbench',
    name: L('Thermal & planning models', 'نماذج الحرارة والتخطيط'),
    role: L('Engineering models deployed as governed services.', 'نماذج هندسية منشورة كخدمات محكومة.'),
    inSolution: L('Transformer thermal response and the budget-constrained restoration optimiser.', 'استجابة المحولات الحرارية ومحسن الاستعادة ضمن الميزانية.'),
    data: [L('Thermal model', 'النموذج الحراري'), L('Option optimiser', 'محسن الخيارات')],
    powers: { route: '/planning', label: L('Response planning', 'تخطيط الاستجابة') },
    status: 'inBuild',
  },
  {
    id: 'rag', lane: 'ai', y: 446, icon: 'book', product: 'Cloudera AI', tag: 'RAG',
    name: L('Knowledge retrieval', 'استرجاع المعرفة'),
    role: L('Vector search over procedures and manuals.', 'بحث دلالي في الإجراءات والأدلة.'),
    inSolution: L('Grounds answers in operating procedures and maintenance history.', 'يسند الإجابات إلى إجراءات التشغيل وسجل الصيانة.'),
    data: [L('Operating procedures', 'إجراءات التشغيل'), L('Maintenance reports', 'تقارير الصيانة')],
    status: 'reference',
  },
  {
    id: 'expert', lane: 'experience', y: 166, icon: 'message', product: 'Digital Expert', tag: 'Application',
    name: L('Grid & Operations Digital Expert', 'الخبير الرقمي للشبكة والعمليات'),
    role: L('One conversational expert for executives, in Arabic and English.', 'خبير محادثة واحد للمسؤولين بالعربية والإنجليزية.'),
    inSolution: L('This application: map, investigation, planning and chat.', 'هذا التطبيق: الخريطة والتحقيق والتخطيط والمحادثة.'),
    data: [L('Questions and scope', 'الأسئلة والنطاق')],
    powers: { route: '/', label: L('Executive Overview', 'النظرة التنفيذية') },
    status: 'inBuild',
  },
  {
    id: 'briefs', lane: 'experience', y: 336, icon: 'file', product: 'Briefs & actions', tag: 'Application',
    name: L('Briefs & review actions', 'الملخصات وإجراءات المراجعة'),
    role: L('Bilingual briefs and actions assigned for operational review.', 'ملخصات ثنائية اللغة وإجراءات محالة للمراجعة التشغيلية.'),
    inSolution: L('Printable brief; actions are recorded for review and never trigger switching or dispatch.', 'ملخص قابل للطباعة؛ تُسجل الإجراءات للمراجعة ولا تنفذ أي تحويل أو إرسال.'),
    data: [L('Executive brief', 'الملخص التنفيذي'), L('Review actions', 'إجراءات المراجعة')],
    powers: { route: '/briefs', label: L('Executive Briefs', 'الملخصات التنفيذية') },
    status: 'inBuild',
  },
  {
    id: 'sdx', lane: 'sdx', y: SDX_Y, icon: 'shield', product: 'Cloudera SDX', tag: 'Cloudera SDX',
    name: L('Security, governance & lineage', 'الأمن والحوكمة وتتبع الأصل'),
    role: L('One set of security policies, audit and lineage across every engine.', 'مجموعة واحدة من سياسات الأمن والتدقيق وتتبع الأصل عبر كل المحركات.'),
    inSolution: L('Every figure on screen can be traced back to its source records; AI tools only see what policy allows.', 'يمكن تتبع كل رقم على الشاشة حتى سجلاته المصدرية؛ ولا ترى أدوات الذكاء الاصطناعي إلا ما تسمح به السياسة.'),
    data: [L('Ranger policies', 'سياسات Ranger'), L('Atlas lineage', 'تتبع Atlas'), L('Audit trail', 'سجل التدقيق')],
    status: 'reference',
  },
]

export const FLOWS: ArchFlow[] = [
  { id: 'scada-nifi', source: 'scada', target: 'nifi', kind: 'telemetry' },
  { id: 'oms-nifi', source: 'oms', target: 'nifi', kind: 'event' },
  { id: 'gis-nifi', source: 'gis', target: 'nifi', kind: 'batch' },
  { id: 'ami-nifi', source: 'ami', target: 'nifi', kind: 'event' },
  { id: 'eam-nifi', source: 'eam', target: 'nifi', kind: 'batch' },
  { id: 'weather-nifi', source: 'weather', target: 'nifi', kind: 'telemetry' },
  { id: 'nifi-kafka', source: 'nifi', target: 'kafka', kind: 'telemetry' },
  { id: 'nifi-cde', source: 'nifi', target: 'cde', kind: 'batch' },
  { id: 'kafka-flink', source: 'kafka', target: 'flink', kind: 'telemetry' },
  { id: 'kafka-iceberg', source: 'kafka', target: 'iceberg', kind: 'telemetry' },
  { id: 'flink-iceberg', source: 'flink', target: 'iceberg', kind: 'event' },
  { id: 'cde-iceberg', source: 'cde', target: 'iceberg', kind: 'batch' },
  { id: 'iceberg-cdw', source: 'iceberg', target: 'cdw', kind: 'batch' },
  { id: 'flink-agents', source: 'flink', target: 'agents', kind: 'event' },
  { id: 'cdw-agents', source: 'cdw', target: 'agents', kind: 'batch' },
  { id: 'iceberg-models', source: 'iceberg', target: 'models', kind: 'batch' },
  { id: 'models-agents', source: 'models', target: 'agents', kind: 'ai' },
  { id: 'rag-agents', source: 'rag', target: 'agents', kind: 'ai' },
  { id: 'agents-inference', source: 'agents', target: 'inference', kind: 'ai', bidirectional: true },
  { id: 'agents-expert', source: 'agents', target: 'expert', kind: 'ai', bidirectional: true },
  { id: 'agents-briefs', source: 'agents', target: 'briefs', kind: 'ai' },
  { id: 'sdx-nifi', source: 'sdx', target: 'nifi', kind: 'governance' },
  { id: 'sdx-cdw', source: 'sdx', target: 'cdw', kind: 'governance' },
  { id: 'sdx-rag', source: 'sdx', target: 'rag', kind: 'governance' },
]

export const FLOW_COLOR: Record<FlowKind, string> = {
  telemetry: '#0066CC',
  event: '#E08A00',
  batch: '#6B7FA8',
  ai: '#1FBC8E',
  governance: '#001F5E',
}

export const FLOW_LABEL: Record<FlowKind, Bilingual> = {
  telemetry: L('Telemetry stream', 'تدفق القياسات'),
  event: L('Events & alarms', 'الأحداث والإنذارات'),
  batch: L('Curated & reference data', 'بيانات مجهزة ومرجعية'),
  ai: L('AI requests & answers', 'طلبات الذكاء الاصطناعي وإجاباته'),
  governance: L('Policy & lineage', 'السياسات وتتبع الأصل'),
}

export const STATUS_LABEL: Record<BuildStatus, Bilingual> = {
  target: L('Target integration', 'تكامل مستهدف'),
  reference: L('Reference production design', 'تصميم الإنتاج المرجعي'),
  inBuild: L('Running in this build', 'يعمل في هذا الإصدار'),
}

export const DEPLOYMENT: Record<Deployment, { title: Bilingual; lanes: Record<LaneId, 'private' | 'public' | 'site'>; note: Bilingual }> = {
  private: {
    title: L('In-Kingdom private cloud', 'سحابة خاصة داخل المملكة'),
    lanes: { sources: 'site', dataflow: 'private', streaming: 'private', lakehouse: 'private', ai: 'private', experience: 'private' },
    note: L('Every engine, including the language model, runs on Cloudera private cloud in the utility’s own data centres. No data leaves the Kingdom.', 'تعمل جميع المحركات، بما فيها النموذج اللغوي، على سحابة Cloudera الخاصة في مراكز بيانات الشركة. لا تغادر البيانات المملكة.'),
  },
  public: {
    title: L('In-Kingdom public cloud region', 'منطقة سحابة عامة داخل المملكة'),
    lanes: { sources: 'site', dataflow: 'public', streaming: 'public', lakehouse: 'public', ai: 'public', experience: 'public' },
    note: L('The same stack on a public cloud region located in the Kingdom, with identical SDX policies.', 'المنظومة نفسها على منطقة سحابة عامة داخل المملكة، بسياسات SDX مطابقة.'),
  },
  hybrid: {
    title: L('Hybrid, one control plane', 'هجين بلوحة تحكم واحدة'),
    lanes: { sources: 'site', dataflow: 'private', streaming: 'private', lakehouse: 'private', ai: 'public', experience: 'public' },
    note: L('Operational data stays on private cloud; elastic AI and analytics capacity bursts to an in-Kingdom cloud region under the same policies and lineage.', 'تبقى البيانات التشغيلية على السحابة الخاصة؛ وتتوسع قدرة الذكاء الاصطناعي والتحليلات إلى منطقة سحابية داخل المملكة بالسياسات وتتبع الأصل نفسيهما.'),
  },
}

export const VALUES: { title: Bilingual; body: Bilingual; route: string }[] = [
  { title: L('One governed copy of grid data', 'نسخة واحدة محكومة من بيانات الشبكة'), body: L('SCADA, OMS, GIS and assets joined once, in open Iceberg tables.', 'سكادا وإدارة الانقطاعات ونظم المعلومات الجغرافية والأصول مدمجة مرة واحدة في جداول Iceberg المفتوحة.'), route: '/' },
  { title: L('Detection in seconds', 'اكتشاف خلال ثوانٍ'), body: L('Streaming rules open the incident as the breaker trips.', 'قواعد التدفق تفتح الحادث لحظة فصل القاطع.'), route: '/outages' },
  { title: L('AI grounded in governed data', 'ذكاء اصطناعي مُسند إلى بيانات محكومة'), body: L('Agents answer only from audited tool results, never from guesswork.', 'يجيب الوكلاء من نتائج أدوات مدققة فقط، وليس من التخمين.'), route: '/planning' },
  { title: L('Runs where the data must stay', 'يعمل حيث يجب أن تبقى البيانات'), body: L('Private, public or hybrid — inside the Kingdom, under one set of policies.', 'خاص أو عام أو هجين — داخل المملكة وبمجموعة سياسات واحدة.'), route: '/briefs' },
]

export function laneX(index: number, rtl: boolean) {
  const i = rtl ? LANES.length - 1 - index : index
  return i * (LANE_W + LANE_GAP)
}

export const TOTAL_W = LANES.length * LANE_W + (LANES.length - 1) * LANE_GAP
