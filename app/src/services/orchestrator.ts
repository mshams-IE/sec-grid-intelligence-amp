import type { PlanEvaluation } from '../domain/planning'
import type { AgentRun, AgentStepId, Bilingual, RunEvent, RunScope, StepRun, ToolOutputs } from '../domain/types'
import {
  assessSubstationCondition,
  buildExecutiveBrief,
  calculateCustomerImpact,
  evaluateRestorationOptions,
  getIncidentContext,
  traceAffectedNetwork,
  validateRecommendation,
  type ToolResult,
} from './tools'
import { SNAPSHOT } from '../data/snapshot'

export const STEP_ORDER: AgentStepId[] = ['orchestrator', 'topology', 'diagnostics', 'customer', 'planning', 'validation', 'briefing']

export const STEP_DEPS: Record<AgentStepId, AgentStepId[]> = {
  orchestrator: [],
  topology: ['orchestrator'],
  diagnostics: ['orchestrator'],
  customer: ['orchestrator'],
  planning: ['topology', 'diagnostics', 'customer'],
  validation: ['planning'],
  briefing: ['validation'],
}

export const STEP_TOOL: Record<AgentStepId, string> = {
  orchestrator: 'getIncidentContext',
  topology: 'traceAffectedNetwork',
  diagnostics: 'assessSubstationCondition',
  customer: 'calculateCustomerImpact',
  planning: 'evaluateRestorationOptions',
  validation: 'validateRecommendation',
  briefing: 'buildExecutiveBrief',
}

/** Step durations in units of `paceMs` (seconds at the default pace of 1000 ms). */
export const STEP_SECONDS: Record<AgentStepId, number> = {
  orchestrator: 2.5,
  topology: 4,
  diagnostics: 5.5,
  customer: 3.5,
  planning: 4.5,
  validation: 3,
  briefing: 3.5,
}

/** Longest dependency chain, used for the overall progress estimate. */
export const CRITICAL_PATH_SECONDS = (() => {
  const memo = new Map<AgentStepId, number>()
  const finish = (id: AgentStepId): number => {
    if (!memo.has(id)) memo.set(id, STEP_SECONDS[id] + Math.max(0, ...STEP_DEPS[id].map(finish)))
    return memo.get(id)!
  }
  return Math.max(...STEP_ORDER.map(finish))
})()

/** Expected duration of a run in pace units, for its own steps and pacing. */
export function runEstimateSeconds(run: Pick<AgentRun, 'steps' | 'quick'>) {
  const memo = new Map<AgentStepId, number>()
  const finish = (st: AgentRun['steps'][number]): number => {
    if (!memo.has(st.id)) memo.set(st.id, STEP_SECONDS[st.id] + Math.max(0, ...st.dependsOn.map((d) => finish(run.steps.find((x) => x.id === d)!))))
    return memo.get(st.id)!
  }
  return Math.max(0, ...run.steps.map(finish)) * (run.quick ? QUICK_FACTOR : 1)
}

const A = (en: string, ar: string): Bilingual => ({ en, ar })
export const STEP_ACTIVITIES: Record<AgentStepId, Bilingual[]> = {
  orchestrator: [A('Reading the incident record and scope', 'قراءة سجل الحادثة والنطاق'), A('Locating the substation in the snapshot', 'تحديد المحطة في اللقطة'), A('Dispatching three specialists', 'توزيع المهام على ثلاثة مختصين')],
  topology: [A('Reading feeder states from the snapshot', 'قراءة حالة المغذيات من اللقطة'), A('Tracing downstream feeders', 'تتبع المغذيات اللاحقة'), A('Checking declared ties for transfer headroom', 'فحص الروابط المعلنة وهامش النقل')],
  diagnostics: [A('Reading transformer loading against rating', 'مقارنة تحميل المحولات بالقدرة الاسمية'), A('Comparing top-oil with alarm and trip settings', 'مقارنة حرارة الزيت بحدود الإنذار والفصل'), A('Scoring the health index', 'احتساب مؤشر الصحة'), A('Checking N-1 security', 'فحص أمان N-1')],
  customer: [A('Matching feeders to customer groups', 'ربط المغذيات بمجموعات العملاء'), A('De-duplicating customer groups', 'إزالة تكرار مجموعات العملاء'), A('Flagging critical facilities on backup', 'تحديد المنشآت الحرجة على الاحتياطي')],
  planning: [A('Listing restoration options in scope', 'حصر خيارات الاستعادة ضمن النطاق'), A('Testing combinations within the budget', 'اختبار التركيبات ضمن الميزانية'), A('Ranking by connections restored in the window', 'الترتيب حسب التوصيلات المستعادة خلال النافذة')],
  validation: [A('Checking transfer limits and power factor', 'فحص حدود النقل ومعامل القدرة'), A('Confirming critical facilities are covered', 'التأكد من تغطية المنشآت الحرجة'), A('Recording warnings for the brief', 'تسجيل التنبيهات للملخص')],
  briefing: [A('Drafting the Arabic brief', 'صياغة الملخص بالعربية'), A('Drafting the English brief', 'صياغة الملخص بالإنجليزية'), A('Attaching evidence references', 'إرفاق مراجع الأدلة')],
}

