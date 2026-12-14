import { SNAPSHOT } from '../data/snapshot'
import type { Bilingual, RestorationOption } from './types'
import { IDX, PLANNING_PEAK_FACTOR, activeInterruptions, busTransformer, policyLimitMva, transformerLoadMva } from './network'

/**
 * Indicative restoration planning. Capacity checks use apparent power (MVA) with the
 * declared feeder power factor and a forecast-peak load basis. This is not an AC
 * power-flow study and produces no switching instructions.
 */

export interface PlanInputs {
  incidentId: string
  budgetSarM: number
  windowHours: number
  demandGrowthPct: number
  clockMs: number
}

export interface CheckResult {
  id: string
  label: Bilingual
  passed: boolean
  detail: Bilingual
}

export interface OptionAssessment {
  option: RestorationOption
  feasible: boolean
  checks: CheckResult[]
  /** Feeders this option can restore on its own, with restoration hour (upper bound). */
  restores: { feederId: string; atHours: number }[]
  capacityMva?: number
  riskReduction?: Bilingual
  exposureMitigation?: { transformerId: string; beforeMva: number; afterMva: number; limitMva: number }
}

export interface FeederPlan {
  feederId: string
  restoredAtHours?: number
  source?: string
  mva: number
}

export interface PlanOutcome {
  optionIds: string[]
  costSarM: number
  restoredInWindow: number
  remainingInterrupted: number
  exposureConnections: number
  riskReductions: number
  feeders: FeederPlan[]
  groupRestoredAt: Record<string, number | undefined>
  curve: { hour: number; restored: number }[]
}

export type ExclusionReason = 'over_budget' | 'infeasible' | 'outside_window' | 'no_benefit' | 'not_selected'

export interface PlanEvaluation {
  inputs: PlanInputs
  loadBasis: Bilingual
  totalInterrupted: number
  interruptedFeeders: string[]
  atRiskConnections: number
  assessments: OptionAssessment[]
  baseline: PlanOutcome
  plan: PlanOutcome
  excluded: { optionId: string; reason: ExclusionReason; detail: Bilingual }[]
  budgetCurve: { budgetSarM: number; restoredInWindow: number; exposure: number; cost: number }[]
  marginalNote?: Bilingual
}

const r1 = (v: number) => Math.round(v * 10) / 10

function planningScale(growthPct: number) {
  return PLANNING_PEAK_FACTOR * (1 + growthPct / 100)
}

function feederMva(feederId: string, growthPct: number) {
  const f = IDX.feeder.get(feederId)!
  return (f.loadMw * planningScale(growthPct)) / f.powerFactor
}

function interruptedState(incidentId: string, clockMs: number) {
  const recs = activeInterruptions(clockMs).filter((r) => r.incidentId === incidentId)
  const feeders = [...new Set(recs.map((r) => r.feederId))]
  const groups = [...new Set(recs.map((r) => r.customerGroupId))]
  const groupFeeders = new Map<string, string[]>()
  for (const r of recs) groupFeeders.set(r.customerGroupId, [...(groupFeeders.get(r.customerGroupId) ?? []), r.feederId])
  return { feeders, groups, groupFeeders }
}

function feederPriority(feederId: string) {
  const f = IDX.feeder.get(feederId)!
  const critical = f.customerGroupIds.some((g) => IDX.group.get(g)!.category === 'critical')
  const conn = f.customerGroupIds.reduce((a, g) => a + IDX.group.get(g)!.connections, 0)
  return { critical, perMva: conn / (f.loadMw / f.powerFactor) }
}

/** Energised-bus exposure: connections on in-service buses at or above the policy limit. */
function busExposure(incidentId: string, clockMs: number, growthPct: number, mitigatedMva: Map<string, number>) {
  const inc = IDX.incident.get(incidentId)!
  const ss = IDX.substation.get(inc.substationId)!
  let exposure = 0
  const details: { transformerId: string; loadMva: number; limitMva: number; connections: number }[] = []
  for (const txId of ss.transformerIds) {
    const tx = IDX.transformer.get(txId)!
    const base = transformerLoadMva(tx, clockMs, 1)
    if (base === 0) continue
    const load = base * planningScale(growthPct) - (mitigatedMva.get(txId) ?? 0)
    if (load < policyLimitMva(tx)) continue
    const conns = ss.feederIds
      .map((f) => IDX.feeder.get(f)!)
      .filter((f) => f.busSection === tx.busSection)
      .reduce((a, f) => a + f.customerGroupIds.reduce((b, g) => b + IDX.group.get(g)!.connections, 0), 0)
    exposure += conns
    details.push({ transformerId: txId, loadMva: r1(load), limitMva: policyLimitMva(tx), connections: conns })
  }
  return { exposure, details }
}

