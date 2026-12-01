import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  provider: 'anthropic',
  streamText: vi.fn(),
  fetch: vi.fn(),
  createOpenAI: vi.fn(() => () => ({})),
  readConfig: vi.fn(),
  openAIModel: vi.fn(() => ({})),
}))

vi.mock('fs', async (importOriginal) => ({
  ...await importOriginal<typeof import('fs')>(),
  existsSync: () => true,
}))
vi.mock('@/app/api/settings/config/shared', () => ({ readConfig: mocks.readConfig }))
vi.mock('ai', () => ({
  streamText: mocks.streamText,
  tool: (definition: unknown) => definition,
}))
vi.mock('@/lib/anthropic', () => ({ createAnthropicModel: () => ({}) }))
vi.mock('@ai-sdk/openai', () => ({ createOpenAI: mocks.createOpenAI }))
vi.mock('@ai-sdk/google', () => ({ createGoogleGenerativeAI: () => () => ({}) }))
vi.mock('@/lib/auth', () => ({ auth: async () => ({ user: { email: 'test@example.invalid' } }) }))
vi.mock('@/lib/rate-limit', () => ({ createRateLimiter: () => () => ({ ok: true }) }))
vi.mock('@/lib/ai-usage', () => ({ recordAIUsage: vi.fn(), getAIUsageFailure: vi.fn() }))
vi.mock('@/lib/cluster', () => ({
  resolveClusterMeta: async () => null,
  resolveK8sUrl: vi.fn(),
  resolvePromUrl: vi.fn(),
  resolveAlertmanagerUrl: vi.fn(),
  K8S_TIMEOUT_MS: 100,
}))

import { POST } from './route'

beforeEach(() => {
  mocks.provider = 'anthropic'
  mocks.readConfig.mockReset().mockImplementation(() => ({
    ai_provider: mocks.provider,
    ai_api_key: 'test-only',
    ai_model: mocks.provider === 'anthropic' ? 'claude-sonnet-5-5' : 'openai/gpt-oss-120b',
  }))
  mocks.fetch.mockReset().mockImplementation(async () => new Response(JSON.stringify({ summary: ['checked'] })))
  vi.stubGlobal('fetch', mocks.fetch)
  mocks.streamText.mockReset().mockReturnValue({
    toDataStreamResponse: () => new Response(null, { status: 200 }),
  })
  mocks.openAIModel.mockClear()
  mocks.createOpenAI.mockReset().mockReturnValue(mocks.openAIModel)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('chat provider configuration', () => {
  const request = () => POST(new Request('http://localhost/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify({ messages: [] }),
  }))

  it('uses the saved Groq key and model over conflicting environment values on every request', async () => {
    vi.stubEnv('AI_API_KEY', 'old-generic-key')
    vi.stubEnv('GROQ_API_KEY', 'old-groq-key')
    vi.stubEnv('AI_MODEL', 'old-generic-model')
    vi.stubEnv('GROQ_MODEL', 'old-groq-model')
    for (const suffix of ['first', 'updated']) {
      mocks.readConfig.mockReturnValue({
        ai_provider: 'groq', ai_api_key: `saved-key-${suffix}`, ai_model: `saved-model-${suffix}`,
      })
      expect((await request()).status).toBe(200)
      expect(mocks.createOpenAI).toHaveBeenLastCalledWith(expect.objectContaining({
        apiKey: `saved-key-${suffix}`, baseURL: 'https://api.groq.com/openai/v1',
      }))
      expect(mocks.openAIModel).toHaveBeenLastCalledWith(`saved-model-${suffix}`, { parallelToolCalls: false })
    }
    expect(mocks.readConfig).toHaveBeenCalledTimes(2)
  })

  it('preserves legacy saved Groq credentials ahead of environment fallbacks', async () => {
    mocks.readConfig.mockReturnValue({ ai_provider: 'groq', groq_api_key: 'legacy-key', groq_model: 'legacy-model' })
    vi.stubEnv('AI_API_KEY', 'old-environment-key')
    expect((await request()).status).toBe(200)
    expect(mocks.createOpenAI).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'legacy-key' }))
    expect(mocks.openAIModel).toHaveBeenCalledWith('legacy-model', { parallelToolCalls: false })
  })

  it('uses the selected provider environment key instead of an unrelated Groq key', async () => {
    mocks.readConfig.mockReturnValue({ ai_provider: 'openai', ai_model: 'gpt-4o-mini' })
    vi.stubEnv('AI_API_KEY', undefined)
    vi.stubEnv('GROQ_API_KEY', 'unrelated-groq-key')
    vi.stubEnv('OPENAI_API_KEY', 'openai-environment-key')
    expect((await request()).status).toBe(200)
    expect(mocks.createOpenAI).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'openai-environment-key' }))
  })

  it('does not use a Groq key when the selected provider has no key', async () => {
    mocks.readConfig.mockReturnValue({ ai_provider: 'openai' })
    vi.stubEnv('AI_API_KEY', undefined)
    vi.stubEnv('OPENAI_API_KEY', undefined)
    vi.stubEnv('GROQ_API_KEY', 'unrelated-groq-key')
    const response = await request()
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('No API key configured for openai') })
    expect(mocks.streamText).not.toHaveBeenCalled()
  })

  it('honors an explicitly cleared saved base URL instead of a stale environment URL', async () => {
    mocks.readConfig.mockReturnValue({ ai_provider: 'groq', ai_api_key: 'saved-key', ai_base_url: '' })
    vi.stubEnv('AI_BASE_URL', 'https://old-provider.example.invalid/v1')
    expect((await request()).status).toBe(200)
    expect(mocks.createOpenAI).toHaveBeenCalledWith(expect.objectContaining({
      baseURL: 'https://api.groq.com/openai/v1',
    }))
  })

  it('ignores a stale saved custom base URL when Groq is selected', async () => {
    mocks.readConfig.mockReturnValue({ ai_provider: 'groq', ai_api_key: 'saved-key', ai_base_url: 'https://custom.example.invalid/v1' })
    expect((await request()).status).toBe(200)
    expect(mocks.createOpenAI).toHaveBeenCalledWith(expect.objectContaining({
      baseURL: 'https://api.groq.com/openai/v1',
    }))
  })

  it('uses the saved base URL for the custom provider', async () => {
    mocks.readConfig.mockReturnValue({ ai_provider: 'custom', ai_api_key: 'saved-key', ai_model: 'm', ai_base_url: 'https://custom.example.invalid/v1' })
    expect((await request()).status).toBe(200)
    expect(mocks.createOpenAI).toHaveBeenCalledWith(expect.objectContaining({
      baseURL: 'https://custom.example.invalid/v1',
    }))
  })

  it('does not resurrect environment credentials when the saved key is explicitly cleared', async () => {
    mocks.readConfig.mockReturnValue({ ai_provider: 'groq', ai_api_key: '' })
    vi.stubEnv('GROQ_API_KEY', 'old-environment-key')
    expect((await request()).status).toBe(503)
    expect(mocks.streamText).not.toHaveBeenCalled()
  })
})

