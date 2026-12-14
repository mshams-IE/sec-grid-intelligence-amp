import { SNAPSHOT } from '../data/snapshot'
import { facilityStatus, interruptedCustomers, isIncidentActive, unservedLoad } from './analytics'
import { IDX, feederStatus, substationCondition, telemetryAt, transformerLoadMva, transformerState, type FeederStatus, type SubstationCondition } from './network'
import { toMs } from './time'
import type { AssetAlarm, Bilingual, Incident, MaintenanceRecord, RestorationOption } from './types'

export type ReportAgent = 'orchestrator' | 'topology' | 'diagnostics' | 'customer' | 'planning'

export interface TransformerReading {
  id: string
  state: ReturnType<typeof transformerState>
  loadPct: number
  mva: number
  mw: number
  topOilC: number
  alarmC: number
  tripC: number
}

export interface FeederReading {
  id: string
  status: FeederStatus
  connections: number
  tieId?: string
}

export interface SubstationReport {
  substationId: string
  clockMs: number
  condition: SubstationCondition
  incident?: Incident
  incidentActive: boolean
  transformers: TransformerReading[]
  feeders: FeederReading[]
  connections: number
  unservedMw: number
  facilities: ReturnType<typeof facilityStatus>[]
  alarms: AssetAlarm[]
  maintenance: MaintenanceRecord[]
  options: RestorationOption[]
  /** One line per specialist, shown when it completes. */
  findings: Record<ReportAgent, Bilingual>
  executive: Bilingual[]
  evidence: string[]
}

const L = (en: string, ar: string): Bilingual => ({ en, ar })
const n0 = (v: number) => Math.round(v).toLocaleString('en-US')
const n1 = (v: number) => (Math.round(v * 10) / 10).toFixed(1)

const STATUS: Record<SubstationCondition['status'], Bilingual> = {
  outage: L('supply interrupted', 'انقطاع التغذية'),
  constrained: L('constrained', 'مقيدة'),
  elevated: L('elevated', 'مرتفعة'),
  normal: L('normal', 'طبيعية'),
}

/** MW shown alongside MVA assumes the declared 0.95 feeder power factor. */
const PF = 0.95

