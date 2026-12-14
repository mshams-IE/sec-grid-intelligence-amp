import type { AgentStepId } from '../domain/types'
import type { ExpertDef } from '../features/experts/catalog'
import { STEP_ORDER } from './orchestrator'
import { classify, type ExpertTurnMemory, type Intent } from './expert'
import { splitParts } from './nlu'
import type { HistDomain } from '../domain/history'
import { historyDomainOf, takes } from './routing'

const O: AgentStepId = 'orchestrator'

/** Specialists each kind of question needs. An empty list means the expert answers alone. */
export const INTENT_TEAM: Record<Intent, AgentStepId[]> = {
  concern_now: [O, 'topology', 'diagnostics', 'customer'],
  region_impact: [O, 'customer'],
  attention: [O, 'diagnostics'],
  substation_status: [O, 'topology', 'diagnostics', 'customer'],
  cause: [O, 'diagnostics'],
  second_trip: [O, 'diagnostics'],
  customers: [O, 'topology', 'customer'],
  critical_facility: [O, 'topology', 'customer'],
  restoration_eta: [O, 'topology', 'planning'],
  compare_options: [O, 'planning', 'validation'],
  budget_change: [O, 'planning', 'validation'],
  demand_scenario: [O, 'planning', 'validation'],
  other_option: [O, 'planning'],
  brief: [...STEP_ORDER],
  recommend: [...STEP_ORDER],
  why: [O],
  rank: [O, 'topology', 'diagnostics'],
  compare: [O, 'topology', 'diagnostics', 'customer'],
  metric_at_time: [O, 'diagnostics'],
  trend: [O, 'diagnostics'],
  asset_detail: [O, 'topology', 'diagnostics'],
  count: [O, 'topology', 'customer'],
  visualize: [O],
  history: [O],
  multi: [O],
  clarify: [],
  limit: [],
  architecture: [],
  unknown: [],
}

const DOMAIN_STEPS: Record<HistDomain, AgentStepId[]> = {
  outages: [O, 'topology', 'customer'],
  asset: [O, 'diagnostics'],
  customer: [O, 'customer'],
  budget: [O, 'planning'],
  demand: [O, 'planning'],
}

/** Questions that need the validated recommendation, so the team runs at full pace. */
const FULL: Intent[] = ['brief', 'recommend']

export interface TeamPlan {
  intent: Intent
  steps: AgentStepId[]
  full: boolean
  inScope: boolean
}

export function planTeam(intent: Intent, expert: ExpertDef, previous?: ExpertTurnMemory, question?: string): TeamPlan {
  if (intent === 'multi' && question) {
    const kinds = splitParts(question).slice(0, 3).map((p) => classify(p, previous))
    const plans = kinds.map((k, i) => planTeam(k, expert, previous, k === 'visualize' || k === 'history' ? splitParts(question)[i] : undefined))
    const steps = STEP_ORDER.filter((s) => plans.some((p) => p.steps.includes(s)))
    return { intent, steps, full: plans.some((p) => p.full), inScope: plans.every((p) => p.inScope) }
  }
  const domain = (intent === 'visualize' || intent === 'history') && question !== undefined ? historyDomainOf(question, previous) : undefined
  const inScope = takes(expert, intent, domain)
  const base = domain ? DOMAIN_STEPS[domain] : intent === 'why' && previous && previous.intent !== 'why' ? INTENT_TEAM[previous.intent] : INTENT_TEAM[intent]
  const steps = base.filter((s) => expert.team.includes(s))
  return { intent, steps: inScope ? steps : [], full: FULL.includes(intent), inScope }
}
