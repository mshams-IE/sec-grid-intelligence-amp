import { create } from 'zustand'
import { SNAPSHOT } from '../data/snapshot'
import { setDisplayOffset, toMs, type TimeWindow } from '../domain/time'
import type { AgentRun, AgentStepId, Bilingual, ExecutiveAction, Locale } from '../domain/types'
import { markStale, type FailureInjection } from '../services/orchestrator'
import type { ExpertAnswer, ExpertTurnMemory } from '../services/expert'
import type { BriefDraft } from '../services/tools'
import type { Deployment } from '../features/architecture/archModel'

export type MapLayer = 'outage' | 'health' | 'customer'

export interface TurnScope {
  regionId?: string
  substationId?: string
  incidentId?: string
  budgetSarM: number
  demandGrowthPct: number
  windowHours: number
  clockMs: number
}

export interface ChatTurn {
  id: string
  role: 'user' | 'expert' | 'run' | 'note'
  text?: string
  /** System line in the thread, e.g. who handed the question over. */
  note?: Bilingual
  answer?: ExpertAnswer
  /** Live model output while the answer is being composed. */
  stream?: { text: string; tools: string[] }
  scope: TurnScope
  runId?: string
  /** Expert persona that produced this turn. */
  expertId?: string
  /** Specialists the expert called for this answer; `runId` points at their run when the team ran locally. */
  team?: { steps: AgentStepId[]; runId?: string; full?: boolean }
  /** The team is still working and the answer has not been written yet. */
  pending?: boolean
}

/** Today's counts-only report, or the same data read by the digital experts. */
export type View = 'report' | 'experts'

/** The slice of today's report everyone on the page reads: map, tiles, table and expert. */
export interface ReportFocus {
  region?: string
  department?: string
  officeId?: string
}
export type ReportDay = 'today' | 'yesterday' | 'both'

export type MapCommand = { kind: 'kingdom' | 'region' | 'substation'; id?: string; nonce: number }

interface AppState {
  locale: Locale
  clockMs: number
  /** Real-time mode: the clock follows the viewer's own clock from the snapshot's default moment. */
  clockLive: boolean
  clockPlaying: boolean
  clockSpeed: number
  window: TimeWindow
  layer: MapLayer
  regionId?: string
  substationId?: string
  incidentId?: string
  budgetSarM: number
  windowHours: number
  demandGrowthPct: number
  runs: Record<string, AgentRun>
  activeRunId?: string
  failure?: FailureInjection
  paceMs: number
  /** The selected expert's conversation and memory; other experts' are parked in `threads`. */
  chat: ChatTurn[]
  expertMemory?: ExpertTurnMemory
  threads: Record<string, { chat: ChatTurn[]; memory?: ExpertTurnMemory }>
  expertBusy: boolean
  /** Expert whose answer is being worked on. */
  busyExpertId?: string
  actions: ExecutiveAction[]
  briefs: BriefDraft[]
  scale: number
  agentExpanded: boolean
  /** Run shown in the expanded team view instead of the active investigation. */
  viewRunId?: string
  /** Substation whose investigation window is open. */
  reportSubstationId?: string
  selectedStep?: AgentStepId
  mapCommand?: MapCommand
  presenterOpen: boolean
  toast?: { text: Bilingual; nonce: number }
  archDeployment: Deployment
  archTraceRequest?: { kind: 'incident'; nonce: number }
  reducedMotion: boolean
  map3d: boolean
  expertMode: { kind: 'local' | 'model'; model?: string }
  whatIf: { secondTrip: boolean; ambientDeltaC: number }
  liveSteps: AgentStepId[]
  expertId: string
  contextOpen: boolean
  view: View
  reportFocus: ReportFocus
  reportDay: ReportDay

