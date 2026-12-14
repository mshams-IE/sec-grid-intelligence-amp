import { ArrowUp, ChevronDown, FileText, Lightbulb, Loader2, MessageCircleQuestion, Mic, ShieldCheck, Sparkles, Square, Volume2, Wrench } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { SNAPSHOT } from '../../data/snapshot'
import { formatTime } from '../../domain/time'
import type { AgentStepId, Bilingual } from '../../domain/types'
import { withLead } from '../../services/compose'
import type { AnswerChart, ExpertAnswer, Intent } from '../../services/expert'
import { stepLabel } from '../../services/orchestrator'
import { askExpert, performExpertAction } from '../../app/controllers'
import { fmtInt, useT } from '../../app/i18n'
import { useApp, type ChatTurn } from '../../app/store'
import { expertById } from '../experts/catalog'
import { RobotAvatar } from '../agents/RobotAvatar'
import { GridMap } from '../map/GridMap'
import { TelemetryCharts } from '../substation/TelemetryCharts'
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { KeyValueList, StepStateChip } from '../shared/ui'
import { canListen, canSpeak, listen, speak, stopSpeaking } from '../voice/voice'

const L = (en: string, ar: string): Bilingual => ({ en, ar })

export function ExpertAvatar({ expertId, size = 32, online }: { expertId?: string; size?: number; online?: boolean }) {
  const e = expertById(expertId)
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <img src={e.portrait} alt="" className="h-full w-full rounded-full object-cover ring-2 ring-white" />
      {online && <span className="absolute bottom-0 end-0 h-[28%] w-[28%] rounded-full bg-se-green ring-2 ring-white" data-testid="expert-online" />}
    </span>
  )
}

function ScopeLine({ turn }: { turn: ChatTurn }) {
  const { t, p, locale } = useT()
  const ss = SNAPSHOT.substations.find((s) => s.id === turn.scope.substationId)
  const region = SNAPSHOT.regions.find((r) => r.id === turn.scope.regionId)
  const layer = turn.answer?.layer
  if (layer)
    return (
      <div className="num mt-2 flex flex-wrap gap-x-2 text-[0.68rem] text-muted" data-testid="turn-scope">
        <span>{t('scope')}:</span>
        <span>{layer === 'report' ? (locale === 'ar' ? 'التقرير الحالي' : "Today's report") : locale === 'ar' ? 'المكاتب' : 'Offices'}</span>
        <span>· {formatTime(turn.scope.clockMs, locale)}</span>
      </div>
    )
  return (
    <div className="num mt-2 flex flex-wrap gap-x-2 text-[0.68rem] text-muted" data-testid="turn-scope">
      <span>{t('scope')}:</span>
      <span>{ss ? p(ss.name) : region ? p(region.name) : t('national')}</span>
      <span>· {formatTime(turn.scope.clockMs, locale)}</span>
      <span>· SAR {turn.scope.budgetSarM}M</span>
      {turn.runId && <span>· {turn.runId}</span>}
    </div>
  )
}

function RunTurn({ turn }: { turn: ChatTurn }) {
  const { t, p, locale } = useT()
  const run = useApp((s) => (turn.runId ? s.runs[turn.runId] : undefined))
  const showTeam = useApp((s) => s.showTeam)
  if (!run) return null
  const done = run.steps.filter((s) => s.state === 'completed').length
  return (
    <div className="fade-up rounded-2xl border border-se-line bg-se-pale/50 p-3 text-[0.85rem]" data-testid="run-turn">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold">
          <Sparkles size={15} className="text-se-blue" />
          {locale === 'ar' ? 'فريق العمليات يحقق' : 'Operations team investigating'}
        </div>
        <StepStateChip state={run.state} />
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white">
        <div className="h-full rounded-full bg-se-blue transition-all duration-500" style={{ width: `${(done / run.steps.length) * 100}%` }} />
      </div>
      {run.recommendation && <p className="mt-2 font-medium">{p(run.recommendation.headline)}</p>}
      {run.state === 'failed' && <p className="mt-2 text-sev-red">{t('recommendationWithheld')}</p>}
      <button type="button" className="mt-1 text-[0.75rem] font-semibold text-se-blue hover:underline" onClick={() => showTeam(run.id)}>
        {t('expand')} →
      </button>
      <ScopeLine turn={turn} />
    </div>
  )
}

