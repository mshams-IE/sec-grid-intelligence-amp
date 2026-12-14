import { describe, expect, it } from 'vitest'
import { SNAPSHOT } from '../data/snapshot'
import type { AgentRun, RunScope } from '../domain/types'
import { toMs } from '../domain/time'
import { AgentRunner, CRITICAL_PATH_SECONDS, STEP_ACTIVITIES, STEP_ORDER, markStale, type RunSink } from './orchestrator'
import { SUGGESTED_PROMPTS, answerLocally, classify, type ExpertContext } from './expert'

const scope: RunScope = {
  incidentId: 'INC-RYD-0812-01',
  substationId: 'SS-RYD-247',
  regionId: 'riyadh',
  budgetSarM: 5,
  demandGrowthPct: 0,
  windowHours: 12,
  clockUtc: SNAPSHOT.defaultClockUtc,
  snapshotVersion: SNAPSHOT.version,
}

function memorySink() {
  const runs = new Map<string, AgentRun>()
  const sink: RunSink = { get: (id) => runs.get(id), put: (r) => runs.set(r.id, r) }
  return { runs, sink }
}

describe('orchestrator', () => {
  it('runs specialists in dependency order and emits a validated recommendation', async () => {
    const { sink } = memorySink()
    const runner = new AgentRunner('test', scope, sink, { paceMs: 0 })
    const run = (await runner.start())!
    expect(run.state).toBe('completed')
    expect(run.steps.every((s) => s.state === 'completed')).toBe(true)
    const types = run.events.map((e) => e.type)
    expect(types[0]).toBe('run.started')
    expect(types).toContain('recommendation.ready')
    expect(types.at(-1)).toBe('run.completed')
    const started = run.events.filter((e) => e.type === 'step.started').map((e) => e.stepId)
    expect(started.indexOf('planning')).toBeGreaterThan(started.indexOf('diagnostics'))
    expect(started.indexOf('briefing')).toBeGreaterThan(started.indexOf('validation'))
    expect(run.outputs.brief?.planOptionIds.length).toBeGreaterThan(0)
    expect(run.steps.find((s) => s.id === 'planning')!.toolCalls[0].tool).toBe('evaluateRestorationOptions')
  })

  it('retries a transient failure and completes', async () => {
    const { sink } = memorySink()
    const run = (await new AgentRunner('t', scope, sink, { paceMs: 0, failure: { stepId: 'topology', mode: 'transient' } }).start())!
    expect(run.state).toBe('completed')
    const topo = run.steps.find((s) => s.id === 'topology')!
    expect(topo.attempts).toBe(2)
    expect(topo.toolCalls[0].error).toBeDefined()
    expect(run.events.some((e) => e.type === 'step.retrying')).toBe(true)
  })

  it('blocks downstream steps and withholds the recommendation on permanent failure', async () => {
    const { sink } = memorySink()
    const run = (await new AgentRunner('t', scope, sink, { paceMs: 0, failure: { stepId: 'diagnostics', mode: 'permanent' } }).start())!
    expect(run.state).toBe('failed')
    expect(run.recommendation).toBeUndefined()
    expect(run.steps.find((s) => s.id === 'planning')!.state).toBe('cancelled')
    expect(run.steps.find((s) => s.id === 'briefing')!.state).toBe('cancelled')
    expect(run.steps.find((s) => s.id === 'customer')!.state).toBe('completed')
    expect(run.events.some((e) => e.type === 'recommendation.withheld')).toBe(true)
  })

  it('cancels and ignores late results', async () => {
    const { sink, runs } = memorySink()
    const runner = new AgentRunner('t', scope, sink, { paceMs: 8 })
    const p = runner.start()
    await new Promise((r) => setTimeout(r, 30))
    runner.cancel()
    await p
    const run = runs.get(runner.runId)!
    expect(run.state).toBe('cancelled')
    expect(run.recommendation).toBeUndefined()
    expect(run.steps.some((s) => s.state === 'completed')).toBe(true)
    expect(run.steps.find((s) => s.id === 'briefing')!.state).toBe('cancelled')
  })

  it('stale runs stop accepting results', async () => {
    const { sink, runs } = memorySink()
    const runner = new AgentRunner('t', scope, sink, { paceMs: 15 })
    const p = runner.start()
    await new Promise((r) => setTimeout(r, 20))
    runs.set(runner.runId, markStale(runs.get(runner.runId)!, { en: 'Budget changed', ar: 'تغيرت الميزانية' }))
    await p
    const run = runs.get(runner.runId)!
    expect(run.state).toBe('stale')
    expect(run.recommendation).toBeUndefined()
    expect(run.steps.find((s) => s.id === 'briefing')!.state).toBe('stale')
  })
})

describe('digital expert', () => {
  const ctx: ExpertContext = { clockMs: toMs(SNAPSHOT.defaultClockUtc), window: 'today', budgetSarM: 5, windowHours: 12, demandGrowthPct: 0 }

  it('classifies all suggested prompts in both languages', () => {
    for (const p of SUGGESTED_PROMPTS) {
      const en = classify(p.en)
      const ar = classify(p.ar)
      expect(en, p.en).not.toBe('unknown')
      expect(ar, p.ar).toBe(en)
    }
  })

  it('resolves "this substation" from the workspace selection', () => {
    const a = answerLocally({ question: 'What happened at this substation?', locale: 'en', context: { ...ctx, substationId: 'SS-JED-133' } })
    expect(a.memory.substationId).toBe('SS-JED-133')
    expect(a.memory.incidentId).toBe('INC-JED-0812-02')
  })

  it('answers follow-ups using the previous turn', () => {
    const c = { ...ctx, substationId: 'SS-RYD-247', incidentId: 'INC-RYD-0812-01' }
    const first = answerLocally({ question: 'Compare options within SAR 5 million', locale: 'en', context: c })
    expect(first.memory.optionIds?.length).toBeGreaterThan(0)
    const why = answerLocally({ question: 'Why?', locale: 'en', context: c, previous: first.memory })
    expect(why.intent).toBe('why')
    expect(why.points.length).toBe(first.memory.optionIds!.length)
    const other = answerLocally({ question: 'What about the other option?', locale: 'en', context: c, previous: first.memory })
    expect(other.intent).toBe('other_option')
    expect(first.memory.alternativeIds).toContain(other.memory.alternativeIds!.at(-1))
  })

  it('uses Arabic-Indic digits for budgets', () => {
    const a = answerLocally({ question: 'ما الذي يتغير مع ٧ مليون ريال؟', locale: 'ar', context: { ...ctx, incidentId: 'INC-RYD-0812-01' } })
    expect(a.intent).toBe('budget_change')
    expect(a.scopePatch?.budgetSarM).toBe(7)
  })
})

describe('investigation pacing', () => {
  it('takes about 19 seconds on the critical path at the default pace', () => {
    expect(CRITICAL_PATH_SECONDS).toBeCloseTo(19, 5)
  })

  it('announces every activity phase of each step while it runs', async () => {
    const { sink } = memorySink()
    const run = (await new AgentRunner('t', scope, sink, { paceMs: 2 }).start())!
    expect(run.state).toBe('completed')
    for (const id of STEP_ORDER) {
      const msgs = run.events.filter((e) => e.type === 'step.progress' && e.stepId === id).map((e) => e.message.en)
      expect(msgs).toEqual(STEP_ACTIVITIES[id].map((a) => a.en))
    }
    expect(run.steps.every((s) => s.activity === undefined)).toBe(true)
  })
})
