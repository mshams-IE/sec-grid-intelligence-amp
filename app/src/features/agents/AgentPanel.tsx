import { Background, Handle, Position, ReactFlow, useReactFlow, useStore, type Edge, type Node, type NodeProps } from '@xyflow/react'
import { Bot, Maximize2, Play, Square, Timer, X } from 'lucide-react'
import { memo, useEffect, useMemo, useState } from 'react'
import { SNAPSHOT } from '../../data/snapshot'
import type { AgentRun, AgentStepId, StepRun } from '../../domain/types'
import { runEstimateSeconds, STEP_DEPS, STEP_ORDER, STEP_TOOL, stepLabel } from '../../services/orchestrator'
import { cancelInvestigation, go, startInvestigation } from '../../app/controllers'
import { useT } from '../../app/i18n'
import { activeRun, useApp } from '../../app/store'
import { KeyValueList, STEP_STATE_STYLE, StepStateChip } from '../shared/ui'
import { ROBOT_STATUS, RobotAvatar } from './RobotAvatar'

const SHORT: Record<AgentStepId, { en: string; ar: string }> = {
  orchestrator: { en: 'Orchestrator', ar: 'المنسق' },
  topology: { en: 'Topology', ar: 'الطوبولوجيا' },
  diagnostics: { en: 'Diagnostics', ar: 'التشخيص' },
  customer: { en: 'Customers', ar: 'العملاء' },
  planning: { en: 'Planning', ar: 'التخطيط' },
  validation: { en: 'Validation', ar: 'التحقق' },
  briefing: { en: 'Briefing', ar: 'الإحاطة' },
}

type StepNodeData = { step: StepRun; label: string; tool: string; compact: boolean; rtl: boolean; selected: boolean; durationMs?: number }

const StepNode = memo(function StepNode({ data }: NodeProps<Node<StepNodeData>>) {
  const { step, label, tool, compact, rtl, selected, durationMs } = data
  const { p, locale } = useT()
  const st = STEP_STATE_STYLE[step.state]
  const live = useApp((s) => s.liveSteps.includes(step.id))
  const side = { in: rtl ? Position.Right : Position.Left, out: rtl ? Position.Left : Position.Right }
  const activity = step.state === 'running' && step.activity ? p(step.activity) : undefined
  return (
    <div
      className={`relative overflow-hidden rounded-2xl border-2 bg-white text-start shadow-sm transition-colors ${live ? 'agent-live' : ''} ${step.state === 'completed' ? 'robot-card-done' : ''}`}
      data-live={live || undefined}
      style={{ borderColor: selected ? '#001F5E' : step.state === 'queued' ? '#E6E9EF' : st.fg, width: compact ? 172 : 240, padding: compact ? '8px 10px' : '10px 12px' }}
      data-testid={`agent-node-${step.id}`}
      data-state={step.state}
    >
      <Handle id="top" type="target" position={compact ? Position.Top : side.in} />
      <Handle id="in" type="target" position={side.in} style={{ opacity: 0 }} />
      <div className="flex items-center gap-2">
        <RobotAvatar id={step.id} state={live && step.state === 'queued' ? 'running' : step.state} size={compact ? 40 : 50} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-se-navy" style={{ fontSize: compact ? 12.5 : 14.5 }}>
            {label}
          </div>
          <span className="mt-0.5 inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-px font-semibold" style={{ background: st.bg, color: st.fg, fontSize: compact ? 10 : 11 }} data-testid={`agent-status-${step.id}`}>
            {step.state === 'running' && <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: st.fg }} />}
            {ROBOT_STATUS[step.state][locale]}
            {durationMs !== undefined && step.state === 'completed' && <span className="num font-medium">· {(durationMs / 1000).toFixed(1)}s</span>}
          </span>
        </div>
      </div>
      <div className="mt-1.5 truncate text-muted" style={{ fontSize: compact ? 10.5 : 11.5, minHeight: compact ? 15 : 17 }} data-testid={`agent-activity-${step.id}`}>
        {activity ??
          (compact ? (
            step.state === 'completed' && step.summary ? p(step.summary) : ''
          ) : (
            <code dir="ltr">{tool}</code>
          ))}
      </div>
      {(step.state === 'running' || live) && <div className="running-bar absolute inset-x-0 bottom-0 h-1" />}
      <Handle id="bottom" type="source" position={compact ? Position.Bottom : side.out} />
      <Handle id="out" type="source" position={side.out} style={{ opacity: 0 }} />
    </div>
  )
})

const nodeTypes = { step: StepNode }

