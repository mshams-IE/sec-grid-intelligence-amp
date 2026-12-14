import { SNAPSHOT } from '../data/snapshot'
import { computeKpis, facilityStatus, incidentPhase, incidentsInScope, interruptedCustomers, isIncidentActive, regionSummaries } from '../domain/analytics'
import { IDX, activeInterruptions, feederStatus, policyLimitMva, substationCondition, telemetryAt, telemetrySeries, transformerState } from '../domain/network'
import { HOUR, displayDayStart, formatIsoDate, formatTime, toIso, toMs } from '../domain/time'
import type { AgentStepId, KeyValue, Locale, RunScope } from '../domain/types'
import { answerLocally, type ExpertRequest } from './expert'
import type { HistMetric } from '../domain/history'
import { HIST_TOOL_METRICS, runHistoryTool } from './historyTools'
import { OFFICE_TOOLS, runOfficeTool } from './officeTools'
import {
  assessSubstationCondition, calculateCustomerImpact, evaluateRestorationOptions, getIncidentContext, traceAffectedNetwork, validateRecommendation, type ToolResult,
} from './tools'

export interface ToolSchema {
  type: 'function'
  function: { name: string; description: string; parameters: { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties: false } }
}

const incidentArg = { incident_id: { type: 'string', description: 'Incident id, e.g. INC-RYD-0812-01. Defaults to the incident in the current scope.' } }
const planArgs = {
  ...incidentArg,
  budget_sar_m: { type: 'number', description: 'Budget in SAR millions (2 to 10). Defaults to the current scope.' },
  demand_growth_pct: { type: 'number', description: 'Demand above forecast peak, percent (0 to 12).' },
  window_hours: { type: 'number', description: 'Restoration window in hours: 6, 12 or 24.' },
}
const fn = (name: string, description: string, properties: Record<string, unknown> = {}, required?: string[]): ToolSchema => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } },
})

const histArgs = (metrics: HistMetric[], ids: ('region' | 'substation' | 'transformer')[]) => ({
  metric: { type: 'string', enum: metrics, description: `Measure; defaults to ${metrics[0]}.` },
  days: { type: 'number', description: 'Window ending today, 1 to 365 days. 12 months of reference history are held.' },
  period: { type: 'string', description: 'Named period instead of days, e.g. "last month", "this week", "June", "summer", "this year", "compare summer and winter".' },
  group_by: { type: 'string', enum: ['day', 'week', 'month', 'cause', 'region', 'substation', 'transformer'], description: 'Time buckets (default: day up to 45 days, week up to 183, else month) or a breakdown.' },
  ...(ids.includes('region') ? { region_id: { type: 'string', description: 'Region id, e.g. riyadh.' } } : {}),
  ...(ids.includes('substation') ? { substation_id: { type: 'string', description: 'Substation id, e.g. SS-RYD-247.' } } : {}),
  ...(ids.includes('transformer') ? { transformer_id: { type: 'string', description: 'Transformer id, e.g. TX-RYD-247-B.' } } : {}),
})

const HISTORY_TOOLS: ToolSchema[] = [
  fn('get_outage_history', 'Reference outage history (12 months, daily): incidents, interrupted connections and restoration time by day, week or month, by cause or region. Today comes from the live snapshot.', histArgs(HIST_TOOL_METRICS.get_outage_history, ['region', 'substation'])),
  fn('get_asset_history', 'Reference asset history (12 months): daily peak top-oil and loading per transformer, monthly health index (heuristic), overtemperature trips and DGA samples.', histArgs(HIST_TOOL_METRICS.get_asset_history, ['region', 'substation', 'transformer'])),
  fn('get_customer_history', 'Reference customer-impact history (12 months, daily): interrupted connections, customer-hours, critical-facility supply events and average restoration hours.', histArgs(HIST_TOOL_METRICS.get_customer_history, ['region', 'substation'])),
  fn('get_budget_history', 'Reference budget history (12 months, monthly): restoration and maintenance spend against allocation in SAR millions, by category, and actions approved.', histArgs(HIST_TOOL_METRICS.get_budget_history, [])),
  fn('get_demand_history', 'Reference demand history (12 months, daily): national or regional peak demand in MW with the Saudi seasonal profile.', histArgs(HIST_TOOL_METRICS.get_demand_history, ['region'])),
]