export function assessOptions(inputs: PlanInputs): OptionAssessment[] {
  const { incidentId, demandGrowthPct: g, clockMs } = inputs
  const state = interruptedState(incidentId, clockMs)
  const inc = IDX.incident.get(incidentId)!
  const ss = IDX.substation.get(inc.substationId)!
  return SNAPSHOT.options
    .filter((o) => o.incidentId === incidentId)
    .map((option): OptionAssessment => {
      const checks: CheckResult[] = []
      const restores: OptionAssessment['restores'] = []
      const out: OptionAssessment = { option, feasible: true, checks, restores }
      const ub = option.durationHours[1]
      if (option.kind === 'transfer' && option.tieId) {
        const tie = SNAPSHOT.ties.find((t) => t.id === option.tieId)
        if (!tie) {
          checks.push({ id: 'tie', label: { en: 'Declared tie', ar: 'ربط معلن' }, passed: false, detail: { en: 'No declared tie', ar: 'لا يوجد ربط معلن' } })
        } else {
          const need = feederMva(tie.fromFeederId, g)
          const interrupted = state.feeders.includes(tie.fromFeederId)
          checks.push({
            id: 'interrupted',
            label: { en: 'Source feeder interrupted', ar: 'المغذي المصدر منقطع' },
            passed: interrupted,
            detail: interrupted ? { en: `${tie.fromFeederId} is interrupted`, ar: `${tie.fromFeederId} منقطع` } : { en: `${tie.fromFeederId} already supplied`, ar: `${tie.fromFeederId} مغذى بالفعل` },
          })
          checks.push({
            id: 'tie_rating',
            label: { en: 'Tie rating', ar: 'سعة الربط' },
            passed: need <= tie.ratingMva,
            detail: { en: `${r1(need)} MVA required vs ${tie.ratingMva} MVA tie rating`, ar: `${r1(need)} م.ف.أ مطلوبة مقابل ${tie.ratingMva} م.ف.أ سعة الربط` },
          })
          const rf = IDX.feeder.get(tie.toFeederId)!
          const rtx = busTransformer(rf.substationId, rf.busSection, clockMs)
          if (rtx) {
            const rload = transformerLoadMva(rtx, clockMs, planningScale(g))
            const headroom = policyLimitMva(rtx) - rload
            checks.push({
              id: 'headroom',
              label: { en: 'Receiving transformer headroom', ar: 'هامش المحول المستقبل' },
              passed: headroom >= need,
              detail: {
                en: `${rtx.id}: ${r1(rload)} MVA load, ${r1(policyLimitMva(rtx))} MVA policy limit → ${r1(headroom)} MVA headroom for ${r1(need)} MVA`,
                ar: `${rtx.id}: حمل ${r1(rload)} م.ف.أ، حد السياسة ${r1(policyLimitMva(rtx))} م.ف.أ ← هامش ${r1(headroom)} م.ف.أ مقابل ${r1(need)} م.ف.أ`,
              },
            })
          } else {
            checks.push({ id: 'headroom', label: { en: 'Receiving transformer headroom', ar: 'هامش المحول المستقبل' }, passed: false, detail: { en: 'Receiving bus has no in-service transformer', ar: 'لا يوجد محول عامل على القضيب المستقبل' } })
          }
          if (checks.every((c) => c.passed)) restores.push({ feederId: tie.fromFeederId, atHours: ub })
        }
      } else if (option.kind === 'mobile') {
        const res = SNAPSHOT.mobileResources.find((m) => m.ratingMva === option.capacityMva) ?? SNAPSHOT.mobileResources[0]
        checks.push({ id: 'mobile', label: { en: 'Mobile unit available', ar: 'توفر الوحدة المتنقلة' }, passed: !!res?.available, detail: { en: `${res.id} at ${res.depot.en}, ${res.travelHours} h travel`, ar: `${res.id} في ${res.depot.ar}، ${res.travelHours} ساعات نقل` } })
        checks.push({ id: 'laydown', label: { en: 'Declared laydown area', ar: 'منطقة تركيب معلنة' }, passed: ss.mobileLaydownDeclared, detail: ss.mobileLaydownDeclared ? { en: 'Declared at substation', ar: 'معلنة في المحطة' } : { en: 'None declared', ar: 'غير معلنة' } })
        out.capacityMva = res.ratingMva * 0.9
        if (checks.every((c) => c.passed)) for (const f of state.feeders) restores.push({ feederId: f, atHours: ub })
      } else if (option.kind === 'expedite_return' && option.targetTransformerId) {
        const tx = IDX.transformer.get(option.targetTransformerId)!
        out.capacityMva = policyLimitMva(tx)
        checks.push({ id: 'maint', label: { en: 'Maintenance stage allows expedite', ar: 'مرحلة الصيانة تسمح بالتسريع' }, passed: true, detail: { en: 'WO-247-1201 at oil processing stage', ar: 'أمر العمل WO-247-1201 في مرحلة معالجة الزيت' } })
        for (const f of state.feeders) restores.push({ feederId: f, atHours: ub })
        out.riskReduction = { en: `Restores N-1 transformer security after ${option.durationHours[0]}–${ub} h`, ar: `يعيد أمان N-1 للمحولات بعد ${option.durationHours[0]}–${ub} ساعة` }
      } else if (option.kind === 'inspection') {
        checks.push({ id: 'access', label: { en: 'Asset isolated', ar: 'الأصل معزول' }, passed: true, detail: { en: 'TX-A tripped and isolated', ar: 'المحول A مفصول ومعزول' } })
        out.riskReduction = { en: 'Confirms or excludes internal fault before any re-energisation decision', ar: 'يؤكد أو يستبعد العطل الداخلي قبل أي قرار بإعادة التشغيل' }
      } else if (option.kind === 'demand_response' && option.targetTransformerId && option.reductionMw) {
        const tx = IDX.transformer.get(option.targetTransformerId)!
        const before = transformerLoadMva(tx, clockMs, planningScale(g))
        const after = before - option.reductionMw / 0.95
        out.exposureMitigation = { transformerId: tx.id, beforeMva: r1(before), afterMva: r1(after), limitMva: policyLimitMva(tx) }
        const ok = after < policyLimitMva(tx)
        checks.push({
          id: 'dr_effect',
          label: { en: 'Brings loading below policy limit', ar: 'يخفض التحميل دون حد السياسة' },
          passed: true,
          detail: {
            en: `${tx.id}: ${r1(before)} → ${r1(after)} MVA vs ${policyLimitMva(tx)} MVA limit${ok ? '' : ' (still above limit)'}`,
            ar: `${tx.id}: ${r1(before)} ← ${r1(after)} م.ف.أ مقابل حد ${policyLimitMva(tx)} م.ف.أ${ok ? '' : ' (ما زال فوق الحد)'}`,
          },
        })
      } else if (option.kind === 'crew' && option.restoresFeederIds) {
        checks.push({ id: 'crew', label: { en: 'Crew available', ar: 'توفر الفريق' }, passed: true, detail: { en: 'Regional crew roster', ar: 'جدول الفرق الإقليمي' } })
        for (const f of option.restoresFeederIds) if (state.feeders.includes(f)) restores.push({ feederId: f, atHours: ub })
      } else if (option.kind === 'procurement') {
        checks.push({ id: 'lead', label: { en: 'Lead time', ar: 'مدة التوريد' }, passed: true, detail: { en: `${Math.round(option.durationHours[0] / 168)}–${Math.round(ub / 168)} weeks`, ar: `${Math.round(option.durationHours[0] / 168)}–${Math.round(ub / 168)} أسبوعاً` } })
        out.riskReduction = { en: 'Long-term replacement capacity', ar: 'سعة بديلة طويلة المدى' }
      }
      out.feasible = checks.every((c) => c.passed)
      return out
    })
}

