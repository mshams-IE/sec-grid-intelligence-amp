import { SNAPSHOT } from '../data/snapshot'
import { IDX, activeInterruptions, ambientC, loadFactor, policyLimitMva, transformerLoadMva, transformerState } from './network'
import { assessOptions } from './planning'
import type { Bilingual } from './types'

/**
 * Contingency what-if for the incident substation: loses the most loaded in-service
 * transformer and counts who would additionally lose supply. Temperatures are a
 * steady-state estimate from the same thermal model used for telemetry; this is a
 * screening view, not a protection study, and it states no likelihood.
 */

export interface WhatIfInputs {
  incidentId: string
  clockMs: number
  demandGrowthPct: number
  ambientDeltaC: number
}

export interface Exposure {
  interrupted: number
  critical: number
  unservedMw: number
}

export interface Mitigation {
  optionId: string
  title: Bilingual
  costSarM: number
  afterMva?: number
  effect: Bilingual
}

export interface SecondTrip {
  transformerId: string
  busSection: string
  ratingMva: number
  limitMva: number
  loadMva: number
  loadPct: number
  ambientC: number
  topOilC: number
  topOilAlarmC: number
  topOilTripC: number
  aboveLimit: boolean
  aboveAlarm: boolean
  atTripSetting: boolean
  feederIds: string[]
  addedConnections: number
  addedCriticalFacilities: { id: string; name: Bilingual; backupHours: number }[]
  addedMw: number
  before: Exposure
  after: Exposure
  mitigations: Mitigation[]
}

const r1 = (v: number) => Math.round(v * 10) / 10

export function secondTrip({ incidentId, clockMs, demandGrowthPct, ambientDeltaC }: WhatIfInputs): SecondTrip | undefined {
  const inc = IDX.incident.get(incidentId)
  if (!inc) return undefined
  const ss = IDX.substation.get(inc.substationId)!
  const scale = loadFactor(clockMs) * (1 + demandGrowthPct / 100)
  const candidates = ss.transformerIds
    .map((id) => IDX.transformer.get(id)!)
    .filter((tx) => transformerState(tx, clockMs) === 'in_service')
    .map((tx) => ({ tx, load: transformerLoadMva(tx, clockMs, scale) }))
    .sort((a, b) => b.load - a.load)
  const pick = candidates[0]
  if (!pick || pick.load === 0) return undefined
  const { tx, load } = pick

  const amb = ambientC(clockMs) + ambientDeltaC
  const k = load / tx.ratingMva
  const topOil = amb + tx.ratedTopOilRiseK * Math.pow(k, 1.6)

  const recs = activeInterruptions(clockMs)
  const outGroups = new Set(recs.map((r) => r.customerGroupId))
  const busFeeders = ss.feederIds.map((f) => IDX.feeder.get(f)!).filter((f) => f.busSection === tx.busSection)
  const addedGroups = [...new Set(busFeeders.flatMap((f) => f.customerGroupIds))].filter((g) => !outGroups.has(g))
  const addedConnections = addedGroups.reduce((a, g) => a + IDX.group.get(g)!.connections, 0)
  const addedMw = busFeeders.reduce((a, f) => a + f.loadMw * scale, 0)
  const addedCriticalFacilities = SNAPSHOT.criticalFacilities.filter((f) => addedGroups.includes(f.customerGroupId)).map((f) => ({ id: f.id, name: f.name, backupHours: f.backupHours }))

  const incRecs = recs.filter((r) => r.incidentId === incidentId)
  const incGroups = new Set(incRecs.map((r) => r.customerGroupId))
  const interrupted = [...incGroups].reduce((a, g) => a + IDX.group.get(g)!.connections, 0)
  const critical = SNAPSHOT.criticalFacilities.filter((f) => incGroups.has(f.customerGroupId)).length
  const incFeeders = [...new Set(incRecs.map((r) => r.feederId))]
  const unserved = incFeeders.reduce((a, f) => a + IDX.feeder.get(f)!.loadMw * scale, 0)

  const mitigations: Mitigation[] = []
  for (const a of assessOptions({ incidentId, budgetSarM: 10, windowHours: 24, demandGrowthPct, clockMs })) {
    if (a.exposureMitigation?.transformerId === tx.id) {
      const afterMva = r1(load - (a.option.reductionMw ?? 0) / 0.95)
      mitigations.push({
        optionId: a.option.id,
        title: a.option.title,
        costSarM: a.option.costSarM,
        afterMva,
        effect: {
          en: `${tx.id} ${r1(load)} → ${afterMva} MVA against a ${policyLimitMva(tx)} MVA limit${afterMva < policyLimitMva(tx) ? '' : ' (still above limit)'}`,
          ar: `${tx.id} ${r1(load)} ← ${afterMva} م.ف.أ مقابل حد ${policyLimitMva(tx)} م.ف.أ${afterMva < policyLimitMva(tx) ? '' : ' (ما زال فوق الحد)'}`,
        },
      })
    } else if (a.option.kind === 'expedite_return' && a.feasible) {
      mitigations.push({
        optionId: a.option.id,
        title: a.option.title,
        costSarM: a.option.costSarM,
        effect: { en: `Restores a second in-service transformer after ${a.option.durationHours[0]}–${a.option.durationHours[1]} h`, ar: `يعيد محولاً عاملاً ثانياً بعد ${a.option.durationHours[0]}–${a.option.durationHours[1]} ساعة` },
      })
    }
  }

  return {
    transformerId: tx.id,
    busSection: tx.busSection,
    ratingMva: tx.ratingMva,
    limitMva: policyLimitMva(tx),
    loadMva: r1(load),
    loadPct: r1((load / tx.ratingMva) * 100),
    ambientC: r1(amb),
    topOilC: r1(topOil),
    topOilAlarmC: tx.topOilAlarmC,
    topOilTripC: tx.topOilTripC,
    aboveLimit: load >= policyLimitMva(tx),
    aboveAlarm: topOil >= tx.topOilAlarmC,
    atTripSetting: topOil >= tx.topOilTripC,
    feederIds: busFeeders.map((f) => f.id),
    addedConnections,
    addedCriticalFacilities,
    addedMw: r1(addedMw),
    before: { interrupted, critical, unservedMw: r1(unserved) },
    after: { interrupted: interrupted + addedConnections, critical: critical + addedCriticalFacilities.length, unservedMw: r1(unserved + addedMw) },
    mitigations: mitigations.sort((a, b) => a.costSarM - b.costSarM),
  }
}