export interface FailureInjection {
  stepId: AgentStepId
  mode: 'transient' | 'permanent'
}

export interface RunOptions {
  /** Base pacing per step in ms; 0 for immediate execution. */
  paceMs: number
  failure?: FailureInjection
  now?: () => number
  /** Run only these specialists; dependencies outside the set are dropped. */
  steps?: AgentStepId[]
  /** Shorter pacing for a focused question. */
  quick?: boolean
}

export const QUICK_FACTOR = 0.4

export interface RunSink {
  get(runId: string): AgentRun | undefined
  put(run: AgentRun): void
}

const L = (en: string, ar: string): Bilingual => ({ en, ar })
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
let runSeq = 0

export function newRunId() {
  runSeq += 1
  return `RUN-${Date.now().toString(36).toUpperCase().slice(-5)}${String(runSeq).padStart(2, '0')}`
}

function clone(run: AgentRun): AgentRun {
  return { ...run, steps: run.steps.map((s) => ({ ...s, toolCalls: [...s.toolCalls] })), events: [...run.events], outputs: { ...run.outputs } }
}

const STEP_LABEL: Record<AgentStepId, Bilingual> = {
  orchestrator: L('Orchestrator', 'المنسق'),
  topology: L('Network Topology', 'طوبولوجيا الشبكة'),
  diagnostics: L('Asset Diagnostics', 'تشخيص الأصول'),
  customer: L('Customer Impact', 'أثر العملاء'),
  planning: L('Restoration Planning', 'تخطيط الاستعادة'),
  validation: L('Recommendation Validation', 'التحقق من التوصية'),
  briefing: L('Executive Briefing', 'الإحاطة التنفيذية'),
}
export const stepLabel = (id: AgentStepId) => STEP_LABEL[id]

export class AgentRunner {
  readonly runId: string
  private sink: RunSink
  private opts: RunOptions
  private attemptsFailed = new Set<AgentStepId>()
  private now: () => number

  constructor(question: string, scope: RunScope, sink: RunSink, opts: RunOptions, runId = newRunId()) {
    this.runId = runId
    this.sink = sink
    this.opts = opts
    this.now = opts.now ?? Date.now
    const only = opts.steps ? STEP_ORDER.filter((id) => id === 'orchestrator' || opts.steps!.includes(id)) : STEP_ORDER
    const steps: StepRun[] = only.map((id) => ({ id, state: 'queued', dependsOn: nearestDeps(id, only), attempts: 0, toolCalls: [], assumptions: [] }))
    const run: AgentRun = { id: runId, question, scope, state: 'running', startedAtMs: this.now(), steps, events: [], outputs: {}, quick: opts.quick || undefined }
    sink.put(run)
    this.emit({ type: 'run.started', message: L(`Investigation started for ${scope.incidentId}`, `بدء التحقيق في ${scope.incidentId}`) })
  }

  private run() {
    return this.sink.get(this.runId)
  }

  /** Late-result guard: only a run still in the running state may accept results. */
  private alive() {
    return this.run()?.state === 'running'
  }

  private mutate(fn: (r: AgentRun) => void) {
    const cur = this.run()
    if (!cur) return
    const next = clone(cur)
    fn(next)
    this.sink.put(next)
  }

