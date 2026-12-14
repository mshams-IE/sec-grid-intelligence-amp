import { SNAPSHOT } from '../data/snapshot'
import { facilityStatus, incidentPhase, interruptedCustomers, regionSummaries, restorationProgress, unservedLoad } from '../domain/analytics'
import {
  IDX,
  busTransformer,
  feederStatus,
  policyLimitMva,
  substationCondition,
  telemetryAt,
  transformerLoadMva,
  transformerState,
  type FeederStatus,
} from '../domain/network'
import { evaluatePlan, type CheckResult, type PlanEvaluation } from '../domain/planning'
import { formatTime, toMs } from '../domain/time'
import type { Bilingual, IncidentSeverity, KeyValue, RunScope, TransformerState } from '../domain/types'

export interface ToolResult<T> {
  data: T
  inputs: KeyValue[]
  findings: KeyValue[]
  evidenceRefs: string[]
}

const L = (en: string, ar: string): Bilingual => ({ en, ar })
const n0 = (v: number) => Math.round(v).toLocaleString('en-US')
const r1 = (v: number) => (Math.round(v * 10) / 10).toFixed(1)

function scopeInputs(scope: RunScope): KeyValue[] {
  return [
    { label: L('Incident', 'الحادث'), value: scope.incidentId ?? '—' },
    { label: L('Clock', 'الساعة'), value: formatTime(scope.clockUtc, 'en') },
    { label: L('Snapshot', 'اللقطة'), value: scope.snapshotVersion },
  ]
}

/* ---------- getIncidentContext ---------- */

export interface IncidentContextResult {
  incidentId: string
  substationId: string
  regionId: string
  phase: ReturnType<typeof incidentPhase>
  severity: IncidentSeverity
  eventAtUtc: string
  detectedAtUtc: string
  suspectedDriver: Bilingual
  driverConfirmed: boolean
  evidence: Bilingual[]
  uncertainty: Bilingual
  regional?: { demandMw: number; capacityMw: number; reserveMw: number; reservePct: number; stress?: Bilingual }
}

export function getIncidentContext(scope: RunScope): ToolResult<IncidentContextResult> {
  const inc = IDX.incident.get(scope.incidentId!)
  if (!inc) throw new Error('Incident not found in snapshot')
  const clock = toMs(scope.clockUtc)
  const ss = IDX.substation.get(inc.substationId)!
  const reg = regionSummaries(clock).find((r) => r.regionId === ss.regionId)
  const stress = SNAPSHOT.stressEvents.find((e) => e.regionId === ss.regionId && toMs(e.startsAtUtc) <= clock)
  const data: IncidentContextResult = {
    incidentId: inc.id,
    substationId: inc.substationId,
    regionId: ss.regionId,
    phase: incidentPhase(inc, clock),
    severity: inc.severity,
    eventAtUtc: inc.eventAtUtc,
    detectedAtUtc: inc.detectedAtUtc,
    suspectedDriver: inc.suspectedDriver,
    driverConfirmed: inc.driverConfirmed,
    evidence: inc.evidence,
    uncertainty: inc.uncertainty,
    regional: reg && { demandMw: reg.demandMw, capacityMw: reg.capacityMw, reserveMw: reg.reserveMw, reservePct: reg.reservePct, stress: stress?.description },
  }
  return {
    data,
    inputs: scopeInputs(scope),
    findings: [
      { label: L('Substation', 'المحطة'), value: inc.substationId },
      { label: L('Severity', 'الخطورة'), value: inc.severity, tone: inc.severity === 'critical' ? 'critical' : 'warning' },
      { label: L('Event', 'الحدث'), value: formatTime(inc.eventAtUtc, 'en') },
      { label: L('Regional reserve', 'الاحتياطي الإقليمي'), value: reg ? `${n0(reg.reserveMw)} MW (${r1(reg.reservePct)}%)` : '—', tone: reg && reg.reservePct < 5 ? 'warning' : 'neutral' },
    ],
    evidenceRefs: inc.timeline.map((t) => t.evidenceRef),
  }
}

/* ---------- traceAffectedNetwork ---------- */

