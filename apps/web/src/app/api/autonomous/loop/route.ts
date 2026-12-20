import { NextResponse }  from 'next/server'
import { assertOperator } from '@/lib/rbac'
import { readConfig, appendAuditLog } from '@/app/api/settings/config/shared'
import { appendFileSync, existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import {
  readActions,
  readOutcomes,
  appendOutcome,
  buildPersistedCooldown,
  getEffectiveThreshold,
} from '@/lib/autonomousLearning'
import { resolveK8sUrl , K8S_TIMEOUT_MS } from '@/lib/cluster'
import { hasInternalSecret, internalFetch } from '@/lib/internal'
import { checkNamespaceMutation, checkReplicaScale } from '@/lib/k8s-write-policy'
import { allowAutoAction, recordAutoAction } from '@/lib/autonomy-ledger'
import { checkScaleChange } from '@/lib/autonomy-policy'

const SLACK = (process.env.SLACK_WEBHOOK_URL ?? '')

const DATA_DIR = join(process.cwd(), 'data')
const LOG_FILE = join(DATA_DIR, 'autonomous.log.jsonl')

const COOLDOWN_MS      = 60 * 60 * 1000
const VERIFY_AFTER_MS  =  5 * 60 * 1000
const VERIFY_BEFORE_MS =  2 * 60 * 60 * 1000

// Stuck-Terminating pod cleanup: a deterministic status check (not an AI
// prediction), so it has its own thresholds instead of a confidence score.
const STUCK_TERMINATING_ACTION      = 'delete_stuck_pod'
const STUCK_TERMINATING_THRESHOLD_MS = 15 * 60 * 1000   // must be this far past its own grace period
const STUCK_TERMINATING_COOLDOWN_MS  = 60 * 60 * 1000   // per-pod: don't retry the same pod sooner than this
const STUCK_TERMINATING_MAX_PER_24H  = 10               // cluster-wide cap; beyond this, flag for manual review

// In-memory cooldown ? hydrated from log on startup/every 5 min (restart-safe)
const actionCooldown     = new Map<string, number>()
const dryRunSeen         = new Map<string, number>()
let   cooldownHydratedAt = 0
let   loopRunning         = false

type WorkloadKind = 'Deployment' | 'StatefulSet' | 'DaemonSet'
const WORKLOAD_PATH: Record<WorkloadKind, string> = { Deployment: 'deployments', StatefulSet: 'statefulsets', DaemonSet: 'daemonsets' }
const workloadPath = (kind: WorkloadKind, name: string, namespace: string) =>
  `/apis/apps/v1/namespaces/${encodeURIComponent(namespace)}/${WORKLOAD_PATH[kind]}/${encodeURIComponent(name)}`

interface AutonomousAction {
  id:          string
  ts:          string
  insightId:   string
  insight:     string
  action:      string
  target:      string
  namespace:   string
  confidence:  number
  dryRun:      boolean
  result:      'ok' | 'failed' | 'dry_run' | 'skipped_cooldown' | 'unresolvable' | 'blocked'
  error?:      string
  patternKey?: string
  workloadKind?: WorkloadKind
}

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

function derivePatternKey(action: string, title: string): string {
  const t = title.toLowerCase()
  if (action === 'restart_deployment') {
    if (t.includes('oom') || t.includes('kill') || t.includes('memory')) return `${action}:oom`
    if (t.includes('cpu throttl'))                                        return `${action}:throttle`
    return `${action}:crash`
  }
  return `${action}:generic`
}

function appendLog(entry: AutonomousAction) {
  try {
    if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true })
    appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n', 'utf8')
  } catch { /* non-critical */ }
}

/** Merge persisted cooldown from log into in-memory map (at most every 5 min) */
function hydrateCooldown() {
  const now = Date.now()
  if (now - cooldownHydratedAt < 5 * 60 * 1000) return
  for (const [k, ts] of buildPersistedCooldown(COOLDOWN_MS)) {
    const existing = actionCooldown.get(k) ?? 0
    if (ts > existing) actionCooldown.set(k, ts)
  }
  cooldownHydratedAt = now
}