  private emit(e: Omit<RunEvent, 'atMs'>) {
    this.mutate((r) => r.events.push({ ...e, atMs: this.now() }))
  }

  private setStep(id: AgentStepId, patch: Partial<StepRun>) {
    this.mutate((r) => {
      r.steps = r.steps.map((s) => (s.id === id ? { ...s, ...patch } : s))
    })
  }

  private step(id: AgentStepId) {
    return this.run()!.steps.find((s) => s.id === id)!
  }

  async start(): Promise<AgentRun | undefined> {
    await this.exec('orchestrator')
    return this.run()
  }

  cancel() {
    if (!this.alive()) return
    this.mutate((r) => {
      r.state = 'cancelled'
      r.finishedAtMs = this.now()
      r.steps = r.steps.map((s) => (s.state === 'queued' || s.state === 'running' ? { ...s, state: 'cancelled', note: L('Cancelled by user', 'أُلغي من المستخدم') } : s))
      r.events.push({ type: 'run.cancelled', atMs: this.now(), message: L('Run cancelled; partial results retained', 'أُلغي التشغيل؛ تم الاحتفاظ بالنتائج الجزئية') })
    })
  }

  private toolFor(id: AgentStepId): () => ToolResult<unknown> {
    const scope = this.run()!.scope
    const out = this.run()!.outputs as ToolOutputs
    switch (id) {
      case 'orchestrator':
        return () => getIncidentContext(scope)
      case 'topology':
        return () => traceAffectedNetwork(scope)
      case 'diagnostics':
        return () => assessSubstationCondition(scope)
      case 'customer':
        return () => calculateCustomerImpact(scope)
      case 'planning':
        return () => evaluateRestorationOptions(scope)
      case 'validation':
        return () => validateRecommendation(scope, out.planning ?? evaluateRestorationOptions(scope).data, out.diagnostics ?? assessSubstationCondition(scope).data)
      case 'briefing':
        return () => {
          const planning = out.planning ?? evaluateRestorationOptions(scope).data
          const diagnostics = out.diagnostics ?? assessSubstationCondition(scope).data
          return buildExecutiveBrief(
            scope,
            out.context ?? getIncidentContext(scope).data,
            out.customer ?? calculateCustomerImpact(scope).data,
            diagnostics,
            planning,
            out.validation ?? validateRecommendation(scope, planning, diagnostics).data,
            this.runId,
          )
        }
    }
  }

  private async exec(id: AgentStepId): Promise<void> {
    if (!this.alive()) return
    const startedAt = this.now()
    this.setStep(id, { state: 'running', startedAtMs: startedAt })
    this.emit({ type: 'step.started', stepId: id, message: L(`${STEP_LABEL[id].en} started`, `بدأ ${STEP_LABEL[id].ar}`) })

    for (let attempt = 1; attempt <= 2; attempt++) {
      const callStart = this.now()
      this.setStep(id, { attempts: attempt })
      const delay = this.opts.paceMs * STEP_SECONDS[id] * (this.opts.quick ? QUICK_FACTOR : 1)
      let result: ToolResult<unknown> | undefined
      let error: Bilingual | undefined
      try {
        const f = this.opts.failure
        if (f && f.stepId === id && (f.mode === 'permanent' || !this.attemptsFailed.has(id))) {
          this.attemptsFailed.add(id)
          if (delay) await sleep(delay * 0.6)
          throw new Error(f.mode === 'permanent' ? 'Data source unavailable for this asset' : 'Timed out reading snapshot partition')
        }
        const fn = this.toolFor(id)
        const [r] = await Promise.all([Promise.resolve().then(fn), delay ? this.paced(id, delay) : Promise.resolve()])
        result = r
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        error = L(msg, msg === 'Data source unavailable for this asset' ? 'مصدر البيانات غير متاح لهذا الأصل' : 'انتهت مهلة قراءة جزء اللقطة')
      }
      if (!this.alive()) return

      if (result) {
        this.mutate((r) => {
          r.steps = r.steps.map((s) =>
            s.id === id
              ? {
                  ...s,
                  state: 'completed',
                  activity: undefined,
                  finishedAtMs: this.now(),
                  toolCalls: [...s.toolCalls, { tool: STEP_TOOL[id], startedAtMs: callStart, finishedAtMs: this.now(), attempt, inputs: result!.inputs, findings: result!.findings, evidenceRefs: result!.evidenceRefs }],
                  summary: summarise(id, result!.data),
                  assumptions: assumptionsFor(id, result!.data),
                }
              : s,
          )
          ;(r.outputs as Record<string, unknown>)[outputKey(id)] = result!.data
          r.events.push({ type: 'tool.completed', atMs: this.now(), stepId: id, message: L(`${STEP_TOOL[id]} completed`, `اكتملت أداة ${STEP_TOOL[id]}`) })
        })
        await this.afterComplete(id)
        return
      }

      this.mutate((r) => {
        r.steps = r.steps.map((s) =>
          s.id === id ? { ...s, toolCalls: [...s.toolCalls, { tool: STEP_TOOL[id], startedAtMs: callStart, finishedAtMs: this.now(), attempt, inputs: [], findings: [], evidenceRefs: [], error }] } : s,
        )
      })
      if (attempt === 1 && this.opts.failure?.mode === 'transient') {
        this.emit({ type: 'step.retrying', stepId: id, message: L(`${STEP_LABEL[id].en}: retrying after transient error`, `${STEP_LABEL[id].ar}: إعادة المحاولة بعد خطأ مؤقت`) })
        continue
      }
      this.fail(id, error!)
      return
    }
  }

