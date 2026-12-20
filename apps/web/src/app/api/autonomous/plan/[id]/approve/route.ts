/**
 * POST   /api/autonomous/plan/[id]/approve  approve and execute a plan
 * DELETE /api/autonomous/plan/[id]/approve  dismiss a plan
 *
 * Guardrails, in order: autonomy policy (level, admin for production, safe-action catalogue,
 * kill switch + budget for automatic runs) -> one execution per plan -> namespace/replica/manifest
 * policy -> "already healthy" precheck -> server-side dry-run -> change -> verify -> automatic undo.
 */
import { NextRequest, NextResponse }                     from 'next/server'
import { readPlans, updatePlan, ACTION_VOCAB, exceedsAutoRisk } from '@/app/api/autonomous/plan/shared'
import { readConfig, appendAuditLog }                    from '@/app/api/settings/config/shared'
import { hasInternalSecret }                              from '@/lib/internal'
import type { RemediationPlan }                          from '@/app/api/autonomous/plan/shared'
import { clusterTargetFor, isRegisteredUrl, resolveK8sUrl, K8S_TIMEOUT_MS } from '@/lib/cluster'
import { auth }                                          from '@/lib/auth'
import { assertOperator }                                from '@/lib/rbac'
import { checkNamespaceMutation, checkReplicaScale, checkWorkloadManifest } from '@/lib/k8s-write-policy'
import {
  checkAutoBudget, checkAutoExecution, checkHumanApproval, checkScaleChange, getAutonomyPolicy, isMutatingAction,
} from '@/lib/autonomy-policy'
import { recentAutoActionTimes, recordAutoAction }        from '@/lib/autonomy-ledger'
import { notifyIncident }                                from '@/lib/notify'
import { buildActionCard }                               from '@/lib/action-card'
import { type DeploymentSnapshot, verifyAndUndo }       from '@/lib/remediation-verify'

const executing = new Set<string>()

const depPath = (ns: string, name: string) =>
  `/apis/apps/v1/namespaces/${encodeURIComponent(ns)}/deployments/${encodeURIComponent(name)}`

async function k8sGet(K8S: string, path: string) {
  const r = await fetch(`${K8S}${path}`, { signal: AbortSignal.timeout(K8S_TIMEOUT_MS) })
  return r.ok ? r.json() : null
}

/** Every write is first sent with dryRun=All so admission/validation errors stop it before anything changes. */
async function k8sWrite(K8S: string, method: 'PATCH' | 'DELETE', path: string, body?: unknown) {
  for (const dryRun of [true, false]) {
    const r = await fetch(`${K8S}${path}${dryRun ? '?dryRun=All' : ''}`, {
      method,
      headers: body ? { 'Content-Type': 'application/merge-patch+json' } : {},
      body:    body ? JSON.stringify(body) : undefined,
      signal:  AbortSignal.timeout(K8S_TIMEOUT_MS),
    })
    if (!r.ok && !(method === 'DELETE' && r.status === 404)) {
      throw new Error(`${dryRun ? 'Dry-run rejected' : `K8s ${method}`} ${r.status}: ${(await r.text().catch(() => '')).slice(0, 160)}`)
    }
  }
}

/** True when the deployment is fully rolled out and none of its pods is waiting/crashing. */
async function alreadyHealthy(K8S: string, ns: string, dep: any): Promise<boolean> {
  const desired = dep.spec?.replicas ?? 1
  if (desired < 1) return false
  if ((dep.status?.availableReplicas ?? 0) < desired || (dep.status?.updatedReplicas ?? 0) < desired) return false
  const selector = Object.entries(dep.spec?.selector?.matchLabels ?? {}).map(([k, v]) => `${k}=${v}`).join(',')
  if (!selector) return false
  const pods = await k8sGet(K8S, `/api/v1/namespaces/${encodeURIComponent(ns)}/pods?labelSelector=${encodeURIComponent(selector)}`)
  return (pods?.items ?? []).every((p: any) => (p.status?.containerStatuses ?? []).every((c: any) => c.ready && !c.state?.waiting))
}