async function k8sGet(path: string) {
  const K8S = await resolveK8sUrl()
  if (!K8S) return null
  try {
    const r = await fetch(`${K8S}${path}`, { signal: AbortSignal.timeout(K8S_TIMEOUT_MS), cache: 'no-store' })
    return r.ok ? r.json() : null
  } catch { return null }
}

async function k8sPatch(path: string, body: unknown) {
  const K8S = await resolveK8sUrl()
  if (!K8S) throw new Error('K8S_API_URL not configured')
  const r = await fetch(`${K8S}${path}`, {
    method:  'PATCH',
    headers: { 'Content-Type': 'application/merge-patch+json' },
    body:    JSON.stringify(body),
    signal:  AbortSignal.timeout(10000),
  })
  if (!r.ok) throw new Error(`K8s PATCH ${r.status}: ${await r.text().catch(() => '')}`)
  return r.json()
}

// Walk pod ? ReplicaSet ? Deployment to resolve the owning deployment name
async function resolveWorkload(podName: string, namespace: string): Promise<{ kind: WorkloadKind; name: string } | null> {
  try {
    const pod = await k8sGet(`/api/v1/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(podName)}`)
    const owners: any[] = pod?.metadata?.ownerReferences ?? []
    const direct = owners.find(o => o.kind === 'StatefulSet' || o.kind === 'DaemonSet')
    if (direct?.name) return { kind: direct.kind as WorkloadKind, name: direct.name }
    const rs = owners.find(o => o.kind === 'ReplicaSet')
    if (rs) {
      const rsData = await k8sGet(`/apis/apps/v1/namespaces/${encodeURIComponent(namespace)}/replicasets/${encodeURIComponent(rs.name)}`)
      const dep = rsData?.metadata?.ownerReferences?.find((o: any) => o.kind === 'Deployment')
      if (dep?.name) return { kind: 'Deployment', name: dep.name }
    }
  } catch { /* fall through */ }
  for (const kind of ['Deployment', 'StatefulSet', 'DaemonSet'] as const) {
    if (await k8sGet(workloadPath(kind, podName, namespace))) return { kind, name: podName }
  }
  return null
}

async function restartWorkload(kind: WorkloadKind, name: string, namespace: string) {
  await k8sPatch(
    workloadPath(kind, name, namespace),
    { spec: { template: { metadata: { annotations: { 'kubectl.kubernetes.io/restartedAt': new Date().toISOString() } } } } },
  )
}

/**
 * Delete the most problematic pod (highest restart count) owned by a deployment.
 * The deployment controller immediately recreates it ? equivalent to kubectl rollout restart
 * but at pod granularity, without touching the deployment spec.
 */
async function deletePod(deploymentName: string, namespace: string): Promise<string> {
  // Try common label selectors ? deployments use app=, app.kubernetes.io/name=, or name=
  let items: any[] = []
  for (const labelKey of ['app', 'app.kubernetes.io/name', 'name']) {
    const pods = await k8sGet(
      `/api/v1/namespaces/${encodeURIComponent(namespace)}/pods?labelSelector=${encodeURIComponent(`${labelKey}=${deploymentName}`)}`,
    )
    items = pods?.items ?? []
    if (items.length > 0) break
  }
  if (items.length === 0) throw new Error(`No pods found for deployment "${deploymentName}" in "${namespace}"`)

  // Pick the pod with the highest restart count
  const target = items.reduce((worst, p) => {
    const restarts = (p.status?.containerStatuses ?? []).reduce((s: number, c: any) => s + (c.restartCount ?? 0), 0)
    const worstRestarts = (worst.status?.containerStatuses ?? []).reduce((s: number, c: any) => s + (c.restartCount ?? 0), 0)
    return restarts > worstRestarts ? p : worst
  }, items[0])

  const podName = target.metadata.name
  const K8S = await resolveK8sUrl()
  if (!K8S) throw new Error('K8S_API_URL not configured')
  const r = await fetch(
    `${K8S}/api/v1/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(podName)}`,
    { method: 'DELETE', signal: AbortSignal.timeout(10000) },
  )
  if (!r.ok) throw new Error(`K8s DELETE pod ${r.status}: ${await r.text().catch(() => '')}`)
  return podName
}

