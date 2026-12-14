/**
 * Digital Expert model proxy. Reads EXPERT_BASE_URL, EXPERT_MODEL and EXPERT_API_KEY on the
 * server only. Works with any OpenAI-compatible endpoint (e.g. a Cloudera AI Inference endpoint
 * ending in /v1) and with Azure OpenAI:
 *   - v1 form:   EXPERT_BASE_URL=https://<resource>.openai.azure.com/openai/v1, EXPERT_MODEL=<deployment>
 *   - root form: EXPERT_BASE_URL=https://<resource>.openai.azure.com, optional EXPERT_API_VERSION
 * Azure is detected from the host (or EXPERT_PROVIDER=azure) and authenticated with an api-key header.
 * Tool calls are executed by the browser against the governed snapshot; this function never
 * sees or returns anything but chat messages.
 */

const MAX_MESSAGES = 40
const MAX_CHARS = 60_000
const MAX_TOOLS = 24
const ANSWER_TOKENS = 1200
const DEFAULT_AZURE_API_VERSION = '2024-10-21'
const ALLOWED_ROLES = new Set(['system', 'user', 'assistant', 'tool'])

const GUARD = [
  'Operate strictly as a Digital Expert for an electricity utility executive workspace.',
  'Decline anything unrelated to grid operations, outages, substations, customer impact, restoration planning or how this solution works.',
  'Never claim to operate equipment, switch, dispatch crews or contact customers.',
].join(' ')

function isAzureHost(base: string) {
  try {
    const host = new URL(base).hostname
    return host.endsWith('.openai.azure.com') || host.endsWith('.cognitiveservices.azure.com')
  } catch {
    return false
  }
}

function config() {
  const base = (process.env.EXPERT_BASE_URL ?? '').trim().replace(/\/+$/, '')
  const key = (process.env.EXPERT_API_KEY ?? '').trim()
  const model = (process.env.EXPERT_MODEL ?? '').trim()
  const azure = process.env.EXPERT_PROVIDER === 'azure' || isAzureHost(base)
  return { base, key, model, azure, configured: !!(base && key && model) }
}

/** Chat-completions URL: the v1 form appends the path; an Azure resource root uses the deployment route. */
export function completionsUrl(c: { base: string; model: string; azure: boolean }) {
  if (!c.azure || /\/v1$/.test(c.base)) return `${c.base}/chat/completions`
  const root = c.base.replace(/\/openai$/, '')
  const version = encodeURIComponent(process.env.EXPERT_API_VERSION || DEFAULT_AZURE_API_VERSION)
  return `${root}/openai/deployments/${encodeURIComponent(c.model)}/chat/completions?api-version=${version}`
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

export async function GET(): Promise<Response> {
  const c = config()
  return json({ configured: c.configured, model: c.configured ? c.model : undefined })
}

interface Msg {
  role: string
  content: unknown
  tool_calls?: unknown
  tool_call_id?: unknown
}

export async function POST(request: Request): Promise<Response> {
  const c = config()
  if (!c.configured) return json({ error: 'Expert model is not configured' }, 503)
  let body: { messages?: Msg[]; tools?: unknown[]; stream?: boolean }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return json({ error: 'Invalid JSON' }, 400)
  }
  const messages = Array.isArray(body.messages) ? body.messages : []
  if (!messages.length || messages.length > MAX_MESSAGES) return json({ error: 'Invalid messages' }, 400)
  if (JSON.stringify(messages).length > MAX_CHARS) return json({ error: 'Request too large' }, 413)
  if (!messages.every((m) => m && ALLOWED_ROLES.has(m.role) && (typeof m.content === 'string' || m.content === null))) return json({ error: 'Invalid message' }, 400)
  const tools = Array.isArray(body.tools) ? body.tools.slice(0, MAX_TOOLS) : undefined

  const upstream = await fetch(completionsUrl(c), {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(c.azure ? { 'api-key': c.key } : { authorization: `Bearer ${c.key}` }) },
    body: JSON.stringify({
      model: c.model,
      messages: [{ role: 'system', content: GUARD }, ...messages.map((m) => ({ role: m.role, content: m.content, tool_calls: m.tool_calls, tool_call_id: m.tool_call_id }))],
      tools,
      tool_choice: tools?.length ? 'auto' : undefined,
      temperature: 0.2,
      // Azure rejects requests that set both limits; other OpenAI-compatible servers expect max_tokens.
      ...(c.azure ? { max_completion_tokens: ANSWER_TOKENS } : { max_tokens: ANSWER_TOKENS }),
      stream: body.stream !== false,
    }),
  }).catch(() => undefined)

  if (!upstream) return json({ error: 'Model endpoint unreachable' }, 502)
  if (!upstream.ok) return json({ error: `Model endpoint returned ${upstream.status}` }, 502)
  return new Response(upstream.body, {
    status: 200,
    headers: { 'content-type': upstream.headers.get('content-type') ?? 'text/event-stream', 'cache-control': 'no-store' },
  })
}
