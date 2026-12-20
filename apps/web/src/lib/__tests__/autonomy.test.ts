import { describe, expect, it, vi } from 'vitest'
import {
  getAutonomyPolicy, isProductionNamespace, checkAutoExecution, checkHumanApproval,
  checkAutoBudget, checkScaleChange, manualCommands, type AutonomyPolicy,
} from '../autonomy-policy'
import { buildActionCard, slackCardBlocks } from '../action-card'
import { verifyAndUndo, type DeploymentSnapshot } from '../remediation-verify'
import { summarizePods, sanitizeLogTail } from '../plan-evidence'
import { computeAutonomyMetrics } from '../autonomy-metrics'

const policy = (over: Partial<AutonomyPolicy> = {}): AutonomyPolicy => ({
  ...getAutonomyPolicy({} as any, 'development'), prodPatterns: ['prod', '*-prod'], ...over,
})

describe('autonomy policy', () => {
  it('defaults to notify everywhere, with no extra prod namespaces', () => {
    const p = getAutonomyPolicy({} as any, 'staging')
    expect(p.prodLevel).toBe('notify')
    expect(p.nonProdLevel).toBe('notify')
    expect(p.killSwitch).toBe(false)
    expect(p.prodPatterns).toEqual([])
    expect(p.productionCluster).toBe(false)
    expect(getAutonomyPolicy({ autonomy_prod_level: 'yolo' } as any).prodLevel).toBe('notify')
  })

  it('takes production from the cluster Environment; unknown or missing counts as production', () => {
    for (const env of ['production', 'unknown', '', undefined, 'qa']) expect(getAutonomyPolicy({} as any, env).productionCluster).toBe(true)
    for (const env of ['staging', 'development', 'lab', 'Lab']) expect(getAutonomyPolicy({} as any, env).productionCluster).toBe(false)
    const prodCluster = getAutonomyPolicy({ autonomy_prod_level: 'approve', autonomy_nonprod_level: 'approve' } as any, 'production')
    expect(checkHumanApproval([{ action: 'restart_deployment', namespace: 'anything' }], 'operator', prodCluster).ok).toBe(false)
    expect(checkHumanApproval([{ action: 'cordon_node', namespace: '' }], 'operator', prodCluster).ok).toBe(false)
    expect(checkHumanApproval([{ action: 'restart_deployment', namespace: 'anything' }], 'admin', prodCluster).ok).toBe(true)
  })

  it('matches extra production namespaces by glob', () => {
    const pats = ['prod', 'production', '*-prod']
    expect(isProductionNamespace('payments-prod', pats)).toBe(true)
    expect(isProductionNamespace('PROD', pats)).toBe(true)
    expect(isProductionNamespace('prod-tools', pats)).toBe(false)
    expect(isProductionNamespace('staging', pats)).toBe(false)
    expect(isProductionNamespace('prod', [])).toBe(false)
  })

  it('auto-executes only catalogue actions at auto-safe level, outside the kill switch', () => {
    const auto = policy({ nonProdLevel: 'auto-safe', prodLevel: 'auto-safe' })
    expect(checkAutoExecution('restart_deployment', 'dev', auto).ok).toBe(true)
    expect(checkAutoExecution('restart_deployment', 'shop-prod', auto).ok).toBe(false)   // extra prod namespace: gate = approve
    expect(checkAutoExecution('restart_deployment', 'dev', { ...auto, productionCluster: true }).ok).toBe(false) // prod cluster
    expect(checkAutoExecution('patch_memory_limit', 'dev', auto).ok).toBe(false)        // approval-only
    expect(checkAutoExecution('drop_database', 'dev', auto).ok).toBe(false)             // unknown = never
    expect(checkAutoExecution('restart_deployment', 'dev', { ...auto, killSwitch: true }).ok).toBe(false)
    expect(checkAutoExecution('restart_deployment', 'dev', policy()).ok).toBe(false)    // notify level
    expect(checkAutoExecution('check_pod_status', 'prod', { ...auto, killSwitch: true }).ok).toBe(true) // read-only
  })

  it('human approval: notify blocks, prod needs admin, node actions follow the cluster, unknown never runs', () => {
    const approve = policy({ prodLevel: 'approve', nonProdLevel: 'approve' })
    expect(checkHumanApproval([{ action: 'restart_deployment', namespace: 'dev' }], 'operator', policy()).ok).toBe(false)
    expect(checkHumanApproval([{ action: 'restart_deployment', namespace: 'dev' }], 'operator', approve).ok).toBe(true)
    expect(checkHumanApproval([{ action: 'restart_deployment', namespace: 'prod' }], 'operator', approve).ok).toBe(false)
    expect(checkHumanApproval([{ action: 'restart_deployment', namespace: 'prod' }], 'admin', approve).ok).toBe(true)
    expect(checkHumanApproval([{ action: 'cordon_node', namespace: 'prod' }], 'operator', approve).ok).toBe(true)   // non-prod cluster
    expect(checkHumanApproval([{ action: 'cordon_node', namespace: '' }], 'operator', { ...approve, productionCluster: true }).ok).toBe(false)
    expect(checkHumanApproval([{ action: 'drop_database', namespace: 'dev' }], 'admin', approve).ok).toBe(false)
    expect(checkHumanApproval([{ action: 'check_pod_status', namespace: 'prod' }], 'viewer', approve).ok).toBe(false)
  })

  it('enforces the hourly budget and scale blast radius', () => {
    const now = Date.now()
    const p = policy({ maxAutoActionsPerHour: 2 })
    expect(checkAutoBudget([now - 1000], p, now).ok).toBe(true)
    expect(checkAutoBudget([now - 1000, now - 2000], p, now).ok).toBe(false)
    expect(checkAutoBudget([now - 2 * 3_600_000, now - 3_700_000], p, now).ok).toBe(true)
    expect(checkScaleChange(2, 0).ok).toBe(false)
    expect(checkScaleChange(2, 5).ok).toBe(true)
    expect(checkScaleChange(2, 6).ok).toBe(false)
    expect(checkScaleChange(10, 20).ok).toBe(true)
  })

  it('manual commands never contain unsafe names', () => {
    expect(manualCommands({ action: 'restart_deployment', target: 'web', namespace: 'shop' }, 'x'))
      .toContain('kubectl rollout restart deployment/web -n shop')
    const evil = manualCommands({ action: 'restart_deployment', target: 'web; rm -rf /', namespace: '$(id)' }, 'x').join(' ')
    expect(evil).not.toMatch(/rm -rf|\$\(id\)/)
    expect(evil).toContain('<deployment>')
  })
})