/** Force-delete a specific, already-identified pod (grace period 0). Unlike
 * deletePod(), this targets a known pod directly rather than resolving one by
 * label from a workload name — used for the stuck-Terminating cleanup, where
 * the exact pod is already in hand from the cluster-wide pod scan. */
async function forceDeleteStuckPod(namespace: string, podName: string): Promise<void> {
  const K8S = await resolveK8sUrl()
  if (!K8S) throw new Error('K8S_API_URL not configured')
  const r = await fetch(
    `${K8S}/api/v1/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(podName)}?gracePeriodSeconds=0`,
    { method: 'DELETE', signal: AbortSignal.timeout(10000) },
  )
  // A 404 means it already cleared on its own between detection and deletion — treat as success.
  if (!r.ok && r.status !== 404) throw new Error(`K8s DELETE pod ${r.status}: ${await r.text().catch(() => '')}`)
}

async function scaleWorkload(kind: WorkloadKind, name: string, namespace: string, replicas: number) {
  if (kind === 'DaemonSet') throw new Error('DaemonSets cannot be scaled')
  await k8sPatch(`${workloadPath(kind, name, namespace)}/scale`, { spec: { replicas } })
}

/** Parse a target replica count from an insight's suggestedAction or evidence. */
function parseTargetReplicas(ins: any, currentReplicas: number): number {
  const src = [ins.suggestedAction ?? '', ...(ins.evidence ?? [])].join(' ')
  const m = src.match(/(?:scale(?:\s+to)?|replicas?[=:\s]+|--replicas[=\s]+)(\d+)/i)
  if (m) return Math.max(1, parseInt(m[1], 10))
  // No explicit count ? scale up by 2 (minimum meaningful increment)
  return Math.max(1, currentReplicas + 2)
}

async function slackNotify(text: string) {
  if (!SLACK) return
  try {
    await fetch(SLACK, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ text }),
      signal:  AbortSignal.timeout(K8S_TIMEOUT_MS),
    })
  } catch { /* non-critical */ }
}

// ?? Outcome verification ???????????????????????????????????????????????????????

async function checkWorkloadHealth(
  name: string, namespace: string, kind: WorkloadKind = 'Deployment',
): Promise<'resolved' | 'persisted' | 'unknown'> {
  const dep = await k8sGet(workloadPath(kind, name, namespace))
  if (!dep) return 'unknown'

  const ready   = dep.status?.[kind === 'DaemonSet' ? 'numberReady' : 'readyReplicas'] ?? 0
  const desired = kind === 'DaemonSet' ? (dep.status?.desiredNumberScheduled ?? 1) : (dep.spec?.replicas ?? 1)
  const avail   = (kind === 'DaemonSet' ? dep.status?.numberAvailable : dep.status?.availableReplicas) ?? ready

  if (avail < Math.ceil(desired * 0.8) || ready < 1) return 'persisted'

  try {
    let crashPods: any[] = []
    for (const labelKey of ['app', 'app.kubernetes.io/name', 'name']) {
      const pods = await k8sGet(
        `/api/v1/namespaces/${encodeURIComponent(namespace)}/pods?labelSelector=${encodeURIComponent(`${labelKey}=${name}`)}`,
      )
      crashPods = pods?.items ?? []
      if (crashPods.length > 0) break
    }
    const crashLooping = crashPods.some((p: any) =>
      p.status?.containerStatuses?.some((c: any) =>
        c.state?.waiting?.reason === 'CrashLoopBackOff' || (c.restartCount ?? 0) > 5,
      ),
    )
    if (crashLooping) return 'persisted'
  } catch { /* ignore */ }

  return 'resolved'
}