function layout(compact: boolean, rtl: boolean): Record<AgentStepId, { x: number; y: number }> {
  const m = rtl ? -1 : 1
  if (compact) {
    const dx = 196
    return {
      orchestrator: { x: 0, y: 0 },
      topology: { x: -dx * m, y: 118 },
      diagnostics: { x: 0, y: 118 },
      customer: { x: dx * m, y: 118 },
      planning: { x: -dx * m, y: 246 },
      validation: { x: 0, y: 246 },
      briefing: { x: dx * m, y: 246 },
    }
  }
  const col = (i: number) => (rtl ? (4 - i) * 300 : i * 300)
  return {
    orchestrator: { x: col(0), y: 150 },
    topology: { x: col(1), y: 0 },
    diagnostics: { x: col(1), y: 150 },
    customer: { x: col(1), y: 300 },
    planning: { x: col(2), y: 150 },
    validation: { x: col(3), y: 150 },
    briefing: { x: col(4), y: 150 },
  }
}

/** In the compact layout the last three steps run along one row and connect side to side. */
const SIDE_EDGES = new Set(['planning-validation', 'validation-briefing'])

function emptySteps(): StepRun[] {
  return STEP_ORDER.map((id) => ({ id, state: 'queued', dependsOn: STEP_DEPS[id], attempts: 0, toolCalls: [], assumptions: [] }))
}

function AgentGraph({ run, compact }: { run?: AgentRun; compact: boolean }) {
  const { p, locale } = useT()
  const selected = useApp((s) => s.selectedStep)
  const selectStep = useApp((s) => s.selectStep)
  const steps = run?.steps ?? emptySteps()
  const pos = layout(compact, locale === 'ar')
  const nodes: Node<StepNodeData>[] = steps.map((s) => ({
    id: s.id,
    type: 'step',
    position: pos[s.id],
    data: {
      step: s,
      label: p(compact ? SHORT[s.id] : stepLabel(s.id)),
      tool: STEP_TOOL[s.id],
      compact,
      rtl: locale === 'ar',
      selected: selected === s.id,
      durationMs: s.startedAtMs && s.finishedAtMs ? s.finishedAtMs - s.startedAtMs : undefined,
    },
    draggable: false,
    selectable: true,
  }))
  const edges: Edge[] = steps.flatMap((s) =>
    s.dependsOn.map((d) => {
      const src = steps.find((x) => x.id === d)!
      const active = s.state === 'running'
      const done = src.state === 'completed'
      return {
        id: `${d}-${s.id}`,
        source: d,
        target: s.id,
        animated: active,
        type: compact ? 'smoothstep' : 'default',
        ...(compact && SIDE_EDGES.has(`${d}-${s.id}`) ? { sourceHandle: 'out', targetHandle: 'in' } : { sourceHandle: 'bottom', targetHandle: 'top' }),
        style: { stroke: s.state === 'failed' || src.state === 'failed' ? '#D92D20' : done ? '#0066CC' : '#C9D3E3', strokeWidth: done ? 2 : 1.5 },
      }
    }),
  )
  return (
    <ReactFlow
      key={`${compact}-${locale}`}
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      fitView
      fitViewOptions={{ padding: compact ? 0.06 : 0.12 }}
      nodesDraggable={false}
      nodesConnectable={false}
      panOnDrag={!compact}
      zoomOnScroll={!compact}
      zoomOnPinch={!compact}
      zoomOnDoubleClick={false}
      preventScrolling={!compact}
      onNodeClick={(_, n) => selectStep(n.id as AgentStepId)}
    >
      <Background gap={18} size={1} color="#E6E9EF" />
      <AutoFit padding={compact ? 0.06 : 0.12} />
    </ReactFlow>
  )
}