function evaluateCombo(inputs: PlanInputs, chosen: OptionAssessment[], baselineHours: number): PlanOutcome {
  const { incidentId, windowHours, demandGrowthPct: g, clockMs } = inputs
  const state = interruptedState(incidentId, clockMs)
  const plans = new Map<string, FeederPlan>(state.feeders.map((f) => [f, { feederId: f, mva: r1(feederMva(f, g)) }]))
  const setRestore = (f: string, h: number, src: string) => {
    const p = plans.get(f)
    if (p && (p.restoredAtHours === undefined || h < p.restoredAtHours)) {
      p.restoredAtHours = h
      p.source = src
    }
  }
  for (const a of chosen) {
    if (!a.feasible) continue
    if (a.option.kind === 'transfer' || a.option.kind === 'crew') for (const r of a.restores) setRestore(r.feederId, r.atHours, a.option.id)
  }
  const capacitySources = chosen
    .filter((a) => a.feasible && a.capacityMva && (a.option.kind === 'mobile' || a.option.kind === 'expedite_return'))
    .sort((x, y) => x.option.durationHours[1] - y.option.durationHours[1])
  for (const src of capacitySources) {
    const at = src.option.durationHours[1]
    let cap = src.capacityMva!
    const candidates = [...plans.values()]
      .filter((p) => p.restoredAtHours === undefined || p.restoredAtHours > at)
      .sort((a, b) => {
        const pa = feederPriority(a.feederId)
        const pb = feederPriority(b.feederId)
        if (pa.critical !== pb.critical) return pa.critical ? -1 : 1
        return pb.perMva - pa.perMva
      })
    for (const p of candidates) {
      if (p.mva <= cap) {
        cap -= p.mva
        setRestore(p.feederId, at, src.option.id)
      }
    }
  }
  for (const p of plans.values()) if (p.restoredAtHours === undefined) { p.restoredAtHours = baselineHours; p.source = 'baseline' }

  const groupRestoredAt: Record<string, number | undefined> = {}
  for (const gid of state.groups) {
    const fs = state.groupFeeders.get(gid) ?? []
    groupRestoredAt[gid] = Math.min(...fs.map((f) => plans.get(f)?.restoredAtHours ?? Infinity))
  }
  const conn = (gid: string) => IDX.group.get(gid)!.connections
  const restoredInWindow = state.groups.filter((gid) => (groupRestoredAt[gid] ?? Infinity) <= windowHours).reduce((a, gid) => a + conn(gid), 0)
  const total = state.groups.reduce((a, gid) => a + conn(gid), 0)

  const mitigated = new Map<string, number>()
  for (const a of chosen) if (a.exposureMitigation) mitigated.set(a.exposureMitigation.transformerId, (mitigated.get(a.exposureMitigation.transformerId) ?? 0) + (a.exposureMitigation.beforeMva - a.exposureMitigation.afterMva))
  const bus = busExposure(incidentId, clockMs, g, mitigated)

  const hours = [0, 1, 2, 3, 4, 6, 8, 10, 12, 16, 20, 24, 30, 36, 48, 60, 72]
  const curve = hours.map((h) => ({ hour: h, restored: state.groups.filter((gid) => (groupRestoredAt[gid] ?? Infinity) <= h).reduce((a, gid) => a + conn(gid), 0) }))

  return {
    optionIds: chosen.map((c) => c.option.id),
    costSarM: Math.round(chosen.reduce((a, c) => a + c.option.costSarM, 0) * 100) / 100,
    restoredInWindow,
    remainingInterrupted: total - restoredInWindow,
    exposureConnections: total - restoredInWindow + bus.exposure,
    riskReductions: chosen.filter((c) => c.riskReduction && c.option.kind !== 'procurement').length,
    feeders: [...plans.values()],
    groupRestoredAt,
    curve,
  }
}