const TOOL_LABEL: Record<string, Bilingual> = {
  daily_report: L("Today's report", 'التقرير الحالي'),
  get_office: L('Office profile', 'ملف المكتب'),
  list_outage_events: L('Outage records', 'سجلات الانقطاع'),
  rank_offices: L('Office ranking', 'ترتيب المكاتب'),
  get_national_situation: L('National situation', 'الوضع الوطني'),
  get_incident_context: L('Incident context', 'سياق الحادثة'),
  trace_affected_network: L('Network trace', 'تتبع الشبكة'),
  assess_substation_condition: L('Asset condition', 'حالة الأصول'),
  calculate_customer_impact: L('Customer impact', 'أثر العملاء'),
  evaluate_restoration_options: L('Restoration options', 'خيارات الاستعادة'),
  validate_recommendation: L('Validation', 'التحقق'),
  get_substation: L('Substation profile', 'ملف المحطة'),
  lookup_prepared_analysis: L('Prepared analysis', 'تحليل معد'),
  list_substations: L('Substation list', 'قائمة المحطات'),
  get_transformer_telemetry: L('Transformer telemetry', 'قياسات المحول'),
  get_feeder: L('Feeder detail', 'تفاصيل المغذي'),
  list_incidents: L('Incident list', 'قائمة الحوادث'),
  compare_regions: L('Regional comparison', 'مقارنة المناطق'),
  get_event_timeline: L('Event timeline', 'تسلسل الأحداث'),
  what_if_second_trip: L('Second-trip scenario', 'سيناريو الفصل الثاني'),
  what_if_plan: L('Plan scenario', 'سيناريو الخطة'),
  list_facilities: L('Critical facilities', 'المرافق الحيوية'),
}

function ToolChips({ names, live }: { names: string[]; live?: boolean }) {
  const { p } = useT()
  if (!names.length) return null
  return (
    <div className="mb-2 flex flex-wrap gap-1.5" data-testid="tool-chips">
      {names.map((n, i) => (
        <span key={i} className={`inline-flex items-center gap-1 rounded-full bg-se-pale px-2 py-0.5 text-[0.7rem] font-medium text-se-blue ${live && i === names.length - 1 ? 'animate-pulse' : ''}`}>
          <Wrench size={11} />
          {TOOL_LABEL[n] ? p(TOOL_LABEL[n]) : n}
        </span>
      ))}
    </div>
  )
}