export interface NetworkTraceResult {
  substationId: string
  feeders: { id: string; bus: string; status: FeederStatus; loadMw: number; loadMva: number }[]
  ties: { id: string; from: string; to: string; ratingMva: number; receivingTx?: string; headroomMva?: number }[]
  busTransformers: { id: string; bus: string; state: TransformerState; loadMva: number; limitMva: number }[]
  unservedMw: number
}

export function traceAffectedNetwork(scope: RunScope): ToolResult<NetworkTraceResult> {
  const inc = IDX.incident.get(scope.incidentId!)!
  const clock = toMs(scope.clockUtc)
  const ss = IDX.substation.get(inc.substationId)!
  const feeders = ss.feederIds.map((id) => {
    const f = IDX.feeder.get(id)!
    return { id, bus: f.busSection, status: feederStatus(id, clock), loadMw: f.loadMw, loadMva: Math.round((f.loadMw / f.powerFactor) * 10) / 10 }
  })
  const ties = SNAPSHOT.ties
    .filter((t) => ss.feederIds.includes(t.fromFeederId))
    .map((t) => {
      const rf = IDX.feeder.get(t.toFeederId)!
      const rtx = busTransformer(rf.substationId, rf.busSection, clock)
      return {
        id: t.id,
        from: t.fromFeederId,
        to: t.toFeederId,
        ratingMva: t.ratingMva,
        receivingTx: rtx?.id,
        headroomMva: rtx ? Math.round((policyLimitMva(rtx) - transformerLoadMva(rtx, clock)) * 10) / 10 : undefined,
      }
    })
  const busTransformers = ss.transformerIds.map((id) => {
    const tx = IDX.transformer.get(id)!
    return { id, bus: tx.busSection, state: transformerState(tx, clock), loadMva: Math.round(transformerLoadMva(tx, clock) * 10) / 10, limitMva: policyLimitMva(tx) }
  })
  const unserved = unservedLoad(clock, {}, inc.id)
  const interrupted = feeders.filter((f) => f.status !== 'energised')
  return {
    data: { substationId: ss.id, feeders, ties, busTransformers, unservedMw: unserved.mw },
    inputs: scopeInputs(scope),
    findings: [
      { label: L('Interrupted feeders', 'المغذيات المنقطعة'), value: `${interrupted.length} / ${feeders.length}`, tone: interrupted.length ? 'critical' : 'positive' },
      { label: L('Unserved load (pre-fault)', 'الحمل غير المخدوم (قبل العطل)'), value: `${r1(unserved.mw)} MW` },
      { label: L('Declared ties', 'الربط المعلن'), value: String(ties.length) },
      ...ties.slice(0, 2).map((t) => ({ label: L(`Headroom ${t.receivingTx ?? t.to}`, `هامش ${t.receivingTx ?? t.to}`), value: t.headroomMva !== undefined ? `${r1(t.headroomMva)} MVA` : '—' })),
    ],
    evidenceRefs: [...ties.map((t) => t.id), ...interrupted.map((f) => f.id)],
  }
}

/* ---------- assessSubstationCondition ---------- */

export interface ConditionAssessment {
  substationId: string
  status: ReturnType<typeof substationCondition>['status']
  healthIndex: number
  nMinus1: boolean
  transformers: { id: string; state: TransformerState; loadPct: number; topOilC: number; alarmC: number; dga: string; overdueDays: number }[]
  secondTripRisk: { transformerId: string; loadPct: number; topOilC: number } | undefined
  driver: Bilingual
  driverConfirmed: boolean
  uncertainty: Bilingual
}

