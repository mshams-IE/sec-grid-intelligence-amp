import { composeAnswer } from './compose'
import { SNAPSHOT } from '../data/snapshot'
import { computeKpis, isIncidentActive } from '../domain/analytics'
import { IDX } from '../domain/network'
import { formatTime } from '../domain/time'
import type { AgentStepId, Bilingual } from '../domain/types'
import { answerLocally, type ExpertAnswer, type ExpertHooks, type ExpertProvider, type ExpertRequest, type Intent } from './expert'
import { LLM_TOOLS, TOOL_STEP, runLlmTool, ungroundedNumbers, unknownIdentifiers } from './llmTools'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]
  tool_call_id?: string
}

export interface HistoryTurn {
  question: string
  answer: string
}

export function expertEndpoint() {
  return new URL('api/expert', document.baseURI).toString()
}

export async function probeExpertEndpoint(timeoutMs = 2500): Promise<{ configured: boolean; model?: string }> {
  if (location.protocol === 'file:') return { configured: false }
  try {
    const ctl = new AbortController()
    const id = setTimeout(() => ctl.abort(), timeoutMs)
    const res = await fetch(expertEndpoint(), { signal: ctl.signal })
    clearTimeout(id)
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return { configured: false }
    const j = (await res.json()) as { configured?: boolean; model?: string }
    return { configured: !!j.configured, model: j.model }
  } catch {
    return { configured: false }
  }
}

const PERSONA: Record<string, string> = {
  grid: 'Faisal, the Grid Operations Expert: calm, operational, leads with what matters now; covers outages, substations and their 12-month outage history',
  asset: 'Noura, the Asset Health Expert: precise about telemetry, limits and condition; covers transformer and DGA history',
  customer: 'Omar, the Customer Impact Expert: plain-spoken about who is affected and for how long; covers customer-impact and outage history',
  planning: 'Sarah, the Restoration Planning Expert: weighs options, cost and trade-offs; covers budget and demand history',
}

/** One-line situation summary and asset glossary, so the model names real assets. */
export function scopeSummary(req: ExpertRequest) {
  const c = req.context
  const k = computeKpis(c.clockMs, c.window)
  const incidents = SNAPSHOT.incidents.filter((i) => isIncidentActive(i, c.clockMs)).map((i) => `${i.id} (${i.severity}, ${i.substationId})`)
  return [
    `Situation: ${k.activeIncidents} active incidents [${incidents.join('; ')}]; ${k.interrupted.connections} interrupted connections; substations needing attention: ${k.attentionIds.join(', ') || 'none'}.`,
    `Regions: ${SNAPSHOT.regions.map((r) => r.id).join(', ')}.`,
    `Substations: ${SNAPSHOT.substations.map((s) => `${s.id} ${s.name.en}`).join('; ')}.`,
    'Transformers are SS-id letters, e.g. TX-RYD-247-A; feeders are FD-nnn-nn.',
  ].join('\n')
}

export function systemPrompt(req: ExpertRequest) {
  const c = req.context
  const ss = c.substationId ? IDX.substation.get(c.substationId) : undefined
  const region = c.regionId ? SNAPSHOT.regions.find((r) => r.id === c.regionId) : undefined
  const lang = req.locale === 'ar' ? 'Arabic (Modern Standard, formal)' : 'English'
  return [
    `You are ${PERSONA[req.expertId ?? 'grid'] ?? PERSONA.grid}, one of the Digital Experts advising utility executives on outages, substations, customer impact and restoration.`,
    `Reply only in ${lang}, in a natural conversational voice. Answer the question directly in the first sentence, then give two or three short supporting facts. No headings, no tables, no markdown.`,
    'Every number, asset, time and option you mention must come from a tool result in this conversation. Call the most specific tool first (list_substations for rankings, get_transformer_telemetry for loading or temperature at a time, get_feeder, list_facilities, compare_regions, get_event_timeline, what_if_second_trip, what_if_plan); never estimate or invent figures. If the tools do not cover the question, say so plainly and offer what you can answer.',
    'Use only asset identifiers from the glossary or tool results. If a name matches more than one asset, ask one short clarifying question instead of guessing.',
    'Describe causes as a "suspected driver" unless the tool says the driver is confirmed. Never give probabilities, confidence percentages, SAIDI or SAIFI. Transformer ratings are MVA; convert to MW only with the stated 0.95 power factor.',
    'Load-transfer figures are indicative, not switching plans. You cannot operate breakers, switch, dispatch crews or contact customers; suggest assigning actions for operational review instead.',
    'For past days, weeks or months call the matching history tool (get_outage_history, get_asset_history, get_customer_history, get_budget_history, get_demand_history). They hold 12 months of reference data; today comes from the live snapshot. Quote totals, peaks and averages from the result; when today differs from the seasonal norm, say so plainly. The app draws any chart from the same data, so do not describe one. Never claim more than 12 months.',
    'For offices, departments or the operating regions (Central, Western, Eastern, Southern) call get_office, list_outage_events or rank_offices. Report customers interrupted and customer-minutes from them, never SAIDI or SAIFI.',
    `Substation tools cover the ${SNAPSHOT.substations.length} monitored grid substations, named after the office that shares their city (Al Khobar 052 is in the Al Khobar office). Office tools count distribution substations with at least one outage; call them "distribution substations" and the others "grid substations" whenever both appear.`,
    'Do not refer the user to another expert; the app routes questions to the right expert itself.',
    'All times are Asia/Riyadh (AST).',
    scopeSummary(req),
    `Current scope: snapshot ${SNAPSHOT.version}; clock ${formatTime(c.clockMs, 'en')}; region ${region?.name.en ?? 'national'}; substation ${ss ? `${ss.id} ${ss.name.en}` : 'none'}; incident ${c.incidentId ?? 'none'}; budget SAR ${c.budgetSarM}M; window ${c.windowHours} h; demand +${c.demandGrowthPct}%.`,
  ].join('\n')
}