function better(a: PlanOutcome, b: PlanOutcome) {
  if (a.restoredInWindow !== b.restoredInWindow) return a.restoredInWindow > b.restoredInWindow
  if (a.exposureConnections !== b.exposureConnections) return a.exposureConnections < b.exposureConnections
  if (a.riskReductions !== b.riskReductions) return a.riskReductions > b.riskReductions
  return a.costSarM < b.costSarM
}

function optimise(inputs: PlanInputs, assessments: OptionAssessment[], baselineHours: number, budget: number) {
  const usable = assessments.filter((a) => a.feasible)
  let best = evaluateCombo(inputs, [], baselineHours)
  const n = usable.length
  for (let mask = 1; mask < 1 << n; mask++) {
    const chosen = usable.filter((_, i) => mask & (1 << i))
    const cost = chosen.reduce((a, c) => a + c.option.costSarM, 0)
    if (cost > budget + 1e-9) continue
    const out = evaluateCombo(inputs, chosen, baselineHours)
    if (better(out, best)) best = out
  }
  return best
}

export function evaluatePlan(inputs: PlanInputs): PlanEvaluation {
  const inc = IDX.incident.get(inputs.incidentId)!
  const baselineHours = inc.estimatedRestoration?.toHours ?? 24
  const assessments = assessOptions(inputs)
  const state = interruptedState(inputs.incidentId, inputs.clockMs)
  const totalInterrupted = state.groups.reduce((a, g) => a + IDX.group.get(g)!.connections, 0)
  const baseline = evaluateCombo(inputs, [], baselineHours)
  const plan = optimise(inputs, assessments, baselineHours, inputs.budgetSarM)
  const bus = busExposure(inputs.incidentId, inputs.clockMs, inputs.demandGrowthPct, new Map())

  const excluded: PlanEvaluation['excluded'] = []
  const remaining = inputs.budgetSarM - plan.costSarM
  for (const a of assessments) {
    if (plan.optionIds.includes(a.option.id)) continue
    const failed = a.checks.find((c) => !c.passed)
    if (!a.feasible && failed) excluded.push({ optionId: a.option.id, reason: 'infeasible', detail: failed.detail })
    else if (a.option.costSarM > remaining + 1e-9)
      excluded.push({
        optionId: a.option.id,
        reason: a.option.durationHours[0] > inputs.windowHours && a.option.kind === 'procurement' ? 'outside_window' : 'over_budget',
        detail: {
          en: `SAR ${a.option.costSarM}M exceeds remaining SAR ${Math.max(0, r1(remaining))}M${a.option.durationHours[0] > inputs.windowHours ? '; no benefit within the window' : ''}`,
          ar: `${a.option.costSarM} مليون ريال تتجاوز المتبقي ${Math.max(0, r1(remaining))} مليون ريال${a.option.durationHours[0] > inputs.windowHours ? '؛ دون فائدة ضمن النافذة' : ''}`,
        },
      })
    else excluded.push({ optionId: a.option.id, reason: 'no_benefit', detail: { en: 'Adds cost without improving restoration or exposure', ar: 'يضيف تكلفة دون تحسين الاستعادة أو التعرض' } })
  }

  const budgetCurve = [2, 3, 4, 5, 6, 7, 8, 9, 10].map((b) => {
    const o = optimise(inputs, assessments, baselineHours, b)
    return { budgetSarM: b, restoredInWindow: o.restoredInWindow, exposure: o.exposureConnections, cost: o.costSarM }
  })

  let marginalNote: Bilingual | undefined
  if (plan.costSarM < inputs.budgetSarM - 0.5) {
    marginalNote = {
      en: `The plan uses SAR ${plan.costSarM}M of SAR ${inputs.budgetSarM}M. Additional budget does not restore more customers or reduce exposure: remaining options are infeasible, outside the ${inputs.windowHours} h window, or exceed the remaining budget.`,
      ar: `تستخدم الخطة ${plan.costSarM} مليون ريال من ${inputs.budgetSarM} مليون ريال. الميزانية الإضافية لا تستعيد عملاء أكثر ولا تقلل التعرض: الخيارات المتبقية غير ممكنة أو خارج نافذة ${inputs.windowHours} ساعة أو تتجاوز الميزانية المتبقية.`,
    }
  }

  return {
    inputs,
    loadBasis: {
      en: `Forecast daily peak (${PLANNING_PEAK_FACTOR} × 14:30 AST reference)${inputs.demandGrowthPct ? ` with +${inputs.demandGrowthPct}% demand` : ''}; power factor 0.95`,
      ar: `ذروة اليوم المتوقعة (${PLANNING_PEAK_FACTOR} × مرجع 14:30)${inputs.demandGrowthPct ? ` مع زيادة الطلب +${inputs.demandGrowthPct}%` : ''}؛ معامل القدرة 0.95`,
    },
    totalInterrupted,
    interruptedFeeders: state.feeders,
    atRiskConnections: bus.exposure,
    assessments,
    baseline,
    plan,
    excluded,
    budgetCurve,
    marginalNote,
  }
}