export function assessSubstationCondition(scope: RunScope): ToolResult<ConditionAssessment> {
  const inc = IDX.incident.get(scope.incidentId!)!
  const clock = toMs(scope.clockUtc)
  const ss = IDX.substation.get(inc.substationId)!
  const cond = substationCondition(ss.id, clock)
  const transformers = ss.transformerIds.map((id) => {
    const tx = IDX.transformer.get(id)!
    const tel = telemetryAt(id, clock)
    return { id, state: transformerState(tx, clock), loadPct: tel.loadPct, topOilC: tel.topOilC, alarmC: tx.topOilAlarmC, dga: tx.dga, overdueDays: tx.maintenanceOverdueDays }
  })
  const stressed = transformers.find((t) => t.state === 'in_service' && (t.loadPct >= 90 || t.topOilC >= t.alarmC))
  return {
    data: {
      substationId: ss.id,
      status: cond.status,
      healthIndex: cond.healthIndex,
      nMinus1: cond.nMinus1,
      transformers,
      secondTripRisk: stressed && { transformerId: stressed.id, loadPct: stressed.loadPct, topOilC: stressed.topOilC },
      driver: inc.suspectedDriver,
      driverConfirmed: inc.driverConfirmed,
      uncertainty: inc.uncertainty,
    },
    inputs: [...scopeInputs(scope), { label: L('Assets', 'الأصول'), value: ss.transformerIds.join(', ') }],
    findings: [
      ...transformers.map((t) => ({
        label: L(t.id, t.id),
        value: t.state === 'in_service' ? `${r1(t.loadPct)}% · ${r1(t.topOilC)} °C` : t.state === 'tripped' ? 'tripped' : 'planned outage',
        tone: (t.state === 'tripped' || t.topOilC >= t.alarmC ? 'critical' : t.loadPct >= 80 ? 'warning' : 'neutral') as KeyValue['tone'],
      })),
      { label: L('N-1 secure', 'أمان N-1'), value: cond.nMinus1 ? 'yes' : 'no', tone: cond.nMinus1 ? 'positive' : 'critical' },
      { label: L('Health index (heuristic)', 'مؤشر الصحة (تقديري)'), value: `${cond.healthIndex}/100` },
    ],
    evidenceRefs: SNAPSHOT.alarms.filter((a) => ss.transformerIds.includes(a.assetId) && toMs(a.atUtc) <= clock).map((a) => a.id),
  }
}

/* ---------- calculateCustomerImpact ---------- */

export interface CustomerImpactResult {
  connections: number
  groups: number
  records: number
  rawRecordConnections: number
  facilities: { id: string; name: Bilingual; category: string; supplied: boolean; onBackup: boolean; atRisk: boolean; backupHours: number }[]
  customerMinutes: number
  unservedMw: number
  energyNotServedMwh: number
}

export function calculateCustomerImpact(scope: RunScope): ToolResult<CustomerImpactResult> {
  const inc = IDX.incident.get(scope.incidentId!)!
  const clock = toMs(scope.clockUtc)
  const cust = interruptedCustomers(clock, {}, inc.id)
  const prog = restorationProgress(clock, 'today', { substationId: inc.substationId })
  const unserved = unservedLoad(clock, {}, inc.id)
  const ss = IDX.substation.get(inc.substationId)!
  const facilities = SNAPSHOT.criticalFacilities
    .filter((cf) => cf.feederIds.some((f) => ss.feederIds.includes(f)))
    .map((cf) => {
      const st = facilityStatus(cf.id, clock)
      return { id: cf.id, name: cf.name, category: cf.category, supplied: st.supplied, onBackup: st.onBackup, atRisk: st.atRisk, backupHours: cf.backupHours }
    })
  return {
    data: {
      connections: cust.connections,
      groups: cust.groups,
      records: cust.records,
      rawRecordConnections: cust.rawRecordConnections,
      facilities,
      customerMinutes: prog.customerMinutes,
      unservedMw: unserved.mw,
      energyNotServedMwh: unserved.mwh,
    },
    inputs: scopeInputs(scope),
    findings: [
      { label: L('Interrupted connections (deduplicated)', 'التوصيلات المنقطعة (دون تكرار)'), value: n0(cust.connections), tone: 'critical' },
      { label: L('Interruption records', 'سجلات الانقطاع'), value: `${cust.records} → ${cust.groups} groups` },
      { label: L('Critical facilities on backup', 'منشآت حرجة على الاحتياطي'), value: String(facilities.filter((f) => f.onBackup).length), tone: facilities.some((f) => f.onBackup) ? 'critical' : 'positive' },
      { label: L('Customer-minutes today', 'دقائق انقطاع العملاء اليوم'), value: n0(prog.customerMinutes) },
      { label: L('Energy not served (indicative)', 'الطاقة غير المخدومة (استرشادي)'), value: `${n0(unserved.mwh)} MWh` },
    ],
    evidenceRefs: SNAPSHOT.interruptions.filter((r) => r.incidentId === inc.id).map((r) => r.id).slice(0, 6),
  }
}

