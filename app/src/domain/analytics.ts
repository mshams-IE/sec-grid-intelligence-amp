import { SNAPSHOT } from '../data/snapshot'
import type { Incident } from './types'
import { IDX, activeInterruptions, feederStatus, statusRank, substationCondition, type SubstationStatus } from './network'
import { HOUR, MINUTE, toMs, windowStartMs, type TimeWindow } from './time'

export interface Scope {
  regionId?: string
  substationId?: string
}

function inScope(substationId: string, scope: Scope) {
  if (scope.substationId) return substationId === scope.substationId
  if (scope.regionId) return IDX.substation.get(substationId)?.regionId === scope.regionId
  return true
}

const incidentVisible = (i: Incident, clockMs: number) => toMs(i.detectedAtUtc) <= clockMs

export function isIncidentActive(i: Incident, clockMs: number) {
  return incidentVisible(i, clockMs) && (!i.resolvedAtUtc || toMs(i.resolvedAtUtc) > clockMs)
}

export function incidentPhase(i: Incident, clockMs: number): 'pending' | 'active' | 'restoring' | 'resolved' {
  if (!incidentVisible(i, clockMs)) return 'pending'
  if (i.resolvedAtUtc && toMs(i.resolvedAtUtc) <= clockMs) return 'resolved'
  const recs = SNAPSHOT.interruptions.filter((r) => r.incidentId === i.id)
  const anyRestored = recs.some((r) => r.endUtc && toMs(r.endUtc) <= clockMs)
  return anyRestored ? 'restoring' : 'active'
}

export function incidentsInScope(clockMs: number, scope: Scope = {}, window: TimeWindow = 'today') {
  const from = windowStartMs(clockMs, window)
  return SNAPSHOT.incidents
    .filter((i) => inScope(i.substationId, scope))
    .filter((i) => incidentVisible(i, clockMs))
    .filter((i) => isIncidentActive(i, clockMs) || (i.resolvedAtUtc && toMs(i.resolvedAtUtc) >= from))
    .sort((a, b) => severityRank[b.severity] - severityRank[a.severity] || toMs(b.eventAtUtc) - toMs(a.eventAtUtc))
}

export const severityRank = { critical: 3, major: 2, minor: 1 } as const

/** Interrupted connections now, deduplicated by customer group across feeders and incidents. */
export function interruptedCustomers(clockMs: number, scope: Scope = {}, incidentId?: string) {
  const recs = activeInterruptions(clockMs).filter(
    (r) => inScope(IDX.feeder.get(r.feederId)!.substationId, scope) && (!incidentId || r.incidentId === incidentId),
  )
  const groups = new Set(recs.map((r) => r.customerGroupId))
  let connections = 0
  let critical = 0
  for (const g of groups) {
    const grp = IDX.group.get(g)!
    connections += grp.connections
    if (grp.category === 'critical') critical += 1
  }
  const rawRecordConnections = recs.reduce((a, r) => a + IDX.group.get(r.customerGroupId)!.connections, 0)
  return { connections, groups: groups.size, records: recs.length, rawRecordConnections, critical }
}

function mergeIntervals(iv: [number, number][]) {
  const s = iv.slice().sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  for (const x of s) {
    const last = out[out.length - 1]
    if (last && x[0] <= last[1]) last[1] = Math.max(last[1], x[1])
    else out.push([...x])
  }
  return out
}

/**
 * Restoration progress within a window: of the customer groups interrupted at any point
 * in the window, the share of connections whose supply is restored at the clock.
 */
export function restorationProgress(clockMs: number, window: TimeWindow, scope: Scope = {}) {
  const from = windowStartMs(clockMs, window)
  const recs = SNAPSHOT.interruptions.filter(
    (r) =>
      inScope(IDX.feeder.get(r.feederId)!.substationId, scope) &&
      toMs(r.startUtc) <= clockMs &&
      (!r.endUtc || toMs(r.endUtc) >= from),
  )
  const affected = new Set(recs.map((r) => r.customerGroupId))
  const stillOut = new Set(activeInterruptions(clockMs).map((r) => r.customerGroupId))
  let total = 0
  let restored = 0
  let customerMinutes = 0
  for (const g of affected) {
    const c = IDX.group.get(g)!.connections
    total += c
    if (!stillOut.has(g)) restored += c
    const iv = mergeIntervals(
      recs
        .filter((r) => r.customerGroupId === g)
        .map((r) => [Math.max(from, toMs(r.startUtc)), Math.min(clockMs, r.endUtc ? toMs(r.endUtc) : clockMs)] as [number, number]),
    )
    customerMinutes += iv.reduce((a, [s, e]) => a + Math.max(0, e - s), 0) / MINUTE * c
  }
  return { affected: total, restored, pct: total ? (restored / total) * 100 : 100, customerMinutes: Math.round(customerMinutes) }
}

