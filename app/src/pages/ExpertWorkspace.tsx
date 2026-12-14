import { useEffect } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, PanelRightClose, PanelRightOpen, RotateCcw } from 'lucide-react'
import { SNAPSHOT } from '../data/snapshot'
import { formatTime } from '../domain/time'
import type { Bilingual } from '../domain/types'
import { FOLLOW_UPS } from '../services/expert'
import { stepLabel } from '../services/orchestrator'
import { askExpert } from '../app/controllers'
import { fmtInt, useT } from '../app/i18n'
import { useApp } from '../app/store'
import { EXPERTS, type ExpertDef } from '../features/experts/catalog'
import { ChatThread, Composer, ExpertAvatar, useLastFollowUps } from '../features/expert/chat'
import { RobotAvatar } from '../features/agents/RobotAvatar'
import { useKpis } from '../features/dashboard/KpiRow'
import { IncidentList } from '../features/dashboard/IncidentList'
import { GridMap } from '../features/map/GridMap'
import { Segmented } from '../features/shared/ui'
import { ReportKpis, ReportTable, useReportDates } from '../features/report/ReportViews'
import { REPORT_PROMPTS, REPORT_STARTERS } from '../services/reportAnswers'
import { OFFICE_STARTERS } from '../services/officeAnswers'
import { useSlicePrompts } from '../features/report/ReportViews'

/** Opening questions for the expert in the current view. */
function useStarters(expert: ExpertDef): Bilingual[] {
  const report = useApp((s) => s.view === 'report')
  const slice = useSlicePrompts()
  if (report) return [...slice, ...(REPORT_STARTERS[expert.id] ?? expert.starters)]
  const office = OFFICE_STARTERS[expert.id] ?? []
  return office.length ? [...expert.starters.slice(0, 6 - office.length), ...office] : expert.starters
}

const L = (en: string, ar: string): Bilingual => ({ en, ar })

function Welcome({ expert }: { expert: ExpertDef }) {
  const { p } = useT()
  const busy = useApp((s) => s.expertBusy)
  const starters = useStarters(expert)
  return (
    <div className="flex flex-col items-center pt-6 text-center" data-testid="workspace-welcome">
      <ExpertAvatar expertId={expert.id} size={96} online />
      <h2 className="mt-4 text-[1.6rem] font-semibold text-se-navy">{p(expert.greeting)}</h2>
      <p className="mt-1 max-w-[40rem] text-[1rem] text-muted">{p(expert.summary)}</p>
      <div className="mt-8 grid w-full gap-3 sm:grid-cols-2">
        {starters.map((q, i) => (
          <button
            key={i}
            type="button"
            disabled={busy}
            onClick={() => void askExpert(p(q))}
            className="card px-5 py-4 text-start text-[1rem] font-medium text-se-navy transition hover:-translate-y-0.5 hover:border-se-blue disabled:opacity-50"
            data-testid="starter-card"
          >
            {p(q)}
          </button>
        ))}
      </div>
    </div>
  )
}

function ReportContextPanel({ expert }: { expert: ExpertDef }) {
  const { t, p, locale } = useT()
  const ar = locale === 'ar'
  const d = useReportDates()
  return (
    <aside className="scroll-thin hidden w-[26rem] shrink-0 flex-col gap-4 overflow-y-auto border-s border-se-line bg-white p-5 lg:flex" data-testid="context-panel" data-view="report" aria-label={ar ? 'السياق' : 'Context'}>
      <div data-testid="context-kpis">
        <ReportKpis compact />
      </div>
      <div>
        <div className="eyebrow mb-2">{p(L('Outages by department', 'الانقطاعات حسب الإدارة'))}</div>
        <ReportTable compact />
      </div>
      <div className="rounded-2xl bg-se-surface p-4 text-[0.85rem]" data-testid="context-scope">
        <div className="eyebrow mb-2">{t('scope')}</div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-muted">{ar ? 'التقرير' : 'Report'}</dt>
          <dd className="num font-medium">{ar ? `${d.yesterday} واليوم حتى ${d.time}` : `${d.yesterday} and today to ${d.time}`}</dd>
          <dt className="text-muted">{ar ? 'الخبير' : 'Expert'}</dt>
          <dd className="font-medium">{p(expert.persona)}</dd>
        </dl>
      </div>
    </aside>
  )
}