function SpeakButton({ text }: { text: string }) {
  const { locale } = useT()
  const [on, setOn] = useState(false)
  if (!canSpeak()) return null
  const toggle = () => {
    if (on) return stopSpeaking()
    setOn(true)
    void speak(text, locale).then(() => setOn(false))
  }
  return (
    <button type="button" onClick={toggle} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.72rem] font-semibold ${on ? 'bg-se-blue text-white' : 'text-se-blue hover:bg-se-pale'}`} data-testid="speak-answer" aria-pressed={on}>
      {on ? <Square size={11} /> : <Volume2 size={13} />}
      {on ? (locale === 'ar' ? 'إيقاف' : 'Stop') : locale === 'ar' ? 'استمع' : 'Listen'}
    </button>
  )
}

const andList = (names: string[], ar: boolean) => {
  if (names.length <= 1) return names.join('')
  return ar ? names.join(' و') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** The specialists working on one answer: live while they run, then a one-line summary. */
export function TeamStrip({ turn, large }: { turn: ChatTurn; large?: boolean }) {
  const { p, locale } = useT()
  const team = turn.team!
  const run = useApp((s) => (team.runId ? s.runs[team.runId] : undefined))
  const live = useApp((s) => s.liveSteps)
  const showTeam = useApp((s) => s.showTeam)
  const [open, setOpen] = useState(false)
  const ar = locale === 'ar'
  const stateOf = (id: AgentStepId) => (run ? (run.steps.find((x) => x.id === id)?.state ?? 'queued') : live.includes(id) ? 'running' : turn.answer ? 'completed' : 'queued')
  const working = run ? run.state === 'running' : !turn.answer
  const specialists = team.steps.filter((s) => s !== 'orchestrator')
  const whole = specialists.length >= 5
  const names = whole
    ? ar
      ? `الفريق كاملاً (${specialists.length} مختصين)`
      : `the full team (${specialists.length} specialists)`
    : andList((specialists.length ? specialists : team.steps).map((s) => p(stepLabel(s))), ar)
  const elapsed = run?.finishedAtMs ? ((run.finishedAtMs - run.startedAtMs) / 1000).toFixed(1) : undefined
  const activity = run?.steps.find((s) => s.state === 'running' && s.activity)?.activity
  const failed = run?.state === 'failed'
  const line = working
    ? ar
      ? `أستدعي ${names}…`
      : `Calling ${names}…`
    : failed
      ? ar
        ? 'لم يكمل الفريق كل الأدلة'
        : 'The team could not complete every check'
      : ar
        ? `عمل على هذا: ${names}`
        : `${whole ? 'The full team' : names} worked on this`
  const expanded = working || open
  return (
    <div className={`mb-3 rounded-2xl border border-se-line bg-se-surface/70 ${large ? 'px-4 py-3' : 'px-3 py-2'}`} data-testid="team-strip" data-state={working ? 'working' : failed ? 'failed' : 'done'} data-steps={team.steps.join(',')}>
      <div className="flex items-center gap-2">
        {!expanded && (
          <span className="flex -space-x-1.5 rtl:space-x-reverse">
            {team.steps.map((id) => (
              <RobotAvatar key={id} id={id} state={stateOf(id)} size={large ? 26 : 22} />
            ))}
          </span>
        )}
        <span className={`min-w-0 flex-1 truncate font-semibold text-se-navy ${large ? 'text-[0.9rem]' : 'text-[0.78rem]'}`} data-testid="plan-line">
          {working && <Loader2 size={14} className="me-1.5 inline animate-spin text-se-blue" aria-hidden />}
          {line}
          {elapsed && <span className="num ms-1.5 font-normal text-muted">· {elapsed} s</span>}
        </span>
        {!working && (
          <button type="button" onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-0.5 text-[0.75rem] font-semibold text-se-blue hover:underline" aria-expanded={open} data-testid="toggle-team">
            <ChevronDown size={14} className={open ? 'rotate-180' : ''} aria-hidden />
            {open ? (ar ? 'إخفاء' : 'Hide') : ar ? 'التفاصيل' : 'Details'}
          </button>
        )}
        {team.runId && (
          <button type="button" onClick={() => showTeam(team.runId)} className="text-[0.75rem] font-semibold text-se-blue hover:underline" data-testid="show-team">
            {ar ? 'عرض الفريق' : 'Show team'}
          </button>
        )}
      </div>
      {expanded && (
        <ul className={`mt-2.5 flex flex-wrap gap-x-4 gap-y-2`}>
          {team.steps.map((id) => {
            const st = stateOf(id)
            return (
              <li key={id} className="flex items-center gap-2" data-testid={`team-member-${id}`} data-state={st}>
                <RobotAvatar id={id} state={st} size={large ? 38 : 30} />
                <span className={`leading-tight ${large ? 'text-[0.8rem]' : 'text-[0.72rem]'}`}>
                  <span className="block font-semibold text-se-navy">{p(stepLabel(id))}</span>
                  <span className="text-muted">{st === 'running' ? (ar ? 'يعمل' : 'Working') : st === 'completed' ? (ar ? 'تم' : 'Done') : st === 'failed' ? (ar ? 'تعذر' : 'Failed') : ar ? 'بالانتظار' : 'Queued'}</span>
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {working && activity && (
        <p className="mt-2 truncate text-[0.75rem] text-muted" data-testid="team-activity">
          {p(activity)}
        </p>
      )}
    </div>
  )
}

const MAP_INTENTS: Intent[] = ['region_impact', 'customers', 'critical_facility', 'concern_now']
const ASSET_INTENTS: Intent[] = ['substation_status', 'cause', 'attention', 'second_trip']
const PLAN_INTENTS: Intent[] = ['compare_options', 'budget_change', 'demand_scenario', 'recommend', 'restoration_eta', 'other_option']

function InlineCards({ turn, latest }: { turn: ChatTurn; latest: boolean }) {
  const { p, locale } = useT()
  const ar = locale === 'ar'
  const intent = turn.answer!.intent
  const ssId = turn.scope.substationId
  const run = useApp((s) => (turn.team?.runId ? s.runs[turn.team.runId] : undefined) ?? (s.activeRunId ? s.runs[s.activeRunId] : undefined))
  const openReport = useApp((s) => s.openReport)
  const cards: ReactNode[] = []
  if (turn.answer!.layer) return null
  if (latest && MAP_INTENTS.includes(intent))
    cards.push(
      <div key="map" className="h-[17rem] overflow-hidden rounded-2xl border border-se-line" data-testid="inline-map">
        <GridMap compact />
      </div>,
    )
  if (ssId && ASSET_INTENTS.includes(intent))
    cards.push(
      <div key="tel" className="rounded-2xl border border-se-line bg-white p-3" data-testid="inline-telemetry">
        <TelemetryCharts substationId={ssId} />
      </div>,
    )
  const plan = run?.outputs.planning
  if (plan && PLAN_INTENTS.includes(intent))
    cards.push(
      <div key="plan" className="rounded-2xl border border-se-line bg-white p-4" data-testid="inline-plan">
        <div className="eyebrow">{ar ? 'ملخص الخطة' : 'Plan summary'}</div>
        <KeyValueList
          compact
          items={[
            { label: L('Options in plan', 'الخيارات في الخطة'), value: plan.plan.optionIds.join(' + ') || '—' },
            { label: L('Cost', 'التكلفة'), value: `SAR ${plan.plan.costSarM.toFixed(1)}M / ${plan.inputs.budgetSarM}M` },
            { label: L('Restored within window', 'المستعادون ضمن النافذة'), value: fmtInt(plan.plan.restoredInWindow) },
            { label: L('Still interrupted', 'ما زالوا منقطعين'), value: fmtInt(plan.plan.remainingInterrupted) },
          ]}
        />
      </div>,
    )
  const brief = run?.outputs.brief
  if (brief && (intent === 'brief' || intent === 'recommend'))
    cards.push(
      <div key="brief" className="flex items-start gap-3 rounded-2xl border border-se-line bg-white p-4" data-testid="inline-brief">
        <FileText size={20} className="mt-0.5 shrink-0 text-se-blue" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-se-navy">{p(brief.title)}</div>
          <p className="mt-1 line-clamp-2 text-[0.85rem] text-muted">{p(brief.recommendation)}</p>
        </div>
        <button type="button" className="btn btn-ghost !px-3 !py-1 !text-[0.78rem]" onClick={() => performExpertAction({ kind: 'open_brief', label: L('', '') })} data-testid="inline-open-brief">
          {ar ? 'فتح الملخص' : 'Open brief'}
        </button>
      </div>,
    )
  if (ssId && (ASSET_INTENTS.includes(intent) || intent === 'concern_now'))
    cards.push(
      <button key="report" type="button" className="btn btn-ghost self-start !text-[0.85rem]" onClick={() => openReport(ssId)} data-testid="inline-open-report">
        {ar ? 'فتح تقرير المحطة' : 'Open substation report'}
      </button>,
    )
  if (!cards.length) return null
  return <div className="mt-4 flex flex-col gap-3">{cards}</div>
}

const VISIBLE_POINTS = 3

function Points({ points, large }: { points: Bilingual[]; large?: boolean }) {
  const { p, locale } = useT()
  const [more, setMore] = useState(false)
  if (!points.length) return null
  const shown = more ? points : points.slice(0, VISIBLE_POINTS)
  return (
    <>
      <ul className={`mt-2 space-y-1 text-[#33476E] ${large ? 'text-[0.95rem]' : 'text-[0.82rem]'}`}>
        {shown.map((pt, i) => (
          <li key={i} className="flex gap-2">
            <span className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-se-blue" />
            <span>{p(pt)}</span>
          </li>
        ))}
      </ul>
      {points.length > VISIBLE_POINTS && (
        <button type="button" className="mt-1 text-[0.75rem] font-semibold text-se-blue hover:underline" onClick={() => setMore((v) => !v)} aria-expanded={more} data-testid="tell-me-more">
          {more ? (locale === 'ar' ? 'عرض أقل' : 'Show less') : locale === 'ar' ? `أخبرني المزيد (${points.length - VISIBLE_POINTS})` : `Tell me more (${points.length - VISIBLE_POINTS})`}
        </button>
      )}
    </>
  )
}

