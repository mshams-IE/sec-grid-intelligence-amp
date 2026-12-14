import { Bell, ClipboardList, ExternalLink, FastForward, FileSearch, Play, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { SNAPSHOT } from '../../data/snapshot'
import { buildSubstationReport, type ReportAgent, type SubstationReport } from '../../domain/substationReport'
import { formatTime, toMs } from '../../domain/time'
import type { Bilingual, StepState } from '../../domain/types'
import { stepLabel } from '../../services/orchestrator'
import { go, startInvestigation } from '../../app/controllers'
import { fmt1, fmtInt, useT } from '../../app/i18n'
import { useApp } from '../../app/store'
import { ROBOT_STATUS, RobotAvatar } from '../agents/RobotAvatar'
import { FacilityPin } from '../map/MapOverlays'
import { SeverityChip, STEP_STATE_STYLE, StatusChip } from '../shared/ui'
import { OneLine } from './OneLine'
import { LoadBars } from './SubstationInvestigation'
import { TelemetryCharts } from './TelemetryCharts'

const L = (en: string, ar: string): Bilingual => ({ en, ar })

/** Start and length of each specialist in ms at the default pace; the three in the middle run in parallel. */
const PLAN: { id: ReportAgent; start: number; length: number; activities: Bilingual[] }[] = [
  { id: 'orchestrator', start: 0, length: 1200, activities: [L('Opening the substation record', 'فتح سجل المحطة'), L('Linking incidents and alarms', 'ربط الحوادث والإنذارات')] },
  { id: 'topology', start: 1200, length: 2200, activities: [L('Reading feeder states', 'قراءة حالة المغذيات'), L('Checking declared ties', 'فحص الروابط المعلنة')] },
  { id: 'diagnostics', start: 1200, length: 2800, activities: [L('Reading transformer loading', 'قراءة تحميل المحولات'), L('Comparing top-oil with alarm and trip settings', 'مقارنة حرارة الزيت بحدود الإنذار والفصل')] },
  { id: 'customer', start: 1200, length: 1900, activities: [L('Matching feeders to customer groups', 'ربط المغذيات بمجموعات العملاء'), L('Checking critical facilities', 'فحص المنشآت الحرجة')] },
  { id: 'planning', start: 4000, length: 1600, activities: [L('Collecting response options', 'جمع خيارات الاستجابة'), L('Drafting executive findings', 'صياغة النتائج التنفيذية')] },
]
const TOTAL = 6000

function agentState(elapsed: number, a: (typeof PLAN)[number], scale: number): { state: StepState; activity?: Bilingual } {
  const start = a.start * scale
  const end = (a.start + a.length) * scale
  if (elapsed < start) return { state: 'queued' }
  if (elapsed >= end) return { state: 'completed' }
  const i = Math.min(a.activities.length - 1, Math.floor(((elapsed - start) / (end - start)) * a.activities.length))
  return { state: 'running', activity: a.activities[i] }
}

export function SubstationReportDialog() {
  const id = useApp((s) => s.reportSubstationId)
  if (!id) return null
  return <ReportWindow key={id} substationId={id} />
}

function ReportWindow({ substationId }: { substationId: string }) {
  const { p, locale } = useT()
  const paceMs = useApp((s) => s.paceMs)
  const [observedMs] = useState(() => Math.floor(useApp.getState().clockMs / 60_000) * 60_000)
  const report = useMemo(() => buildSubstationReport(substationId, observedMs), [substationId, observedMs])
  const ss = SNAPSHOT.substations.find((s) => s.id === substationId)!
  const region = SNAPSHOT.regions.find((r) => r.id === ss.regionId)!
  const scale = paceMs / 1000
  const total = TOTAL * scale
  const [elapsed, setElapsed] = useState(0)
  const done = elapsed >= total
  const close = () => useApp.getState().openReport(undefined)

  useEffect(() => {
    if (done) return
    const t0 = performance.now() - elapsed
    const id = setInterval(() => setElapsed(Math.min(total, performance.now() - t0)), 100)
    return () => clearInterval(id)
    // Restart the ticker only when the run is skipped or the pace changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, total])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const agents = PLAN.map((a) => ({ ...a, ...agentState(elapsed, a, scale) }))

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-se-navy/40 p-4 backdrop-blur-[2px] md:p-8" onClick={close} data-testid="substation-report">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={p(ss.name)}
        className="fade-up flex h-full max-h-[min(60rem,94vh)] w-full max-w-[86rem] flex-col overflow-hidden rounded-[24px] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        data-phase={done ? 'report' : 'working'}
        data-testid="report-window"
      >
        <header className="flex flex-wrap items-start gap-3 border-b border-se-line px-6 py-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-se-blue to-se-navy text-white">
            <FileSearch size={22} />
          </div>
          <div className="me-auto min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[1.5rem] font-semibold leading-tight tracking-tight text-se-navy">{p(ss.name)}</h2>
              <StatusChip status={report.condition.status} />
              {report.incident && report.incidentActive && <SeverityChip severity={report.incident.severity} />}
            </div>
            <div className="num mt-0.5 flex flex-wrap gap-x-3 text-[0.82rem] text-muted">
              <span dir="ltr">{ss.id}</span>
              <span>{p(region.name)}</span>
              <span>{ss.voltageLevelsKv.join(' / ')} kV</span>
              <span>
                {locale === 'ar' ? 'الرصد' : 'Observed'} {formatTime(observedMs, locale)}
              </span>
              {report.incident && <span dir="ltr">{report.incident.id}</span>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!done && (
              <button type="button" className="btn btn-ghost" onClick={() => setElapsed(total)} data-testid="report-skip">
                <FastForward size={16} /> {locale === 'ar' ? 'عرض التقرير' : 'Skip to report'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                close()
                go('/outages')
              }}
              data-testid="report-full-page"
            >
              <ExternalLink size={16} /> {locale === 'ar' ? 'الصفحة الكاملة' : 'Open full page'}
            </button>
            <button type="button" className="btn btn-ghost !px-2.5" onClick={close} aria-label={locale === 'ar' ? 'إغلاق' : 'Close'} data-testid="report-close">
              <X size={18} />
            </button>
          </div>
        </header>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto bg-se-surface/50 px-6 py-5">
          {done ? <ReportBody report={report} agents={agents} /> : <Working agents={agents} elapsed={elapsed} total={total} name={p(ss.name)} report={report} />}
        </div>
      </div>
    </div>
  )
}

type AgentView = (typeof PLAN)[number] & { state: StepState; activity?: Bilingual }

function Working({ agents, elapsed, total, name, report }: { agents: AgentView[]; elapsed: number; total: number; name: string; report: SubstationReport }) {
  const { p, locale } = useT()
  return (
    <div className="mx-auto flex h-full max-w-[72rem] flex-col justify-center gap-6" data-testid="report-working">
      <div className="text-center">
        <div className="eyebrow">{locale === 'ar' ? 'فريق العمليات الذكي' : 'AI Operations Team'}</div>
        <h3 className="mt-1 text-[1.6rem] font-semibold text-se-navy">{locale === 'ar' ? `جارٍ التحقيق في ${name}` : `Investigating ${name}`}</h3>
        <div className="mx-auto mt-3 h-2 max-w-[32rem] overflow-hidden rounded-full bg-white" role="progressbar" aria-valuenow={Math.round((elapsed / total) * 100)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-se-blue transition-[width] duration-100 ease-linear" style={{ width: `${(elapsed / total) * 100}%` }} />
        </div>
        <div className="num mt-1.5 text-[0.8rem] text-muted">
          {(elapsed / 1000).toFixed(1)}s · {agents.filter((a) => a.state === 'completed').length}/{agents.length}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {agents.map((a) => {
          const st = STEP_STATE_STYLE[a.state]
          return (
            <div
              key={a.id}
              className={`flex flex-col items-center rounded-2xl border-2 bg-white p-4 text-center shadow-sm transition-colors ${a.state === 'completed' ? 'robot-card-done' : ''}`}
              style={{ borderColor: a.state === 'queued' ? '#E6E9EF' : st.fg }}
              data-testid={`report-agent-${a.id}`}
              data-state={a.state}
            >
              <RobotAvatar id={a.id} state={a.state} size={76} />
              <div className="mt-2 font-semibold text-se-navy">{p(stepLabel(a.id))}</div>
              <span className="mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.72rem] font-semibold" style={{ background: st.bg, color: st.fg }}>
                {a.state === 'running' && <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: st.fg }} />}
                {ROBOT_STATUS[a.state][locale]}
              </span>
              <p className="mt-2 min-h-[2.6rem] text-[0.8rem] leading-snug text-[#33476E]">{a.state === 'running' && a.activity ? p(a.activity) : a.state === 'completed' ? p(report.findings[a.id]) : ''}</p>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Section({ title, testId, index, children, className = '' }: { title: string; testId: string; index: number; children: React.ReactNode; className?: string }) {
  return (
    <section className={`card fade-up p-5 ${className}`} style={{ animationDelay: `${index * 110}ms`, animationFillMode: 'both' }} data-testid={testId}>
      <h3 className="mb-3 text-[1.05rem] font-semibold text-se-navy">{title}</h3>
      {children}
    </section>
  )
}

function ReportBody({ report, agents }: { report: SubstationReport; agents: AgentView[] }) {
  const { t, p, locale } = useT()
  const ar = locale === 'ar'
  const out = report.feeders.filter((f) => f.status !== 'energised').length
  const tiles = [
    { l: ar ? 'مغذيات منقطعة' : 'Feeders interrupted', v: `${out} / ${report.feeders.length}`, c: out ? '#D92D20' : '#0E8A66' },
    { l: ar ? 'توصيلات منقطعة' : 'Connections interrupted', v: fmtInt(report.connections), c: report.connections ? '#D92D20' : '#0E8A66' },
    { l: ar ? 'حمل غير مخدوم' : 'Unserved load', v: `${fmt1(report.unservedMw)} MW`, c: '#001F5E' },
    { l: ar ? 'أمان N-1' : 'N-1 security', v: report.condition.nMinus1 ? (ar ? 'متوفر' : 'Secure') : ar ? 'غير متوفر' : 'Not secure', c: report.condition.nMinus1 ? '#0E8A66' : '#D92D20' },
    { l: t('healthIndex'), v: `${report.condition.healthIndex}/100`, c: report.condition.healthIndex < 60 ? '#D92D20' : report.condition.healthIndex < 80 ? '#E08A00' : '#0E8A66' },
  ]
  const events = [
    ...(report.incident ? report.incident.timeline.filter((e) => toMs(e.atUtc) <= report.clockMs).map((e) => ({ at: e.atUtc, text: e.text, ref: e.evidenceRef, tone: e.kind === 'detection' ? '#D92D20' : '#0066CC' })) : []),
    ...report.alarms.map((a) => ({ at: a.atUtc, text: a.text, ref: a.id, tone: a.severity === 'alarm' ? '#D92D20' : '#E08A00' })),
  ].sort((a, b) => toMs(b.at) - toMs(a.at))

  return (
    <div className="space-y-5" data-testid="report-body">
      <div className="flex flex-wrap items-center gap-2" data-testid="report-agents-done">
        {agents.map((a) => (
          <span key={a.id} className="inline-flex items-center gap-1.5 rounded-full border border-se-line bg-white py-0.5 pe-3 ps-1 text-[0.75rem]">
            <RobotAvatar id={a.id} state="completed" size={26} />
            <span className="font-semibold text-se-navy">{p(stepLabel(a.id))}</span>
            <span className="text-muted">{p(report.findings[a.id])}</span>
          </span>
        ))}
      </div>

      <Section title={ar ? 'النتائج التنفيذية' : 'Executive findings'} testId="report-findings" index={0}>
        <ul className="space-y-2 text-[0.95rem] leading-relaxed">
          {report.executive.map((b, i) => (
            <li key={i} className="flex gap-2.5">
              <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-se-blue" />
              <span className={i === 0 ? 'font-semibold text-se-navy' : ''}>{p(b)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
          {tiles.map((m) => (
            <div key={m.l} className="rounded-2xl bg-se-surface p-3">
              <div className="text-[0.75rem] text-muted">{m.l}</div>
              <div className="num mt-0.5 whitespace-nowrap text-[1.4rem] font-semibold leading-tight" style={{ color: m.c }}>
                {m.v}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <div className="grid gap-5 xl:grid-cols-2">
        <Section title={ar ? 'حرارة المحولات واتجاهات التحميل' : 'Transformer temperatures and loading trends'} testId="report-transformers" index={1}>
          <LoadBars substationId={report.substationId} />
          <div className="mt-4">
            <TelemetryCharts substationId={report.substationId} />
          </div>
        </Section>
        <Section title={ar ? 'ترابط المغذيات' : 'Feeder connectivity'} testId="report-feeders" index={2}>
          <OneLine substationId={report.substationId} />
          <div className="mt-3 flex flex-wrap gap-1.5">
            {report.feeders.map((f) => {
              const c = f.status === 'interrupted' ? '#D92D20' : f.status === 'partial' ? '#E08A00' : '#0E8A66'
              return (
                <span key={f.id} className="num inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.72rem] font-semibold" style={{ background: `${c}14`, color: c }} title={f.tieId ? `${f.tieId}` : undefined}>
                  <span dir="ltr">{f.id}</span> · {fmtInt(f.connections)}
                </span>
              )
            })}
          </div>
        </Section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Section title={ar ? 'أثر العملاء' : 'Customer impact'} testId="report-customers" index={3}>
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <div>
              <div className="num text-[2rem] font-semibold leading-none" style={{ color: report.connections ? '#D92D20' : '#0E8A66' }}>
                {fmtInt(report.connections)}
              </div>
              <div className="text-[0.78rem] text-muted">{ar ? 'توصيلات منقطعة (بعد إزالة التكرار)' : 'connections interrupted (de-duplicated)'}</div>
            </div>
            <div>
              <div className="num text-[1.4rem] font-semibold leading-none text-se-navy">{fmt1(report.unservedMw)} MW</div>
              <div className="text-[0.78rem] text-muted">{ar ? 'حمل غير مخدوم' : 'unserved load'}</div>
            </div>
          </div>
          <div className="mt-4 eyebrow">{t('criticalFacilities')}</div>
          {report.facilities.length === 0 ? (
            <p className="mt-1 text-[0.85rem] text-muted">{t('none')}</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {report.facilities.map((f) => (
                <li key={f.facility.id} className="flex items-start gap-3 text-[0.86rem]">
                  <FacilityPin category={f.facility.category} out={f.onBackup} />
                  <div>
                    <div className="font-semibold">{p(f.facility.name)}</div>
                    <div className="text-[0.78rem]" style={{ color: f.onBackup ? '#D92D20' : f.atRisk ? '#9A6200' : '#0E8A66' }}>
                      {f.onBackup ? `${t('onBackup')} · ${f.facility.backupHours} h` : f.atRisk ? t('atRisk') : t('supplied')}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title={ar ? 'الأحداث' : 'Events'} testId="report-events" index={4}>
          {events.length === 0 ? (
            <p className="text-[0.85rem] text-muted">{t('none')}</p>
          ) : (
            <ol className="scroll-thin max-h-[19rem] space-y-2.5 overflow-y-auto pe-1">
              {events.map((e, i) => (
                <li key={i} className="flex gap-2.5 text-[0.86rem]">
                  <Bell size={15} className="mt-0.5 shrink-0" style={{ color: e.tone }} />
                  <div className="min-w-0">
                    <div>{p(e.text)}</div>
                    <div className="num text-[0.72rem] text-muted">
                      {formatTime(e.at, locale)} · <span dir="ltr">{e.ref}</span>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Section>
      </div>

      <Section title={ar ? 'خيارات الاستجابة' : 'Response options'} testId="report-options" index={5}>
        {report.options.length === 0 ? (
          <p className="text-[0.88rem] text-muted">{ar ? 'لا تتطلب هذه المحطة خيارات استعادة في الوقت الحالي.' : 'No restoration options are required for this substation at this time.'}</p>
        ) : (
          <>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {report.options.map((o) => (
                <div key={o.id} className="rounded-2xl border border-se-line bg-white p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-se-navy">{p(o.title)}</div>
                    <span className="num shrink-0 text-[0.82rem] font-semibold text-se-blue">SAR {o.costSarM}M</span>
                  </div>
                  <div className="num mt-1 text-[0.75rem] text-muted">
                    <span dir="ltr">{o.id}</span> · {o.durationHours[0]}–{o.durationHours[1]} h
                  </div>
                  {o.measures[0] && <p className="mt-1.5 text-[0.8rem] text-[#33476E]">{p(o.measures[0])}</p>}
                </div>
              ))}
            </div>
            <p className="mt-3 text-[0.78rem] text-muted">
              {ar ? 'كل خيار يتطلب مراجعة تشغيلية؛ هذه النافذة لا تنفذ أي عملية تبديل.' : 'Every option requires operational review; this window does not perform any switching.'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  useApp.getState().selectIncident(report.incident!.id)
                  useApp.getState().openReport(undefined)
                  startInvestigation()
                }}
                data-testid="report-run-investigation"
              >
                <Play size={16} /> {ar ? 'تشغيل التحقيق الكامل' : 'Run full investigation'}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  useApp.getState().openReport(undefined)
                  go('/planning')
                }}
                data-testid="report-open-planning"
              >
                <ClipboardList size={16} /> {t('navPlanning')}
              </button>
            </div>
          </>
        )}
      </Section>

      <Section title={ar ? 'الأدلة الداعمة' : 'Supporting evidence'} testId="report-evidence" index={6}>
        <div className="flex flex-wrap gap-1.5">
          {report.evidence.slice(0, 24).map((e) => (
            <code key={e} className="rounded bg-se-surface px-1.5 py-0.5 text-[0.72rem]" dir="ltr">
              {e}
            </code>
          ))}
        </div>
        <ul className="mt-3 list-disc space-y-0.5 ps-5 text-[0.78rem] text-muted">
          <li>{ar ? `المصدر: اللقطة التشغيلية ${SNAPSHOT.version}، الرصد ${formatTime(report.clockMs, locale)}.` : `Source: operating snapshot ${SNAPSHOT.version}, observed ${formatTime(report.clockMs, locale)}.`}</li>
          <li>{ar ? 'قيم الميجاواط تفترض معامل قدرة 0.95 المعلن للمغذيات.' : 'MW values assume the declared feeder power factor of 0.95.'}</li>
          <li>{ar ? 'مؤشر الصحة تقدير مرجح وليس احتمال عطل.' : 'The health index is a weighted heuristic, not a failure probability.'}</li>
        </ul>
      </Section>
    </div>
  )
}