function ContextPanel({ expert }: { expert: ExpertDef }) {
  const report = useApp((s) => s.view === 'report')
  return report ? <ReportContextPanel expert={expert} /> : <ReferenceContextPanel expert={expert} />
}

function ReferenceContextPanel({ expert }: { expert: ExpertDef }) {
  const { t, p, locale } = useT()
  const { national: k } = useKpis()
  const clockMs = useApp((s) => s.clockMs)
  const regionId = useApp((s) => s.regionId)
  const substationId = useApp((s) => s.substationId)
  const budget = useApp((s) => s.budgetSarM)
  const windowHours = useApp((s) => s.windowHours)
  const ss = SNAPSHOT.substations.find((s) => s.id === substationId)
  const region = SNAPSHOT.regions.find((r) => r.id === regionId)
  const ar = locale === 'ar'
  const tiles = [
    { label: t('kpiIncidents'), value: fmtInt(k.activeIncidents), tone: k.criticalIncidents ? '#D92D20' : '#001F5E' },
    { label: t('kpiCustomers'), value: fmtInt(k.interrupted.connections), tone: k.interrupted.connections ? '#D92D20' : '#0E8A66' },
    { label: t('kpiAttention'), value: fmtInt(k.attention), tone: '#001F5E' },
  ]
  return (
    <aside className="scroll-thin hidden w-[26rem] shrink-0 flex-col gap-4 overflow-y-auto border-s border-se-line bg-white p-5 lg:flex" data-testid="context-panel" aria-label={ar ? 'السياق' : 'Context'}>
      <div className="grid grid-cols-3 gap-2" data-testid="context-kpis">
        {tiles.map((x) => (
          <div key={x.label} className="rounded-2xl bg-se-surface px-3 py-2.5">
            <div className="num text-[1.4rem] font-semibold" style={{ color: x.tone }}>
              {x.value}
            </div>
            <div className="text-[0.72rem] leading-tight text-muted">{x.label}</div>
          </div>
        ))}
      </div>
      <div className="h-[15rem] shrink-0 overflow-hidden rounded-2xl border border-se-line" data-testid="context-map">
        <GridMap compact />
      </div>
      <div>
        <div className="eyebrow mb-2">{t('priorityInsights')}</div>
        <IncidentList limit={4} navigateOnSelect={false} />
      </div>
      <div className="rounded-2xl bg-se-surface p-4 text-[0.85rem]" data-testid="context-scope">
        <div className="eyebrow mb-2">{t('scope')}</div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-muted">{ar ? 'الموقع' : 'Location'}</dt>
          <dd className="font-medium">{ss ? p(ss.name) : region ? p(region.name) : t('national')}</dd>
          <dt className="text-muted">{ar ? 'الوقت' : 'Time'}</dt>
          <dd className="num font-medium">{formatTime(clockMs, locale)}</dd>
          <dt className="text-muted">{ar ? 'الميزانية' : 'Budget'}</dt>
          <dd className="num font-medium">SAR {budget}M · {windowHours} h</dd>
          <dt className="text-muted">{ar ? 'الفريق' : 'Team'}</dt>
          <dd className="font-medium">{expert.team.map((s) => p(stepLabel(s))).join(ar ? '، ' : ', ')}</dd>
        </dl>
      </div>
    </aside>
  )
}