const CHART_COLORS = ['#0066CC', '#E08A00', '#1FBC8E', '#8A94A6']

function chartValue(v: unknown, unit: string) {
  const n = Number(v)
  const s = Math.abs(n) >= 100 ? Math.round(n).toLocaleString('en-US') : Number.isInteger(n) ? String(n) : n.toFixed(1)
  return unit === ' SAR M' ? `SAR ${s}M` : `${s}${unit}`
}

function ChartBlock({ chart, large }: { chart: AnswerChart; large?: boolean }) {
  const { p, locale } = useT()
  const ar = locale === 'ar'
  const rows = chart.x.map((x, i) => {
    const row: Record<string, string | number | null> = { x: p(x) }
    for (const s of chart.series) row[s.key] = s.values[i]
    return row
  })
  const right = chart.series.some((s) => s.axis === 'right')
  const horizontal = !!chart.horizontal
  const height = horizontal ? Math.max(160, rows.length * 30 + 40) : large ? 280 : 220
  const unitOf = (key: string) => chart.series.find((s) => s.key === key)?.unit ?? ''
  return (
    <figure className="mt-3 rounded-xl border border-se-line bg-white px-3 pb-2 pt-3" data-testid="answer-chart">
      <figcaption className="mb-1 text-[0.8rem] font-semibold text-ink" dir={ar ? 'rtl' : 'ltr'}>
        {p(chart.title)}
      </figcaption>
      <div style={{ height }} dir="ltr">
        <ResponsiveContainer>
          <ComposedChart data={rows} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 6, right: right ? 4 : 14, bottom: 0, left: horizontal ? 8 : -6 }}>
            <CartesianGrid stroke="#EEF1F6" vertical={horizontal} horizontal={!horizontal} />
            {horizontal ? (
              <>
                <XAxis type="number" tick={{ fontSize: 11, fill: '#5B6B8C' }} tickFormatter={(v) => chartValue(v, '')} />
                <YAxis type="category" dataKey="x" width={150} tick={{ fontSize: 11, fill: '#33415C' }} />
              </>
            ) : (
              <>
                <XAxis dataKey="x" tick={{ fontSize: 11, fill: '#5B6B8C' }} minTickGap={18} reversed={ar} />
                <YAxis yAxisId="left" orientation={ar ? 'right' : 'left'} tick={{ fontSize: 11, fill: '#5B6B8C' }} tickFormatter={(v) => chartValue(v, '')} width={52} domain={chart.kind === 'line' ? ['auto', 'auto'] : [0, 'auto']} />
                {right && <YAxis yAxisId="right" orientation={ar ? 'left' : 'right'} tick={{ fontSize: 11, fill: '#8A94A6' }} tickFormatter={(v) => chartValue(v, '')} width={56} />}
              </>
            )}
            <Tooltip formatter={(v, name, item) => [chartValue(v, unitOf(String(item.dataKey))), name]} />
            {chart.series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
            {!horizontal &&
              chart.refs?.map((r) => (
                <ReferenceLine key={r.value} yAxisId="left" y={r.value} stroke="#C0392B" strokeDasharray="5 4" label={{ value: `${p(r.label)} ${chartValue(r.value, unitOf(chart.series[0].key))}`, position: 'insideTopLeft', fontSize: 10, fill: '#9A2B1F' }} />
              ))}
            {chart.series.map((s, k) => {
              const kind = s.kind ?? chart.kind
              const axis = horizontal ? undefined : s.axis ?? 'left'
              return kind === 'bar' ? (
                <Bar key={s.key} dataKey={s.key} name={p(s.label)} yAxisId={axis} fill={CHART_COLORS[k % CHART_COLORS.length]} radius={horizontal ? [0, 4, 4, 0] : [3, 3, 0, 0]} maxBarSize={horizontal ? 18 : 28} isAnimationActive={false} />
              ) : (
                <Line key={s.key} dataKey={s.key} name={p(s.label)} yAxisId={axis} stroke={CHART_COLORS[k % CHART_COLORS.length]} strokeWidth={2.2} dot={rows.length <= 14} connectNulls isAnimationActive={false} />
              )
            })}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </figure>
  )
}

