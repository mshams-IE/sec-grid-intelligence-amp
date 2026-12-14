import { Bell, ClipboardList, MessageSquare, Play, Wrench } from 'lucide-react'
import { useMemo } from 'react'
import { SNAPSHOT } from '../../data/snapshot'
import { facilityStatus, interruptedCustomers, isIncidentActive, unservedLoad } from '../../domain/analytics'
import { IDX, feederStatus, substationCondition, telemetryAt, transformerLoadMva, transformerState } from '../../domain/network'
import { formatDateTime, formatTime, toMs } from '../../domain/time'
import type { Bilingual, IncidentObservation } from '../../domain/types'
import { askExpert, go, startInvestigation } from '../../app/controllers'
import { fmt1, fmtInt, useT } from '../../app/i18n'
import { activeRun, useApp } from '../../app/store'
import { Card, InfoPopover, SeverityChip, StatusChip } from '../shared/ui'
import { FacilityPin, RepeatTripsLink } from '../map/MapOverlays'
import { OneLine } from './OneLine'
import { TelemetryCharts } from './TelemetryCharts'

const STAGE: IncidentObservation['kind'][] = ['observation', 'detection', 'investigation', 'recommendation', 'response']
const STAGE_LABEL: Record<IncidentObservation['kind'], Bilingual> = {
  observation: { en: 'Observation', ar: 'الرصد' },
  detection: { en: 'Detection', ar: 'الاكتشاف' },
  investigation: { en: 'Investigation', ar: 'التحقيق' },
  recommendation: { en: 'Recommendation', ar: 'التوصية' },
  response: { en: 'Response', ar: 'الاستجابة' },
}

