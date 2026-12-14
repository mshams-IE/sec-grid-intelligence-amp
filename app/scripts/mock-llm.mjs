// Minimal OpenAI-compatible chat endpoint for local and e2e checks of the expert proxy.
// It picks the most specific tool for the question, then answers from that tool's output.
// Accepts both the OpenAI form (Bearer, /v1/chat/completions) and the Azure forms
// (api-key header, /openai/v1/chat/completions or /openai/deployments/<name>/chat/completions).
// GET /__last reports the shape of the last request (path, auth style, token fields), never the key.
import http from 'node:http'

const port = Number(process.env.MOCK_LLM_PORT ?? 5199)
let last = null

function pickTool(q) {
  const tx = q.match(/TX-[A-Z]{3}-\d{3}-[A-Z]/)?.[0]
  const fd = q.match(/FD-\d{3}-\d{2}/)?.[0]
  const at = q.match(/\b(\d{1,2}:\d{2})\b/)?.[1]
  if (fd) return ['get_feeder', { feeder_id: fd }]
  const days = q.match(/(\d+)\s*(?:days?|يوم)/i)?.[1]
  const hist = /chart|graph|plot|visuali|history|last (?:week|month|year|\d+)|past \d+|this (?:week|month|year)|months?\b|summer|winter|رسم|بياني|آخر \d+|الشهر|الصيف|الشتاء/i.test(q)
  if (hist) {
    const args = days ? { days: Number(days) } : {}
    if (/budget|spend|ميزاني|إنفاق|انفاق/i.test(q)) return ['get_budget_history', args]
    if (/demand|الطلب/i.test(q)) return ['get_demand_history', args]
    if (/dga|top-oil|loading|health|TX-|الزيت|تحميل/i.test(q)) return ['get_asset_history', { ...args, ...(tx ? { transformer_id: tx } : {}) }]
    if (/customer-hours|customer hours|ساعات/i.test(q)) return ['get_customer_history', { ...args, metric: 'customer_hours' }]
    return ['get_outage_history', args]
  }
  if (tx || at || /top-oil|temperature|حرارة/i.test(q)) return ['get_transformer_telemetry', { transformer_id: tx ?? 'TX-RYD-247-B', ...(at ? { at_time: at } : {}) }]
  if (/second trip|فصل ثان/i.test(q)) return ['what_if_second_trip', {}]
  if (/\b(top|highest|rank|most loaded)\b|أعلى|اعلى|أكثر/i.test(q)) return ['list_substations', { sort_by: 'loading', limit: 3, ...(/riyadh|الرياض/i.test(q) ? { region_id: 'riyadh' } : {}) }]
  if (/compare|قارن/i.test(q) && !/option|خيار/i.test(q)) return ['compare_regions', {}]
  if (/hospital|facilit|مستشف|مرافق/i.test(q)) return ['list_facilities', { category: /hospital|مستشف/i.test(q) ? 'hospital' : undefined }]
  if (/\bwhy\b|cause|timeline|لماذا|ليش|سبب/i.test(q)) return ['get_event_timeline', {}]
  if (/option|budget|plan|خيار|ميزانية|خطة/i.test(q)) return ['what_if_plan', {}]
  if (/incident|حوادث|حادث/i.test(q)) return ['list_incidents', {}]
  if (/customer|connection|عملاء|مشترك/i.test(q)) return ['calculate_customer_impact', {}]
  return ['get_incident_context', {}]
}

const fmt = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : String(n))