/* ---------- evaluateRestorationOptions ---------- */

export function evaluateRestorationOptions(scope: RunScope): ToolResult<PlanEvaluation> {
  const ev = evaluatePlan({
    incidentId: scope.incidentId!,
    budgetSarM: scope.budgetSarM,
    windowHours: scope.windowHours,
    demandGrowthPct: scope.demandGrowthPct,
    clockMs: toMs(scope.clockUtc),
  })
  return {
    data: ev,
    inputs: [
      ...scopeInputs(scope),
      { label: L('Budget', 'الميزانية'), value: `SAR ${scope.budgetSarM}M` },
      { label: L('Window', 'النافذة'), value: `${scope.windowHours} h` },
      { label: L('Demand change', 'تغير الطلب'), value: `+${scope.demandGrowthPct}%` },
    ],
    findings: [
      { label: L('Plan', 'الخطة'), value: ev.plan.optionIds.join(' + ') || '—' },
      { label: L('Cost', 'التكلفة'), value: `SAR ${ev.plan.costSarM}M` },
      { label: L('Restored within window', 'المستعاد ضمن النافذة'), value: `${n0(ev.plan.restoredInWindow)} / ${n0(ev.totalInterrupted)}`, tone: ev.plan.remainingInterrupted ? 'warning' : 'positive' },
      { label: L('Residual exposure', 'التعرض المتبقي'), value: `${n0(ev.plan.exposureConnections)} connections`, tone: ev.plan.exposureConnections ? 'warning' : 'positive' },
      { label: L('Infeasible options', 'خيارات غير ممكنة'), value: String(ev.assessments.filter((a) => !a.feasible).length) },
    ],
    evidenceRefs: ev.assessments.map((a) => a.option.id),
  }
}

/* ---------- validateRecommendation ---------- */

export interface ValidationResult {
  passed: boolean
  checks: CheckResult[]
  blocking: Bilingual[]
  warnings: Bilingual[]
}

export function validateRecommendation(scope: RunScope, plan: PlanEvaluation, condition: ConditionAssessment): ToolResult<ValidationResult> {
  const checks: CheckResult[] = []
  const blocking: Bilingual[] = []
  const warnings: Bilingual[] = []
  for (const id of plan.plan.optionIds) {
    const a = plan.assessments.find((x) => x.option.id === id)!
    for (const c of a.checks) checks.push({ ...c, id: `${id}:${c.id}` })
    if (!a.feasible) blocking.push(L(`${id} has a failed prerequisite`, `${id} لديه شرط مسبق غير متحقق`))
    if (a.option.requiresOperationalReview) warnings.push(L(`${id} requires operational review before execution`, `${id} يتطلب مراجعة تشغيلية قبل التنفيذ`))
  }
  checks.push({
    id: 'budget',
    label: L('Within budget', 'ضمن الميزانية'),
    passed: plan.plan.costSarM <= scope.budgetSarM,
    detail: L(`SAR ${plan.plan.costSarM}M ≤ SAR ${scope.budgetSarM}M`, `${plan.plan.costSarM} ≤ ${scope.budgetSarM} مليون ريال`),
  })
  checks.push({
    id: 'snapshot',
    label: L('Snapshot consistent with run scope', 'اللقطة متوافقة مع نطاق التشغيل'),
    passed: scope.snapshotVersion === SNAPSHOT.version,
    detail: L(SNAPSHOT.version, SNAPSHOT.version),
  })
  const reenergiseTxA = plan.plan.optionIds.some((id) => id.includes('REENERGISE'))
  checks.push({
    id: 'driver',
    label: L('No re-energisation of unconfirmed asset', 'لا إعادة تشغيل لأصل غير مؤكد'),
    passed: !reenergiseTxA || condition.driverConfirmed,
    detail: condition.driverConfirmed ? L('Cause confirmed', 'السبب مؤكد') : L('Cause unconfirmed — plan does not rely on the tripped transformer', 'السبب غير مؤكد — الخطة لا تعتمد على المحول المفصول'),
  })
  if (!condition.driverConfirmed) warnings.push(L('Suspected driver is not confirmed; inspection outcome may change the plan', 'السبب المشتبه غير مؤكد؛ قد تغير نتيجة الفحص الخطة'))
  if (plan.plan.exposureConnections > 0) warnings.push(L(`${n0(plan.plan.exposureConnections)} connections remain exposed`, `${n0(plan.plan.exposureConnections)} توصيلة ما زالت معرضة`))
  if (plan.inputs.demandGrowthPct > 0) warnings.push(L(`Assumes +${plan.inputs.demandGrowthPct}% demand above forecast peak`, `يفترض زيادة الطلب +${plan.inputs.demandGrowthPct}% فوق الذروة المتوقعة`))
  for (const c of checks) if (!c.passed) blocking.push(c.detail)
  const passed = blocking.length === 0 && plan.plan.optionIds.length > 0
  if (plan.plan.optionIds.length === 0) blocking.push(L('No feasible option within budget', 'لا يوجد خيار ممكن ضمن الميزانية'))
  return {
    data: { passed, checks, blocking, warnings },
    inputs: [...scopeInputs(scope), { label: L('Plan', 'الخطة'), value: plan.plan.optionIds.join(' + ') }],
    findings: [
      { label: L('Checks passed', 'الفحوص الناجحة'), value: `${checks.filter((c) => c.passed).length} / ${checks.length}`, tone: passed ? 'positive' : 'critical' },
      { label: L('Blocking issues', 'مشكلات مانعة'), value: String(blocking.length), tone: blocking.length ? 'critical' : 'positive' },
      { label: L('Warnings', 'تنبيهات'), value: String(warnings.length), tone: warnings.length ? 'warning' : 'neutral' },
    ],
    evidenceRefs: plan.plan.optionIds,
  }
}