interface StreamResult {
  content: string
  toolCalls: NonNullable<ChatMessage['tool_calls']>
}

async function readCompletion(res: Response, onToken?: (t: string) => void): Promise<StreamResult> {
  const type = res.headers.get('content-type') ?? ''
  if (!type.includes('event-stream')) {
    const j = await res.json()
    const m = j.choices?.[0]?.message ?? {}
    if (m.content) onToken?.(m.content)
    return { content: m.content ?? '', toolCalls: m.tool_calls ?? [] }
  }
  const reader = res.body!.getReader()
  const dec = new TextDecoder()
  let buf = ''
  let content = ''
  const calls: { id: string; name: string; args: string }[] = []
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') continue
      let j: { choices?: { delta?: { content?: string; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[] }
      try {
        j = JSON.parse(data)
      } catch {
        continue
      }
      const d = j.choices?.[0]?.delta
      if (!d) continue
      if (d.content) {
        content += d.content
        onToken?.(d.content)
      }
      for (const tc of d.tool_calls ?? []) {
        const slot = (calls[tc.index] ??= { id: '', name: '', args: '' })
        if (tc.id) slot.id = tc.id
        if (tc.function?.name) slot.name += tc.function.name
        if (tc.function?.arguments) slot.args += tc.function.arguments
      }
    }
  }
  return {
    content,
    toolCalls: calls.filter(Boolean).map((c, k) => ({ id: c.id || `call_${k}`, type: 'function' as const, function: { name: c.name, arguments: c.args || '{}' } })),
  }
}

/** Honest limits and clarifying questions are answered locally, never paraphrased by the model. */
const LOCAL_ONLY: Intent[] = ['limit', 'clarify']

export class RemoteExpertProvider implements ExpertProvider {
  readonly id = 'model'
  readonly model: string | undefined
  private readonly history: () => HistoryTurn[]
  private readonly opts: { timeoutMs?: number; maxRounds?: number; fetchImpl?: typeof fetch }
  constructor(model: string | undefined, history: () => HistoryTurn[] = () => [], opts: { timeoutMs?: number; maxRounds?: number; fetchImpl?: typeof fetch } = {}) {
    this.model = model
    this.history = history
    this.opts = opts
  }

  async answer(req: ExpertRequest, hooks?: ExpertHooks): Promise<ExpertAnswer> {
    const local = answerLocally(req)
    if (LOCAL_ONLY.includes(local.intent)) return composeAnswer({ ...local, source: 'local' }, req)
    try {
      return await this.withTimeout(this.ask(req, local, hooks), this.opts.timeoutMs ?? 30_000)
    } catch {
      hooks?.onReset?.()
      return composeAnswer({ ...local, source: 'local' }, req)
    }
  }

  private withTimeout<T>(p: Promise<T>, ms: number) {
    return new Promise<T>((resolve, reject) => {
      const id = setTimeout(() => reject(new Error('timeout')), ms)
      p.then(
        (v) => (clearTimeout(id), resolve(v)),
        (e) => (clearTimeout(id), reject(e)),
      )
    })
  }