/**
 * Runs at the start of each loop cycle.
 * Verifies 'ok' actions that are ?5 min and ?2 h old and haven't been checked yet.
 * Writes outcome entries that the learning engine reads on the next cycle.
 */
async function runPendingVerifications(): Promise<{ count: number; resolved: number; persisted: number }> {
  const now         = Date.now()
  const actions     = readActions()
  const outcomes    = readOutcomes()
  const verifiedIds = new Set(outcomes.map(o => o.actionId))

  const pending = actions.filter(a => {
    if (!a.id || a.result !== 'ok' || verifiedIds.has(a.id)) return false
    const age = now - new Date(a.ts).getTime()
    return age >= VERIFY_AFTER_MS && age <= VERIFY_BEFORE_MS
  })

  let resolved = 0, persisted = 0

  for (const a of pending) {
    let outcome: 'resolved' | 'persisted' | 'unknown' = 'unknown'
    if (a.action === 'restart_deployment' || a.action === 'scale_deployment') {
      outcome = await checkWorkloadHealth(a.target, a.namespace, a.workloadKind ?? 'Deployment')
    }
    appendOutcome({ actionId: a.id, ts: new Date().toISOString(), outcome, detail: `${a.namespace}/${a.target}` })
    if (outcome === 'resolved')  resolved++
    if (outcome === 'persisted') persisted++
  }

  return { count: pending.length, resolved, persisted }
}

// ?? POST handler ???????????????????????????????????????????????????????????????

async function callInternal(path: string, timeoutMs: number): Promise<any> {
  try {
    const r = await internalFetch(path, { method: 'POST', timeoutMs })
    if (r.ok) return await r.json()
    console.error(`[autonomous] ${path} returned HTTP ${r.status}`)
    return { ok: false, error: `HTTP ${r.status}` }
  } catch (e: any) {
    console.error(`[autonomous] ${path} failed: ${e.message}`)
    return { ok: false, error: e.message }
  }
}