  /** Wait `total` ms while announcing each activity phase of the step. */
  private async paced(id: AgentStepId, total: number) {
    const phases = STEP_ACTIVITIES[id]
    for (const activity of phases) {
      if (!this.alive()) return
      this.mutate((r) => {
        r.steps = r.steps.map((s) => (s.id === id ? { ...s, activity } : s))
        r.events.push({ type: 'step.progress', atMs: this.now(), stepId: id, message: activity })
      })
      await sleep(total / phases.length)
    }
  }

  private fail(id: AgentStepId, error: Bilingual) {
    const blocked = descendants(id)
    this.mutate((r) => {
      r.steps = r.steps.map((s) => {
        if (s.id === id) return { ...s, state: 'failed', finishedAtMs: this.now(), error }
        if (blocked.includes(s.id) && s.state === 'queued') return { ...s, state: 'cancelled', note: L(`Not run: depends on ${STEP_LABEL[id].en}`, `لم يُنفذ: يعتمد على ${STEP_LABEL[id].ar}`) }
        return s
      })
      r.events.push({ type: 'step.failed', atMs: this.now(), stepId: id, message: L(`${STEP_LABEL[id].en} failed: ${error.en}`, `فشل ${STEP_LABEL[id].ar}: ${error.ar}`) })
      for (const b of blocked) r.events.push({ type: 'step.blocked', atMs: this.now(), stepId: b, message: L(`${STEP_LABEL[b].en} blocked`, `تم حظر ${STEP_LABEL[b].ar}`) })
      r.events.push({ type: 'recommendation.withheld', atMs: this.now(), message: L('Recommendation withheld: required evidence is missing', 'حُجبت التوصية: الأدلة المطلوبة غير مكتملة') })
    })
    this.maybeFinish()
  }

  private async afterComplete(id: AgentStepId) {
    if (id === 'validation') {
      const out = this.run()!.outputs as ToolOutputs
      if (out.validation.passed) {
        this.mutate((r) => {
          r.recommendation = buildRecommendation(out.planning, out.validation.warnings)
          r.events.push({ type: 'recommendation.ready', atMs: this.now(), stepId: id, message: L('Recommendation validated and ready', 'التوصية جاهزة بعد التحقق') })
        })
      } else {
        this.emit({ type: 'recommendation.withheld', stepId: id, message: L('Recommendation withheld: validation failed', 'حُجبت التوصية: فشل التحقق') })
      }
    }
    const steps = this.run()!.steps
    const ready = steps
      .filter((st) => st.state === 'queued' && st.dependsOn.includes(id) && st.dependsOn.every((d) => this.step(d).state === 'completed'))
      .map((st) => st.id)
    if (ready.length === 0) {
      this.maybeFinish()
      return
    }
    await Promise.all(ready.map((s) => this.exec(s)))
  }