export const LLM_TOOLS: ToolSchema[] = [
  fn('get_national_situation', 'National KPIs, active incidents and regional supply reserve at the current clock.'),
  fn('get_incident_context', 'Incident phase, severity, timeline, suspected driver (and whether it is confirmed) and regional context.', incidentArg),
  fn('trace_affected_network', 'Interrupted feeders, buses and the declared normally-open ties for an incident.', incidentArg),
  fn('assess_substation_condition', 'Transformer loading against limits, temperatures, DGA, maintenance and second-trip exposure for the incident substation.', incidentArg),
  fn('calculate_customer_impact', 'Deduplicated interrupted connections, customer groups and critical facilities for an incident.', incidentArg),
  fn('evaluate_restoration_options', 'Best restoration plan within budget and window versus baseline, excluded options with reasons, and the budget curve.', planArgs),
  fn('validate_recommendation', 'Checks prerequisites, limits and evidence for the recommended plan.', planArgs),
  fn('get_substation', 'Status, loading, health index and interrupted feeders of one substation.', { substation_id: { type: 'string', description: 'Substation id, e.g. SS-RYD-247' } }, ['substation_id']),
  fn(
    'list_substations',
    'Substations with status, peak transformer loading, health index (heuristic), interrupted connections and N-1 security, sorted and optionally filtered by region.',
    {
      region_id: { type: 'string', description: 'Region id, e.g. riyadh, makkah, eastern. Omit for national.' },
      sort_by: { type: 'string', enum: ['loading', 'customers', 'health', 'status'], description: 'Sort key; health sorts lowest first.' },
      limit: { type: 'number', description: 'Rows to return, 1 to 30 (default 10).' },
    },
  ),
  fn(
    'get_transformer_telemetry',
    'Rating, state, alarm and trip settings, DGA and loading / top-oil telemetry for one transformer: now, at an optional earlier time, and the hourly trend.',
    {
      transformer_id: { type: 'string', description: 'Transformer id, e.g. TX-RYD-247-B' },
      at_time: { type: 'string', description: 'Earlier time today in Asia/Riyadh, HH:MM 24-hour.' },
      hours: { type: 'number', description: 'Trend window in hours, 1 to 8 (default 3).' },
    },
    ['transformer_id'],
  ),
  fn('get_feeder', 'One feeder: status, connections served and interrupted, load in MW (0.95 power factor), normally-open ties and critical facilities supplied.', { feeder_id: { type: 'string', description: 'Feeder id, e.g. FD-247-02' } }, ['feeder_id']),
  fn('list_incidents', 'Incidents today with severity, phase, substation, detection time and interrupted connections.', {
    region_id: { type: 'string', description: 'Region id filter.' },
    include_resolved: { type: 'boolean', description: 'Include resolved incidents (default true).' },
  }),
  fn('compare_regions', 'Regional interrupted connections, active incidents, substations needing attention and supply reserve. Omit region_ids for all regions.', {
    region_ids: { type: 'array', items: { type: 'string' }, description: 'Region ids to compare.' },
  }),
  fn('get_event_timeline', 'Time-ordered observations, detections and responses for an incident, each with its evidence reference.', incidentArg),
  fn('what_if_second_trip', 'Exposure if the remaining in-service transformer at a substation also tripped: its loading, top-oil and the connections and critical facilities on its bus. An exposure assessment, not a probability.', {
    substation_id: { type: 'string', description: 'Substation id; defaults to the incident substation.' },
  }),
  fn('what_if_plan', 'Restoration plan scenario for a budget, demand growth and window: selected options, cost, connections restored in the window and versus baseline.', planArgs),
  fn('list_facilities', 'Critical facilities (hospitals, water, civil defence, clinics, telecom) with supply status and declared backup hours.', {
    category: { type: 'string', enum: ['hospital', 'water', 'civil_defence', 'clinic', 'telecom'] },
    status: { type: 'string', enum: ['on_backup', 'at_risk', 'supplied'] },
  }),
  ...HISTORY_TOOLS,
  ...OFFICE_TOOLS,
  fn('lookup_prepared_analysis', 'The workspace’s own prepared analysis for a question in the current scope, including figures and recommended next actions.', { question: { type: 'string' } }, ['question']),
]

