import { Handle, Position, ReactFlow, type Edge, type Node, type NodeProps, type ReactFlowInstance } from '@xyflow/react'
import {
  Activity, AlertTriangle, BookOpen, Bot, Building2, CheckCircle2, Cloud, Cog, Database, FileText, Gauge, Layers, MapIcon, MessageSquare,
  Pause, Play, RadioTower, Route, Server, ShieldCheck, Sparkles, Sun, Table2, Waypoints, Workflow, Wrench, X, Zap,
} from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useT } from '../app/i18n'
import { CountUp } from '../features/shared/CountUp'
import { activeRun, useApp } from '../app/store'
import { go } from '../app/controllers'
import type { Bilingual } from '../domain/types'
import { SUGGESTED_PROMPTS } from '../services/expert'
import {
  COMPONENTS, DEPLOYMENT, FLOWS, FLOW_COLOR, FLOW_LABEL, LANES, LANE_H, LANE_W, NODE_W, SDX_Y, STATUS_LABEL, TOTAL_W, VALUES, laneX,
  type ArchComponent, type Deployment, type FlowKind,
} from '../features/architecture/archModel'
import { FlowEdge, type FlowEdgeData } from '../features/architecture/FlowEdge'
import { incidentTrace, lineageChain, questionTrace, type Trace } from '../features/architecture/traces'
import { prefersReducedMotion } from '../features/shared/motion'
import { PageHeader } from './OverviewPage'

const ICONS: Record<string, typeof Bot> = {
  radio: RadioTower, alert: AlertTriangle, map: MapIcon, gauge: Gauge, wrench: Wrench, sun: Sun, workflow: Workflow, layers: Layers, zap: Zap,
  cog: Cog, database: Database, table: Table2, sparkles: Sparkles, bot: Bot, activity: Activity, book: BookOpen, message: MessageSquare,
  file: FileText, shield: ShieldCheck,
}

type CompData = { c: ArchComponent; rtl: boolean; locale: 'en' | 'ar'; lit: boolean; done: boolean; dim: boolean; selected: boolean }
type LaneData = { title: string; family: string; place: 'private' | 'public' | 'site'; locale: 'en' | 'ar'; index: number }

const PLACE: Record<'private' | 'public' | 'site', { icon: typeof Server; label: Bilingual; color: string; bg: string }> = {
  private: { icon: Server, label: { en: 'Private cloud · in-Kingdom', ar: 'سحابة خاصة · داخل المملكة' }, color: '#001F5E', bg: '#E6F2FF' },
  public: { icon: Cloud, label: { en: 'Public cloud region · in-Kingdom', ar: 'منطقة سحابة عامة · داخل المملكة' }, color: '#0B5E47', bg: '#E3F7F0' },
  site: { icon: Building2, label: { en: 'Operational systems', ar: 'الأنظمة التشغيلية' }, color: '#5B6B8C', bg: '#F5F6F9' },
}

const CompNode = memo(function CompNode({ data }: NodeProps<Node<CompData>>) {
  const { c, rtl, locale, lit, done, dim, selected } = data
  const Icon = ICONS[c.icon] ?? Bot
  const isSdx = c.lane === 'sdx'
  const target = c.status === 'target'
  return (
    <div
      className={`arch-node relative flex items-center gap-3 rounded-2xl bg-white px-3.5 py-2.5 text-start shadow-sm ${lit ? 'arch-lit' : ''}`}
      style={{
        width: isSdx ? TOTAL_W - 40 : NODE_W,
        border: `2px ${target ? 'dashed' : 'solid'} ${selected || lit ? '#0066CC' : '#E6E9EF'}`,
        opacity: dim ? 0.32 : 1,
        transform: lit ? 'scale(1.06)' : 'scale(1)',
        transition: 'opacity 400ms, transform 400ms, border-color 300ms, box-shadow 300ms',
        cursor: 'pointer',
        direction: locale === 'ar' ? 'rtl' : 'ltr',
        justifyContent: isSdx ? 'center' : undefined,
      }}
      data-testid={`arch-node-${c.id}`}
      data-lit={lit}
    >
      <Handle id="in" type="target" position={rtl ? Position.Right : Position.Left} />
      <Handle id="top" type="target" position={Position.Bottom} style={{ opacity: 0 }} />
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
        style={{ background: lit ? '#0066CC' : c.status === 'inBuild' ? '#E3F7F0' : isSdx ? '#001F5E' : '#E6F2FF', color: lit ? '#fff' : c.status === 'inBuild' ? '#0E8A66' : isSdx ? '#fff' : '#0066CC', transition: 'background 300ms' }}
      >
        {done && !lit ? <CheckCircle2 size={20} /> : <Icon size={20} />}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[11.5px] font-semibold uppercase tracking-wide text-muted" dir="ltr" style={{ textAlign: locale === 'ar' ? 'right' : 'left' }}>
          {c.tag}
        </span>
        <span className="block text-[15px] font-semibold leading-tight text-se-navy">{c.name[locale]}</span>
      </span>
      <Handle id="out" type="source" position={rtl ? Position.Left : Position.Right} />
      <Handle id="bottom" type="source" position={Position.Top} style={{ opacity: 0 }} />
    </div>
  )
})