  private maybeFinish() {
    const r = this.run()
    if (!r || r.state !== 'running') return
    if (r.steps.some((s) => s.state === 'running' || (s.state === 'queued' && !r.steps.some((x) => x.state === 'failed')))) return
    const failed = r.steps.some((s) => s.state === 'failed')
    this.mutate((x) => {
      x.state = failed ? 'failed' : 'completed'
      x.finishedAtMs = this.now()
      x.events.push({ type: 'run.completed', atMs: this.now(), message: failed ? L('Run finished with failures', 'انتهى التشغيل مع إخفاقات') : L('Run completed', 'اكتمل التشغيل') })
    })
  }
}

/** Mark a run stale because its scope no longer matches the workspace. */
export function markStale(run: AgentRun, reason: Bilingual, now = Date.now()): AgentRun {
  if (run.state === 'stale' || run.state === 'cancelled') return run
  return {
    ...run,
    state: 'stale',
    finishedAtMs: run.finishedAtMs ?? now,
    steps: run.steps.map((s) => (s.state === 'completed' || s.state === 'failed' ? { ...s, state: 'stale' as const, note: reason } : s.state === 'running' || s.state === 'queued' ? { ...s, state: 'stale' as const, note: reason } : s)),
    events: [...run.events, { type: 'run.stale', atMs: now, message: reason }],
  }
}

/** Closest ancestors of `id` that are part of the run, so a subset keeps a valid order. */
function nearestDeps(id: AgentStepId, only: AgentStepId[]): AgentStepId[] {
  const out = new Set<AgentStepId>()
  const visit = (x: AgentStepId) => {
    for (const d of STEP_DEPS[x]) only.includes(d) ? out.add(d) : visit(d)
  }
  visit(id)
  return [...out]
}

export function descendants(id: AgentStepId): AgentStepId[] {
  const out = new Set<AgentStepId>()
  const visit = (x: AgentStepId) => {
    for (const s of STEP_ORDER) if (STEP_DEPS[s].includes(x) && !out.has(s)) { out.add(s); visit(s) }
  }
  visit(id)
  return [...out]
}

function outputKey(id: AgentStepId): keyof ToolOutputs {
  return ({ orchestrator: 'context', topology: 'topology', diagnostics: 'diagnostics', customer: 'customer', planning: 'planning', validation: 'validation', briefing: 'brief' } as const)[id]
}

const n0 = (v: number) => Math.round(v).toLocaleString('en-US')