export const TOOL_STEP: Record<string, AgentStepId> = {
  get_national_situation: 'orchestrator',
  get_incident_context: 'orchestrator',
  trace_affected_network: 'topology',
  assess_substation_condition: 'diagnostics',
  calculate_customer_impact: 'customer',
  evaluate_restoration_options: 'planning',
  validate_recommendation: 'validation',
  get_substation: 'diagnostics',
  lookup_prepared_analysis: 'briefing',
  list_substations: 'topology',
  get_transformer_telemetry: 'diagnostics',
  get_feeder: 'topology',
  list_incidents: 'orchestrator',
  compare_regions: 'customer',
  get_event_timeline: 'diagnostics',
  what_if_second_trip: 'diagnostics',
  what_if_plan: 'planning',
  list_facilities: 'customer',
  get_outage_history: 'topology',
  get_asset_history: 'diagnostics',
  get_customer_history: 'customer',
  get_budget_history: 'planning',
  get_demand_history: 'planning',
  get_office: 'diagnostics',
  list_outage_events: 'topology',
  rank_offices: 'customer',
}

const kv = (items: KeyValue[], l: Locale) => items.map((k) => ({ label: k.label[l], value: typeof k.value === 'string' ? k.value : k.value[l] }))
const compact = <T,>(r: ToolResult<T>, l: Locale, extra?: Record<string, unknown>) => ({ findings: kv(r.findings, l), evidence: r.evidenceRefs, ...extra })

function scopeFor(req: ExpertRequest, args: Record<string, unknown>): RunScope {
  const c = req.context
  let incidentId = typeof args.incident_id === 'string' && IDX.incident.has(args.incident_id) ? args.incident_id : c.incidentId
  if (!incidentId || !isIncidentActive(IDX.incident.get(incidentId)!, c.clockMs)) {
    incidentId = incidentsInScope(c.clockMs, c.regionId ? { regionId: c.regionId } : {}).find((i) => isIncidentActive(i, c.clockMs))?.id ?? incidentId
  }
  const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)
  return {
    incidentId,
    substationId: incidentId ? IDX.incident.get(incidentId)!.substationId : c.substationId,
    regionId: c.regionId,
    budgetSarM: num(args.budget_sar_m, 2, 10, c.budgetSarM),
    demandGrowthPct: num(args.demand_growth_pct, 0, 12, c.demandGrowthPct),
    windowHours: [6, 12, 24].includes(args.window_hours as number) ? (args.window_hours as number) : c.windowHours,
    clockUtc: toIso(c.clockMs),
    snapshotVersion: SNAPSHOT.version,
  }
}