describe('action card', () => {
  const plan = {
    id: 'p1', incidentTitle: 'web crash-looping', reasoning: 'OOMKilled', confidence: 82, namespace: 'shop',
    steps: [{ action: 'check_pod_status', reason: 'look' }, { action: 'restart_deployment', target: 'web', reason: 'clear' }] as any,
    evidence: ['pod=web-1 lastTerminated=OOMKilled(exit 137)'],
  }

  it('explains notify level and links to the review page', () => {
    const card = buildActionCard(plan, policy(), 'https://k8s.example/')
    expect(card.autoFix).toMatch(/Notify-only/)
    expect(card.manualSteps).toContain('kubectl rollout restart deployment/web -n shop')
    expect(card.reviewUrl).toBe('https://k8s.example/autonomous?plan=p1')
    expect(card.environment).toBe('non-production')
    expect(card.where).toBe('namespace "shop"')
    const onProd = buildActionCard({ ...plan, cluster: { url: 'u', name: 'main', environment: 'production' } }, policy({ productionCluster: true }))
    expect(onProd.where).toBe('Cluster "main" (production), namespace "shop"')
    expect(onProd.environment).toBe('production')
  })

  it('keeps every Slack text block under 3000 characters', () => {
    const huge = { ...plan, reasoning: 'x'.repeat(10_000), evidence: Array(6).fill('y'.repeat(1000)) }
    for (const b of slackCardBlocks(buildActionCard(huge, policy(), 'https://k')) as any[]) {
      if (b.text) expect(b.text.text.length).toBeLessThan(3000)
    }
  })
})