export function ExpertWorkspace() {
  const { expertId } = useParams()
  const { p, locale, dir } = useT()
  const setExpertId = useApp((s) => s.setExpertId)
  const setLocale = useApp((s) => s.setLocale)
  const contextOpen = useApp((s) => s.contextOpen)
  const setContextOpen = useApp((s) => s.setContextOpen)
  const chat = useApp((s) => s.chat)
  const clearConversation = useApp((s) => s.clearConversation)
  const lastFollowUps = useLastFollowUps()
  const report = useApp((s) => s.view === 'report')
  const e = EXPERTS.find((x) => x.id === expertId && x.available)
  const starters = useStarters(e ?? EXPERTS[0])
  useEffect(() => {
    if (e) setExpertId(e.id)
  }, [e, setExpertId])
  if (!e) return <Navigate to="/" replace />
  const Back = dir === 'rtl' ? ArrowRight : ArrowLeft
  const asked = new Set(chat.filter((c) => c.role === 'user').map((c) => c.text))
  const shown = new Set(lastFollowUps.map((q) => q.en))
  const prompts = chat.length ? (lastFollowUps.length ? starters : [...(report ? REPORT_PROMPTS : FOLLOW_UPS), ...starters]).filter((q) => !asked.has(p(q)) && !shown.has(q.en)).slice(0, 6) : []

  return (
    <div className="flex h-full min-h-0" data-testid="expert-workspace" data-expert={e.id}>
      <section className="flex min-w-0 flex-1 flex-col bg-se-surface">
        <header className="flex flex-wrap items-center gap-4 border-b border-se-line bg-white px-6 py-3">
          <Link to="/" className="text-muted hover:text-se-blue" aria-label={p(L('All experts', 'كل الخبراء'))} data-testid="workspace-back">
            <Back size={20} />
          </Link>
          <ExpertAvatar expertId={e.id} size={48} online />
          <div className="min-w-0">
            <h1 className="truncate text-[1.2rem] font-semibold text-se-navy" data-testid="workspace-name">
              {p(e.persona)} · {p(e.name)}
            </h1>
            <div className="text-[0.8rem] text-muted">{p(L('Online · leads a team of AI specialists', 'متصل · يقود فريقاً من المختصين بالذكاء الاصطناعي'))}</div>
          </div>
          <ul className="flex items-center gap-1.5" aria-label={p(L('Team', 'الفريق'))} data-testid="workspace-team">
            {e.team.map((id) => (
              <li key={id} title={p(stepLabel(id))}>
                <RobotAvatar id={id} state="ready" size={30} />
              </li>
            ))}
          </ul>
          <div className="ms-auto flex items-center gap-2">
            {chat.length > 0 && (
              <button type="button" className="btn btn-ghost !px-3 !py-1.5 !text-[0.85rem]" onClick={clearConversation} data-testid="new-conversation">
                <RotateCcw size={15} aria-hidden />
                {p(L('New conversation', 'محادثة جديدة'))}
              </button>
            )}
            <Segmented
              value={locale}
              ariaLabel={p(L('Language', 'اللغة'))}
              options={[
                { value: 'en', label: 'English' },
                { value: 'ar', label: 'العربية' },
              ]}
              onChange={setLocale}
            />
            <button
              type="button"
              className="btn btn-ghost !px-3 !py-1.5 !text-[0.85rem]"
              onClick={() => setContextOpen(!contextOpen)}
              aria-pressed={contextOpen}
              data-testid="context-toggle"
            >
              {contextOpen === (dir === 'ltr') ? <PanelRightClose size={16} aria-hidden /> : <PanelRightOpen size={16} aria-hidden />}
              {p(L('Context', 'السياق'))}
            </button>
          </div>
        </header>
        <ChatThread large welcome={<Welcome expert={e} />} />
        <Composer large prompts={prompts} placeholder={p(L(`Ask ${e.persona.en} anything…`, `اسأل ${e.persona.ar} أي شيء…`))} />
      </section>
      {contextOpen && <ContextPanel expert={e} />}
    </div>
  )
}