export function runLlmTool(name: string, args: Record<string, unknown>, req: ExpertRequest): unknown {
  const l = req.locale
  const c = req.context
  if (name === 'get_national_situation') {
    const k = computeKpis(c.clockMs, c.window)
    return {
      clock: formatTime(c.clockMs, l),
      activeIncidents: k.activeIncidents,
      criticalIncidents: k.criticalIncidents,
      interruptedConnections: k.interrupted.connections,
      criticalFacilitiesAffected: k.interrupted.critical,
      substationsNeedingAttention: k.attentionIds.map((id) => `${id} ${IDX.substation.get(id)!.name[l]}`),
      restorationProgressPct: Math.round(k.progress.pct),
      feeders: { total: SNAPSHOT.feeders.length, interruptedOrPartial: SNAPSHOT.feeders.filter((f) => feederStatus(f.id, c.clockMs) !== 'energised').length },
      incidents: SNAPSHOT.incidents.filter((i) => isIncidentActive(i, c.clockMs)).map((i) => ({ id: i.id, title: i.title[l], severity: i.severity, substation: i.substationId })),
      regions: regionSummaries(c.clockMs)
        .filter((r) => r.activeIncidents || r.stressed || r.attention)
        .map((r) => ({ region: SNAPSHOT.regions.find((x) => x.id === r.regionId)!.name[l], interrupted: r.interrupted, activeIncidents: r.activeIncidents, reserveMw: Math.round(r.reserveMw), reservePct: Math.round(r.reservePct * 10) / 10, stressed: r.stressed })),
    }
  }
  if (name === 'get_substation') {
    const id = String(args.substation_id ?? '')
    const ss = IDX.substation.get(id)
    if (!ss) return { error: `Unknown substation ${id}`, known: SNAPSHOT.substations.map((s) => s.id) }
    const cond = substationCondition(id, c.clockMs)
    return { id, name: ss.name[l], status: cond.status, maxLoadPct: Math.round(cond.maxLoadPct), healthIndex: cond.healthIndex, nMinus1Secure: cond.nMinus1, interruptedFeeders: cond.interruptedFeeders, reasons: cond.reasons.map((r) => r[l]) }
  }
  if (name in HIST_TOOL_METRICS) return runHistoryTool(name, args, req)
  const office = runOfficeTool(name, args, req)
  if (office !== undefined) return office
  const fine = runFineTool(name, args, req)
  if (fine !== undefined) return fine
  if (name === 'lookup_prepared_analysis') {
    const a = answerLocally({ ...req, question: String(args.question ?? req.question) })
    return { conclusion: a.conclusion[l], points: a.points.map((x) => x[l]), metrics: kv(a.metrics, l), basis: a.basis[l] }
  }
  const scope = scopeFor(req, args)
  if (!scope.incidentId) return { error: 'No active incident in scope' }
  switch (name) {
    case 'get_incident_context': {
      const r = getIncidentContext(scope)
      return compact(r, l, { suspectedDriver: r.data.suspectedDriver[l], driverConfirmed: r.data.driverConfirmed, uncertainty: r.data.uncertainty[l] })
    }
    case 'trace_affected_network':
      return compact(traceAffectedNetwork(scope), l)
    case 'assess_substation_condition':
      return compact(assessSubstationCondition(scope), l)
    case 'calculate_customer_impact':
      return compact(calculateCustomerImpact(scope), l)
    case 'what_if_plan':
    case 'evaluate_restoration_options': {
      const r = evaluateRestorationOptions(scope)
      const title = (id: string) => SNAPSHOT.options.find((o) => o.id === id)?.title[l] ?? id
      return compact(r, l, {
        budgetSarM: scope.budgetSarM,
        windowHours: scope.windowHours,
        demandGrowthPct: scope.demandGrowthPct,
        plan: r.data.plan.optionIds.map(title),
        planCostSarM: r.data.plan.costSarM,
        restoredInWindow: r.data.plan.restoredInWindow,
        totalInterrupted: r.data.totalInterrupted,
        remainingExposedConnections: r.data.plan.exposureConnections,
        baselineRestoredInWindow: r.data.baseline.restoredInWindow,
        excluded: r.data.excluded.filter((e) => e.reason !== 'not_selected').map((e) => ({ option: title(e.optionId), reason: e.reason, detail: e.detail[l] })),
        marginalNote: r.data.marginalNote?.[l],
        note: l === 'ar' ? 'نقل الأحمال حساب استرشادي وليس خطة تحويل' : 'Load-transfer figures are indicative, not a switching plan',
      })
    }
    case 'validate_recommendation': {
      const plan = evaluateRestorationOptions(scope).data
      const cond = assessSubstationCondition(scope).data
      return compact(validateRecommendation(scope, plan, cond), l)
    }
  }
  return { error: `Unknown tool ${name}` }
}

/* ---------- fine-grained data tools ---------- */

const r1 = (v: number) => Math.round(v * 10) / 10
const regionName = (id: string, l: Locale) => SNAPSHOT.regions.find((r) => r.id === id)?.name[l]
const groupConnections = (ids: string[]) => ids.reduce((a, g) => a + (IDX.group.get(g)?.connections ?? 0), 0)