function answer(name, out, ar, q) {
  if (/TX-FAKE/.test(q)) return ar ? 'المحول TX-RYD-999-Z محمّل بالكامل.' : 'TX-RYD-999-Z is fully loaded.'
  try {
    if (name === 'list_substations' && out.rows?.length) {
      const [a, b] = out.rows
      return ar
        ? `${a.name} هي الأعلى تحميلاً عند ${a.maxLoadPct}%، تليها ${b?.name ?? ''} عند ${b?.maxLoadPct ?? ''}%.`
        : `${a.name} is the most heavily loaded at ${a.maxLoadPct}%, followed by ${b?.name ?? ''} at ${b?.maxLoadPct ?? ''}%.`
    }
    if (name === 'get_transformer_telemetry' && out.now) {
      const p = out.at ?? out.now
      return ar
        ? `كانت حرارة الزيت العلوي في ${out.id} ${p.topOilC} °م عند ${p.time}، والتحميل الآن ${out.now.loadPct}%.`
        : `${out.id} top-oil was ${p.topOilC} °C at ${p.time}; loading is now ${out.now.loadPct}%.`
    }
    if (name === 'get_feeder' && out.id) return ar ? `المغذي ${out.id} يخدم ${fmt(out.connections)} توصيلة.` : `${out.id} serves ${fmt(out.connections)} connections and carries ${out.loadMw} MW.`
    if (/_history$/.test(name) && out.windows?.length) {
      const w = out.windows[0]
      const figure = w.total ?? w.peak ?? w.average
      return ar
        ? `خلال ${w.label}، بلغ الإجمالي ${fmt(figure)}${out.today !== undefined ? `، واليوم ${fmt(out.today)}` : ''}.`
        : `Over ${w.label}, the total was ${fmt(figure)}${out.today !== undefined ? `, with ${fmt(out.today)} today` : ''}.`
    }
    if (name === 'list_facilities') return ar ? `هناك ${out.total} مرافق مطابقة.` : `There are ${out.total} matching facilities in the snapshot.`
  } catch {
    /* fall through to the generic answer */
  }
  const json = JSON.stringify(out).replace(/"evidence":\[[^\]]*\]/g, '')
  const nums = (json.match(/\d{1,3}(?:,\d{3})+|\d{3,}/g) ?? []).map((n) => Number(n.replace(/,/g, ''))).sort((a, b) => b - a)
  return ar
    ? `وفقا لنتائج الأدوات، الرقم الأبرز هو ${fmt(nums[0] ?? '—')}. أوصي بمراجعة خيارات الاستعادة.`
    : `Based on the tool results, the headline figure is ${fmt(nums[0] ?? '—')}. I recommend reviewing the restoration options next.`
}

function send(res, chunks) {
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  let i = 0
  const tick = () => {
    if (i < chunks.length) {
      res.write(`data: ${JSON.stringify(chunks[i++])}\n\n`)
      setTimeout(tick, 25)
    } else res.end('data: [DONE]\n\n')
  }
  tick()
}

http
  .createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0]
    if (req.method === 'GET' && path === '/__last') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(last))
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      if (req.method !== 'POST' || !path.endsWith('/chat/completions')) return res.writeHead(404).end()
      const bearer = req.headers.authorization === 'Bearer mock-key'
      const apiKey = req.headers['api-key'] === 'mock-key'
      if (!bearer && !apiKey) return res.writeHead(401).end()
      const body = JSON.parse(raw)
      const { messages } = body
      last = {
        path,
        apiVersion: new URL(req.url, 'http://x').searchParams.get('api-version'),
        auth: apiKey ? 'api-key' : 'bearer',
        maxTokens: body.max_tokens,
        maxCompletionTokens: body.max_completion_tokens,
        tools: (body.tools ?? []).length,
        messages: messages.length,
      }
      const user = [...messages].reverse().find((m) => m.role === 'user')?.content ?? ''
      const tool = messages.filter((m) => m.role === 'tool').at(-1)
      if (!tool) {
        const [name, args] = pickTool(user)
        return send(res, [{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }] }])
      }
      const call = messages.filter((m) => m.role === 'assistant' && m.tool_calls).at(-1)?.tool_calls?.[0]
      let out = {}
      try {
        out = JSON.parse(tool.content)
      } catch {
        /* truncated tool output */
      }
      const text = answer(call?.function?.name, out, /[\u0600-\u06FF]/.test(user), user)
      send(res, text.match(/.{1,6}/gsu).map((t) => ({ choices: [{ delta: { content: t } }] })))
    })
  })
  .listen(port, '127.0.0.1', () => console.log(`mock llm on ${port}`))