export function buildSubstationReport(substationId: string, clockMs: number): SubstationReport {
  const ss = IDX.substation.get(substationId)!
  const condition = substationCondition(substationId, clockMs)
  const incidents = SNAPSHOT.incidents.filter((i) => i.substationId === substationId && toMs(i.detectedAtUtc) <= clockMs)
  const incident = incidents.find((i) => isIncidentActive(i, clockMs)) ?? incidents[0]
  const incidentActive = !!incident && isIncidentActive(incident, clockMs)

  const transformers: TransformerReading[] = ss.transformerIds.map((id) => {
    const tx = IDX.transformer.get(id)!
    const state = transformerState(tx, clockMs)
    const mva = state === 'in_service' ? transformerLoadMva(tx, clockMs) : 0
    return { id, state, mva, mw: mva * PF, loadPct: (mva / tx.ratingMva) * 100, topOilC: telemetryAt(id, clockMs).topOilC, alarmC: tx.topOilAlarmC, tripC: tx.topOilTripC }
  })
  const feeders: FeederReading[] = ss.feederIds.map((id) => {
    const f = IDX.feeder.get(id)!
    return {
      id,
      status: feederStatus(id, clockMs),
      connections: f.customerGroupIds.reduce((a, g) => a + IDX.group.get(g)!.connections, 0),
      tieId: SNAPSHOT.ties.find((t) => t.fromFeederId === id)?.id,
    }
  })
  const connections = interruptedCustomers(clockMs, { substationId }).connections
  const unservedMw = unservedLoad(clockMs, { substationId }).mw
  const facilities = SNAPSHOT.criticalFacilities.filter((cf) => cf.feederIds.some((f) => ss.feederIds.includes(f))).map((cf) => facilityStatus(cf.id, clockMs))
  const assetIds = new Set([...ss.transformerIds, ...ss.feederIds])
  const alarms = SNAPSHOT.alarms.filter((a) => assetIds.has(a.assetId) && toMs(a.atUtc) <= clockMs).sort((a, b) => toMs(b.atUtc) - toMs(a.atUtc))
  const maintenance = SNAPSHOT.maintenance.filter((m) => assetIds.has(m.assetId))
  const options = incidentActive ? SNAPSHOT.options.filter((o) => o.incidentId === incident!.id) : []

  const out = feeders.filter((f) => f.status !== 'energised')
  const onBackup = facilities.filter((f) => f.onBackup)
  const inService = transformers.filter((t) => t.state === 'in_service')
  const hottest = inService.slice().sort((a, b) => b.topOilC - a.topOilC)[0]
  const tripped = transformers.filter((t) => t.state === 'tripped')

  const findings: Record<ReportAgent, Bilingual> = {
    orchestrator: incident
      ? L(`Scoped to ${incident.id}${incidentActive ? ' (active)' : ' (resolved)'}`, `تحديد النطاق ${incident.id}${incidentActive ? ' (نشط)' : ' (محلول)'}`)
      : L('No incident recorded; condition review', 'لا حادثة مسجلة؛ مراجعة الحالة'),
    topology: L(`${out.length} of ${feeders.length} feeders interrupted`, `${out.length} من ${feeders.length} مغذيات منقطعة`),
    diagnostics: hottest
      ? L(`${hottest.id} at ${n1(hottest.loadPct)}%, top-oil ${n1(hottest.topOilC)} °C`, `${hottest.id} عند ${n1(hottest.loadPct)}%، حرارة الزيت ${n1(hottest.topOilC)} °م`)
      : L('No transformer in service', 'لا محول في الخدمة'),
    customer: L(`${n0(connections)} connections interrupted; ${onBackup.length} critical on backup`, `${n0(connections)} توصيلة منقطعة؛ ${onBackup.length} منشأة حرجة على الاحتياطي`),
    planning: options.length
      ? L(`${options.length} response options prepared`, `${options.length} خيارات استجابة معدة`)
      : L('No restoration options required', 'لا حاجة لخيارات استعادة'),
  }

  const executive: Bilingual[] = []
  const reasons = condition.reasons.slice(0, 3)
  executive.push(
    L(
      `${ss.name.en} status: ${STATUS[condition.status].en.replace(/^./, (c) => c.toUpperCase())}${reasons.length ? ` — ${reasons.map((r) => r.en.charAt(0).toLowerCase() + r.en.slice(1)).join('; ')}` : ''}.`,
      `حالة ${ss.name.ar}: ${STATUS[condition.status].ar}${reasons.length ? ` — ${reasons.map((r) => r.ar).join('؛ ')}` : ''}.`,
    ),
  )
  if (incident)
    executive.push(
      L(
        `${incident.title.en}. ${incident.driverConfirmed ? 'Confirmed cause' : 'Suspected driver'}: ${incident.suspectedDriver.en.replace(/\.$/, '')}.`,
        `${incident.title.ar}. ${incident.driverConfirmed ? 'السبب المؤكد' : 'السبب المشتبه به'}: ${incident.suspectedDriver.ar.replace(/\.$/, '')}.`,
      ),
    )
  executive.push(
    connections
      ? L(
          `${n0(connections)} connections are interrupted on ${out.length} of ${feeders.length} feeders (${n1(unservedMw)} MW unserved)${onBackup.length ? `; ${onBackup.length} critical ${onBackup.length === 1 ? 'facility is' : 'facilities are'} on backup` : ''}.`,
          `${n0(connections)} توصيلة منقطعة على ${out.length} من ${feeders.length} مغذيات (${n1(unservedMw)} ميجاواط غير مخدومة)${onBackup.length ? `؛ ${onBackup.length} منشأة حرجة على الاحتياطي` : ''}.`,
        )
      : L('All feeders are energised and no customers are interrupted.', 'جميع المغذيات مغذاة ولا يوجد عملاء منقطعون.'),
  )
  if (hottest)
    executive.push(
      L(
        `${hottest.id} carries ${n1(hottest.mva)} MVA (${n1(hottest.loadPct)}% of rating, ≈${n1(hottest.mw)} MW at 0.95 pf) with top-oil at ${n1(hottest.topOilC)} °C against a ${hottest.alarmC} °C alarm and ${hottest.tripC} °C trip setting.`,
        `${hottest.id} يحمل ${n1(hottest.mva)} م.ف.أ (${n1(hottest.loadPct)}% من القدرة، ≈${n1(hottest.mw)} ميجاواط عند معامل 0.95) وحرارة الزيت ${n1(hottest.topOilC)} °م مقابل إنذار ${hottest.alarmC} °م وفصل ${hottest.tripC} °م.`,
      ),
    )
  executive.push(
    L(
      `N-1 security is ${condition.nMinus1 ? 'available' : 'not available'}${tripped.length ? ` with ${tripped.map((t) => t.id).join(', ')} tripped` : ''}. Health index ${condition.healthIndex}/100 (a weighted heuristic, not a failure probability).`,
      `أمان N-1 ${condition.nMinus1 ? 'متوفر' : 'غير متوفر'}${tripped.length ? ` مع فصل ${tripped.map((t) => t.id).join('، ')}` : ''}. مؤشر الصحة ${condition.healthIndex}/100 (تقدير مرجح وليس احتمال عطل).`,
    ),
  )
  if (options.length) {
    const cheapest = Math.min(...options.map((o) => o.costSarM))
    executive.push(
      L(
        `${options.length} response options are prepared for operational review, from SAR ${cheapest}M.`,
        `${options.length} خيارات استجابة معدة للمراجعة التشغيلية، ابتداءً من ${cheapest} مليون ريال.`,
      ),
    )
  }

  const evidence = [
    ...(incident ? incident.timeline.filter((e) => toMs(e.atUtc) <= clockMs).map((e) => e.evidenceRef) : []),
    ...alarms.map((a) => a.id),
    ...maintenance.map((m) => m.id),
    ...SNAPSHOT.interruptions.filter((r) => ss.feederIds.includes(r.feederId) && toMs(r.startUtc) <= clockMs).map((r) => r.id),
  ]

  return {
    substationId,
    clockMs,
    condition,
    incident,
    incidentActive,
    transformers,
    feeders,
    connections,
    unservedMw,
    facilities,
    alarms,
    maintenance,
    options,
    findings,
    executive,
    evidence: [...new Set(evidence)],
  }
}