type StepResult = { ok: boolean; output: string }

async function executeStep(
  K8S: string,
  step: RemediationPlan['steps'][number],
  namespace: string,
  snapshots: Map<string, DeploymentSnapshot>,
): Promise<StepResult> {
  const ns     = step.namespace || namespace
  const target = step.target ?? ''
  if (isMutatingAction(step.action)) {
    const policy = checkNamespaceMutation(ns)
    if (!policy.ok) return { ok: false, output: policy.error }
  }

  /** Loads the target deployment and remembers its pre-change state once per plan, for undo. */
  const loadForChange = async (): Promise<any> => {
    const dep = await k8sGet(K8S, depPath(ns, target))
    if (dep && !snapshots.has(`${ns}/${target}`)) {
      snapshots.set(`${ns}/${target}`, {
        namespace: ns, name: target,
        replicas:  dep.spec?.replicas ?? 1,
        template:  dep.spec?.template,
        available: dep.status?.availableReplicas ?? 0,
      })
    }
    return dep
  }

  try {
    switch (step.action) {
      case 'check_pod_status': {
        const pods = await k8sGet(K8S, `/api/v1/namespaces/${encodeURIComponent(ns)}/pods`)
        const summary = (pods?.items ?? []).slice(0, 5).map((p: any) => {
          const cs = (p.status?.containerStatuses ?? [])[0]
          return `${p.metadata.name}: restarts=${cs?.restartCount ?? 0} state=${cs?.state?.waiting?.reason ?? 'Running'}`
        }).join('\n') || 'No pods found'
        return { ok: true, output: summary }
      }

      case 'check_pod_logs': {
        if (!target) return { ok: false, output: 'No target specified' }
        const r = await fetch(
          `${K8S}/api/v1/namespaces/${encodeURIComponent(ns)}/pods/${encodeURIComponent(target)}/log?tailLines=30`,
          { signal: AbortSignal.timeout(K8S_TIMEOUT_MS) }
        )
        const logs = r.ok ? (await r.text()).slice(0, 800) : '(unavailable)'
        return { ok: true, output: logs || '(empty)' }
      }

      case 'check_rollout_history': {
        if (!target) return { ok: false, output: 'No deployment target' }
        const dep = await k8sGet(K8S, depPath(ns, target))
        if (!dep) return { ok: false, output: `Deployment ${target} not found` }
        return { ok: true, output: `${target}: replicas=${dep.spec?.replicas} available=${dep.status?.availableReplicas ?? 0} revision=${dep.metadata?.annotations?.['deployment.kubernetes.io/revision'] ?? '?'}` }
      }

      case 'check_events': {
        const events = await k8sGet(K8S, `/api/v1/namespaces/${encodeURIComponent(ns)}/events?limit=10`)
        const evts = (events?.items ?? [])
          .filter((e: any) => e.type !== 'Normal')
          .slice(0, 5)
          .map((e: any) => `[${e.reason}] ${e.involvedObject?.name}: ${e.message?.slice(0, 80)}`)
          .join('\n') || 'No warning events'
        return { ok: true, output: evts }
      }

      case 'check_resource_usage': {
        if (!target) return { ok: false, output: 'No deployment target' }
        const dep = await k8sGet(K8S, depPath(ns, target))
        if (!dep) return { ok: false, output: `Deployment ${target} not found` }
        const c = dep.spec?.template?.spec?.containers?.[0]
        const limits   = c?.resources?.limits   ?? {}
        const requests = c?.resources?.requests ?? {}
        return { ok: true, output: `${target}: limits={cpu:${limits.cpu ?? '?'}, mem:${limits.memory ?? '?'}} requests={cpu:${requests.cpu ?? '?'}, mem:${requests.memory ?? '?'}}` }
      }

      case 'restart_deployment': {
        if (!target) return { ok: false, output: 'No deployment target' }
        const dep = await loadForChange()
        if (!dep) return { ok: false, output: `Deployment ${target} not found` }
        if (await alreadyHealthy(K8S, ns, dep)) return { ok: true, output: `Skipped: ${ns}/${target} is already healthy` }
        await k8sWrite(K8S, 'PATCH', depPath(ns, target),
          { spec: { template: { metadata: { annotations: { 'kubectl.kubernetes.io/restartedAt': new Date().toISOString() } } } } })
        return { ok: true, output: `Rollout restart triggered on ${ns}/${target}` }
      }

      case 'rollback_deployment': {
        if (!target) return { ok: false, output: 'No deployment target' }
        const dep = await loadForChange()
        if (!dep) return { ok: false, output: `Deployment ${target} not found` }
        if (await alreadyHealthy(K8S, ns, dep)) return { ok: true, output: `Skipped: ${ns}/${target} is already healthy` }
        const curRevision = parseInt(dep.metadata?.annotations?.['deployment.kubernetes.io/revision'] ?? '1', 10)
        if (curRevision <= 1) return { ok: false, output: `${target} is at revision 1; no previous revision to roll back to` }
        const rsList = await k8sGet(K8S, `/apis/apps/v1/namespaces/${encodeURIComponent(ns)}/replicasets`)
        const prevRevision = curRevision - 1
        const prevRS = (rsList?.items ?? []).find((rs: any) =>
          rs.metadata?.annotations?.['deployment.kubernetes.io/revision'] === String(prevRevision) &&
          (rs.metadata?.ownerReferences ?? []).some((o: any) => o.kind === 'Deployment' && o.name === target)
        )
        if (!prevRS) return { ok: false, output: `Previous revision (${prevRevision}) ReplicaSet not found for ${target}` }
        const prevTemplate = structuredClone(prevRS.spec?.template)
        if (!prevTemplate) return { ok: false, output: 'Previous ReplicaSet has no pod template' }
        // The ReplicaSet adds its own hash label; keeping it would orphan the new pods from the deployment selector.
        delete prevTemplate.metadata?.labels?.['pod-template-hash']
        const manifestPolicy = checkWorkloadManifest(ns, 'Deployment', { spec: { template: prevTemplate } })
        if (!manifestPolicy.ok) return { ok: false, output: manifestPolicy.error }
        await k8sWrite(K8S, 'PATCH', depPath(ns, target), { spec: { template: prevTemplate } })
        const prevImage = prevTemplate.spec?.containers?.[0]?.image ?? '?'
        return { ok: true, output: `Rolled back ${ns}/${target}: revision ${curRevision} -> ${prevRevision} (image: ${prevImage})` }
      }

      case 'scale_deployment': {
        if (!target) return { ok: false, output: 'No deployment target' }
        const dep = await loadForChange()
        if (!dep) return { ok: false, output: `Deployment ${target} not found` }
        const cur = dep.spec?.replicas ?? 1
        const next = step.replicas ?? (cur + 1)
        if (next === cur) return { ok: true, output: `Skipped: ${ns}/${target} already has ${cur} replicas` }
        const scalePolicy = checkReplicaScale(ns, next)
        if (!scalePolicy.ok) return { ok: false, output: scalePolicy.error }
        const blast = checkScaleChange(cur, next)
        if (!blast.ok) return { ok: false, output: blast.reason }
        await k8sWrite(K8S, 'PATCH', `${depPath(ns, target)}/scale`, { spec: { replicas: next } })
        return { ok: true, output: `Scaled ${ns}/${target}: ${cur} -> ${next} replicas` }
      }

      case 'patch_memory_limit': {
        if (!target) return { ok: false, output: 'No deployment target' }
        const dep = await loadForChange()
        if (!dep) return { ok: false, output: `Deployment ${target} not found` }
        if (await alreadyHealthy(K8S, ns, dep)) return { ok: true, output: `Skipped: ${ns}/${target} is already healthy` }
        const container = dep.spec?.template?.spec?.containers?.[0]
        const cur = container?.resources?.limits?.memory ?? '256Mi'
        const curMi = /Gi$/.test(cur) ? parseFloat(cur) * 1024 : parseInt(cur) || 256
        const next  = `${Math.round(curMi) + 256}Mi`
        // Strategic merge keys containers by name, so only this container's limit changes.
        const K8Spath = depPath(ns, target)
        for (const dryRun of [true, false]) {
          const r = await fetch(`${K8S}${K8Spath}${dryRun ? '?dryRun=All' : ''}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/strategic-merge-patch+json' },
            body: JSON.stringify({ spec: { template: { spec: { containers: [{ name: container?.name, resources: { limits: { memory: next } } }] } } } }),
            signal: AbortSignal.timeout(K8S_TIMEOUT_MS),
          })
          if (!r.ok) throw new Error(`${dryRun ? 'Dry-run rejected' : 'K8s PATCH'} ${r.status}: ${(await r.text().catch(() => '')).slice(0, 160)}`)
        }
        return { ok: true, output: `Memory limit patched ${ns}/${target}: ${cur} -> ${next}` }
      }

      case 'delete_crashed_pod': {
        const pods = await k8sGet(K8S, `/api/v1/namespaces/${encodeURIComponent(ns)}/pods`)
        const crashed = (pods?.items ?? []).find((p: any) =>
          (!target || p.metadata?.name?.startsWith(`${target}-`)) &&
          (p.status?.containerStatuses ?? []).some((c: any) => c.state?.waiting?.reason === 'CrashLoopBackOff')
        )
        if (!crashed) return { ok: true, output: 'No CrashLoopBackOff pods found' }
        if (!(crashed.metadata?.ownerReferences ?? []).length) return { ok: false, output: `Pod ${crashed.metadata.name} has no controller; deleting it would lose it` }
        const podName = crashed.metadata.name
        await k8sWrite(K8S, 'DELETE', `/api/v1/namespaces/${encodeURIComponent(ns)}/pods/${encodeURIComponent(podName)}`)
        return { ok: true, output: `Deleted crashed pod ${ns}/${podName}` }
      }

      case 'verify_health': {
        if (!target) return { ok: false, output: 'No deployment target' }
        const dep = await k8sGet(K8S, depPath(ns, target))
        if (!dep) return { ok: false, output: `Deployment ${target} not found` }
        const desired   = dep.spec?.replicas ?? 1
        const available = dep.status?.availableReplicas ?? 0
        const ready     = dep.status?.readyReplicas ?? 0
        const healthy   = available >= Math.ceil(desired * 0.8) && ready >= 1
        return { ok: healthy, output: `${target}: desired=${desired} available=${available} ready=${ready} -> ${healthy ? 'HEALTHY' : 'DEGRADED (rollout may still be in progress; VynK8s keeps verifying)'}` }
      }

      default:
        return { ok: false, output: `Unknown action: ${step.action}` }
    }
  } catch (e: any) {
    return { ok: false, output: `Error: ${e.message?.slice(0, 200) ?? 'unknown'}` }
  }
}

const appBase = () => (process.env.NEXTAUTH_URL ?? 'http://localhost:4030').replace(/\/$/, '')

async function notifyPlan(plan: RemediationPlan, event: string, title: string, state: string, detail: string) {
  await notifyIncident({
    id:       plan.id,
    title,
    detail:   detail.slice(0, 1500),
    severity: plan.severity,
    service:  plan.service,
    state,
    url:      `${appBase()}/autonomous?plan=${encodeURIComponent(plan.id)}`,
    card:     buildActionCard(plan, getAutonomyPolicy(readConfig(), plan.cluster?.environment), appBase()),
  }, event).catch(() => undefined)
}

/** Background watch after a change; restores the previous state if things got worse. */
async function verifyInBackground(K8S: string, plan: RemediationPlan, snapshots: DeploymentSnapshot[], actor: string) {
  const policy = getAutonomyPolicy(readConfig())
  const outcome = await verifyAndUndo(snapshots, {
    getStatus: async (ns, name) => {
      const dep = await k8sGet(K8S, depPath(ns, name)).catch(() => null)
      return dep ? { desired: dep.spec?.replicas ?? 1, updated: dep.status?.updatedReplicas ?? 0, available: dep.status?.availableReplicas ?? 0 } : null
    },
    restore: async snap => {
      await k8sWrite(K8S, 'PATCH', depPath(snap.namespace, snap.name), { spec: { replicas: snap.replicas, template: snap.template } })
    },
    killSwitch: () => getAutonomyPolicy(readConfig()).killSwitch,
  }, policy.verifySeconds * 1000).catch((e: any) => ({ status: 'degraded' as const, detail: `Verification error: ${e?.message ?? e}` }))

  const verification = { status: outcome.status, checkedAt: new Date().toISOString(), detail: outcome.detail.slice(0, 500) }
  updatePlan(plan.id, { verification })
  appendAuditLog({ ts: verification.checkedAt, user: actor, action: `autonomous.plan.verify.${outcome.status}`, detail: `Plan ${plan.id}: ${verification.detail}` })
  const titles = {
    healthy:     `Fixed and verified: ${plan.incidentTitle}`,
    degraded:    `Fix applied but still unhealthy: ${plan.incidentTitle} (needs a human)`,
    rolled_back: `Fix made things worse and was undone: ${plan.incidentTitle} (needs a human)`,
  }
  await notifyPlan({ ...plan, verification }, `plan.verified.${outcome.status}`, titles[outcome.status], `verification: ${outcome.status}`, outcome.detail)
}

// ── POST: approve + execute ───────────────────────────────────────────────────
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  let body: any = {}
  try { body = await req.json() } catch {}

  const isAutoApprove = body?.auto === true && hasInternalSecret(req.headers)
  let session: any = null
  if (!isAutoApprove) {
    const deny = await assertOperator()
    if (deny) return deny
    session = await auth()
  }

  const plan = readPlans().find(p => p.id === id)
  if (!plan) return NextResponse.json({ error: 'Plan not found' }, { status: 404 })
  if (plan.status === 'dismissed') return NextResponse.json({ error: 'Plan was dismissed' }, { status: 400 })
  if (plan.status === 'executing' || plan.status === 'done' || executing.has(id)) {
    return NextResponse.json({ error: `Plan already ${plan.status === 'done' ? 'done' : 'executing'}` }, { status: 409 })
  }

  // Execute against the cluster the plan was made for, never whichever cluster the browser has selected now.
  const K8S = plan.cluster?.url ?? await resolveK8sUrl()
  if (plan.cluster?.url && !isRegisteredUrl(K8S, 'k8sUrl', 'K8S_API_URL')) {
    return NextResponse.json({ error: `Cluster "${plan.cluster.name}" is no longer registered; this plan cannot be executed.` }, { status: 409 })
  }

  const cfg    = readConfig()
  // Environment is re-read so a cluster re-labelled as production since the plan was made gets the stricter rules.
  const policy = getAutonomyPolicy(cfg, clusterTargetFor(K8S).environment)
  const stepsWithNs = plan.steps.map(s => ({ action: s.action, namespace: s.namespace || plan.namespace }))
  const mutating = stepsWithNs.filter(s => isMutatingAction(s.action))

  if (isAutoApprove) {
    if (exceedsAutoRisk(plan.steps, cfg.auto_execute_max_risk)) {
      return NextResponse.json({ error: 'Plan exceeds the auto-execute risk limit; operator approval required' }, { status: 403 })
    }
    const blocked = mutating.map(s => checkAutoExecution(s.action, s.namespace, policy)).find(d => !d.ok)
    if (blocked && !blocked.ok) return NextResponse.json({ error: blocked.reason }, { status: 403 })
    const budget = checkAutoBudget(recentAutoActionTimes(), policy)
    if (!budget.ok) return NextResponse.json({ error: budget.reason }, { status: 429 })
  } else {
    const approval = checkHumanApproval(stepsWithNs, (session?.user as any)?.role, policy)
    if (!approval.ok) return NextResponse.json({ error: approval.reason }, { status: 403 })
  }

  if (!K8S) return NextResponse.json({ error: 'K8S_API_URL not configured' }, { status: 503 })

  const approvedBy = isAutoApprove ? 'system' : ((session?.user as any)?.email ?? 'operator')
  const nowIso     = new Date().toISOString()

  executing.add(id)
  try {
    updatePlan(id, { status: 'executing', approvedBy, executedAt: nowIso })

    const results: { step: string; ok: boolean; output: string }[] = []
    const snapshots = new Map<string, DeploymentSnapshot>()
    let allOk = true
    let changed = false

    for (const step of plan.steps) {
      const r = await executeStep(K8S, step, plan.namespace, snapshots)
      results.push({ step: step.action, ok: r.ok, output: r.output })
      if (r.ok && isMutatingAction(step.action) && !r.output.startsWith('Skipped') && !r.output.startsWith('No CrashLoopBackOff')) {
        changed = true
        if (isAutoApprove) recordAutoAction({ source: 'autonomous.plan', action: step.action, namespace: step.namespace || plan.namespace, target: step.target ?? '' })
      }
      if (!r.ok && ACTION_VOCAB[step.action]?.risk !== 'low') {
        allOk = false
        break  // stop on remediation failure, continue through read failures
      }
    }

    const finalStatus: RemediationPlan['status'] = allOk ? 'done' : 'failed'
    const verifyTargets = [...snapshots.values()]
    const verification = changed && verifyTargets.length
      ? { status: 'verifying' as const, checkedAt: new Date().toISOString(), detail: `Watching ${verifyTargets.map(s => `${s.namespace}/${s.name}`).join(', ')} for ${policy.verifySeconds}s` }
      : undefined
    updatePlan(id, { status: finalStatus, results, ...(verification ? { verification } : {}) })

    appendAuditLog({
      ts:     nowIso,
      user:   approvedBy,
      action: `autonomous.plan.${finalStatus}`,
      detail: `Plan ${id} for ${plan.incidentId}: ${plan.steps.length} steps, ${results.filter(r => r.ok).length} passed`,
    }, req)

    const updated: RemediationPlan = { ...plan, status: finalStatus, results, approvedBy, ...(verification ? { verification } : {}) }
    const summary = results.map((r, i) => `${i + 1}. ${r.ok ? 'OK' : 'FAILED'} ${r.step} - ${r.output.split('\n')[0]}`).join('\n')
    await notifyPlan(updated, allOk ? 'plan.executed' : 'plan.failed',
      `${allOk ? 'Fix executed' : 'Fix failed'} by ${approvedBy === 'system' ? 'VynK8s (automatic)' : approvedBy}: ${plan.incidentTitle}`,
      allOk ? (verification ? 'executed, verifying' : 'executed') : 'failed - needs a human', summary)

    if (verification) void verifyInBackground(K8S, updated, verifyTargets, approvedBy)

    return NextResponse.json({ ok: true, status: finalStatus, results, verification })
  } finally {
    executing.delete(id)
  }
}

// ── DELETE: dismiss ──────────────────────────────────────────────────────────
export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const deny = await assertOperator()
  if (deny) return deny

  const { id } = await context.params

  const plans = readPlans()
  const plan  = plans.find(p => p.id === id)
  if (!plan) return NextResponse.json({ error: 'Plan not found' }, { status: 404 })

  updatePlan(id, { status: 'dismissed' })
  return NextResponse.json({ ok: true })
}