  private async ask(req: ExpertRequest, local: ExpertAnswer, hooks?: ExpertHooks): Promise<ExpertAnswer> {
    const f = this.opts.fetchImpl ?? fetch
    const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt(req) }]
    for (const h of this.history().slice(-6)) {
      messages.push({ role: 'user', content: h.question }, { role: 'assistant', content: h.answer.slice(0, 800) })
    }
    messages.push({ role: 'user', content: req.question })
    const sources: string[] = [req.question, systemPrompt(req)]
    const toolCalls: NonNullable<ExpertAnswer['toolCalls']> = []
    const rounds = this.opts.maxRounds ?? 4
    for (let round = 0; round < rounds; round++) {
      let streamed = ''
      const res = await f(expertEndpoint(), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages, tools: LLM_TOOLS, stream: true }),
      })
      if (!res.ok) throw new Error(`expert endpoint ${res.status}`)
      const out = await readCompletion(res, (t) => {
        streamed += t
        hooks?.onToken?.(t)
      })
      if (!out.toolCalls.length) {
        const text = out.content.trim()
        if (!text) throw new Error('empty answer')
        if (!toolCalls.length) sources.push(JSON.stringify(runLlmTool('lookup_prepared_analysis', { question: req.question }, req)))
        const unverified = [...ungroundedNumbers(text, sources), ...unknownIdentifiers(text)]
        const verified = unverified.length === 0
        if (!verified) hooks?.onReset?.()
        const composed = composeAnswer({ ...local, source: 'local' }, req)
        const grounding = { verified, unverified, checked: sources.length - 2 }
        if (!verified) return { ...composed, model: this.model, toolCalls, grounding }
        const used = [...new Set(toolCalls.map((t) => t.name))]
        const specialists = [...new Set(used.map((n) => TOOL_STEP[n]).filter((x): x is AgentStepId => !!x && x !== 'orchestrator'))]
        const evidence = [...new Set([...(text.match(/\b[A-Z]{2,4}(?:-[A-Z0-9]+)+\b/g) ?? []), ...sources.slice(2).flatMap((x) => x.match(/\b(?:SS|TX|FD|INC|CF|TIE|DGA|ALM|WO|OPT)-[A-Z0-9-]+\b/g) ?? [])])].slice(0, 8)
        const notes: Bilingual[] = [
          { en: `Written by ${this.model ?? 'the model'} from tool results; every figure and identifier was checked against them.`, ar: `صاغها ${this.model ?? 'النموذج'} من نتائج الأدوات؛ وتمت مطابقة كل رقم ومعرّف معها.` },
          { en: `Operating snapshot ${SNAPSHOT.version}; times in Asia/Riyadh.`, ar: `اللقطة التشغيلية ${SNAPSHOT.version}؛ الأوقات بتوقيت الرياض.` },
          ...(composed.howIKnow?.notes ?? []).filter((n) => n.en.includes('reference data')),
        ]
        return {
          ...composed,
          lead: undefined,
          insight: undefined,
          parts: undefined,
          conclusion: { ...local.conclusion, [req.locale]: text },
          points: [],
          source: 'model',
          model: this.model,
          toolCalls,
          grounding,
          howIKnow: { specialists, tools: used, evidence, notes },
        }
      }
      if (streamed) hooks?.onReset?.()
      messages.push({ role: 'assistant', content: out.content || null, tool_calls: out.toolCalls })
      for (const tc of out.toolCalls) {
        const started = performance.now()
        const step = TOOL_STEP[tc.function.name]
        hooks?.onTool?.(tc.function.name, step, 'running')
        let args: Record<string, unknown> = {}
        try {
          args = JSON.parse(tc.function.arguments || '{}')
        } catch {
          /* model sent malformed arguments; run with defaults */
        }
        let result: unknown
        try {
          result = runLlmTool(tc.function.name, args, req)
        } catch (e) {
          result = { error: String((e as Error).message ?? e) }
        }
        const json = JSON.stringify(result)
        sources.push(json)
        toolCalls.push({ name: tc.function.name, ms: Math.round(performance.now() - started) })
        hooks?.onTool?.(tc.function.name, step, 'done')
        messages.push({ role: 'tool', tool_call_id: tc.id, content: json.slice(0, 12_000) })
      }
    }
    throw new Error('too many tool rounds')
  }
}