  setLocale: (l: Locale) => void
  setClock: (ms: number) => void
  setClockLive: (live: boolean) => void
  tickLive: () => void
  setClockPlaying: (p: boolean) => void
  setClockSpeed: (s: number) => void
  setWindow: (w: TimeWindow) => void
  setLayer: (l: MapLayer) => void
  selectRegion: (id?: string) => void
  selectSubstation: (id?: string, opts?: { fly?: boolean }) => void
  selectIncident: (id?: string) => void
  backToKingdom: () => void
  setPlanning: (p: Partial<Pick<AppState, 'budgetSarM' | 'windowHours' | 'demandGrowthPct'>>) => void
  putRun: (run: AgentRun) => void
  setActiveRun: (id?: string) => void
  setFailure: (f?: FailureInjection) => void
  setPace: (paceMs: number) => void
  pushChat: (t: ChatTurn) => void
  setExpertMemory: (m?: ExpertTurnMemory, expertId?: string) => void
  clearConversation: () => void
  setExpertBusy: (b: boolean) => void
  addAction: (a: ExecutiveAction) => void
  updateAction: (id: string, patch: Partial<ExecutiveAction>) => void
  saveBrief: (b: BriefDraft) => void
  setScale: (s: number) => void
  setAgentExpanded: (e: boolean) => void
  openReport: (substationId?: string) => void
  selectStep: (id?: AgentStepId) => void
  setPresenterOpen: (o: boolean) => void
  showToast: (text: Bilingual) => void
  resetSession: () => void
  setArchDeployment: (d: Deployment) => void
  requestArchTrace: (kind: 'incident') => void
  setReducedMotion: (r: boolean) => void
  setMap3d: (on: boolean) => void
  updateChat: (id: string, patch: Partial<ChatTurn>) => void
  setExpertMode: (m: AppState['expertMode']) => void
  setLiveStep: (step: AgentStepId, on: boolean) => void
  setWhatIf: (patch: Partial<AppState['whatIf']>) => void
  setExpertId: (id: string) => void
  showTeam: (runId?: string) => void
  setContextOpen: (open: boolean) => void
  setView: (v: View) => void
  setReportFocus: (f: ReportFocus) => void
  setReportDay: (d: ReportDay) => void
}

const LS_KEY = 'se-grid-intel:v2'
interface Persisted {
  actions: ExecutiveAction[]
  briefs: BriefDraft[]
  locale: Locale
  scale: number
  reducedMotion?: boolean
}
function loadPersisted(): Partial<Persisted> {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) ?? '{}')
  } catch {
    return {}
  }
}
const persisted = typeof localStorage !== 'undefined' ? loadPersisted() : {}

const L = (en: string, ar: string): Bilingual => ({ en, ar })

function staleIfScopeChanged(s: AppState, next: Partial<AppState>, reason: Bilingual): Partial<AppState> {
  const run = s.activeRunId ? s.runs[s.activeRunId] : undefined
  if (!run || run.state === 'stale' || run.state === 'cancelled') return next
  const merged = { ...s, ...next }
  const sc = run.scope
  const changed =
    (merged.incidentId ?? sc.incidentId) !== sc.incidentId ||
    (merged.regionId !== undefined && merged.regionId !== sc.regionId) ||
    merged.budgetSarM !== sc.budgetSarM ||
    merged.demandGrowthPct !== sc.demandGrowthPct ||
    merged.windowHours !== sc.windowHours
  if (!changed) return next
  return { ...next, runs: { ...s.runs, [run.id]: markStale(run, reason) } }
}

const DEFAULT_CLOCK = toMs(SNAPSHOT.defaultClockUtc)
/** Real time runs to the end of the telemetry, two hours after the replay window. */
export const LIVE_END = toMs(SNAPSHOT.replayEndUtc) + 2 * 3600_000
let liveAnchor = 0

const bootParams = () => (typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.hash.split('?')[1] ?? window.location.search))

/** Today's report unless a test runner drives the page; `?view=` overrides either. */
export const NATURAL_VIEW: View = import.meta.env.MODE === 'test' || (typeof navigator !== 'undefined' && navigator.webdriver) ? 'experts' : 'report'
function startView(): View {
  const q = bootParams().get('view')
  return q === 'report' || q === 'experts' ? q : NATURAL_VIEW
}

/** Real time unless the URL asks for the replay (?clock=replay) or a test browser drives the page. */
function startsLive() {
  if (typeof window === 'undefined') return false
  const q = bootParams()
  if (q.get('clock') === 'replay') return false
  if (q.get('clock') === 'live') return true
  return !navigator.webdriver
}

function goLive() {
  liveAnchor = Date.now()
  setDisplayOffset(Math.round((liveAnchor - DEFAULT_CLOCK) / 60_000) * 60_000)
}

const live = startsLive()
if (live) goLive()

const initial = () => ({
  clockMs: toMs(SNAPSHOT.defaultClockUtc),
  clockPlaying: false,
  clockSpeed: 120,
  window: 'today' as TimeWindow,
  layer: 'outage' as MapLayer,
  regionId: undefined,
  substationId: undefined,
  incidentId: undefined,
  budgetSarM: 5,
  windowHours: 12,
  demandGrowthPct: 0,
  runs: {},
  activeRunId: undefined,
  failure: undefined,
  paceMs: 1000,
  chat: [],
  expertMemory: undefined,
  threads: {},
  busyExpertId: undefined,
  expertBusy: false,
  agentExpanded: false,
  selectedStep: undefined,
})