/** Pre-fault load on fully interrupted feeders (MW) and indicative energy not served (MWh). */
export function unservedLoad(clockMs: number, scope: Scope = {}, incidentId?: string) {
  let mw = 0
  let mwh = 0
  for (const f of SNAPSHOT.feeders) {
    if (!inScope(f.substationId, scope)) continue
    if (feederStatus(f.id, clockMs) !== 'interrupted') continue
    const recs = activeInterruptions(clockMs).filter((r) => r.feederId === f.id && (!incidentId || r.incidentId === incidentId))
    if (!recs.length) continue
    const since = Math.min(...recs.map((r) => toMs(r.startUtc)))
    mw += f.loadMw
    mwh += f.loadMw * ((clockMs - since) / HOUR)
  }
  return { mw: Math.round(mw * 10) / 10, mwh: Math.round(mwh) }
}

export interface Kpis {
  activeIncidents: number
  criticalIncidents: number
  interrupted: ReturnType<typeof interruptedCustomers>
  attention: number
  attentionIds: string[]
  progress: ReturnType<typeof restorationProgress>
  unserved: ReturnType<typeof unservedLoad>
}

export function computeKpis(clockMs: number, window: TimeWindow, scope: Scope = {}): Kpis {
  const active = SNAPSHOT.incidents.filter((i) => inScope(i.substationId, scope) && isIncidentActive(i, clockMs))
  const attentionIds = SNAPSHOT.substations
    .filter((s) => inScope(s.id, scope))
    .filter((s) => substationCondition(s.id, clockMs).status !== 'normal')
    .map((s) => s.id)
  return {
    activeIncidents: active.length,
    criticalIncidents: active.filter((i) => i.severity === 'critical').length,
    interrupted: interruptedCustomers(clockMs, scope),
    attention: attentionIds.length,
    attentionIds,
    progress: restorationProgress(clockMs, window, scope),
    unserved: unservedLoad(clockMs, scope),
  }
}

export interface RegionSummary {
  regionId: string
  activeIncidents: number
  interrupted: number
  attention: number
  worst: SubstationStatus
  demandMw: number
  capacityMw: number
  reserveMw: number
  reservePct: number
  stressed: boolean
}

export function regionSummaries(clockMs: number): RegionSummary[] {
  return SNAPSHOT.regions.map((r) => {
    const scope = { regionId: r.id }
    const subs = SNAPSHOT.substations.filter((s) => s.regionId === r.id)
    let worst: SubstationStatus = 'normal'
    let attention = 0
    for (const s of subs) {
      const st = substationCondition(s.id, clockMs).status
      if (st !== 'normal') attention += 1
      if (statusRank[st] > statusRank[worst]) worst = st
    }
    const stress = SNAPSHOT.stressEvents.filter((e) => e.regionId === r.id && toMs(e.startsAtUtc) <= clockMs)
    const demandMw = r.peakDemandMw + stress.reduce((a, e) => a + e.demandIncreaseMw, 0)
    const capacityMw = r.availableCapacityMw - stress.reduce((a, e) => a + e.capacityReductionMw, 0)
    return {
      regionId: r.id,
      activeIncidents: SNAPSHOT.incidents.filter((i) => IDX.substation.get(i.substationId)?.regionId === r.id && isIncidentActive(i, clockMs)).length,
      interrupted: interruptedCustomers(clockMs, scope).connections,
      attention,
      worst,
      demandMw,
      capacityMw,
      reserveMw: capacityMw - demandMw,
      reservePct: ((capacityMw - demandMw) / capacityMw) * 100,
      stressed: stress.length > 0,
    }
  })
}

export function facilityStatus(facilityId: string, clockMs: number) {
  const cf = SNAPSHOT.criticalFacilities.find((c) => c.id === facilityId)!
  const out = activeInterruptions(clockMs).some((r) => r.customerGroupId === cf.customerGroupId)
  const feedStates = cf.feederIds.map((f) => feederStatus(f, clockMs))
  const anyEnergised = feedStates.some((s) => s === 'energised')
  return {
    facility: cf,
    supplied: !out && anyEnergised,
    onBackup: out,
    atRisk: !out && cf.feederIds.some((f) => {
      const fd = IDX.feeder.get(f)!
      return substationCondition(fd.substationId, clockMs).status === 'constrained'
    }),
  }
}