describe('verifyAndUndo', () => {
  const snap: DeploymentSnapshot = { namespace: 'shop', name: 'web', replicas: 2, template: {}, available: 1 }
  const sleep = async () => {}

  it('reports healthy without restoring', async () => {
    const restore = vi.fn()
    const out = await verifyAndUndo([snap], { getStatus: async () => ({ desired: 2, updated: 2, available: 2 }), restore, killSwitch: () => false, sleep }, 0, 1)
    expect(out.status).toBe('healthy')
    expect(restore).not.toHaveBeenCalled()
  })

  it('restores when the workload got worse', async () => {
    const restore = vi.fn(async () => {})
    const out = await verifyAndUndo([snap], { getStatus: async () => ({ desired: 2, updated: 2, available: 0 }), restore, killSwitch: () => false, sleep }, 0, 1)
    expect(out.status).toBe('rolled_back')
    expect(restore).toHaveBeenCalledWith(snap)
  })

  it('does not undo when not worse, or when the kill switch is on', async () => {
    const restore = vi.fn()
    const same = await verifyAndUndo([snap], { getStatus: async () => ({ desired: 2, updated: 2, available: 1 }), restore, killSwitch: () => false, sleep }, 0, 1)
    const killed = await verifyAndUndo([snap], { getStatus: async () => ({ desired: 2, updated: 2, available: 0 }), restore, killSwitch: () => true, sleep }, 0, 1)
    expect(same.status).toBe('degraded')
    expect(killed.status).toBe('degraded')
    expect(restore).not.toHaveBeenCalled()
  })
})

describe('plan evidence', () => {
  it('surfaces OOMKilled with exit code and puts unhealthy pods first', () => {
    const healthy = { metadata: { name: 'ok' }, status: { phase: 'Running', containerStatuses: [{ ready: true, restartCount: 0, state: { running: {} } }] }, spec: { containers: [{}] } }
    const oom = {
      metadata: { name: 'web-1' },
      status: { phase: 'Running', containerStatuses: [{ ready: false, restartCount: 7, state: { waiting: { reason: 'CrashLoopBackOff' } }, lastState: { terminated: { reason: 'OOMKilled', exitCode: 137 } } }] },
      spec: { containers: [{ resources: { limits: { memory: '256Mi' } } }] },
    }
    const [first] = summarizePods([healthy, oom])
    expect(first).toContain('pod=web-1')
    expect(first).toContain('lastTerminated=OOMKilled(exit 137)')
    expect(first).toContain('memLimit=256Mi')
  })

  it('redacts secrets in log tails', () => {
    const out = sanitizeLogTail('password=hunter2\nAuthorization: Bearer abc.def-123\napi_key: "k123"\nall good').join('\n')
    expect(out).not.toMatch(/hunter2|abc\.def-123|k123/)
    expect(out).toContain('all good')
  })
})

describe('autonomy metrics', () => {
  it('counts outcomes, time to fix and diagnosis accuracy', () => {
    const t = Date.parse('2026-01-01T00:00:00Z')
    const iso = (m: number) => new Date(t + m * 60_000).toISOString()
    const m = computeAutonomyMetrics([
      { createdAt: iso(0), status: 'done', approvedBy: 'system', executedAt: iso(2), verification: { status: 'healthy' }, feedback: { helpful: true } },
      { createdAt: iso(0), status: 'done', approvedBy: 'a@x', executedAt: iso(10), verification: { status: 'rolled_back' }, feedback: { helpful: false } },
      { createdAt: iso(0), status: 'pending' },
      { createdAt: iso(-100_000), status: 'done' },
    ] as any, t - 1)
    expect(m).toMatchObject({ alerts: 3, autoFixed: 1, humanApproved: 1, pending: 1, verifiedHealthy: 1, rolledBack: 1, avgMinutesToFix: 6, diagnosisAccuracy: 50 })
  })
})
