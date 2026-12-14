import { SNAPSHOT } from '../data/snapshot'
import { incidentsInScope, isIncidentActive } from '../domain/analytics'
import { HOUR, toIso } from '../domain/time'
import type { Bilingual, ExecutiveAction } from '../domain/types'
import { classify, LocalExpertProvider, type ExpertAction, type ExpertProvider } from '../services/expert'
import { answerOffice, classifyOffice, clusterPoint, isOfficeQuestion } from '../services/officeAnswers'
import { answerReport, classifyReport } from '../services/reportAnswers'
import { focusOfRef, refFromKey, refKey, refOfFocus } from '../services/officePlaces'
import { planTeam } from '../services/team'
import { bestExpertFor } from '../services/routing'
import { expertById } from '../features/experts/catalog'
import { AgentRunner, type RunOptions } from '../services/orchestrator'
import { probeExpertEndpoint, RemoteExpertProvider, type HistoryTurn } from '../services/remoteExpert'
import { allTurns, useApp, type ChatTurn, type TurnScope } from './store'

let runner: AgentRunner | undefined
let provider: ExpertProvider = new LocalExpertProvider()
let navigate: ((path: string) => void) | undefined

export function setExpertProvider(p: ExpertProvider) {
  provider = p
}
export function bindNavigate(fn: (path: string) => void) {
  navigate = fn
}
export const go = (path: string) => navigate?.(path)

