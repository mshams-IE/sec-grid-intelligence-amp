export type Locale = 'ar' | 'en'

export interface Bilingual {
  en: string
  ar: string
}

export type IsoUtc = string

export interface Region {
  id: string
  iso: string
  name: Bilingual
  /** Reference regional planning figures for the operating day (MW). */
  peakDemandMw: number
  availableCapacityMw: number
}

export interface RegionalStressEvent {
  id: string
  regionId: string
  startsAtUtc: IsoUtc
  demandIncreaseMw: number
  capacityReductionMw: number
  description: Bilingual
}

export type TransformerState = 'in_service' | 'tripped' | 'planned_outage'
export type DgaStatus = 'normal' | 'caution' | 'alert'

export interface Transformer {
  id: string
  substationId: string
  ratingMva: number
  plannedOutage: boolean
  trippedAtUtc?: IsoUtc
  /** Bus section energised by this transformer. */
  busSection: string
  /** Fraction of nameplate used as the operating policy limit. */
  policyLimitFraction: number
  topOilAlarmC: number
  topOilTripC: number
  /** Top-oil temperature rise above ambient at rated load (K). */
  ratedTopOilRiseK: number
  ageYears: number
  dga: DgaStatus
  dgaSampledAtUtc: IsoUtc
  maintenanceOverdueDays: number
  /** Cooling degradation factor applied to temperature rise after the timestamp. */
  coolingFault?: { fromUtc: IsoUtc; factor: number }
}

export interface Feeder {
  id: string
  substationId: string
  busSection: string
  loadMw: number
  powerFactor: number
  cableRatingMva: number
  customerGroupIds: string[]
  /** Declared service-area reference point [lng, lat]. */
  serviceArea: [number, number]
}

export interface FeederTie {
  id: string
  fromFeederId: string
  toFeederId: string
  ratingMva: number
  normallyOpen: true
}

export type ServiceCategory = 'residential' | 'commercial' | 'industrial' | 'government' | 'critical'

export interface CustomerGroup {
  id: string
  connections: number
  category: ServiceCategory
}

export interface Substation {
  id: string
  name: Bilingual
  regionId: string
  /** [lng, lat] WGS84 */
  coordinates: [number, number]
  voltageLevelsKv: number[]
  transformerIds: string[]
  feederIds: string[]
  mobileLaydownDeclared: boolean
}

export type FacilityCategory = 'hospital' | 'water' | 'civil_defence' | 'clinic' | 'telecom'

export interface CriticalFacility {
  id: string
  name: Bilingual
  category: FacilityCategory
  coordinates: [number, number]
  customerGroupId: string
  feederIds: string[]
  priority: 1 | 2 | 3
  backupHours: number
}

export type IncidentSeverity = 'critical' | 'major' | 'minor'

export interface IncidentObservation {
  atUtc: IsoUtc
  kind: 'observation' | 'detection' | 'investigation' | 'recommendation' | 'response'
  text: Bilingual
  evidenceRef: string
}

export interface Incident {
  id: string
  title: Bilingual
  substationId: string
  assetIds: string[]
  feederIds: string[]
  severity: IncidentSeverity
  eventAtUtc: IsoUtc
  detectedAtUtc: IsoUtc
  resolvedAtUtc?: IsoUtc
  suspectedDriver: Bilingual
  driverConfirmed: boolean
  evidence: Bilingual[]
  uncertainty: Bilingual
  estimatedRestoration?: { fromHours: number; toHours: number; basis: Bilingual }
  timeline: IncidentObservation[]
}

export interface CustomerInterruption {
  id: string
  incidentId: string
  customerGroupId: string
  feederId: string
  startUtc: IsoUtc
  endUtc?: IsoUtc
}

export type OptionKind = 'transfer' | 'mobile' | 'expedite_return' | 'inspection' | 'demand_response' | 'procurement' | 'crew'

export interface RestorationOption {
  id: string
  incidentId: string
  kind: OptionKind
  title: Bilingual
  measures: Bilingual[]
  prerequisites: { id: string; text: Bilingual }[]
  constraints: Bilingual[]
  costSarM: number
  costBasis: Bilingual
  durationHours: [number, number]
  /** For transfers: the declared tie used. */
  tieId?: string
  /** For mobile / expedite: capacity provided (MVA) and target bus. */
  capacityMva?: number
  /** For demand response: MW reduction on the named transformer. */
  reductionMw?: number
  targetTransformerId?: string
  /** For crew-repair options: feeders restored on completion. */
  restoresFeederIds?: string[]
  conditional?: Bilingual
  requiresOperationalReview: boolean
}