const LaneNode = memo(function LaneNode({ data }: NodeProps<Node<LaneData>>) {
  const place = PLACE[data.place]
  const Icon = place.icon
  return (
    <div
      className="arch-lane rounded-[22px] border border-se-line"
      style={{ width: LANE_W, height: LANE_H, background: 'linear-gradient(180deg, #FFFFFF 0%, #F7F9FC 100%)', animationDelay: `${data.index * 110}ms`, direction: data.locale === 'ar' ? 'rtl' : 'ltr' }}
    >
      <div className="px-4 pt-3">
        <div className="text-[12px] font-semibold text-se-blue" dir="ltr" style={{ textAlign: data.locale === 'ar' ? 'right' : 'left' }}>
          {data.family || '\u00a0'}
        </div>
        <div className="text-[15px] font-semibold leading-tight text-se-navy">{data.title}</div>
      </div>
      <div className="absolute inset-x-3 bottom-3 flex items-center justify-center gap-1.5 rounded-full px-2 py-1.5 text-[13px] font-semibold" style={{ background: place.bg, color: place.color, transition: 'background 400ms, color 400ms' }} data-testid="lane-place">
        <Icon size={15} /> {place.label[data.locale]}
      </div>
    </div>
  )
})

const nodeTypes = { comp: CompNode, lane: LaneNode }
const edgeTypes = { flow: FlowEdge }

function Legend({ locale }: { locale: 'en' | 'ar' }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 px-1 text-[0.8rem] text-[#33476E]">
      {(Object.keys(FLOW_LABEL) as FlowKind[]).map((k) => (
        <span key={k} className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: FLOW_COLOR[k] }} />
          {FLOW_LABEL[k][locale]}
        </span>
      ))}
      <span className="flex items-center gap-1.5 text-muted">
        <span className="inline-block h-3 w-5 rounded border-2 border-dashed border-se-line" />
        {STATUS_LABEL.target[locale]}
      </span>
      <span className="flex items-center gap-1.5 text-muted">
        <span className="inline-block h-3 w-3 rounded bg-[#E3F7F0] ring-1 ring-[#0E8A66]/40" />
        {STATUS_LABEL.inBuild[locale]}
      </span>
    </div>
  )
}

function ModelConnection() {
  const { locale } = useT()
  const mode = useApp((s) => s.expertMode)
  return (
    <div className="rounded-xl border border-se-line bg-se-surface px-3 py-2 text-[0.82rem]" data-testid="arch-model">
      {mode.kind === 'model' ? (
        <>
          <div className="eyebrow mb-0.5">{locale === 'ar' ? 'النموذج المتصل' : 'Connected model'}</div>
          <code dir="ltr" className="font-semibold text-se-navy">{mode.model}</code>
        </>
      ) : locale === 'ar' ? (
        'يعمل الخبير في هذا الإصدار بمحرك تحليل محلي؛ يتصل بنقطة استدلال متوافقة مع OpenAI عند ضبطها.'
      ) : (
        'In this build the expert runs on the local analysis engine; it connects to an OpenAI-compatible inference endpoint when one is configured.'
      )}
    </div>
  )
}