function summarise(id: AgentStepId, data: unknown): Bilingual {
  const d = data as Record<string, unknown>
  switch (id) {
    case 'orchestrator': {
      const c = data as ToolOutputs['context']
      return L(`Scoped to ${c.incidentId} at ${c.substationId}; ${c.driverConfirmed ? 'cause confirmed' : 'cause unconfirmed'}. Dispatched topology, diagnostics and customer specialists in parallel.`, `تحديد النطاق ${c.incidentId} في ${c.substationId}؛ ${c.driverConfirmed ? 'السبب مؤكد' : 'السبب غير مؤكد'}. توزيع المهام على الطوبولوجيا والتشخيص وأثر العملاء بالتوازي.`)
    }
    case 'topology': {
      const t = data as ToolOutputs['topology']
      const out = t.feeders.filter((f) => f.status !== 'energised').length
      return L(`${out} of ${t.feeders.length} feeders interrupted; ${t.ties.length} declared ties identified.`, `${out} من ${t.feeders.length} مغذيات منقطعة؛ تم تحديد ${t.ties.length} ربط معلن.`)
    }
    case 'diagnostics': {
      const c = data as ToolOutputs['diagnostics']
      return c.secondTripRisk
        ? L(`${c.secondTripRisk.transformerId} at ${c.secondTripRisk.loadPct}% with top-oil ${c.secondTripRisk.topOilC} °C — second-trip exposure. N-1 ${c.nMinus1 ? 'secure' : 'not secure'}.`, `${c.secondTripRisk.transformerId} عند ${c.secondTripRisk.loadPct}% وحرارة زيت ${c.secondTripRisk.topOilC} °م — تعرض لفصل ثانٍ. أمان N-1 ${c.nMinus1 ? 'متوفر' : 'غير متوفر'}.`)
        : L(`Condition ${c.status}; N-1 ${c.nMinus1 ? 'secure' : 'not secure'}.`, `الحالة ${c.status}؛ أمان N-1 ${c.nMinus1 ? 'متوفر' : 'غير متوفر'}.`)
    }
    case 'customer': {
      const c = data as ToolOutputs['customer']
      return L(`${n0(c.connections)} connections interrupted after removing ${c.rawRecordConnections - c.connections} duplicate; ${c.facilities.filter((f) => f.onBackup).length} critical facility on backup.`, `${n0(c.connections)} توصيلة منقطعة بعد إزالة ${c.rawRecordConnections - c.connections} مكرر؛ ${c.facilities.filter((f) => f.onBackup).length} منشأة حرجة على الاحتياطي.`)
    }
    case 'planning': {
      const p = data as PlanEvaluation
      return L(`Best plan within SAR ${p.inputs.budgetSarM}M costs SAR ${p.plan.costSarM}M and restores ${n0(p.plan.restoredInWindow)} of ${n0(p.totalInterrupted)} within ${p.inputs.windowHours} h.`, `أفضل خطة ضمن ${p.inputs.budgetSarM} مليون ريال تكلف ${p.plan.costSarM} مليون وتستعيد ${n0(p.plan.restoredInWindow)} من ${n0(p.totalInterrupted)} خلال ${p.inputs.windowHours} ساعة.`)
    }
    case 'validation': {
      const v = data as ToolOutputs['validation']
      return v.passed ? L(`All ${v.checks.length} checks passed; ${v.warnings.length} warnings carried to the brief.`, `اجتازت جميع الفحوص (${v.checks.length})؛ ${v.warnings.length} تنبيهات منقولة للملخص.`) : L(`${v.blocking.length} blocking issue(s); recommendation withheld.`, `${v.blocking.length} مشكلة مانعة؛ حُجبت التوصية.`)
    }
    case 'briefing':
      return L(`Brief ${String(d.id)} drafted in Arabic and English.`, `تمت صياغة الملخص ${String(d.id)} بالعربية والإنجليزية.`)
  }
}

function assumptionsFor(id: AgentStepId, data: unknown): Bilingual[] {
  if (id === 'planning') return [(data as PlanEvaluation).loadBasis, L('Transfer checks are indicative, not an AC power-flow study', 'فحوص النقل استرشادية وليست دراسة تدفق أحمال')]
  if (id === 'diagnostics') return [L('Health index is a weighted heuristic, not a failure probability', 'مؤشر الصحة تقدير مرجح وليس احتمال عطل')]
  if (id === 'customer') return [L('Connections counted once per customer group across feeders', 'تُحتسب التوصيلات مرة واحدة لكل مجموعة عبر المغذيات'), L('Energy not served = pre-fault MW × hours interrupted', 'الطاقة غير المخدومة = الحمل قبل العطل × ساعات الانقطاع')]
  return []
}

function buildRecommendation(plan: PlanEvaluation, warnings: Bilingual[]) {
  const opts = plan.plan.optionIds.map((id) => SNAPSHOT.options.find((o) => o.id === id)!)
  return {
    planOptionIds: plan.plan.optionIds,
    headline: L(
      `Restore ${n0(plan.plan.restoredInWindow)} connections within ${plan.inputs.windowHours} h for SAR ${plan.plan.costSarM}M`,
      `استعادة ${n0(plan.plan.restoredInWindow)} توصيلة خلال ${plan.inputs.windowHours} ساعة بتكلفة ${plan.plan.costSarM} مليون ريال`,
    ),
    narrative: L(opts.map((o) => o.title.en).join(' · '), opts.map((o) => o.title.ar).join(' · ')),
    alternatives: plan.excluded.map((e) => {
      const o = SNAPSHOT.options.find((x) => x.id === e.optionId)!
      return L(`${o.title.en}: ${e.detail.en}`, `${o.title.ar}: ${e.detail.ar}`)
    }),
    unresolved: warnings,
  }
}