function AnswerParts({ parts, large }: { parts: ExpertAnswer[]; large?: boolean }) {
  const { p } = useT()
  return (
    <div className="mt-3 space-y-2" data-testid="answer-parts">
      {parts.map((part, i) => (
        <div key={i} className="rounded-xl border border-se-line bg-se-surface/60 px-3 py-2" data-testid="answer-part" data-intent={part.intent}>
          <div className="flex gap-2">
            <span className="num mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-se-blue text-[0.68rem] font-bold text-white">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <p className={`font-medium text-se-navy ${large ? 'text-[0.95rem]' : 'text-[0.85rem]'}`}>{p(part.conclusion)}</p>
              <Points points={part.points.slice(0, 2)} large={false} />
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

function FollowUps({ items, large }: { items: Bilingual[]; large?: boolean }) {
  const { p, locale } = useT()
  const busy = useApp((s) => s.expertBusy)
  return (
    <div className="mt-3" data-testid="follow-ups">
      <div className="mb-1 text-[0.7rem] font-semibold text-muted">{locale === 'ar' ? 'يمكنك أن تسأل أيضاً' : 'You could also ask'}</div>
      <div className="flex flex-wrap gap-1.5">
        {items.map((q, i) => (
          <button key={i} type="button" disabled={busy} onClick={() => void askExpert(p(q))} className={`rounded-full border border-se-blue/30 bg-se-pale/60 text-se-blue hover:bg-se-pale disabled:opacity-50 ${large ? 'px-3 py-1 text-[0.82rem]' : 'px-2.5 py-0.5 text-[0.74rem]'}`} data-testid="follow-up-chip">
            {p(q)}
          </button>
        ))}
      </div>
    </div>
  )
}

function HowIKnow({ how, team }: { how: NonNullable<ExpertAnswer['howIKnow']>; team?: AgentStepId[] }) {
  const { p, locale } = useT()
  const [open, setOpen] = useState(false)
  const ar = locale === 'ar'
  const specialists = (how.specialists.length ? how.specialists : (team ?? [])).filter((s) => s !== 'orchestrator')
  return (
    <div className="mt-3 text-[0.75rem]" data-testid="how-i-know" data-open={open}>
      <button type="button" onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-1 font-semibold text-muted hover:text-se-blue" aria-expanded={open} data-testid="how-i-know-toggle">
        <ChevronDown size={13} className={open ? 'rotate-180' : ''} aria-hidden />
        {ar ? 'كيف عرفت' : 'How I know'}
      </button>
      {open && (
        <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl bg-se-surface px-3 py-2 text-[#33476E]">
          {specialists.length > 0 && (
            <>
              <dt className="font-semibold">{ar ? 'المختصون' : 'Specialists'}</dt>
              <dd>{specialists.map((s) => p(stepLabel(s))).join(ar ? '، ' : ', ')}</dd>
            </>
          )}
          {how.tools.length > 0 && (
            <>
              <dt className="font-semibold">{ar ? 'الاستعلامات' : 'Queries'}</dt>
              <dd>{how.tools.map((n) => (TOOL_LABEL[n] ? p(TOOL_LABEL[n]) : n)).join(ar ? '، ' : ', ')}</dd>
            </>
          )}
          {how.evidence.length > 0 && (
            <>
              <dt className="font-semibold">{ar ? 'الأدلة' : 'Evidence'}</dt>
              <dd className="num" data-testid="how-i-know-evidence">{how.evidence.join(', ')}</dd>
            </>
          )}
          {how.notes.map((n, i) => (
            <dd key={i} className="col-span-2 text-muted">
              {p(n)}
            </dd>
          ))}
        </dl>
      )}
    </div>
  )
}

function ExpertTurn({ turn, large, latest }: { turn: ChatTurn; large?: boolean; latest: boolean }) {
  const { p, locale } = useT()
  const a = turn.answer
  const s = turn.stream
  const text = large ? 'text-[1.02rem]' : 'text-[0.9rem]'
  return (
    <div className="fade-up flex gap-3" data-testid={a ? 'expert-answer' : s ? 'expert-stream' : 'expert-pending'} data-intent={a?.intent} data-expert={turn.expertId}>
      <ExpertAvatar expertId={turn.expertId} size={large ? 40 : 32} />
      <div className={`min-w-0 flex-1 ${large ? '' : 'rounded-2xl rounded-ss-sm border border-se-line bg-white p-3.5 shadow-sm'} ${text} leading-relaxed`}>
        {large && <div className="mb-1 text-[0.82rem] font-semibold text-muted">{p(expertById(turn.expertId).persona)}</div>}
        {turn.team && turn.team.steps.length > 0 && <TeamStrip turn={turn} large={large} />}
        {!a && s && (
          <>
            <ToolChips names={s.tools} live />
            {s.text ? (
              <p className="stream-caret whitespace-pre-wrap font-medium text-se-navy">{s.text}</p>
            ) : (
              <p className="flex items-center gap-2 text-[0.82rem] text-muted">
                <Loader2 size={14} className="animate-spin" />
                {s.tools.length ? (locale === 'ar' ? 'يستعلم من البيانات المحكومة…' : 'Querying governed data…') : locale === 'ar' ? 'يحلل الخبير السياق…' : 'The expert is analysing the context…'}
              </p>
            )}
          </>
        )}
        {a && (
          <>
            {a.toolCalls && a.toolCalls.length > 0 && <ToolChips names={a.toolCalls.map((c) => c.name)} />}
            <p className="whitespace-pre-wrap font-medium text-se-navy" data-testid="answer-conclusion">
              {p(withLead(a))}
            </p>
            {a.parts ? <AnswerParts parts={a.parts} large={large} /> : <Points points={a.points} large={large} />}
            {a.chart && <ChartBlock chart={a.chart} large={large} />}
            {a.insight && (
              <div className="mt-3 flex gap-2 rounded-xl border border-[#F1E3B5] bg-[#FFF9E8] px-3 py-2 text-[0.82rem] text-[#5B4A12]" data-testid="expert-insight">
                <Lightbulb size={15} className="mt-0.5 shrink-0 text-[#B98900]" aria-hidden />
                <span>
                  <span className="block text-[0.68rem] font-semibold uppercase tracking-wide text-[#8A6A00]">{locale === 'ar' ? 'ملاحظة من اللقطة التشغيلية' : 'Observation from the snapshot'}</span>
                  {p(a.insight)}
                </span>
              </div>
            )}
            {a.metrics.length > 0 && (
              <div className="mt-3 rounded-xl bg-se-surface px-3 py-2">
                <KeyValueList items={a.metrics} compact />
              </div>
            )}
            {large && <InlineCards turn={turn} latest={latest} />}
            {a.actions.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {a.actions.map((ac, i) => (
                  <button key={i} type="button" className={`btn btn-ghost !px-3 !py-1 ${large ? '!text-[0.85rem]' : '!text-[0.78rem]'}`} onClick={() => performExpertAction(ac)} data-testid={`expert-action-${ac.kind}`}>
                    {ac.kind === 'ask' && <MessageCircleQuestion size={13} className="me-1 inline" aria-hidden />}
                    {p(ac.label)}
                  </button>
                ))}
              </div>
            )}
            {a.source === 'model' && a.grounding?.verified && (
              <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#E8F6EE] px-2.5 py-1 text-[0.72rem] font-semibold text-[#0F7B45]" data-testid="grounding-chip">
                <ShieldCheck size={13} />
                {locale === 'ar'
                  ? a.grounding.checked === 1
                    ? 'كل الأرقام مطابقة لنتيجة الأداة'
                    : `كل الأرقام مطابقة لـ ${a.grounding.checked} نتائج أدوات`
                  : `Every figure matched to ${a.grounding.checked === 1 ? 'the tool result' : `${a.grounding.checked} tool results`}`}
              </div>
            )}
            {large && latest && a.followUps && a.followUps.length > 0 && <FollowUps items={a.followUps} large={large} />}
            {a.howIKnow && <HowIKnow how={a.howIKnow} team={turn.team?.steps} />}
            <div className="flex items-end justify-between gap-2">
              <ScopeLine turn={turn} />
              <SpeakButton text={[p(withLead(a)), ...(a.parts ?? [a]).flatMap((x) => (a.parts ? [p(x.conclusion)] : x.points.slice(0, 3).map((y) => p(y)))), a.insight ? p(a.insight) : ''].filter(Boolean).join('. ')} />
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** Follow-ups offered by the most recent expert answer. */
export function useLastFollowUps(): Bilingual[] {
  return useApp((s) => {
    for (let i = s.chat.length - 1; i >= 0; i--) if (s.chat[i].role === 'expert') return s.chat[i].answer?.followUps ?? NONE
    return NONE
  })
}
const NONE: Bilingual[] = []

export function ChatThread({ large, welcome, className = '' }: { large?: boolean; welcome?: ReactNode; className?: string }) {
  const { p, locale } = useT()
  const chat = useApp((s) => s.chat)
  const busy = useApp((s) => s.expertBusy && s.busyExpertId === s.expertId)
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' })
  }, [chat, busy])
  const lastExpert = [...chat].reverse().find((t) => t.role === 'expert')?.id
  const waiting = busy && !chat.some((c) => c.role === 'expert' && !c.answer)
  return (
    <div ref={scroller} className={`scroll-thin min-h-0 flex-1 overflow-y-auto ${className}`} aria-live="polite" data-testid="chat-thread">
      <div className={large ? 'mx-auto w-full max-w-[56rem] space-y-6 px-6 py-8' : 'space-y-3 px-4 py-2'}>
        {!chat.some((t) => t.role !== 'note') && welcome}
        {chat.map((turn) =>
          turn.role === 'user' ? (
            <div key={turn.id} className="fade-up flex justify-end">
              <div className={`max-w-[85%] rounded-2xl rounded-se-sm bg-se-blue text-white ${large ? 'px-4 py-2.5 text-[1.02rem]' : 'px-3.5 py-2 text-[0.9rem]'}`} data-testid="user-turn">
                {turn.text}
              </div>
            </div>
          ) : turn.role === 'run' ? (
            <RunTurn key={turn.id} turn={turn} />
          ) : turn.role === 'note' ? (
            <div key={turn.id} className="fade-up flex items-center gap-3 text-[0.75rem] text-muted" data-testid="chat-note">
              <span className="h-px flex-1 bg-se-line" />
              {turn.note && p(turn.note)}
              <span className="h-px flex-1 bg-se-line" />
            </div>
          ) : (
            <ExpertTurn key={turn.id} turn={turn} large={large} latest={turn.id === lastExpert} />
          ),
        )}
        {waiting && (
          <div className="flex items-center gap-2 text-[0.82rem] text-muted">
            <Loader2 size={15} className="animate-spin" /> {locale === 'ar' ? 'يحلل الخبير السياق…' : 'The expert is analysing the context…'}
          </div>
        )}
      </div>
    </div>
  )
}

export function Composer({ large, prompts = [], placeholder }: { large?: boolean; prompts?: Bilingual[]; placeholder?: string }) {
  const { t, p, locale } = useT()
  const busy = useApp((s) => s.expertBusy)
  const [input, setInput] = useState('')
  const [listening, setListening] = useState(false)
  const stopListening = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => stopListening.current?.(), [])
  const submit = (q: string) => {
    if (!q.trim() || busy) return
    setInput('')
    void askExpert(q)
  }
  const toggleMic = () => {
    if (listening) return stopListening.current?.()
    stopSpeaking()
    setListening(true)
    stopListening.current = listen(
      locale,
      (text, final) => {
        setInput(text)
        if (final) submit(text)
      },
      () => setListening(false),
    )
  }
  const btn = large ? 'h-11 w-11' : 'h-8 w-8'
  return (
    <div className={large ? 'mx-auto w-full max-w-[56rem] px-6 pb-6 pt-2' : 'border-t border-se-line px-4 pb-4 pt-2'}>
      {prompts.length > 0 && (
        <div className={`scroll-thin -mx-1 mb-2 flex flex-wrap gap-1.5 overflow-y-auto px-1 ${large ? 'max-h-[5rem]' : 'max-h-[6.2rem]'}`} aria-label={t('suggested')}>
          {prompts.map((q, i) => (
            <button
              key={i}
              type="button"
              onClick={() => submit(p(q))}
              disabled={busy}
              className={`rounded-full border border-se-line bg-white text-[#33476E] hover:border-se-blue hover:text-se-blue disabled:opacity-50 ${large ? 'px-3 py-1.5 text-[0.85rem]' : 'px-2.5 py-1 text-[0.74rem]'}`}
              data-testid="prompt-chip"
            >
              {p(q)}
            </button>
          ))}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit(input)
        }}
        className={`flex items-center gap-2 border border-se-line focus-within:border-se-blue ${large ? 'rounded-[1.6rem] bg-white px-3 py-2.5 shadow-[0_10px_30px_-18px_rgb(0_31_94/0.35)]' : 'rounded-2xl bg-se-surface px-3 py-1.5'}`}
      >
        {canListen() && (
          <button
            type="button"
            onClick={toggleMic}
            disabled={busy}
            className={`relative flex ${btn} shrink-0 items-center justify-center rounded-full ${listening ? 'mic-live bg-sev-red text-white' : 'text-se-blue hover:bg-se-pale'} disabled:opacity-40`}
            aria-label={locale === 'ar' ? 'تحدث' : 'Speak'}
            aria-pressed={listening}
            data-testid="expert-mic"
          >
            <Mic size={large ? 20 : 16} />
          </button>
        )}
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={listening ? (locale === 'ar' ? 'أستمع…' : 'Listening…') : (placeholder ?? t('ask'))}
          className={`min-w-0 flex-1 bg-transparent !outline-none ${large ? 'py-2 text-[1.08rem]' : 'py-1.5 text-[0.92rem]'}`}
          aria-label={t('ask')}
          data-testid="expert-input"
        />
        <button type="submit" disabled={!input.trim() || busy} className={`flex ${btn} items-center justify-center rounded-full bg-se-blue text-white disabled:opacity-40`} aria-label={t('send')}>
          <ArrowUp size={large ? 20 : 16} />
        </button>
      </form>
    </div>
  )
}