function Drawer({ c, onClose, onLineage }: { c: ArchComponent; onClose: () => void; onLineage: () => void }) {
  const { p, locale } = useT()
  const clockMs = useApp((s) => s.clockMs)
  const chain = useMemo(() => (c.id === 'sdx' ? lineageChain(clockMs) : []), [c.id, clockMs])
  const Icon = ICONS[c.icon] ?? Bot
  return (
    <div className="card fade-up flex max-h-full min-h-0 w-full flex-col p-5" data-testid="arch-drawer">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-se-pale text-se-blue">
          <Icon size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[0.74rem] font-semibold uppercase tracking-wide text-muted" dir="ltr" style={{ textAlign: locale === 'ar' ? 'right' : 'left' }}>
            {c.product}
          </div>
          <div className="text-[1.15rem] font-semibold leading-tight text-se-navy">{p(c.name)}</div>
        </div>
        <button type="button" onClick={onClose} className="rounded-full p-1 text-muted hover:bg-se-surface" aria-label="close">
          <X size={18} />
        </button>
      </div>
      <span className={`chip mt-3 self-start ${c.status === 'inBuild' ? 'bg-[#E3F7F0] text-[#0B5E47]' : c.status === 'target' ? 'bg-se-surface text-muted' : 'bg-se-pale text-se-navy'}`} data-testid="arch-status">
        {p(STATUS_LABEL[c.status])}
      </span>
      <div className="scroll-thin mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto text-[0.9rem] leading-relaxed">
        <p className="text-ink">{p(c.role)}</p>
        {(c.id === 'inference' || c.id === 'expert') && <ModelConnection />}
        <div>
          <div className="eyebrow mb-1">{locale === 'ar' ? 'في هذا الحل' : 'In this solution'}</div>
          <p>{p(c.inSolution)}</p>
        </div>
        <div>
          <div className="eyebrow mb-1">{locale === 'ar' ? 'البيانات' : 'Data'}</div>
          <div className="flex flex-wrap gap-1.5">
            {c.data.map((d, i) => (
              <code key={i} className="rounded-md bg-se-surface px-2 py-0.5 text-[0.78rem] text-se-navy">
                {p(d)}
              </code>
            ))}
          </div>
        </div>
        {c.status === 'target' && (
          <p className="rounded-xl bg-se-surface px-3 py-2 text-[0.8rem] text-muted">
            {locale === 'ar'
              ? 'هذا الإصدار يعمل على لقطة تشغيل مرجعية وليس متصلاً بهذا النظام بعد.'
              : 'This build runs on a reference operating snapshot and is not yet connected to this system.'}
          </p>
        )}
        {c.id === 'sdx' && (
          <div data-testid="lineage">
            <div className="eyebrow mb-1.5">{locale === 'ar' ? 'تتبع أصل رقم' : 'Lineage of one figure'}</div>
            <ol className="relative space-y-2 border-s-2 border-se-line ps-4">
              {chain.map((l, i) => (
                <li key={i} className="relative">
                  <span className="absolute -start-[1.42rem] top-1.5 h-2.5 w-2.5 rounded-full bg-se-blue ring-4 ring-white" />
                  <div className="font-semibold text-se-navy">{p(l.label)}</div>
                  <div className="text-[0.8rem] text-muted">{p(l.detail)}</div>
                </li>
              ))}
            </ol>
            <button type="button" className="btn btn-ghost mt-3 !py-1.5 !text-[0.82rem]" onClick={onLineage} data-testid="play-lineage">
              <Route size={15} /> {locale === 'ar' ? 'عرض المسار على المخطط' : 'Show the path on the diagram'}
            </button>
          </div>
        )}
      </div>
      {c.powers && (
        <button type="button" className="btn btn-primary mt-4 self-start" onClick={() => go(c.powers!.route)} data-testid="arch-open-screen">
          {locale === 'ar' ? 'افتح' : 'Open'} {p(c.powers.label)}
        </button>
      )}
    </div>
  )
}