export const useApp = create<AppState>((set) => ({
  locale: persisted.locale ?? 'ar',
  actions: persisted.actions ?? [],
  briefs: persisted.briefs ?? [],
  scale: persisted.scale ?? 1,
  presenterOpen: false,
  archDeployment: 'private',
  reducedMotion: persisted.reducedMotion ?? false,
  map3d: false,
  expertMode: { kind: 'local' },
  whatIf: { secondTrip: false, ambientDeltaC: 0 },
  liveSteps: [],
  expertId: 'grid',
  contextOpen: true,
  view: startView(),
  reportFocus: {},
  reportDay: 'both',
  ...initial(),
  clockLive: live,

  setLocale: (locale) => set({ locale }),
  setClock: (clockMs) =>
    set((s) => {
      if (s.clockLive) setDisplayOffset(0)
      return { clockMs, clockLive: false }
    }),
  setClockLive: (on) =>
    set(() => {
      if (!on) {
        setDisplayOffset(0)
        return { clockLive: false }
      }
      goLive()
      return { clockLive: true, clockPlaying: false, clockMs: DEFAULT_CLOCK }
    }),
  tickLive: () =>
    set((s) => (s.clockLive ? { clockMs: Math.min(LIVE_END, DEFAULT_CLOCK + Math.floor((Date.now() - liveAnchor) / 1000) * 1000) } : {})),
  setClockPlaying: (clockPlaying) =>
    set((s) => {
      if (clockPlaying && s.clockLive) setDisplayOffset(0)
      return clockPlaying ? { clockPlaying, clockLive: false } : { clockPlaying }
    }),
  setClockSpeed: (clockSpeed) => set({ clockSpeed }),
  setWindow: (window) => set({ window }),
  setLayer: (layer) => set({ layer }),
  selectRegion: (regionId) =>
    set((s) => staleIfScopeChanged(s, { regionId, substationId: undefined, incidentId: undefined, mapCommand: { kind: regionId ? 'region' : 'kingdom', id: regionId, nonce: Date.now() } }, L('Region changed', 'تغيرت المنطقة'))),
  selectSubstation: (substationId, opts) =>
    set((s) => {
      const ss = substationId ? SNAPSHOT.substations.find((x) => x.id === substationId) : undefined
      const inc = substationId
        ? SNAPSHOT.incidents.find((i) => i.substationId === substationId && toMs(i.detectedAtUtc) <= s.clockMs && (!i.resolvedAtUtc || toMs(i.resolvedAtUtc) > s.clockMs))
        : undefined
      const next: Partial<AppState> = {
        substationId,
        regionId: ss?.regionId ?? s.regionId,
        incidentId: inc?.id ?? (substationId ? undefined : s.incidentId),
        mapCommand: opts?.fly === false ? s.mapCommand : substationId ? { kind: 'substation', id: substationId, nonce: Date.now() } : s.mapCommand,
      }
      return staleIfScopeChanged(s, next, L('Substation changed', 'تغيرت المحطة'))
    }),
  selectIncident: (incidentId) =>
    set((s) => {
      const inc = incidentId ? SNAPSHOT.incidents.find((i) => i.id === incidentId) : undefined
      const ss = inc ? SNAPSHOT.substations.find((x) => x.id === inc.substationId) : undefined
      return staleIfScopeChanged(
        s,
        { incidentId, substationId: ss?.id ?? s.substationId, regionId: ss?.regionId ?? s.regionId, mapCommand: ss ? { kind: 'substation', id: ss.id, nonce: Date.now() } : s.mapCommand },
        L('Incident changed', 'تغير الحادث'),
      )
    }),
  backToKingdom: () =>
    set((s) => {
      const run = s.activeRunId ? s.runs[s.activeRunId] : undefined
      const runs = run && run.state !== 'stale' && run.state !== 'cancelled' ? { ...s.runs, [run.id]: markStale(run, L('Returned to national view', 'العودة للعرض الوطني')) } : s.runs
      return { regionId: undefined, substationId: undefined, incidentId: undefined, selectedStep: undefined, runs, mapCommand: { kind: 'kingdom', nonce: Date.now() } }
    }),
  setPlanning: (p) => set((s) => staleIfScopeChanged(s, p, L('Planning assumptions changed', 'تغيرت افتراضات التخطيط'))),
  putRun: (run) => set((s) => ({ runs: { ...s.runs, [run.id]: run } })),
  setActiveRun: (activeRunId) => set({ activeRunId }),
  setFailure: (failure) => set({ failure }),
  setPace: (paceMs) => set({ paceMs }),
  pushChat: (t) =>
    set((s) => {
      if (!t.expertId || t.expertId === s.expertId) return { chat: [...s.chat, t] }
      const th = s.threads[t.expertId] ?? { chat: [] }
      return { threads: { ...s.threads, [t.expertId]: { ...th, chat: [...th.chat, t] } } }
    }),
  setExpertMemory: (expertMemory, expertId) =>
    set((s) => (!expertId || expertId === s.expertId ? { expertMemory } : { threads: { ...s.threads, [expertId]: { chat: s.threads[expertId]?.chat ?? [], memory: expertMemory } } })),
  clearConversation: () => set({ chat: [], expertMemory: undefined }),
  setExpertBusy: (expertBusy) => set((s) => ({ expertBusy, busyExpertId: expertBusy ? s.expertId : undefined })),
  addAction: (a) => set((s) => ({ actions: [a, ...s.actions] })),
  updateAction: (id, patch) => set((s) => ({ actions: s.actions.map((a) => (a.id === id ? { ...a, ...patch } : a)) })),
  saveBrief: (b) => set((s) => ({ briefs: [b, ...s.briefs.filter((x) => x.id !== b.id)].slice(0, 12) })),
  setScale: (scale) => set({ scale }),
  setAgentExpanded: (agentExpanded) => set({ agentExpanded, viewRunId: undefined }),
  showTeam: (viewRunId) => set({ agentExpanded: true, viewRunId }),
  openReport: (reportSubstationId) => set({ reportSubstationId }),
  selectStep: (selectedStep) => set({ selectedStep }),
  setPresenterOpen: (presenterOpen) => set({ presenterOpen }),
  showToast: (text) => set({ toast: { text, nonce: Date.now() } }),
  resetSession: () => set({ ...initial(), reportFocus: {}, reportDay: 'both', mapCommand: { kind: 'kingdom', nonce: Date.now() } }),
  setArchDeployment: (archDeployment) => set({ archDeployment }),
  requestArchTrace: (kind) => set({ archTraceRequest: { kind, nonce: Date.now() } }),
  setReducedMotion: (reducedMotion) => set({ reducedMotion }),
  setMap3d: (map3d) => set({ map3d }),
  updateChat: (id, patch) =>
    set((s) => {
      const up = (chat: ChatTurn[]) => chat.map((t) => (t.id === id ? { ...t, ...patch } : t))
      if (s.chat.some((t) => t.id === id)) return { chat: up(s.chat) }
      return { threads: Object.fromEntries(Object.entries(s.threads).map(([k, th]) => [k, th.chat.some((t) => t.id === id) ? { ...th, chat: up(th.chat) } : th])) }
    }),
  setExpertMode: (expertMode) => set({ expertMode }),
  setWhatIf: (patch) => set((s) => ({ whatIf: { ...s.whatIf, ...patch } })),
  setExpertId: (expertId) =>
    set((s) => {
      if (expertId === s.expertId) return {}
      const next = s.threads[expertId]
      return {
        expertId,
        threads: { ...s.threads, [s.expertId]: { chat: s.chat, memory: s.expertMemory } },
        chat: next?.chat ?? [],
        expertMemory: next?.memory,
      }
    }),
  setContextOpen: (contextOpen) => set({ contextOpen }),
  setView: (view) => set((s) => (view === s.view ? {} : { view, chat: [], threads: {}, expertMemory: undefined, presenterOpen: false, reportFocus: {}, reportDay: 'both' as const })),
  setReportFocus: (reportFocus) => set({ reportFocus }),
  setReportDay: (reportDay) => set({ reportDay }),
  setLiveStep: (step, on) => set((s) => ({ liveSteps: on ? [...new Set([...s.liveSteps, step])] : s.liveSteps.filter((x) => x !== step) })),
}))

useApp.subscribe((s) => {
  try {
    const p: Persisted = { actions: s.actions, briefs: s.briefs, locale: s.locale, scale: s.scale, reducedMotion: s.reducedMotion }
    localStorage.setItem(LS_KEY, JSON.stringify(p))
  } catch {
    /* storage unavailable */
  }
})

export const activeRun = (s: AppState) => (s.activeRunId ? s.runs[s.activeRunId] : undefined)

/** Every turn across all experts' conversations. */
export const allTurns = (s: Pick<AppState, 'chat' | 'threads'>) => [...s.chat, ...Object.values(s.threads).flatMap((t) => t.chat)]