function parseClock(v: unknown, clockMs: number): number | undefined {
  const m = typeof v === 'string' ? /^(\d{1,2}):(\d{2})/.exec(v.trim()) : null
  if (!m) return undefined
  const ms = displayDayStart(clockMs) + Number(m[1]) * HOUR + Number(m[2]) * 60_000
  return ms <= clockMs ? ms : undefined
}

const point = (txId: string, ms: number, l: Locale) => {
  const t = telemetryAt(txId, ms)
  return { time: formatTime(t.atMs, l), loadMva: t.loadMva, loadPct: t.loadPct, topOilC: t.topOilC, ambientC: t.ambientC }
}

function runFineTool(name: string, args: Record<string, unknown>, req: ExpertRequest): unknown {
  const l = req.locale
  const ms = req.context.clockMs
  switch (name) {
    case 'list_substations': {
      const region = typeof args.region_id === 'string' ? args.region_id : undefined
      if (region && !SNAPSHOT.regions.some((r) => r.id === region)) return { error: `Unknown region ${region}`, known: SNAPSHOT.regions.map((r) => r.id) }
      const sort = String(args.sort_by ?? 'loading')
      const limit = Math.min(30, Math.max(1, Number(args.limit) || 10))
      const rank = { outage: 3, constrained: 2, elevated: 1, normal: 0 }
      const rows = SNAPSHOT.substations
        .filter((ss) => !region || ss.regionId === region)
        .map((ss) => {
          const c = substationCondition(ss.id, ms)
          return { id: ss.id, name: ss.name[l], region: regionName(ss.regionId, l), status: c.status, maxLoadPct: r1(c.maxLoadPct), healthIndexHeuristic: c.healthIndex, interruptedConnections: interruptedCustomers(ms, { substationId: ss.id }).connections, nMinus1Secure: c.nMinus1 }
        })
        .sort((a, b) =>
          sort === 'customers' ? b.interruptedConnections - a.interruptedConnections : sort === 'health' ? a.healthIndexHeuristic - b.healthIndexHeuristic : sort === 'status' ? rank[b.status] - rank[a.status] || b.maxLoadPct - a.maxLoadPct : b.maxLoadPct - a.maxLoadPct,
        )
      return { sortedBy: sort, region: region ? regionName(region, l) : 'national', total: rows.length, rows: rows.slice(0, limit) }
    }
    case 'get_transformer_telemetry': {
      const id = String(args.transformer_id ?? '')
      const tx = IDX.transformer.get(id)
      if (!tx) return { error: `Unknown transformer ${id}`, known: SNAPSHOT.transformers.map((t) => t.id) }
      const hours = Math.min(8, Math.max(1, Number(args.hours) || 3))
      const at = parseClock(args.at_time, ms)
      const series = telemetrySeries(id).filter((p) => p.atMs <= ms && p.atMs >= ms - hours * HOUR && (p.atMs - (ms - hours * HOUR)) % HOUR === 0)
      const first = telemetryAt(id, ms - hours * HOUR)
      const now = telemetryAt(id, ms)
      return {
        id,
        substation: `${tx.substationId} ${IDX.substation.get(tx.substationId)!.name[l]}`,
        state: transformerState(tx, ms),
        trippedAt: tx.trippedAtUtc ? formatTime(tx.trippedAtUtc, l) : undefined,
        ratingMva: tx.ratingMva,
        policyLimitMva: r1(policyLimitMva(tx)),
        topOilAlarmC: tx.topOilAlarmC,
        topOilTripC: tx.topOilTripC,
        dga: tx.dga,
        dgaSampled: formatIsoDate(tx.dgaSampledAtUtc),
        now: point(id, ms, l),
        at: at !== undefined ? point(id, at, l) : undefined,
        trend: { hours, loadPctPerHour: r1((now.loadPct - first.loadPct) / hours), topOilCPerHour: r1((now.topOilC - first.topOilC) / hours), note: 'Straight-line change over the window, not a forecast' },
        hourly: series.map((p) => ({ time: formatTime(p.atMs, l, false), loadPct: p.loadPct, topOilC: p.topOilC })),
      }
    }
    case 'get_feeder': {
      const id = String(args.feeder_id ?? '')
      const fd = IDX.feeder.get(id)
      if (!fd) return { error: `Unknown feeder ${id}`, known: SNAPSHOT.feeders.map((f) => f.id) }
      const out = activeInterruptions(ms).filter((r) => r.feederId === id).reduce((a, r) => a + (IDX.group.get(r.customerGroupId)?.connections ?? 0), 0)
      const ties = SNAPSHOT.ties.filter((t) => t.fromFeederId === id || t.toFeederId === id)
      return {
        id,
        substation: `${fd.substationId} ${IDX.substation.get(fd.substationId)!.name[l]}`,
        status: feederStatus(id, ms),
        connections: groupConnections(fd.customerGroupIds),
        interruptedConnections: out,
        loadMw: fd.loadMw,
        powerFactor: fd.powerFactor,
        loadMva: r1(fd.loadMw / fd.powerFactor),
        ties: ties.map((t) => ({ id: t.id, otherFeeder: t.fromFeederId === id ? t.toFeederId : t.fromFeederId, ratingMva: t.ratingMva, normallyOpen: true })),
        criticalFacilities: SNAPSHOT.criticalFacilities.filter((c) => c.feederIds.includes(id)).map((c) => c.name[l]),
      }
    }
    case 'list_incidents': {
      const region = typeof args.region_id === 'string' ? args.region_id : undefined
      const all = args.include_resolved !== false
      return {
        incidents: SNAPSHOT.incidents
          .filter((i) => toMs(i.detectedAtUtc) <= ms && (!region || IDX.substation.get(i.substationId)?.regionId === region))
          .map((i) => ({ id: i.id, title: i.title[l], severity: i.severity, phase: incidentPhase(i, ms), substation: `${i.substationId} ${IDX.substation.get(i.substationId)!.name[l]}`, detectedAt: formatTime(i.detectedAtUtc, l), interruptedConnections: interruptedCustomers(ms, {}, i.id).connections }))
          .filter((i) => all || i.phase !== 'resolved'),
      }
    }
    case 'compare_regions': {
      const ids = Array.isArray(args.region_ids) ? args.region_ids.map(String) : []
      const unknown = ids.filter((id) => !SNAPSHOT.regions.some((r) => r.id === id))
      if (unknown.length) return { error: `Unknown region ${unknown.join(', ')}`, known: SNAPSHOT.regions.map((r) => r.id) }
      return {
        regions: regionSummaries(ms)
          .filter((r) => !ids.length || ids.includes(r.regionId))
          .map((r) => ({ id: r.regionId, name: regionName(r.regionId, l), interruptedConnections: r.interrupted, activeIncidents: r.activeIncidents, substationsNeedingAttention: r.attention, worstStatus: r.worst, demandMw: Math.round(r.demandMw), capacityMw: Math.round(r.capacityMw), reserveMw: Math.round(r.reserveMw), reservePct: r1(r.reservePct) })),
      }
    }
    case 'get_event_timeline': {
      const scope = scopeFor(req, args)
      const inc = scope.incidentId ? IDX.incident.get(scope.incidentId) : undefined
      if (!inc) return { error: 'No incident in scope' }
      return {
        incident: inc.id,
        title: inc.title[l],
        events: inc.timeline.filter((e) => toMs(e.atUtc) <= ms).map((e) => ({ time: formatTime(e.atUtc, l), kind: e.kind, text: e.text[l], evidence: e.evidenceRef })),
        suspectedDriver: inc.suspectedDriver[l],
        driverConfirmed: inc.driverConfirmed,
      }
    }
    case 'what_if_second_trip': {
      const sid = typeof args.substation_id === 'string' && IDX.substation.has(args.substation_id) ? args.substation_id : scopeFor(req, args).substationId
      const ss = sid ? IDX.substation.get(sid) : undefined
      if (!ss) return { error: 'No substation in scope' }
      const tx = ss.transformerIds.map((id) => IDX.transformer.get(id)!).find((t) => transformerState(t, ms) === 'in_service')
      if (!tx) return { substation: ss.id, note: 'No transformer remains in service at this substation' }
      const feeders = ss.feederIds.map((f) => IDX.feeder.get(f)!).filter((f) => f.busSection === tx.busSection)
      return {
        substation: `${ss.id} ${ss.name[l]}`,
        remainingTransformer: tx.id,
        now: point(tx.id, ms, l),
        topOilAlarmC: tx.topOilAlarmC,
        topOilTripC: tx.topOilTripC,
        exposedFeeders: feeders.map((f) => f.id),
        exposedConnections: feeders.reduce((a, f) => a + groupConnections(f.customerGroupIds), 0),
        exposedCriticalFacilities: SNAPSHOT.criticalFacilities.filter((c) => c.feederIds.some((f) => feeders.some((x) => x.id === f))).map((c) => c.name[l]),
        note: 'Exposure assessment, not a probability of failure',
      }
    }
    case 'list_facilities': {
      const cat = typeof args.category === 'string' ? args.category : undefined
      const want = typeof args.status === 'string' ? args.status : undefined
      const rows = SNAPSHOT.criticalFacilities
        .filter((c) => !cat || c.category === cat)
        .map((c) => {
          const st = facilityStatus(c.id, ms)
          return { id: c.id, name: c.name[l], category: c.category, status: st.onBackup ? 'on_backup' : st.atRisk ? 'at_risk' : 'supplied', declaredBackupHours: c.backupHours, feeders: c.feederIds }
        })
        .filter((r) => !want || r.status === want)
      return { total: rows.length, facilities: rows }
    }
  }
  return undefined
}