function lineageTrace(clockMs: number): Trace {
  const chain = lineageChain(clockMs)
  return {
    id: 'question',
    title: { en: 'Lineage of one figure', ar: 'تتبع أصل رقم' },
    hops: chain.map((l) => ({ nodes: [l.node, 'sdx'], edges: [], title: l.label, detail: l.detail, ms: 1200 })),
  }
}

export function ArchitecturePage() {
  const { p, locale } = useT()
  const rtl = locale === 'ar'
  const run = useApp(activeRun)
  const clockMs = useApp((s) => s.clockMs)
  const deployment = useApp((s) => s.archDeployment)
  const setDeployment = useApp((s) => s.setArchDeployment)
  const traceRequest = useApp((s) => s.archTraceRequest)
  const [flowOn, setFlowOn] = useState(() => !prefersReducedMotion())
  const [selected, setSelected] = useState<string | undefined>()
  const [trace, setTrace] = useState<Trace | null>(null)
  const [hop, setHop] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const [finale, setFinale] = useState(false)
  const [question, setQuestion] = useState(0)
  const inst = useRef<ReactFlowInstance<Node, Edge<FlowEdgeData>> | null>(null)
  const box = useRef<HTMLDivElement>(null)

  const start = (t: Trace) => {
    setSelected(undefined)
    setFinale(false)
    setTrace(t)
    setHop(0)
    setPlaying(true)
  }
  const stop = () => {
    setTrace(null)
    setHop(-1)
    setPlaying(false)
    setFinale(false)
  }

  useEffect(() => {
    if (!traceRequest) return
    if (traceRequest.kind === 'incident') start(incidentTrace())
    useApp.setState({ archTraceRequest: undefined })
  }, [traceRequest])

  useEffect(() => {
    if (!trace || !playing || hop < 0) return
    const h = trace.hops[hop]
    const id = setTimeout(() => {
      if (hop >= trace.hops.length - 1) {
        setPlaying(false)
        if (trace.finale) setFinale(true)
      } else setHop(hop + 1)
    }, prefersReducedMotion() ? Math.min(900, h.ms) : h.ms)
    return () => clearTimeout(id)
  }, [trace, hop, playing])

  useEffect(() => {
    if (!box.current) return
    const ro = new ResizeObserver(() => inst.current?.fitView({ padding: 0.03, duration: 0 }))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])

  const lit = useMemo(() => new Set(trace && hop >= 0 ? trace.hops[hop].nodes : []), [trace, hop])
  const litEdges = useMemo(() => new Set(trace && hop >= 0 ? trace.hops[hop].edges : []), [trace, hop])
  const done = useMemo(() => new Set(trace ? trace.hops.slice(0, Math.max(0, hop)).flatMap((h) => h.nodes) : []), [trace, hop])
  const tracing = !!trace && hop >= 0
  const lanesPlace = DEPLOYMENT[deployment].lanes

  const nodes: Node[] = useMemo(() => {
    const lanes: Node<LaneData>[] = LANES.map((l) => ({
      id: `lane-${l.id}`,
      type: 'lane',
      position: { x: laneX(l.index, rtl), y: 0 },
      data: { title: p(l.title), family: l.family, place: lanesPlace[l.id], locale, index: l.index },
      draggable: false,
      selectable: false,
      zIndex: 0,
    }))
    const comps: Node<CompData>[] = COMPONENTS.map((c) => {
      const lane = LANES.find((l) => l.id === c.lane)
      return {
        id: c.id,
        type: 'comp',
        position: c.lane === 'sdx' ? { x: 20, y: SDX_Y } : { x: laneX(lane!.index, rtl) + (LANE_W - NODE_W) / 2, y: c.y + 30 },
        data: { c, rtl, locale, lit: lit.has(c.id), done: done.has(c.id), dim: tracing && !lit.has(c.id) && !done.has(c.id), selected: selected === c.id },
        draggable: false,
        zIndex: 2,
      }
    })
    return [...lanes, ...comps]
  }, [rtl, locale, p, lanesPlace, lit, done, tracing, selected])

  const edges: Edge<FlowEdgeData>[] = useMemo(
    () =>
      FLOWS.map((f) => ({
        id: f.id,
        source: f.source,
        target: f.target,
        sourceHandle: f.kind === 'governance' ? 'bottom' : 'out',
        targetHandle: f.kind === 'governance' ? 'top' : 'in',
        type: 'flow',
        zIndex: 1,
        data: { kind: f.kind, bidirectional: f.bidirectional, active: litEdges.has(f.id), dim: tracing && !litEdges.has(f.id), animate: flowOn },
      })),
    [litEdges, tracing, flowOn],
  )

  const selectedComp = COMPONENTS.find((c) => c.id === selected)
  const prompts = SUGGESTED_PROMPTS.slice(0, 6)

  return (
    <div className="flex min-h-full flex-col gap-4 p-6" data-testid="page-architecture">
      <PageHeader
        title={locale === 'ar' ? 'البنية التقنية' : 'Technology Architecture'}
        subtitle={locale === 'ar' ? 'من القاطع في المحطة إلى إجابة الخبير — على منصة Cloudera من البداية إلى النهاية' : 'From the substation breaker to the expert’s answer — on Cloudera, end to end'}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="seg" role="group" aria-label="deployment">
            {(Object.keys(DEPLOYMENT) as Deployment[]).map((d) => (
              <button key={d} type="button" aria-pressed={deployment === d} onClick={() => setDeployment(d)} data-testid={`arch-deploy-${d}`}>
                {p(DEPLOYMENT[d].title)}
              </button>
            ))}
          </div>
          <button type="button" className={`btn !px-3 ${flowOn ? 'btn-ghost' : 'btn-primary'}`} onClick={() => setFlowOn(!flowOn)} aria-pressed={flowOn} data-testid="arch-flow-toggle" title={locale === 'ar' ? 'حركة البيانات' : 'Data flow'}>
            {flowOn ? <Pause size={16} /> : <Play size={16} />}
            <span className="text-[0.82rem]">{locale === 'ar' ? 'حركة البيانات' : 'Data flow'}</span>
          </button>
        </div>
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2" data-testid="arch-controls">
        <button type="button" className="btn btn-primary" onClick={() => start(incidentTrace())} data-testid="trace-incident">
          <Zap size={16} /> {locale === 'ar' ? 'تتبع حادث 13:05' : 'Trace the 13:05 incident'}
        </button>
        <div className="flex items-center gap-1.5 rounded-full border border-se-line bg-white p-1 ps-3">
          <Waypoints size={16} className="text-se-blue" />
          <select className="max-w-[22rem] bg-transparent text-[0.88rem] outline-none" value={question} onChange={(e) => setQuestion(Number(e.target.value))} aria-label="question to trace" data-testid="trace-question-select">
            {prompts.map((q, i) => (
              <option key={i} value={i}>
                {p(q)}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-primary !py-1.5" onClick={() => start(questionTrace(p(prompts[question]), run))} data-testid="trace-question">
            {locale === 'ar' ? 'تتبع السؤال' : 'Trace question'}
          </button>
        </div>
        <p className="ms-auto max-w-[38rem] text-[0.82rem] text-muted" data-testid="deployment-note">
          {p(DEPLOYMENT[deployment].note)}
        </p>
      </div>

      <div className={`grid min-h-0 gap-4 transition-[grid-template-columns] duration-500 ${selectedComp || trace ? 'xl:grid-cols-[minmax(0,1fr)_24rem]' : 'xl:grid-cols-[minmax(0,1fr)_0rem]'}`}>
      <div ref={box} className="card relative h-[max(34rem,calc(100vh-22rem))] overflow-hidden !rounded-[22px] bg-[radial-gradient(circle_at_30%_20%,#F2F7FD,transparent_60%)]" dir="ltr">
        <ReactFlow
          key={`${rtl}`}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onInit={(i) => {
            inst.current = i
            i.fitView({ padding: 0.03 })
          }}
          fitView
          fitViewOptions={{ padding: 0.03 }}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          panOnDrag={false}
          zoomOnScroll={false}
          zoomOnPinch={false}
          zoomOnDoubleClick={false}
          preventScrolling={false}
          onNodeClick={(_, n) => {
            if (n.type !== 'comp') return
            stop()
            setSelected(n.id)
          }}
          minZoom={0.2}
        />
      </div>
        <div className="flex min-h-0 flex-col xl:h-[max(34rem,calc(100vh-22rem))]">
          {selectedComp && <Drawer c={selectedComp} onClose={() => setSelected(undefined)} onLineage={() => start(lineageTrace(clockMs))} />}
          {trace && (
            <div className="card fade-up scroll-thin max-h-full w-full overflow-y-auto p-4" data-testid="trace-log">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="font-semibold text-se-navy">{p(trace.title)}</div>
                <div className="flex items-center gap-1">
                  <button type="button" className="rounded-full p-1.5 text-muted hover:bg-se-surface" onClick={() => (hop >= trace.hops.length - 1 && !playing ? start(trace) : setPlaying(!playing))} aria-label={playing ? 'pause' : 'play'} data-testid="trace-play">
                    {playing ? <Pause size={16} /> : <Play size={16} />}
                  </button>
                  <button type="button" className="rounded-full p-1.5 text-muted hover:bg-se-surface" onClick={stop} aria-label="close" data-testid="trace-close">
                    <X size={16} />
                  </button>
                </div>
              </div>
              <ol className="space-y-1.5">
                {trace.hops.map((h, i) => (
                  <li
                    key={i}
                    className={`rounded-xl px-3 py-2 transition-colors ${i === hop ? 'bg-se-pale' : ''} ${i > hop ? 'opacity-40' : ''}`}
                    data-testid={`trace-hop-${i}`}
                    data-state={i < hop ? 'done' : i === hop ? 'active' : 'pending'}
                  >
                    <div className="flex items-center gap-2 text-[0.86rem] font-semibold text-se-navy">
                      <span className={`num flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[0.68rem] ${i <= hop ? 'bg-se-blue text-white' : 'bg-se-surface text-muted'}`}>{i + 1}</span>
                      <span className="min-w-0 flex-1">{p(h.title)}</span>
                      {h.measuredMs !== undefined && i <= hop && <span className="num text-[0.7rem] font-medium text-muted">{(h.measuredMs / 1000).toFixed(1)}s</span>}
                    </div>
                    {i === hop && (
                      <div className="fade-up mt-1 ps-7 text-[0.8rem] leading-snug text-[#33476E]">
                        {p(h.detail)}
                        {h.code && (
                          <code className="mt-1 block truncate rounded bg-white px-1.5 py-0.5 text-[0.72rem] text-se-blue" dir="ltr">
                            {h.code}
                          </code>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
              {finale && trace.finale && (
                <div className="fade-up mt-3 rounded-2xl bg-se-navy px-4 py-3 text-white" data-testid="trace-finale">
                  <div className="num text-[2rem] font-semibold leading-none text-[#FF8A80]">
                    <CountUp value={trace.finale.value} />
                  </div>
                  <div className="mt-1 text-[0.82rem] text-white/80">{p(trace.finale.label)}</div>
                </div>
              )}
              {trace.id === 'question' && hop === trace.hops.length - 1 && !playing && run && trace.hops.some((h) => h.measuredMs) && (
                <div className="mt-2 text-[0.72rem] text-muted">{locale === 'ar' ? `الأزمنة من التشغيل ${run.id}` : `Timings from run ${run.id}`}</div>
              )}
            </div>
          )}
        </div>
      </div>

      <div dir={rtl ? 'rtl' : 'ltr'} className="-mt-1">
        <Legend locale={locale} />
      </div>

      <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4" data-testid="value-strip">
        {VALUES.map((v, i) => (
          <button key={i} type="button" onClick={() => go(v.route)} className="card arch-lane group p-4 text-start transition-shadow hover:shadow-lg" style={{ animationDelay: `${300 + i * 120}ms` }}>
            <div className="flex items-center gap-2 text-[1rem] font-semibold text-se-navy">
              <span className="h-2 w-2 rounded-full bg-se-green" />
              {p(v.title)}
            </div>
            <p className="mt-1 text-[0.85rem] text-muted">{p(v.body)}</p>
          </button>
        ))}
      </div>
    </div>
  )
}