export function LoadBars({ substationId }: { substationId: string }) {
  const { t, locale } = useT()
  const clockMs = useApp((s) => s.clockMs)
  const ss = IDX.substation.get(substationId)!
  return (
    <div className="space-y-4" data-testid="load-bars">
      {ss.transformerIds.map((id) => {
        const tx = IDX.transformer.get(id)!
        const st = transformerState(tx, clockMs)
        const mva = transformerLoadMva(tx, clockMs)
        const pct = (mva / tx.ratingMva) * 100
        const limitPct = tx.policyLimitFraction * 100
        const tel = telemetryAt(id, clockMs)
        const color = st !== 'in_service' ? '#8A94A6' : pct >= limitPct ? '#D92D20' : pct >= 80 ? '#E08A00' : '#0066CC'
        return (
          <div key={id}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[0.88rem]">
              <span className="whitespace-nowrap font-semibold">
                <span className="ltr">{id}</span>
                {st !== 'in_service' && <span className="chip ms-2 bg-se-surface text-muted">{st === 'tripped' ? (locale === 'ar' ? 'مفصول' : 'Tripped') : locale === 'ar' ? 'صيانة مخططة' : 'Planned outage'}</span>}
              </span>
              <span className="num text-muted">
                {st === 'in_service' ? (
                  <>
                    <strong className="text-ink">{fmt1(mva)}</strong> / {tx.ratingMva} MVA · {fmt1(pct)}% · ≈{fmt1(mva * 0.95)} MW · {fmt1(tel.topOilC)} °C
                  </>
                ) : (
                  `0 / ${tx.ratingMva} MVA`
                )}
              </span>
            </div>
            <div className="relative mt-1.5 h-4 overflow-hidden rounded-full bg-se-surface" dir="ltr">
              <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, pct)}%`, background: color }} />
              <div className="absolute inset-y-0 w-0.5 bg-[#9A6200]" style={{ left: `${limitPct}%` }} title={t('policyLimit')} />
            </div>
          </div>
        )
      })}
      <p className="text-[0.72rem] leading-relaxed text-muted">
        {locale === 'ar'
          ? 'الحدود بوحدة م.ف.أ (القدرة الظاهرية). حد السياسة 90% من القدرة الاسمية. القيمة بالميجاواط تفترض معامل قدرة 0.95 المعلن للمغذيات.'
          : 'Limits in MVA (apparent power). Policy limit is 90% of nameplate. MW figures assume the declared feeder power factor of 0.95.'}
      </p>
    </div>
  )
}

export function SubstationInvestigation({ substationId }: { substationId: string }) {
  const { t, p, locale } = useT()
  const clockMs = useApp((s) => s.clockMs)
  const run = useApp(activeRun)
  const actions = useApp((s) => s.actions)
  const minute = Math.floor(clockMs / 60_000) * 60_000
  const ss = IDX.substation.get(substationId)!
  const cond = useMemo(() => substationCondition(substationId, minute), [substationId, minute])
  const region = SNAPSHOT.regions.find((r) => r.id === ss.regionId)!
  const incidents = SNAPSHOT.incidents.filter((i) => i.substationId === substationId && toMs(i.detectedAtUtc) <= minute)
  const inc = incidents.find((i) => isIncidentActive(i, minute)) ?? incidents[0]
  const cust = interruptedCustomers(minute, { substationId })
  const unserved = unservedLoad(minute, { substationId })
  const facilities = SNAPSHOT.criticalFacilities.filter((cf) => cf.feederIds.some((f) => ss.feederIds.includes(f))).map((cf) => facilityStatus(cf.id, minute))
  const alarms = SNAPSHOT.alarms.filter((a) => (ss.transformerIds.includes(a.assetId) || ss.feederIds.includes(a.assetId)) && toMs(a.atUtc) <= minute).sort((a, b) => toMs(b.atUtc) - toMs(a.atUtc))
  const maint = SNAPSHOT.maintenance.filter((m) => ss.transformerIds.includes(m.assetId) || ss.feederIds.includes(m.assetId))
  const outCount = ss.feederIds.filter((f) => feederStatus(f, minute) !== 'energised').length

  const timeline = useMemo(() => {
    if (!inc) return []
    const items: (IncidentObservation & { source?: string })[] = inc.timeline.filter((e) => toMs(e.atUtc) <= minute)
    if (run && run.scope.incidentId === inc.id) {
      items.push({ atUtc: run.scope.clockUtc, kind: 'investigation', text: { en: `Operations team investigation ${run.id} (${run.state})`, ar: `تحقيق فريق العمليات ${run.id} (${run.state})` }, evidenceRef: run.id })
      if (run.recommendation) items.push({ atUtc: run.scope.clockUtc, kind: 'recommendation', text: run.recommendation.headline, evidenceRef: run.id })
    }
    for (const a of actions.filter((x) => x.incidentId === inc.id)) items.push({ atUtc: a.createdUtc, kind: 'response', text: { en: `Assigned for operational review: ${a.action.en} (${a.owner})`, ar: `أحيل للمراجعة التشغيلية: ${a.action.ar} (${a.owner})` }, evidenceRef: a.id })
    return items.sort((a, b) => STAGE.indexOf(a.kind) - STAGE.indexOf(b.kind) || toMs(a.atUtc) - toMs(b.atUtc))
  }, [inc, minute, run, actions])

  return (
    <div className="space-y-5" data-testid="substation-investigation">
      <div className="card p-5">
        <div className="flex flex-wrap items-start gap-4">
          <div className="me-auto min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[clamp(1.8rem,2.2vw,2.4rem)] font-semibold leading-tight tracking-tight">{p(ss.name)}</h1>
              <StatusChip status={cond.status} />
              {inc && isIncidentActive(inc, minute) && <SeverityChip severity={inc.severity} />}
            </div>
            <div className="num mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[0.88rem] text-muted">
              <span>{ss.id}</span>
              <span>{p(region.name)}</span>
              <span>
                {t('voltage')}: {ss.voltageLevelsKv.join(' / ')} kV
              </span>
              <span>
                {t('observed')}: {formatTime(minute, locale)}
              </span>
              <span>
                [{ss.coordinates[0].toFixed(3)}, {ss.coordinates[1].toFixed(3)}]
              </span>
            </div>
            {cond.repeatTrips && (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.88rem]" data-testid="repeat-trips">
                <span className="text-sev-amber">{p(cond.repeatTrips.reason)}</span>
                <RepeatTripsLink cond={cond} />
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => void askExpert(locale === 'ar' ? 'ما الذي حدث في هذه المحطة؟' : 'What happened at this substation?')} data-testid="ask-about-substation">
              <MessageSquare size={16} /> {locale === 'ar' ? 'اسأل الخبير' : 'Ask the expert'}
            </button>
            {inc && isIncidentActive(inc, minute) && (
              <>
                <button type="button" className="btn btn-primary" onClick={() => startInvestigation()} data-testid="investigate-substation">
                  <Play size={16} /> {t('runInvestigation')}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => go('/planning')}>
                  <ClipboardList size={16} /> {t('navPlanning')}
                </button>
              </>
            )}
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3">
          {[
            { l: locale === 'ar' ? 'مغذيات منقطعة' : 'Feeders interrupted', v: `${outCount} / ${ss.feederIds.length}`, c: outCount ? '#D92D20' : '#0E8A66' },
            { l: t('kpiCustomers'), v: fmtInt(cust.connections), c: cust.connections ? '#D92D20' : '#0E8A66' },
            { l: t('unserved'), v: `${fmt1(unserved.mw)} MW`, c: '#001F5E' },
            { l: t('energyNotServed'), v: `${fmtInt(unserved.mwh)} MWh`, c: '#001F5E' },
            { l: locale === 'ar' ? 'أمان N-1' : 'N-1 security', v: cond.nMinus1 ? (locale === 'ar' ? 'متوفر' : 'Secure') : locale === 'ar' ? 'غير متوفر' : 'Not secure', c: cond.nMinus1 ? '#0E8A66' : '#D92D20' },
            { l: t('healthIndex'), v: `${cond.healthIndex}/100`, c: cond.healthIndex < 60 ? '#D92D20' : cond.healthIndex < 80 ? '#E08A00' : '#0E8A66', info: true },
          ].map((m) => (
            <div key={m.l} className="rounded-2xl bg-se-surface p-3.5">
              <div className="flex items-center justify-between text-[0.78rem] text-muted">
                {m.l}
                {m.info && (
                  <InfoPopover title={t('healthIndex')}>
                    <p>
                      {locale === 'ar'
                        ? 'مؤشر تقديري مرجح (0–100) وليس احتمال عطل: يخصم للعمر فوق 15 سنة، وتحذير تحليل الغازات، وأيام الصيانة المتأخرة، والتحميل عند حد السياسة، والإنذارات، والفصل.'
                        : 'A weighted heuristic (0–100), not a failure probability. Deductions for age above 15 years, DGA caution, overdue maintenance days, loading at the policy limit, active alarms, and trips.'}
                    </p>
                  </InfoPopover>
                )}
              </div>
              <div className="num mt-1 whitespace-nowrap text-[1.6rem] font-semibold leading-tight" style={{ color: m.c }}>
                {m.v}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-5">
        <Card title={t('loadVsLimit')}>
          <LoadBars substationId={substationId} />
        </Card>
        <Card title={t('trends')}>
          <TelemetryCharts substationId={substationId} />
        </Card>
      </div>

      <Card title={t('oneLine')}>
        <OneLine substationId={substationId} />
      </Card>

      {inc && (
        <div className="grid gap-5 2xl:grid-cols-2">
          <Card title={t('expertAssessment')}>
            <div className="space-y-3 text-[0.92rem] leading-relaxed" data-testid="expert-assessment">
              <div>
                <div className="eyebrow mb-1" style={{ color: inc.driverConfirmed ? '#0E8A66' : '#9A6200' }}>
                  {inc.driverConfirmed ? t('confirmedCause') : t('suspectedDriver')}
                </div>
                <p className="font-medium">{p(inc.suspectedDriver)}</p>
              </div>
              <div>
                <div className="eyebrow mb-1">{t('evidence')}</div>
                <ul className="space-y-1">
                  {inc.evidence.map((e, i) => (
                    <li key={i} className="flex gap-2 text-[0.86rem]">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-se-blue" />
                      {p(e)}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl bg-sev-amber-soft px-3 py-2 text-[0.85rem] text-[#7a4d00]">
                <strong>{t('uncertainty')}: </strong>
                {p(inc.uncertainty)}
              </div>
              {inc.estimatedRestoration && (
                <p className="text-[0.85rem] text-muted">
                  {t('baseline')}: <span className="num font-semibold text-ink">{inc.estimatedRestoration.fromHours}–{inc.estimatedRestoration.toHours} h</span> · {p(inc.estimatedRestoration.basis)}
                </p>
              )}
            </div>
          </Card>
          <Card title={t('timeline')}>
            <ol className="relative space-y-3 border-s-2 border-se-line ps-5" data-testid="incident-timeline">
              {timeline.map((e, i) => (
                <li key={i} className="relative">
                  <span className="absolute -start-[1.72rem] top-1 h-3.5 w-3.5 rounded-full border-2 border-white" style={{ background: e.kind === 'observation' ? '#5B6B8C' : e.kind === 'detection' ? '#D92D20' : e.kind === 'investigation' ? '#0066CC' : e.kind === 'recommendation' ? '#1FBC8E' : '#001F5E' }} />
                  <div className="flex flex-wrap items-baseline gap-2 text-[0.75rem]">
                    <span className="eyebrow !text-[0.7rem]">{p(STAGE_LABEL[e.kind])}</span>
                    <span className="num text-muted">{formatTime(e.atUtc, locale)}</span>
                    <code className="text-[0.68rem] text-muted" dir="ltr">
                      {e.evidenceRef}
                    </code>
                  </div>
                  <div className="text-[0.9rem]">{p(e.text)}</div>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      )}

      <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <Card title={t('feedersCustomers')}>
          <div className="overflow-x-auto">
            <table className="w-full text-[0.86rem]" data-testid="feeder-table">
              <thead>
                <tr className="border-b border-se-line text-start text-[0.75rem] text-muted">
                  <th className="py-2 text-start font-medium">{t('feeder')}</th>
                  <th className="text-start font-medium">{t('bus')}</th>
                  <th className="text-start font-medium">MW</th>
                  <th className="text-start font-medium">{t('status')}</th>
                  <th className="text-start font-medium">{t('connections')}</th>
                  <th className="text-start font-medium">{t('tieOpen')}</th>
                </tr>
              </thead>
              <tbody>
                {ss.feederIds.map((fid) => {
                  const f = IDX.feeder.get(fid)!
                  const st = feederStatus(fid, minute)
                  const conns = f.customerGroupIds.reduce((a, g) => a + IDX.group.get(g)!.connections, 0)
                  const tie = SNAPSHOT.ties.find((x) => x.fromFeederId === fid)
                  const c = st === 'interrupted' ? '#D92D20' : st === 'partial' ? '#E08A00' : '#0E8A66'
                  return (
                    <tr key={fid} className="border-b border-se-line/60 last:border-0">
                      <td className="num py-1.5 font-semibold">{fid}</td>
                      <td>{f.busSection}</td>
                      <td className="num">{fmt1(f.loadMw)}</td>
                      <td>
                        <span className="chip" style={{ background: `${c}18`, color: c }}>
                          {t(st)}
                        </span>
                      </td>
                      <td className="num">{fmtInt(conns)}</td>
                      <td className="num text-[0.78rem] text-se-blue">{tie ? `${tie.id} → ${tie.toFeederId} (${tie.ratingMva} MVA)` : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
        <div className="space-y-5">
          <Card title={t('criticalFacilities')}>
            {facilities.length === 0 ? (
              <p className="text-[0.85rem] text-muted">{t('none')}</p>
            ) : (
              <ul className="space-y-2.5" data-testid="facilities">
                {facilities.map((f) => (
                  <li key={f.facility.id} className="flex items-start gap-3">
                    <FacilityPin category={f.facility.category} out={f.onBackup} />
                    <div className="min-w-0 text-[0.86rem]">
                      <div className="font-semibold">{p(f.facility.name)}</div>
                      <div className="text-[0.78rem]" style={{ color: f.onBackup ? '#D92D20' : f.atRisk ? '#9A6200' : '#0E8A66' }}>
                        {f.onBackup ? `${t('onBackup')} · ${f.facility.backupHours} h` : f.atRisk ? t('atRisk') : t('supplied')}
                        <span className="num ms-1 text-muted">· {f.facility.feederIds.join(' / ')}</span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={t('alarms')}>
            {alarms.length === 0 ? (
              <p className="text-[0.85rem] text-muted">{t('none')}</p>
            ) : (
              <ul className="space-y-2" data-testid="alarms">
                {alarms.map((a) => (
                  <li key={a.id} className="flex items-start gap-2 text-[0.84rem]">
                    <Bell size={15} className="mt-0.5 shrink-0" style={{ color: a.severity === 'alarm' ? '#D92D20' : '#E08A00' }} />
                    <div>
                      <div className="font-medium">{p(a.text)}</div>
                      <div className="num text-[0.72rem] text-muted">
                        {formatTime(a.atUtc, locale)} · {a.assetId}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Card title={t('maintenance')}>
        {maint.length === 0 ? (
          <p className="text-[0.85rem] text-muted">{t('none')}</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2" data-testid="maintenance">
            {maint.map((m) => (
              <li key={m.id} className="flex items-start gap-3 rounded-xl bg-se-surface p-3 text-[0.86rem]">
                <Wrench size={16} className="mt-0.5 shrink-0" style={{ color: m.status === 'deferred' ? '#D92D20' : m.status === 'open' ? '#E08A00' : '#0E8A66' }} />
                <div>
                  <div className="font-medium">{p(m.text)}</div>
                  <div className="num text-[0.72rem] text-muted">
                    {m.id} · {m.assetId} · {formatDateTime(m.atUtc, locale)} · {m.status}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