/* ---------- grounding ---------- */

const KNOWN_IDS = new Set([...JSON.stringify(SNAPSHOT).matchAll(/\b[A-Z]{2,4}(?:-[A-Z0-9]+)+\b/g)].map((m) => m[0]))

/** Asset identifiers in the answer that do not exist in the snapshot. */
export function unknownIdentifiers(answer: string): string[] {
  return [...new Set(answer.match(/\b[A-Z]{2,4}(?:-[A-Z0-9]+)+\b/g) ?? [])].filter((id) => !KNOWN_IDS.has(id))
}

const AR_DIGITS = /[٠-٩]/g
export function numbersIn(text: string): string[] {
  const t = text.replace(AR_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/(\d)٬(?=\d{3})/g, '$1').replace(/(\d)٫(?=\d)/g, '$1.').replace(/(\d),(?=\d{3})/g, '$1')
  return (t.match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n)))
}

const ASSET_NAMES = [...SNAPSHOT.substations.flatMap((s) => [s.name.en, s.name.ar]), ...SNAPSHOT.incidents.flatMap((i) => [i.title.en, i.title.ar])].sort((a, b) => b.length - a.length)
const ASSET_ID = /\b[A-Z]{2,4}(?:-[A-Z0-9]+)+\b/g

/** Strips asset names and identifiers, whose digits are labels rather than figures. */
export function withoutAssetLabels(text: string): string {
  let t = text.replace(ASSET_ID, ' ')
  for (const n of ASSET_NAMES) t = t.split(n).join(' ')
  return t
}

/** Numbers in the answer that appear in no tool output, question or scope. Small counts (≤ 12) are allowed. */
export function ungroundedNumbers(answer: string, sources: string[]): string[] {
  const known = new Set<string>()
  for (const s of sources) {
    for (const n of numbersIn(s)) {
      known.add(n)
      const v = Number(n)
      known.add(String(Math.round(v)))
      known.add(String(Math.round(v * 10) / 10))
      if (v >= 1000) known.add(String(Math.round(v / 100) / 10))
      if (v >= 1_000_000) known.add(String(Math.round(v / 100_000) / 10))
    }
  }
  return [...new Set(numbersIn(withoutAssetLabels(answer)))].filter((n) => !known.has(n) && !(Number.isInteger(Number(n)) && Number(n) <= 12))
}
