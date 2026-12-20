import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  plans: [] as any[],
  cfg: {} as Record<string, unknown>,
  role: 'operator' as string,
  internal: false,
  env: 'development',
  registered: true,
}))

vi.mock('@/app/api/autonomous/plan/shared', async importOriginal => ({
  ...(await importOriginal<any>()),
  readPlans: () => state.plans,
  updatePlan: vi.fn(),
}))
vi.mock('@/app/api/settings/config/shared', () => ({ readConfig: () => state.cfg, appendAuditLog: vi.fn() }))
vi.mock('@/lib/internal', () => ({ hasInternalSecret: () => state.internal }))
vi.mock('@/lib/cluster', () => ({
  resolveK8sUrl: async () => null,
  clusterTargetFor: (url: string) => ({ url, name: 'c', environment: state.env }),
  isRegisteredUrl: () => state.registered,
  K8S_TIMEOUT_MS: 1000,
}))
vi.mock('@/lib/auth', () => ({ auth: async () => ({ user: { email: 'u@x', role: state.role } }) }))
vi.mock('@/lib/rbac', () => ({ assertOperator: async () => null }))
vi.mock('@/lib/autonomy-ledger', () => ({ recentAutoActionTimes: () => [], recordAutoAction: vi.fn() }))
vi.mock('@/lib/notify', () => ({ notifyIncident: vi.fn() }))

import { POST } from '../route'

const call = (body: object = {}) =>
  POST(new Request('http://x/api/autonomous/plan/p1/approve', { method: 'POST', body: JSON.stringify(body) }) as any,
    { params: Promise.resolve({ id: 'p1' }) })

const plan = (namespace: string) => ({
  id: 'p1', status: 'pending', namespace, steps: [{ action: 'restart_deployment', target: 'web', reason: 'r' }],
})

describe('approve route guardrails', () => {
  beforeEach(() => { state.cfg = {}; state.role = 'operator'; state.internal = false; state.env = 'development'; state.registered = true })

  it('blocks human execution at notify level', async () => {
    state.plans = [plan('dev')]
    const r = await call()
    expect(r.status).toBe(403)
    expect((await r.json()).error).toMatch(/notify/)
  })

  it('treats every namespace in a production cluster as production', async () => {
    state.env = 'production'
    state.plans = [plan('shop')]
    state.cfg = { autonomy_prod_level: 'approve', autonomy_nonprod_level: 'approve' }
    expect((await call()).status).toBe(403)
    state.role = 'admin'
    expect((await call()).status).toBe(503) // passed the gate, stopped only by the missing cluster URL
  })

  it('treats clusters with no known environment as production', async () => {
    state.env = 'unknown'
    state.plans = [plan('shop')]
    state.cfg = { autonomy_prod_level: 'approve', autonomy_nonprod_level: 'approve' }
    expect((await call()).status).toBe(403)
  })

  it('lets operators approve in a non-production cluster unless the namespace is listed as extra production', async () => {
    state.plans = [plan('shop')]
    state.cfg = { autonomy_prod_level: 'approve', autonomy_nonprod_level: 'approve' }
    expect((await call()).status).toBe(503)
    state.cfg = { ...state.cfg, autonomy_prod_namespaces: 'shop' }
    expect((await call()).status).toBe(403)
  })

  it('refuses to run a plan whose cluster is no longer registered', async () => {
    state.plans = [{ ...plan('dev'), cluster: { url: 'http://gone', name: 'gone', environment: 'lab' } }]
    state.registered = false
    expect((await call()).status).toBe(409)
  })

  it('blocks automatic execution unless the namespace is auto-safe', async () => {
    state.plans = [plan('dev')]
    state.internal = true
    state.cfg = { auto_execute_max_risk: 'medium' }
    expect((await call({ auto: true })).status).toBe(403)
    state.cfg = { auto_execute_max_risk: 'medium', autonomy_nonprod_level: 'auto-safe', autonomy_kill_switch: true }
    expect((await call({ auto: true })).status).toBe(403)
    state.cfg = { auto_execute_max_risk: 'medium', autonomy_nonprod_level: 'auto-safe' }
    expect((await call({ auto: true })).status).toBe(503)
  })
})