/* ---------- buildExecutiveBrief ---------- */

export interface BriefDraft {
  id: string
  title: Bilingual
  createdUtc: string
  scope: RunScope
  situation: Bilingual
  impact: Bilingual
  cause: Bilingual
  recommendation: Bilingual
  decisions: Bilingual[]
  risks: Bilingual[]
  assumptions: Bilingual[]
  sources: string[]
  planOptionIds: string[]
  costSarM: number
}

export function buildExecutiveBrief(
  scope: RunScope,
  ctx: IncidentContextResult,
  impact: CustomerImpactResult,
  condition: ConditionAssessment,
  plan: PlanEvaluation,
  validation: ValidationResult,
  runId: string,
): ToolResult<BriefDraft> {
  const inc = IDX.incident.get(ctx.incidentId)!
  const ss = IDX.substation.get(ctx.substationId)!
  const backup = impact.facilities.filter((f) => f.onBackup)
  const titles = plan.plan.optionIds.map((id) => SNAPSHOT.options.find((o) => o.id === id)!.title)
  const restoredH = Math.max(0, ...plan.plan.feeders.map((f) => (f.restoredAtHours ?? 0) <= scope.windowHours ? f.restoredAtHours ?? 0 : 0))
  const brief: BriefDraft = {
    id: `BRF-${runId.slice(4)}`,
    title: L(`Executive brief — ${ss.name.en}`, `الملخص التنفيذي — ${ss.name.ar}`),
    createdUtc: scope.clockUtc,
    scope,
    situation: L(
      `${inc.title.en}. Event at ${formatTime(inc.eventAtUtc, 'en')}; status ${ctx.phase}.${ctx.regional?.stress ? ` Regional context: ${ctx.regional.stress.en}` : ''}`,
      `${inc.title.ar}. الحدث الساعة ${formatTime(inc.eventAtUtc, 'ar')}؛ الحالة ${phaseAr[ctx.phase]}.${ctx.regional?.stress ? ` السياق الإقليمي: ${ctx.regional.stress.ar}` : ''}`,
    ),
    impact: L(
      `${n0(impact.connections)} customer connections interrupted (deduplicated), ${r1(impact.unservedMw)} MW pre-fault load unserved. ${backup.length ? `${backup.map((b) => b.name.en).join(', ')} on backup supply.` : 'No critical facility on backup supply.'}`,
      `${n0(impact.connections)} توصيلة منقطعة (دون تكرار)، و${r1(impact.unservedMw)} ميجاواط من الحمل قبل العطل غير مخدوم. ${backup.length ? `${backup.map((b) => b.name.ar).join('، ')} على التغذية الاحتياطية.` : 'لا توجد منشأة حرجة على التغذية الاحتياطية.'}`,
    ),
    cause: L(
      `${condition.driverConfirmed ? 'Confirmed cause' : 'Suspected driver'}: ${condition.driver.en} ${condition.driverConfirmed ? '' : condition.uncertainty.en}`,
      `${condition.driverConfirmed ? 'السبب المؤكد' : 'السبب المشتبه'}: ${condition.driver.ar} ${condition.driverConfirmed ? '' : condition.uncertainty.ar}`,
    ),
    recommendation: validation.passed
      ? L(
          `Within SAR ${scope.budgetSarM}M: ${titles.map((t) => t.en).join('; ')}. Total SAR ${plan.plan.costSarM}M. Restores ${n0(plan.plan.restoredInWindow)} of ${n0(plan.totalInterrupted)} connections within ${scope.windowHours} h (by about ${restoredH} h).`,
          `ضمن ${scope.budgetSarM} مليون ريال: ${titles.map((t) => t.ar).join('؛ ')}. الإجمالي ${plan.plan.costSarM} مليون ريال. يستعيد ${n0(plan.plan.restoredInWindow)} من ${n0(plan.totalInterrupted)} توصيلة خلال ${scope.windowHours} ساعة (بحلول نحو ${restoredH} ساعة).`,
        )
      : L('Recommendation withheld: validation did not pass.', 'تم حجب التوصية: لم يجتز التحقق.'),
    decisions: [
      L('Approve the recommended measures for operational review', 'اعتماد الإجراءات الموصى بها للمراجعة التشغيلية'),
      L('Confirm owner and due time for each measure', 'تأكيد المسؤول والموعد لكل إجراء'),
    ],
    risks: validation.warnings,
    assumptions: [plan.loadBasis, L('Load-transfer figures are indicative and are not a switching plan', 'أرقام نقل الأحمال استرشادية وليست خطة تحويل')],
    sources: [SNAPSHOT.version, ...plan.plan.optionIds],
    planOptionIds: plan.plan.optionIds,
    costSarM: plan.plan.costSarM,
  }
  return {
    data: brief,
    inputs: [...scopeInputs(scope), { label: L('Run', 'التشغيل'), value: runId }],
    findings: [
      { label: L('Brief', 'الملخص'), value: brief.id },
      { label: L('Sections', 'الأقسام'), value: '6' },
      { label: L('Recommendation', 'التوصية'), value: validation.passed ? L('Included', 'مدرجة') : L('Withheld', 'محجوبة'), tone: validation.passed ? 'positive' : 'critical' },
    ],
    evidenceRefs: brief.sources,
  }
}

