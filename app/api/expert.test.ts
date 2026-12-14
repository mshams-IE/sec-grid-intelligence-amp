import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET, POST, completionsUrl } from './expert.ts'


const ENV = ['EXPERT_BASE_URL', 'EXPERT_MODEL', 'EXPERT_API_KEY', 'EXPERT_PROVIDER', 'EXPERT_API_VERSION']
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]))
const setEnv = (v: Record<string, string>) => {
  for (const k of ENV) delete process.env[k]
  Object.assign(process.env, v)
}

afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
  vi.unstubAllGlobals()
})

const call = async () => {
  const seen: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = []
  vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string>; body: string }) => {
    seen.push({ url, headers: init.headers, body: JSON.parse(init.body) })
    return new Response('data: [DONE]\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } })
  })
  const res = await POST(new Request('http://x/api/expert', { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }], tools: [] }) }))
  return { res, sent: seen[0] }
}

describe('expert proxy: Azure OpenAI', () => {
  it('builds the v1 and deployment URLs', () => {
    expect(completionsUrl({ base: 'https://res.openai.azure.com/openai/v1', model: 'gpt-4.1', azure: true })).toBe('https://res.openai.azure.com/openai/v1/chat/completions')
    expect(completionsUrl({ base: 'https://res.openai.azure.com', model: 'gpt-4.1', azure: true })).toBe('https://res.openai.azure.com/openai/deployments/gpt-4.1/chat/completions?api-version=2024-10-21')
    expect(completionsUrl({ base: 'https://res.openai.azure.com/openai', model: 'gpt-4.1', azure: true })).toBe('https://res.openai.azure.com/openai/deployments/gpt-4.1/chat/completions?api-version=2024-10-21')
    expect(completionsUrl({ base: 'https://ml.example.com/v1', model: 'llama', azure: false })).toBe('https://ml.example.com/v1/chat/completions')
  })

  it('sends an api-key header and max_completion_tokens to an Azure host', async () => {
    setEnv({ EXPERT_BASE_URL: 'https://res.openai.azure.com/openai/v1/', EXPERT_MODEL: 'gpt-4.1', EXPERT_API_KEY: 'k' })
    const { res, sent } = await call()
    expect(res.status).toBe(200)
    expect(sent.url).toBe('https://res.openai.azure.com/openai/v1/chat/completions')
    expect(sent.headers['api-key']).toBe('k')
    expect(sent.headers.authorization).toBeUndefined()
    expect(sent.body.model).toBe('gpt-4.1')
    expect(sent.body.max_completion_tokens).toBe(1200)
    expect(sent.body.max_tokens).toBeUndefined()
  })

  it('uses the deployment route with an api-version for a resource root', async () => {
    setEnv({ EXPERT_BASE_URL: 'https://res.cognitiveservices.azure.com', EXPERT_MODEL: 'gpt-4.1', EXPERT_API_KEY: 'k', EXPERT_API_VERSION: '2025-01-01-preview' })
    const { sent } = await call()
    expect(sent.url).toBe('https://res.cognitiveservices.azure.com/openai/deployments/gpt-4.1/chat/completions?api-version=2025-01-01-preview')
  })

  it('keeps Bearer auth and max_tokens for other OpenAI-compatible endpoints', async () => {
    setEnv({ EXPERT_BASE_URL: 'https://ml.example.com/v1', EXPERT_MODEL: 'llama', EXPERT_API_KEY: 'k' })
    const { sent } = await call()
    expect(sent.headers.authorization).toBe('Bearer k')
    expect(sent.body.max_tokens).toBe(1200)
  })

  it('reports only whether it is configured and the model name', async () => {
    setEnv({ EXPERT_BASE_URL: 'https://res.openai.azure.com/openai/v1', EXPERT_MODEL: 'gpt-4.1', EXPERT_API_KEY: 'secret-value' })
    const body = await (await GET()).text()
    expect(JSON.parse(body)).toEqual({ configured: true, model: 'gpt-4.1' })
    expect(body).not.toContain('secret-value')
    expect(body).not.toContain('azure.com')
  })
})