describe('chat generation options', () => {
  it.each(['anthropic', 'groq'])('uses compatible sampling options for %s', async (provider) => {
    mocks.provider = provider
    const response = await POST(new Request('http://localhost/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Check cluster health' }] }),
    }))

    expect(response.status).toBe(200)
    expect(mocks.streamText).toHaveBeenCalledOnce()
    const options = mocks.streamText.mock.calls[0][0]
    if (provider === 'anthropic') expect(options).not.toHaveProperty('temperature')
    else expect(options.temperature).toBe(0.1)
  })

  it('requests usage stats in strict mode, so custom/self-hosted models report real token counts', async () => {
    mocks.provider = 'groq'
    await POST(new Request('http://localhost/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Check cluster health' }] }),
    }))
    expect(mocks.createOpenAI).toHaveBeenCalledWith(expect.objectContaining({ compatibility: 'strict' }))
  })

  it('keeps diagnostic sessions and cluster selection isolated per chat request', async () => {
    for (const suffix of ['a', 'b']) {
      await POST(new Request('http://localhost/api/ai/chat', {
        method: 'POST',
        headers: {
          cookie: `test-session=${suffix}`,
          'x-k8s-url': `https://cluster-${suffix}.example.invalid`,
          'x-prom-url': `https://metrics-${suffix}.example.invalid`,
          'x-internal-secret': 'must-not-forward',
        },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'Investigate the pod' }] }),
      }))
    }

    for (const [index, suffix] of ['a', 'b'].entries()) {
      const options = mocks.streamText.mock.calls[index][0]
      const result = await options.tools.correlate_pod_issue.execute({ namespace: 'default', pod: 'test-pod', windowMinutes: 5 })
      expect(result).toMatchObject({ source: 'live', summary: ['checked'] })
      const [url, init] = mocks.fetch.mock.calls[index]
      expect(new URL(url).hostname).toBe('127.0.0.1')
      expect(new URL(url).pathname).toBe('/api/k8s/correlate')
      expect(new URL(url).searchParams.get('window')).toBe('300')
      const headers = new Headers(init.headers)
      expect(headers.get('cookie')).toBe(`test-session=${suffix}`)
      expect(headers.get('x-k8s-url')).toBe(`https://cluster-${suffix}.example.invalid`)
      expect(headers.get('x-prom-url')).toBe(`https://metrics-${suffix}.example.invalid`)
      expect(headers.has('x-internal-secret')).toBe(false)
      expect(headers.has('authorization')).toBe(false)
    }
  })

  it('surfaces diagnostic authorization failures rather than bypassing them', async () => {
    mocks.fetch.mockResolvedValue(new Response(null, { status: 401 }))
    await POST(new Request('http://localhost/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify({ messages: [] }),
    }))
    const result = await mocks.streamText.mock.calls[0][0].tools.correlate_pod_issue.execute({
      namespace: 'default', pod: 'test-pod', windowMinutes: 5,
    })
    expect(result).toEqual({ error: 'Correlation API returned 401' })
  })

  it('authenticates incident lookups using the requesting session', async () => {
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify({ incidents: [] })))
    await POST(new Request('http://localhost/api/ai/chat', {
      method: 'POST',
      headers: { cookie: 'test-session=incidents' },
      body: JSON.stringify({ messages: [] }),
    }))
    const result = await mocks.streamText.mock.calls[0][0].tools.get_incidents.execute({ severity: 'all', state: 'all' })
    expect(result).toMatchObject({ count: 0 })
    const [url, init] = mocks.fetch.mock.calls[0]
    expect(new URL(url).pathname).toBe('/api/incidents')
    expect(new Headers(init.headers).get('cookie')).toBe('test-session=incidents')
  })
})