const L = (en: string, ar: string): Bilingual => ({ en, ar })
const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`

function turnScope(): TurnScope {
  const s = useApp.getState()
  return { regionId: s.regionId, substationId: s.substationId, incidentId: s.incidentId, budgetSarM: s.budgetSarM, demandGrowthPct: s.demandGrowthPct, windowHours: s.windowHours, clockMs: s.clockMs }
}

/** Ensure an incident is in scope; default to the highest-priority active incident. */
function ensureIncident() {
  const s = useApp.getState()
  if (s.incidentId && isIncidentActive(SNAPSHOT.incidents.find((i) => i.id === s.incidentId)!, s.clockMs)) return s.incidentId
  const top = incidentsInScope(s.clockMs, s.regionId ? { regionId: s.regionId } : {}).find((i) => isIncidentActive(i, s.clockMs))
  if (top) useApp.getState().selectIncident(top.id)
  return top?.id
}

function createRunner(question: string, extra: Pick<RunOptions, 'steps' | 'quick'> = {}) {
  const incidentId = ensureIncident()
  if (!incidentId) return undefined
  const s = useApp.getState()
  const inc = SNAPSHOT.incidents.find((i) => i.id === incidentId)!
  const ss = SNAPSHOT.substations.find((x) => x.id === inc.substationId)!
  return new AgentRunner(
    question,
    {
      incidentId,
      substationId: ss.id,
      regionId: ss.regionId,
      budgetSarM: s.budgetSarM,
      demandGrowthPct: s.demandGrowthPct,
      windowHours: s.windowHours,
      clockUtc: toIso(s.clockMs),
      snapshotVersion: SNAPSHOT.version,
    },
    { get: (id) => useApp.getState().runs[id], put: (run) => useApp.getState().putRun(run) },
    { paceMs: s.paceMs, failure: extra.steps ? undefined : s.failure, ...extra },
  )
}

export function startInvestigation(question = 'Investigate the selected incident') {
  const r = createRunner(question)
  if (!r) return undefined
  runner?.cancel()
  runner = r
  useApp.getState().setActiveRun(r.runId)
  useApp.getState().selectStep(undefined)
  useApp.getState().pushChat({ id: uid('T'), role: 'run', scope: turnScope(), runId: r.runId })
  void r.start().then((run) => {
    if (run?.state === 'completed' && run.outputs.brief) useApp.getState().saveBrief(run.outputs.brief)
  })
  return r.runId
}

export function cancelInvestigation() {
  runner?.cancel()
}

function chatHistory(): HistoryTurn[] {
  const s = useApp.getState()
  const out: HistoryTurn[] = []
  for (let i = 0; i < s.chat.length - 1; i++) {
    const u = s.chat[i]
    const a = s.chat.slice(i + 1).find((t) => t.role === 'expert' && t.answer)
    if (u.role === 'user' && u.text && a?.answer) out.push({ question: u.text, answer: a.answer.conclusion[s.locale] })
  }
  return out
}

export async function initExpertProvider() {
  const probe = await probeExpertEndpoint()
  if (!probe.configured) return
  setExpertProvider(new RemoteExpertProvider(probe.model, chatHistory))
  useApp.getState().setExpertMode({ kind: 'model', model: probe.model })
}

export async function askExpert(question: string) {
  const q = question.trim()
  if (!q) return
  const st = useApp.getState()
  const expert = expertById(st.expertId)
  st.pushChat({ id: uid('T'), role: 'user', text: q, scope: turnScope(), expertId: expert.id })
  st.setExpertBusy(true)
  const turnId = uid('T')
  // Today's report and the office layer are answered directly from the outage records: no specialist run and no model.
  const report = st.view === 'report'
  const focusRef = report ? refOfFocus(st.reportFocus) : undefined
  const office = !report && isOfficeQuestion(q, st.expertMemory)
  const local = report ? answerReport : office ? answerOffice : undefined
  const intent = report ? classifyReport(q, st.clockMs, st.expertMemory, focusRef) : office ? classifyOffice(q, expert.id, st.expertMemory) : classify(q, st.expertMemory, st.clockMs)
  const planned = planTeam(intent, expert, st.expertMemory, q)
  const plan = local ? { ...planned, steps: [], full: false } : planned

  if (!plan.inScope) {
    const lead = bestExpertFor(plan.intent, q, expert.id, st.expertMemory, st.clockMs)
    st.pushChat({
      id: turnId,
      role: 'expert',
      expertId: expert.id,
      scope: turnScope(),
      answer: {
        intent: plan.intent,
        conclusion: L(
          `That question is outside my focus. ${lead.persona.en}, our ${lead.name.en}, works on exactly this and can answer it.`,
          `هذا السؤال خارج نطاق تركيزي. هذا من اختصاص ${lead.persona.ar}، ${lead.name.ar}، ويمكن الإجابة عنه هناك.`,
        ),
        points: [],
        metrics: [],
        actions: [{ kind: 'handoff', expertId: lead.id, question: q, label: L(`Ask ${lead.persona.en}, ${lead.name.en}`, `اسأل ${lead.persona.ar}، ${lead.name.ar}`) }],
        basis: L(`${expert.name.en} · scope check`, `${expert.name.ar} · فحص النطاق`),
        memory: st.expertMemory ?? { intent: plan.intent },
        source: 'local',
      },
    })
    st.setExpertBusy(false)
    return
  }

  const streaming = provider.id === 'model' && !local
  let latest = st.activeRunId ? st.runs[st.activeRunId] : undefined
  // A model chooses its own tools, which light up the same specialists; the team runs first only when a validated recommendation is needed.
  const runTeam = plan.steps.length > 0 && (!streaming || plan.full)
  if (runTeam) {
    const r = createRunner(q, { steps: plan.steps, quick: !plan.full })
    if (r) {
      if (plan.full) {
        runner?.cancel()
        runner = r
        useApp.getState().setActiveRun(r.runId)
      }
      useApp.getState().pushChat({ id: turnId, role: 'expert', expertId: expert.id, scope: turnScope(), pending: true, team: { steps: plan.steps, runId: r.runId, full: plan.full } })
      const run = await r.start()
      if (plan.full && run) {
        latest = run
        if (run.state === 'completed' && run.outputs.brief) useApp.getState().saveBrief(run.outputs.brief)
      }
    }
  }
  const exists = () => allTurns(useApp.getState()).some((t) => t.id === turnId)
  if (streaming) {
    if (exists()) useApp.getState().updateChat(turnId, { stream: { text: '', tools: [] } })
    else useApp.getState().pushChat({ id: turnId, role: 'expert', expertId: expert.id, stream: { text: '', tools: [] }, team: { steps: [] }, scope: turnScope() })
  }
  const update = (fn: (cur: NonNullable<ChatTurn['stream']>) => NonNullable<ChatTurn['stream']>) => {
    const cur = allTurns(useApp.getState()).find((t) => t.id === turnId)?.stream ?? { text: '', tools: [] }
    useApp.getState().updateChat(turnId, { stream: fn(cur) })
  }
  const s1 = useApp.getState()
  const ask = local ? async (req: Parameters<ExpertProvider['answer']>[0]) => local(req) : provider.answer.bind(provider)
  const raw = await ask(
    {
      question: q,
      locale: s1.locale,
      context: {
        clockMs: s1.clockMs,
        window: s1.window,
        regionId: s1.regionId,
        substationId: s1.substationId,
        incidentId: s1.incidentId,
        budgetSarM: s1.budgetSarM,
        windowHours: s1.windowHours,
        demandGrowthPct: s1.demandGrowthPct,
        reportFocus: focusRef ? refKey(focusRef) : undefined,
      },
      previous: s1.expertMemory,
      expertId: s1.expertId,
      turn: s1.chat.filter((t) => t.role === 'user').length,
      latestRun: latest && latest.state === 'completed' ? latest : undefined,
    },
    streaming
      ? {
          onToken: (t) => update((c) => ({ ...c, text: c.text + t })),
          onReset: () => update((c) => ({ ...c, text: '' })),
          onTool: (name, step, state) => {
            if (state === 'running') update((c) => ({ ...c, tools: [...c.tools, name] }))
            if (!step) return
            useApp.getState().setLiveStep(step, state === 'running')
            const turn = allTurns(useApp.getState()).find((t) => t.id === turnId)
            const team = turn?.team ?? { steps: [] }
            if (!team.runId && !team.steps.includes(step)) useApp.getState().updateChat(turnId, { team: { ...team, steps: [...team.steps, step] } })
          },
        }
      : undefined,
  )
  const cluster = !local && raw.intent === 'concern_now' ? clusterPoint(st.clockMs) : undefined
  const answer = cluster && !raw.points.some((x) => x.en === cluster.en) ? { ...raw, points: [...raw.points, cluster] } : raw
  if (!streaming && !runTeam) await new Promise((r) => setTimeout(r, 350))
  const s2 = useApp.getState()
  const focused = answer.layer === 'report' && answer.focus ? refFromKey(answer.focus) : undefined
  if (focused && s2.view === 'report') s2.setReportFocus(focusOfRef(focused))
  const patch = answer.scopePatch
  if (patch) {
    if (patch.substationId && patch.substationId !== s2.substationId) s2.selectSubstation(patch.substationId)
    else if (patch.regionId && !s2.regionId && !patch.substationId) s2.selectRegion(patch.regionId)
    if (patch.incidentId && patch.incidentId !== useApp.getState().incidentId) useApp.getState().selectIncident(patch.incidentId)
    if (patch.budgetSarM !== undefined || patch.demandGrowthPct !== undefined) {
      const cur = useApp.getState()
      const next = { budgetSarM: patch.budgetSarM ?? cur.budgetSarM, demandGrowthPct: patch.demandGrowthPct ?? cur.demandGrowthPct }
      if (next.budgetSarM !== cur.budgetSarM || next.demandGrowthPct !== cur.demandGrowthPct) cur.setPlanning(next)
    }
  }
  const after = useApp.getState()
  if (exists()) after.updateChat(turnId, { answer, stream: undefined, pending: false, scope: turnScope(), runId: after.activeRunId })
  else after.pushChat({ id: turnId, role: 'expert', expertId: expert.id, answer, scope: turnScope(), runId: after.activeRunId })
  useApp.setState({ liveSteps: [] })
  after.setExpertMemory(answer.memory, expert.id)
  after.setExpertBusy(false)
}

export function chooseExpert(id: string) {
  useApp.getState().setExpertId(id)
  go(`/experts/${id}/chat`)
}

export function performExpertAction(a: ExpertAction) {
  const s = useApp.getState()
  switch (a.kind) {
    case 'run_investigation':
      startInvestigation()
      break
    case 'open_substation':
      s.selectSubstation(a.substationId)
      go('/outages')
      break
    case 'open_planning':
      if (a.budgetSarM !== undefined || a.demandGrowthPct !== undefined) s.setPlanning({ budgetSarM: a.budgetSarM ?? s.budgetSarM, demandGrowthPct: a.demandGrowthPct ?? s.demandGrowthPct })
      ensureIncident()
      go('/planning')
      break
    case 'open_brief':
      go('/briefs')
      break
    case 'focus_region':
      s.selectRegion(a.regionId)
      break
    case 'open_architecture':
      go('/architecture')
      if (a.trace) setTimeout(() => useApp.getState().requestArchTrace('incident'), 600)
      break
    case 'ask':
      void askExpert(a.question[useApp.getState().locale])
      break
    case 'handoff': {
      const from = expertById(s.expertId)
      chooseExpert(a.expertId)
      useApp.getState().pushChat({
        id: uid('T'),
        role: 'note',
        expertId: a.expertId,
        scope: turnScope(),
        note: L(`Handed over from ${from.persona.en}, ${from.name.en}`, `محوّل من ${from.persona.ar}، ${from.name.ar}`),
      })
      setTimeout(() => void askExpert(a.question), 300)
      break
    }
    case 'simulate_second_trip':
      go('/planning')
      useApp.getState().setWhatIf({ secondTrip: true })
      setTimeout(() => document.querySelector('[data-testid=whatif-card]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 400)
      break
  }
}

export function assignForReview(input: { action: Bilingual; owner: string; dueHours: number; runId?: string; incidentId?: string; briefId?: string }) {
  const s = useApp.getState()
  const a: ExecutiveAction = {
    id: `ACT-${String(s.actions.length + 1).padStart(3, '0')}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    owner: input.owner,
    action: input.action,
    dueUtc: toIso(s.clockMs + input.dueHours * HOUR),
    status: 'open',
    createdUtc: toIso(s.clockMs),
    runId: input.runId,
    incidentId: input.incidentId,
    briefId: input.briefId,
  }
  s.addAction(a)
  s.showToast(L(`Action ${a.id} recorded for operational review`, `تم تسجيل الإجراء ${a.id} للمراجعة التشغيلية`))
  return a
}