export interface MobileResource {
  id: string
  name: Bilingual
  ratingMva: number
  depot: Bilingual
  available: boolean
  travelHours: number
}

export interface MaintenanceRecord {
  id: string
  assetId: string
  atUtc: IsoUtc
  text: Bilingual
  status: 'open' | 'deferred' | 'closed'
}

export interface AssetAlarm {
  id: string
  assetId: string
  atUtc: IsoUtc
  severity: 'warning' | 'alarm'
  text: Bilingual
}

export interface OperationalSnapshot {
  version: string
  source: Bilingual
  defaultClockUtc: IsoUtc
  replayStartUtc: IsoUtc
  replayEndUtc: IsoUtc
  regions: Region[]
  stressEvents: RegionalStressEvent[]
  substations: Substation[]
  transformers: Transformer[]
  feeders: Feeder[]
  ties: FeederTie[]
  customerGroups: CustomerGroup[]
  criticalFacilities: CriticalFacility[]
  incidents: Incident[]
  interruptions: CustomerInterruption[]
  options: RestorationOption[]
  mobileResources: MobileResource[]
  maintenance: MaintenanceRecord[]
  alarms: AssetAlarm[]
  cities: { name: Bilingual; coordinates: [number, number]; rank: 1 | 2 }[]
}

export type AgentStepId =
  | 'orchestrator'
  | 'topology'
  | 'diagnostics'
  | 'customer'
  | 'planning'
  | 'validation'
  | 'briefing'

export type StepState = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'stale'
export type RunState = 'running' | 'completed' | 'failed' | 'cancelled' | 'stale'

export interface KeyValue {
  label: Bilingual
  value: string | Bilingual
  tone?: 'neutral' | 'warning' | 'critical' | 'positive'
}

export interface ToolCall {
  tool: string
  startedAtMs: number
  finishedAtMs?: number
  attempt: number
  inputs: KeyValue[]
  findings: KeyValue[]
  evidenceRefs: string[]
  error?: Bilingual
}

export interface StepRun {
  id: AgentStepId
  state: StepState
  dependsOn: AgentStepId[]
  startedAtMs?: number
  finishedAtMs?: number
  attempts: number
  toolCalls: ToolCall[]
  summary?: Bilingual
  assumptions: Bilingual[]
  error?: Bilingual
  note?: Bilingual
  /** What the specialist is doing right now, while running. */
  activity?: Bilingual
}

export interface RunScope {
  regionId?: string
  substationId?: string
  incidentId?: string
  budgetSarM: number
  demandGrowthPct: number
  windowHours: number
  clockUtc: IsoUtc
  snapshotVersion: string
}

export interface RunEvent {
  type:
    | 'run.started'
    | 'step.started'
    | 'step.progress'
    | 'tool.completed'
    | 'step.failed'
    | 'step.retrying'
    | 'step.blocked'
    | 'recommendation.ready'
    | 'recommendation.withheld'
    | 'run.completed'
    | 'run.cancelled'
    | 'run.stale'
  atMs: number
  stepId?: AgentStepId
  message: Bilingual
}

export interface Recommendation {
  planOptionIds: string[]
  headline: Bilingual
  narrative: Bilingual
  alternatives: Bilingual[]
  unresolved: Bilingual[]
}

export interface AgentRun {
  id: string
  /** Focused run for a single question, at shorter pacing. */
  quick?: boolean
  question: string
  scope: RunScope
  state: RunState
  startedAtMs: number
  finishedAtMs?: number
  steps: StepRun[]
  events: RunEvent[]
  recommendation?: Recommendation
  outputs: Partial<ToolOutputs>
}

export interface ToolOutputs {
  context: import('../services/tools').IncidentContextResult
  topology: import('../services/tools').NetworkTraceResult
  diagnostics: import('../services/tools').ConditionAssessment
  customer: import('../services/tools').CustomerImpactResult
  planning: import('./planning').PlanEvaluation
  validation: import('../services/tools').ValidationResult
  brief: import('../services/tools').BriefDraft
}

export interface ExecutiveAction {
  id: string
  owner: string
  action: Bilingual
  dueUtc: IsoUtc
  status: 'open' | 'in_review' | 'closed'
  createdUtc: IsoUtc
  runId?: string
  incidentId?: string
  briefId?: string
}