/** Keep the whole team in view when the panel around the graph changes size. */
function AutoFit({ padding }: { padding: number }) {
  const { fitView } = useReactFlow()
  const el = useStore((s) => s.domNode)
  useEffect(() => {
    if (!el) return
    const ro = new ResizeObserver(() => void fitView({ padding }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el, fitView, padding])
  return null
}

function RunHeader({ run }: { run?: AgentRun }) {
  const { t, locale } = useT()
  const setExpanded = useApp((s) => s.setAgentExpanded)
  const expanded = useApp((s) => s.agentExpanded)
  const runState = run?.state
  const done = run?.steps.filter((s) => s.state === 'completed').length ?? 0
  return (
    <div className="flex items-center gap-2">
      <div className="me-auto min-w-0">
        <div className="flex items-center gap-2">
          <Bot size={18} className="text-se-blue" />
          <h2 className="truncate text-[1.02rem] font-semibold">{t('opsTeam')}</h2>
        </div>
        <div className="num truncate text-[0.72rem] text-muted" data-testid="run-meta">
          {run ? `${run.id} · ${done}/7 · ${run.scope.incidentId}` : locale === 'ar' ? 'جاهز' : 'Ready'}
          {runState && <span className="ms-1">· {STEP_STATE_STYLE[runState][locale]}</span>}
        </div>
      </div>
      {run?.state === 'running' ? (
        <button type="button" className="btn btn-ghost !px-3 !py-1.5 !text-[0.8rem]" onClick={cancelInvestigation} data-testid="cancel-run">
          <Square size={13} /> {t('cancel')}
        </button>
      ) : (
        <button type="button" className="btn btn-primary !px-3 !py-1.5 !text-[0.8rem]" onClick={() => startInvestigation()} data-testid="run-investigation">
          <Play size={13} /> {run ? (locale === 'ar' ? 'إعادة التشغيل' : 'Re-run') : t('runInvestigation')}
        </button>
      )}
      {!expanded && (
        <button type="button" className="btn btn-ghost !px-2.5 !py-1.5" onClick={() => setExpanded(true)} aria-label={t('expand')} title={t('expand')} data-testid="expand-agents">
          <Maximize2 size={14} />
        </button>
      )}
    </div>
  )
}

const PHASE: { steps: AgentStepId[]; label: { en: string; ar: string } }[] = [
  { steps: ['briefing'], label: { en: 'Executive briefing', ar: 'الإحاطة التنفيذية' } },
  { steps: ['validation'], label: { en: 'Validating the recommendation', ar: 'التحقق من التوصية' } },
  { steps: ['planning'], label: { en: 'Response planning', ar: 'تخطيط الاستجابة' } },
  { steps: ['topology', 'diagnostics', 'customer'], label: { en: 'Three specialists in parallel', ar: 'ثلاثة مختصين بالتوازي' } },
  { steps: ['orchestrator'], label: { en: 'Gathering context', ar: 'جمع السياق' } },
]

function useTicker(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [active])
  return now
}

const clock = (ms: number) => {
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function RunProgress({ run }: { run?: AgentRun }) {
  const { locale } = useT()
  const paceMs = useApp((s) => s.paceMs)
  const running = run?.state === 'running'
  const now = useTicker(running)
  if (!run) return null
  const elapsed = Math.max(0, (running ? now : (run.finishedAtMs ?? now)) - run.startedAtMs)
  const estimate = runEstimateSeconds(run) * paceMs
  const pct = run.state === 'completed' ? 100 : Math.min(97, estimate ? (elapsed / estimate) * 100 : 0)
  const active = run.steps.filter((s) => s.state === 'running').map((s) => s.id)
  const phase = running ? PHASE.find((ph) => ph.steps.some((x) => active.includes(x)))?.label : undefined
  const label = phase
    ? phase[locale]
    : run.state === 'completed'
      ? locale === 'ar' ? 'اكتمل التحقيق' : 'Investigation complete'
      : STEP_STATE_STYLE[run.state][locale]
  const color = run.state === 'failed' ? '#D92D20' : run.state === 'completed' ? '#0E8A66' : run.state === 'running' ? '#0066CC' : '#9A6200'
  return (
    <div className="rounded-xl bg-se-surface px-3 py-2" data-testid="run-progress" data-state={run.state}>
      <div className="flex items-center justify-between gap-2 text-[0.78rem]">
        <span className="truncate font-semibold" style={{ color }} data-testid="run-phase">
          {label}
        </span>
        <span className="num flex shrink-0 items-center gap-1 text-muted" data-testid="run-elapsed">
          <Timer size={13} />
          {clock(elapsed)}
          {running && <span className="opacity-70">/ ~{clock(estimate)}</span>}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
        <div className="h-full rounded-full transition-[width] duration-300 ease-linear" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  )
}

function RunBanner({ run }: { run?: AgentRun }) {
  const { t, p } = useT()
  if (!run) return null
  if (run.state === 'stale')
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl bg-sev-amber-soft px-3 py-2 text-[0.8rem] text-[#7a4d00]" data-testid="stale-banner">
        <span>{t('staleNotice')}</span>
        <button type="button" className="font-semibold underline" onClick={() => startInvestigation()}>
          {t('rerun')}
        </button>
      </div>
    )
  if (run.recommendation && run.state === 'completed')
    return (
      <div className="fade-up rounded-xl bg-[#E3F7F0] px-3 py-2 text-[0.82rem] text-[#0B5E47]" data-testid="recommendation-ready">
        <div className="font-semibold">{p(run.recommendation.headline)}</div>
        <div className="mt-1 flex gap-3 text-[0.78rem]">
          <button type="button" className="font-semibold underline" onClick={() => go('/planning')}>
            {t('navPlanning')}
          </button>
          <button type="button" className="font-semibold underline" onClick={() => go('/briefs')}>
            {t('navBriefs')}
          </button>
        </div>
      </div>
    )
  if (run.events.some((e) => e.type === 'recommendation.withheld'))
    return (
      <div className="rounded-xl bg-sev-red-soft px-3 py-2 text-[0.82rem] text-sev-red" data-testid="recommendation-withheld">
        <div className="font-semibold">{t('recommendationWithheld')}</div>
        <div>{p(run.events.find((e) => e.type === 'step.failed')?.message ?? run.events.find((e) => e.type === 'recommendation.withheld')!.message)}</div>
      </div>
    )
  return null
}

function StepDetail({ run, stepId, full }: { run?: AgentRun; stepId?: AgentStepId; full?: boolean }) {
  const { t, p, locale } = useT()
  const step = run?.steps.find((s) => s.id === stepId) ?? run?.steps.slice().reverse().find((s) => s.state === 'running' || s.state === 'completed' || s.state === 'failed')
  if (!run || !step) return <p className="text-[0.82rem] text-muted">{t('noRun')}</p>
  const call = step.toolCalls.at(-1)
  return (
    <div className="space-y-3 text-[0.85rem]" data-testid="step-detail">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-semibold">{p(stepLabel(step.id))}</div>
          <code className="text-[0.72rem] text-muted" dir="ltr">
            {STEP_TOOL[step.id]}()
          </code>
        </div>
        <StepStateChip state={step.state} />
      </div>
      {step.summary && <p className="leading-relaxed">{p(step.summary)}</p>}
      {step.error && <p className="rounded-lg bg-sev-red-soft px-3 py-2 text-sev-red">{p(step.error)}</p>}
      {step.note && <p className="text-muted">{p(step.note)}</p>}
      {call && call.findings.length > 0 && (
        <div>
          <div className="eyebrow mb-1">{t('findings')}</div>
          <KeyValueList items={full ? call.findings : call.findings.slice(0, 4)} compact />
        </div>
      )}
      {full && call && call.inputs.length > 0 && (
        <div>
          <div className="eyebrow mb-1">{t('inputs')}</div>
          <KeyValueList items={call.inputs} compact />
        </div>
      )}
      {full && step.assumptions.length > 0 && (
        <div>
          <div className="eyebrow mb-1">{t('assumptions')}</div>
          <ul className="list-disc space-y-0.5 ps-5 text-muted">
            {step.assumptions.map((a, i) => (
              <li key={i}>{p(a)}</li>
            ))}
          </ul>
        </div>
      )}
      {full && call && call.evidenceRefs.length > 0 && (
        <div>
          <div className="eyebrow mb-1">{t('evidence')}</div>
          <div className="flex flex-wrap gap-1">
            {call.evidenceRefs.slice(0, 10).map((e) => (
              <code key={e} className="rounded bg-se-surface px-1.5 py-0.5 text-[0.7rem]" dir="ltr">
                {e}
              </code>
            ))}
          </div>
        </div>
      )}
      {full && step.toolCalls.length > 0 && (
        <div className="text-[0.75rem] text-muted">
          {step.toolCalls.map((c, i) => (
            <div key={i} className="num">
              {locale === 'ar' ? 'محاولة' : 'attempt'} {c.attempt}: {c.error ? p(c.error) : 'ok'} · {c.finishedAtMs ? ((c.finishedAtMs - c.startedAtMs) / 1000).toFixed(1) : '…'}s
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function EventStream({ run, limit }: { run?: AgentRun; limit?: number }) {
  const { p } = useT()
  if (!run) return null
  const evs = run.events.slice().reverse().slice(0, limit)
  const color = (type: string) => (type.includes('failed') || type.includes('withheld') ? '#D92D20' : type.includes('ready') || type === 'run.completed' ? '#0E8A66' : type.includes('stale') || type.includes('retry') || type.includes('cancel') || type.includes('blocked') ? '#9A6200' : '#5B6B8C')
  return (
    <ol className="space-y-1 text-[0.75rem]" data-testid="event-stream">
      {evs.map((e, i) => (
        <li key={i} className="flex gap-2">
          <span className="num w-12 shrink-0 text-muted">+{((e.atMs - run.startedAtMs) / 1000).toFixed(1)}s</span>
          <code className="w-36 shrink-0 truncate" style={{ color: color(e.type) }} dir="ltr">
            {e.type}
          </code>
          <span className="truncate">{p(e.message)}</span>
        </li>
      ))}
    </ol>
  )
}

export function AgentDock({ fill, embedded }: { fill?: boolean; embedded?: boolean }) {
  const run = useApp(activeRun)
  const selected = useApp((s) => s.selectedStep)
  return (
    <section className={`flex flex-col gap-2 p-4 ${embedded ? 'min-h-0 flex-1' : `border-b border-se-line ${fill ? 'min-h-0 flex-1' : 'h-[52%] shrink-0'}`}`} data-testid="agent-dock">
      <RunHeader run={run} />
      <RunProgress run={run} />
      <div className={`relative flex-1 rounded-xl border border-se-line bg-se-surface/60 ${embedded ? 'min-h-[18rem]' : 'min-h-[11rem]'}`}>
        <AgentGraph run={run} compact />
      </div>
      <RunBanner run={run} />
      {(!embedded || selected) && (
        <div className="scroll-thin max-h-[7.5rem] overflow-y-auto">
          <StepDetail run={run} stepId={selected} />
        </div>
      )}
    </section>
  )
}

export function AgentExpanded() {
  const { t, p, locale } = useT()
  const run = useApp((s) => (s.viewRunId ? s.runs[s.viewRunId] : undefined) ?? activeRun(s))
  const selected = useApp((s) => s.selectedStep)
  const setExpanded = useApp((s) => s.setAgentExpanded)
  const failure = useApp((s) => s.failure)
  const setFailure = useApp((s) => s.setFailure)
  const scopeLine = useMemo(() => {
    if (!run) return ''
    const ss = SNAPSHOT.substations.find((s) => s.id === run.scope.substationId)
    return `${ss ? p(ss.name) : ''} · ${run.scope.incidentId} · SAR ${run.scope.budgetSarM}M · ${run.scope.windowHours} h · +${run.scope.demandGrowthPct}%`
  }, [run, p])
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-se-surface/95 p-6 backdrop-blur-sm" role="dialog" aria-modal="true" data-testid="agents-expanded">
      <div className="card flex min-h-0 flex-1 flex-col p-5">
        <div className="mb-3 flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <RunHeader run={run} />
            <div className="num mt-1 text-[0.8rem] text-muted">{scopeLine}</div>
            <div className="mt-2 max-w-[40rem]">
              <RunProgress run={run} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-[0.8rem] text-muted">
            {t('injectFailure')}
            <select
              className="rounded-lg border border-se-line bg-white px-2 py-1 text-ink"
              value={failure ? `${failure.stepId}:${failure.mode}` : ''}
              onChange={(e) => {
                const v = e.target.value
                if (!v) return setFailure(undefined)
                const [stepId, mode] = v.split(':') as [AgentStepId, 'transient' | 'permanent']
                setFailure({ stepId, mode })
              }}
              data-testid="failure-select"
            >
              <option value="">{t('none')}</option>
              {(['topology', 'diagnostics', 'customer', 'planning'] as AgentStepId[]).flatMap((s) =>
                (['transient', 'permanent'] as const).map((m) => (
                  <option key={`${s}:${m}`} value={`${s}:${m}`}>
                    {p(stepLabel(s))} · {t(m)}
                  </option>
                )),
              )}
            </select>
          </label>
          <button type="button" className="btn btn-ghost" onClick={() => setExpanded(false)} data-testid="close-agents">
            <X size={16} /> {t('collapse')}
          </button>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-[1fr_26rem] gap-5">
          <div className="flex min-h-0 flex-col gap-3">
            <div className="relative min-h-0 flex-1 rounded-xl border border-se-line bg-se-surface/60">
              <AgentGraph run={run} compact={false} />
            </div>
            <RunBanner run={run} />
            <div className="scroll-thin h-44 overflow-y-auto rounded-xl border border-se-line p-3">
              <div className="eyebrow mb-2">{t('events')}</div>
              <EventStream run={run} />
            </div>
          </div>
          <div className="scroll-thin min-h-0 overflow-y-auto rounded-xl border border-se-line p-4" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
            <StepDetail run={run} stepId={selected} full />
            {run?.recommendation && (
              <div className="mt-4 border-t border-se-line pt-3 text-[0.82rem]">
                <div className="eyebrow mb-1">{t('recommendation')}</div>
                <div className="font-semibold">{p(run.recommendation.headline)}</div>
                <div className="mt-1 text-muted">{p(run.recommendation.narrative)}</div>
                {run.recommendation.unresolved.length > 0 && (
                  <ul className="mt-2 list-disc space-y-0.5 ps-5 text-[#7a4d00]">
                    {run.recommendation.unresolved.map((u, i) => (
                      <li key={i}>{p(u)}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