export const phaseAr: Record<string, string> = { pending: 'معلق', active: 'نشط', restoring: 'قيد الاستعادة', resolved: 'تم الحل' }

export const TOOL_CATALOG = [
  { name: 'getIncidentContext', step: 'orchestrator', description: L('Incident, timeline and regional context', 'الحادث والجدول الزمني والسياق الإقليمي') },
  { name: 'traceAffectedNetwork', step: 'topology', description: L('Feeders, buses and declared ties', 'المغذيات والقضبان والربط المعلن') },
  { name: 'assessSubstationCondition', step: 'diagnostics', description: L('Transformer loading, temperature, DGA and maintenance', 'تحميل المحولات والحرارة وتحليل الغازات والصيانة') },
  { name: 'calculateCustomerImpact', step: 'customer', description: L('Deduplicated customers and critical facilities', 'العملاء دون تكرار والمنشآت الحرجة') },
  { name: 'evaluateRestorationOptions', step: 'planning', description: L('Feasibility, budget and window optimisation', 'الإمكانية والميزانية وتحسين النافذة') },
  { name: 'validateRecommendation', step: 'validation', description: L('Prerequisites, limits and evidence checks', 'فحص الشروط والحدود والأدلة') },
  { name: 'buildExecutiveBrief', step: 'briefing', description: L('Bilingual executive brief', 'ملخص تنفيذي ثنائي اللغة') },
] as const
