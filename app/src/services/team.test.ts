import { describe, expect, it } from 'vitest'
import { SNAPSHOT } from '../data/snapshot'
import type { AgentRun, RunScope } from '../domain/types'
import { EXPERTS, expertById } from '../features/experts/catalog'
import { LocalExpertProvider, classify } from './expert'
import { bestExpertFor } from './routing'
import { AgentRunner, STEP_ORDER, type RunSink } from './orchestrator'
import { planTeam } from './team'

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
  return sink
}

const grid = expertById('grid')

describe('planTeam', () => {
  it('calls only the specialists a cause question needs', () => {
    expect(planTeam(classify('What caused the trip?'), grid).steps).toEqual(['orchestrator', 'diagnostics'])
    expect(planTeam(classify('ما سبب الانقطاع؟'), grid).steps).toEqual(['orchestrator', 'diagnostics'])
  })

  it('runs the full team for a recommendation or a brief, in English and Arabic', () => {
    for (const q of ['What should we do?', 'Investigate this', 'ماذا نفعل؟', 'Prepare my executive brief']) {
      const plan = planTeam(classify(q), grid)
      expect(plan.full, q).toBe(true)
      expect(plan.steps, q).toEqual(STEP_ORDER)
    }
  })

  it('routes customer and planning questions to their specialists', () => {
    expect(planTeam(classify('How many customers are affected?'), grid).steps).toEqual(['orchestrator', 'topology', 'customer'])
    expect(planTeam(classify('Compare the restoration options'), grid).steps).toEqual(['orchestrator', 'planning', 'validation'])
  })

  it('intersects the plan with a narrow expert team', () => {
    const asset = expertById('asset')
    const plan = planTeam(classify('What should I be concerned about right now?'), asset)
    expect(plan.inScope).toBe(true)
    expect(plan.steps.every((s) => asset.team.includes(s))).toBe(true)
    expect(plan.steps).not.toContain('customer')
  })

  it('marks out-of-scope questions so the expert can hand off', () => {
    expect(planTeam(classify('How many customers are affected?'), expertById('asset')).inScope).toBe(false)
    expect(planTeam(classify('Compare the restoration options'), expertById('customer')).inScope).toBe(false)
  })

  it('keeps every expert team inside the agent graph', () => {
    for (const e of EXPERTS) expect(e.team.every((s) => STEP_ORDER.includes(s))).toBe(true)
  })
})

describe('AgentRunner subset', () => {
  it('runs only the requested specialists', async () => {
    const run = (await new AgentRunner('t', scope, memorySink(), { paceMs: 0, steps: ['orchestrator', 'diagnostics'] }).start())!
    expect(run.state).toBe('completed')
    expect(run.steps.map((s) => s.id)).toEqual(['orchestrator', 'diagnostics'])
    expect(run.outputs.diagnostics).toBeDefined()
  })

  it('rewires dependencies to the nearest specialists in the run', async () => {
    const run = (await new AgentRunner('t', scope, memorySink(), { paceMs: 0, steps: ['orchestrator', 'planning', 'validation'] }).start())!
    expect(run.state).toBe('completed')
    expect(run.steps.find((s) => s.id === 'planning')!.dependsOn).toEqual(['orchestrator'])
    expect(run.outputs.validation).toBeDefined()
  })

  it('quick mode shortens the pace', async () => {
    const time = async (quick: boolean) => {
      const t0 = Date.now()
      await new AgentRunner('t', scope, memorySink(), { paceMs: 10, steps: ['orchestrator', 'diagnostics'], quick }).start()
      return Date.now() - t0
    }
    const slow = await time(false)
    const fast = await time(true)
    expect(fast).toBeLessThan(slow * 0.7)
  })
})

describe('routing to the expert who owns the topic', () => {
  const route = (q: string, from: string) => {
    const intent = classify(q)
    const plan = planTeam(intent, expertById(from), undefined, q)
    return { plan, to: plan.inScope ? from : bestExpertFor(intent, q, expertById(from).id).id }
  }

  it('hands a budget history question from Noura to Sarah', () => {
    const r = route('budget spend over the last 12 months', 'asset')
    expect(r.plan.inScope).toBe(false)
    expect(r.to).toBe('planning')
  })

  it('hands a DGA question from Omar to Noura', () => {
    expect(route('DGA trend for TX-RYD-247-A', 'customer').to).toBe('asset')
  })

  it('hands a second-trip question from Omar to Noura and an options question from Noura to Sarah', () => {
    expect(route('What is the risk of a second trip?', 'customer').to).toBe('asset')
    expect(route('Compare options within SAR 5 million', 'asset').to).toBe('planning')
  })

  it('keeps each expert on its own history and calls the matching specialist', () => {
    expect(route('chart outages by region this month', 'customer').plan).toMatchObject({ inScope: true, steps: ['orchestrator', 'topology', 'customer'] })
    expect(route('plot TX-RYD-247-B top-oil over the last 30 days', 'asset').plan).toMatchObject({ inScope: true, steps: ['orchestrator', 'diagnostics'] })
    expect(route('peak demand in June', 'planning').plan.inScope).toBe(true)
  })

  it('names Khalid for crew questions instead of handing off', async () => {
    const a = await new LocalExpertProvider().answer({ question: 'Dispatch a crew to Riyadh North 247', locale: 'en', context: { clockMs: Date.parse(SNAPSHOT.defaultClockUtc), window: 'today', budgetSarM: 5, windowHours: 12, demandGrowthPct: 0 }, expertId: 'grid' })
    expect(a.intent).toBe('limit')
    expect(a.conclusion.en).toContain('Khalid')
    expect(a.actions.some((x) => x.kind === 'handoff')).toBe(false)
  })

  it('points an unplaced question to the expert whose subject it is', async () => {
    const ask = (question: string) => new LocalExpertProvider().answer({ question, locale: 'en', context: { clockMs: Date.parse(SNAPSHOT.defaultClockUtc), window: 'today', budgetSarM: 5, windowHours: 12, demandGrowthPct: 0 }, expertId: 'customer' })
    expect((await ask('Explain our maintenance budget policy')).actions.find((x) => x.kind === 'handoff')).toMatchObject({ expertId: 'planning' })
    expect((await ask('What is a good transformer oil brand?')).actions.find((x) => x.kind === 'handoff')).toMatchObject({ expertId: 'asset' })
  })
})