async function runLoop(req: Request) {
  // Allow server-side cron calls authenticated via CRON_SECRET
  const isCronCall = hasInternalSecret(req.headers)

  if (!isCronCall) {
    const deny = await assertOperator()
    if (deny) return deny
  }

  const cfg = readConfig()

  // Auto-escalation: runs every cycle, independent of the healing toggle
  const autoEscResult = await callInternal('/api/incidents/auto-escalate', 15000)

  // Auto-runbook trigger: runs every cycle, independent of the healing toggle
  const autoRunbookResult = await callInternal('/api/automation/auto-trigger', 30000)

  // L5: AI remediation plan generation
  const autoPlanResult = await callInternal('/api/autonomous/plan', 30000)

  const enabled        = !!(cfg as any).autonomous_enabled
  const dryRun         = (cfg as any).autonomous_dry_run !== false
  const baseThreshold  = ((cfg as any).autonomous_confidence_threshold as number) ?? 80
  const allowedActions: string[] = (cfg as any).autonomous_allowed_actions ?? ['restart_deployment']

  if (!enabled) {
    return NextResponse.json({
      ok: true, skipped: true,
      reason: 'Autonomous healing is disabled.',
      autoEscalation: autoEscResult,
      ranAt: new Date().toISOString(),
    })
  }

  // 1. Hydrate cooldown from persisted log (restart-safe)
  hydrateCooldown()

  // 2. Verify outcomes from previous loop runs (feeds learning engine)
  const verification = await runPendingVerifications()

  // 3. Fetch live AI insights
  let insights: any[] = []
  try {
    const r = await internalFetch('/api/ai/insights?heal=1', { method: 'GET', timeoutMs: 20000 })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    insights = (await r.json()).insights ?? []
  } catch (e: any) {
    console.error(`[autonomous] insights unavailable: ${e.message}`)
    return NextResponse.json({ ok: false, error: `Insights unavailable: ${e.message}` }, { status: 500 })
  }

  // ?? Process predictions ????????????????????????????????????????????????
  const actions: AutonomousAction[] = []
  const processed = new Set<string>()

  for (const ins of insights) {
    if (ins.kind !== 'prediction' && ins.kind !== 'rca') continue
    const confidence: number = ins.confidence ?? 0
    if (ins.severity !== 'critical' && ins.severity !== 'high') continue

    const titleLc = (ins.title ?? '').toLowerCase()
    let action: string | null = null
    if (titleLc.includes('restart') || titleLc.includes('crash') ||
        titleLc.includes('oom')     || titleLc.includes('kill')  ||
        titleLc.includes('memory pressure')) {
      action = 'restart_deployment'
    } else if (
      titleLc.includes('scale') || titleLc.includes('under-provision') ||
      titleLc.includes('replica') || titleLc.includes('traffic spike') ||
      (titleLc.includes('cpu throttl') && titleLc.includes('scale'))
    ) {
      action = 'scale_deployment'
    }
    if (!action || !allowedActions.includes(action)) continue

    // Derive pattern key and apply learning-adjusted threshold
    const patternKey      = derivePatternKey(action, ins.title ?? '')
    const effectiveThresh = getEffectiveThreshold(baseThreshold, patternKey)
    if (confidence < effectiveThresh) continue

    // Extract namespace + target name
    const evidenceNs = (ins.evidence ?? []).find((e: string) => e.startsWith('Namespace:'))
    const namespace  = evidenceNs?.split(':')[1]?.trim() ?? 'default'
    const titleMatch = ins.title?.match(/[:\-]\s*([\w.\-]+)$/)
    const rawName    = titleMatch?.[1]?.trim() ?? ''
    if (!rawName) continue

    const cooldownKey = `${action}:${namespace}/${rawName}`
    if (processed.has(cooldownKey)) continue
    processed.add(cooldownKey)

    // Per-workload cooldown
    const lastRun = actionCooldown.get(cooldownKey) ?? 0
    if (Date.now() - lastRun < COOLDOWN_MS) {
      actions.push({
        id: generateId(), ts: new Date().toISOString(),
        insightId: ins.id, insight: ins.title, action,
        target: rawName, namespace, confidence, dryRun,
        result: 'skipped_cooldown', patternKey,
      })
      continue
    }

    // Dry-run entries are throttled per workload too, so the log stays reviewable
    if (dryRun && Date.now() - (dryRunSeen.get(cooldownKey) ?? 0) < COOLDOWN_MS) continue

    const entry: AutonomousAction = {
      id: generateId(), ts: new Date().toISOString(),
      insightId: ins.id, insight: ins.title, action,
      target: rawName, namespace, confidence, dryRun,
      result: 'dry_run', patternKey,
    }

    const namespacePolicy = checkNamespaceMutation(namespace)
    if (!namespacePolicy.ok) {
      entry.result = 'blocked'
      entry.error = namespacePolicy.error
      appendLog(entry)
      actions.push(entry)
      continue
    }

    if (dryRun) {
      dryRunSeen.set(cooldownKey, Date.now())
      const wl = await resolveWorkload(rawName, namespace)
      if (wl) { entry.target = wl.name; entry.workloadKind = wl.kind }
      else entry.error = `Would be unresolvable: no workload found for "${rawName}" in "${namespace}"`
      appendLog(entry)
      actions.push(entry)
      continue
    }

    // Live execution: the autonomy policy (level, kill switch, safe-action catalogue, hourly budget) has the final say.
    const autoGate = await allowAutoAction(action, namespace)
    if (!autoGate.ok) {
      if (Date.now() - (dryRunSeen.get(`blocked:${cooldownKey}`) ?? 0) < COOLDOWN_MS) continue
      dryRunSeen.set(`blocked:${cooldownKey}`, Date.now())
      entry.result = 'blocked'
      entry.error  = autoGate.reason
      appendLog(entry)
      actions.push(entry)
      continue
    }
    try {
      const wl = await resolveWorkload(rawName, namespace)
      if (!wl) {
        entry.result = 'unresolvable'
        entry.error  = `Could not resolve workload for "${rawName}" in namespace "${namespace}"`
      } else {
        const deployName = wl.name
        entry.target = deployName
        entry.workloadKind = wl.kind
        if (action === 'restart_deployment') {
          await restartWorkload(wl.kind, deployName, namespace)
        } else if (action === 'delete_pod') {
          const deletedPod = await deletePod(deployName, namespace)
          entry.insight = `${entry.insight} (deleted pod: ${deletedPod})`
        } else if (action === 'scale_deployment') {
          const dep = await k8sGet(workloadPath(wl.kind, deployName, namespace))
          const currentReplicas: number = dep?.spec?.replicas ?? 1
          const targetReplicas = parseTargetReplicas(ins, currentReplicas)
          const scalePolicy = checkReplicaScale(namespace, targetReplicas)
          const scaleStep = checkScaleChange(currentReplicas, targetReplicas)
          if (!scalePolicy.ok || !scaleStep.ok) {
            entry.result = 'blocked'
            entry.error = scalePolicy.ok ? (scaleStep as { reason: string }).reason : scalePolicy.error
            appendLog(entry)
            actions.push(entry)
            continue
          }
          await scaleWorkload(wl.kind, deployName, namespace, targetReplicas)
          ;(entry as any).targetReplicas = targetReplicas
          entry.insight = `${entry.insight} (${currentReplicas}->${targetReplicas} replicas)`
        }
        actionCooldown.set(cooldownKey, Date.now())
        recordAutoAction({ source: 'autonomous.loop', action, namespace, target: deployName })
        entry.result = 'ok'
        await slackNotify(
          `*VynK8s Auto-Heal*\n` +
          `- Action: \`${action}\`\n` +
          `- Target: \`${namespace}/${deployName}\`\n` +
          `- Confidence: ${confidence}% (threshold: ${effectiveThresh}%)\n` +
          `- Trigger: ${ins.title}\n` +
          `- Pattern: \`${patternKey}\`\n` +
          `- Stop further auto-actions: turn on the kill switch in VynK8s > Autonomous`,
        )
        appendAuditLog({
          ts:     new Date().toISOString(),
          user:   'autonomous-agent',
          action: `autonomous.${action}`,
          detail: `${namespace}/${deployName} (conf ${confidence}%, eff-threshold ${effectiveThresh}%, pattern ${patternKey})`,
        })
      }
    } catch (e: any) {
      entry.result = 'failed'
      entry.error  = e.message
    }

    appendLog(entry)
    actions.push(entry)
  }

  // ── Stuck-Terminating pod cleanup ──────────────────────────────────────────
  // Deterministic status check, independent of the AI-insight/confidence
  // pathway above: force-deletes pods that have sat in Terminating well past
  // their own grace period. Still respects the master enabled/dryRun toggle
  // (already gated by the early return above) and the "Delete Pod" checkbox.
  if (allowedActions.includes('delete_pod')) {
    try {
      const allPods = await k8sGet('/api/v1/pods')
      const stuckLog = readActions().filter(a => a.action === STUCK_TERMINATING_ACTION)
      const nowTs = Date.now()
      let dailyCount = stuckLog.filter(a => nowTs - Date.parse(a.ts) < 24 * 3600_000).length
      const lastAttempt = (key: string) =>
        stuckLog.filter(a => a.target === key).reduce((max, a) => Math.max(max, Date.parse(a.ts) || 0), 0)

      for (const pod of (allPods?.items ?? [])) {
        const delTs = pod.metadata?.deletionTimestamp
        if (!delTs) continue
        const graceSecs = pod.metadata?.deletionGracePeriodSeconds ?? pod.spec?.terminationGracePeriodSeconds ?? 30
        const stuckMs = nowTs - (Date.parse(delTs) + graceSecs * 1000)
        if (!(stuckMs >= STUCK_TERMINATING_THRESHOLD_MS)) continue

        const namespace = pod.metadata.namespace
        const podName   = pod.metadata.name
        const targetKey = `${namespace}/${podName}:${pod.metadata.uid}`
        if (nowTs - lastAttempt(targetKey) < STUCK_TERMINATING_COOLDOWN_MS) continue

        const stuckMins = Math.round(stuckMs / 60_000)
        const entry: AutonomousAction = {
          id: generateId(), ts: new Date().toISOString(),
          insightId: `stuck-terminating:${pod.metadata.uid}`,
          insight:   `Pod stuck Terminating ${stuckMins}+ min past its grace period`,
          action:    STUCK_TERMINATING_ACTION, target: targetKey, namespace,
          confidence: 100, dryRun, result: 'dry_run',
        }

        const namespacePolicy = checkNamespaceMutation(namespace)
        if (!namespacePolicy.ok) {
          entry.result = 'blocked'
          entry.error = namespacePolicy.error
          appendLog(entry); actions.push(entry); continue
        }

        if (dryRun) {
          appendLog(entry); actions.push(entry); continue
        }
        if (dailyCount >= STUCK_TERMINATING_MAX_PER_24H) {
          entry.result = 'skipped_cooldown'
          entry.error  = `Daily limit of ${STUCK_TERMINATING_MAX_PER_24H} stuck-pod cleanups reached; manual investigation needed.`
          appendLog(entry); actions.push(entry); continue
        }
        const stuckGate = await allowAutoAction(STUCK_TERMINATING_ACTION, namespace)
        if (!stuckGate.ok) {
          if (Date.now() - (dryRunSeen.get(`blocked:${targetKey}`) ?? 0) < STUCK_TERMINATING_COOLDOWN_MS) continue
          dryRunSeen.set(`blocked:${targetKey}`, Date.now())
          entry.result = 'blocked'
          entry.error  = stuckGate.reason
          appendLog(entry); actions.push(entry); continue
        }

        try {
          await forceDeleteStuckPod(namespace, podName)
          recordAutoAction({ source: 'autonomous.loop', action: STUCK_TERMINATING_ACTION, namespace, target: podName })
          entry.result = 'ok'
          dailyCount++
          await slackNotify(
            `\uD83E\uDDF9 *VynK8s Auto-Heal*\n` +
            `\u2022 Action: \`${STUCK_TERMINATING_ACTION}\`\n` +
            `\u2022 Target: \`${namespace}/${podName}\`\n` +
            `\u2022 Reason: stuck Terminating ${stuckMins}+ min past grace period`,
          )
          appendAuditLog({
            ts:     entry.ts,
            user:   'autonomous-agent',
            action: `autonomous.${STUCK_TERMINATING_ACTION}`,
            detail: `${namespace}/${podName} force-deleted (stuck Terminating ${stuckMins}+ min past grace period)`,
          })
        } catch (e: any) {
          entry.result = 'failed'
          entry.error  = e.message
        }
        appendLog(entry)
        actions.push(entry)
      }
    } catch (e: any) {
      console.error(`[autonomous] stuck-pod scan failed: ${e.message}`)
    }
  }

  return NextResponse.json({
    ok:                 true,
    dryRun,
    enabled,
    insightsAnalyzed:   insights.length,
    predictionsMatched: actions.length,
    actionsOk:          actions.filter(a => a.result === 'ok').length,
    actionsDryRun:      actions.filter(a => a.result === 'dry_run').length,
    actionsCooldown:    actions.filter(a => a.result === 'skipped_cooldown').length,
    actionsBlocked:     actions.filter(a => a.result === 'blocked').length,
    actionsFailed:      actions.filter(a => a.result === 'failed' || a.result === 'unresolvable').length,
    verificationsRun:   verification.count,
    verificationResult: verification,
    autoEscalation:     autoEscResult,
    autoRunbooks:       autoRunbookResult,
    autoPlans:          autoPlanResult,
    actions,
    ranAt: new Date().toISOString(),
  })
}

// Browser hook and server cron can fire together; overlapping cycles would double-act.
export async function POST(req: Request) {
  if (loopRunning) return NextResponse.json({ ok: true, skipped: true, reason: 'Loop already running' })
  loopRunning = true
  try {
    return await runLoop(req)
  } finally {
    loopRunning = false
  }
}
