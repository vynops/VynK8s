/**
 * POST /api/autonomous/plan
 *
 * Generates a multi-step remediation plan for an open incident using the configured LLM.
 * Called by the autonomous loop every cycle for incidents without a plan yet.
 *
 * The LLM picks and sequences from a validated VOCABULARY of known-safe primitives ?
 * it cannot invent new commands. Novel strategy, bounded execution.
 *
 * Plan stored in data/autonomous.plans.jsonl.
 * Returns { plan } or { skipped, reason }.
 */
import { NextResponse }                                  from 'next/server'
import { readConfig }                                    from '@/app/api/settings/config/shared'
import { manualStore, buildAutoIncidents }               from '@/app/api/incidents/shared'
import type { IncidentDoc }                              from '@/app/api/incidents/shared'
import { resolveClusterTarget, resolveK8sUrl, K8S_TIMEOUT_MS } from '@/lib/cluster'
import { assertOperator, assertSession }                from '@/lib/rbac'
import { hasInternalSecret, internalFetch }              from '@/lib/internal'
import { notifyIncident }                                from '@/lib/notify'
import { isUnhealthyPod, sanitizeLogTail, summarizeDeployments, summarizePods, summarizeWarningEvents } from '@/lib/plan-evidence'
import { generateIncidentPlan }                          from '@/lib/incident-plan-generator'
import { checkAutoExecution, getAutonomyPolicy, isMutatingAction, isProductionTarget, checkAutoBudget } from '@/lib/autonomy-policy'
import { recentAutoActionTimes }                          from '@/lib/autonomy-ledger'
import { buildActionCard }                                from '@/lib/action-card'
import {
  ACTION_VOCAB,
  exceedsAutoRisk,
  readPlans,
  appendPlan,
  updatePlan,
} from '@/app/api/autonomous/plan/shared'
import type { RemediationPlan } from '@/app/api/autonomous/plan/shared'

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

// ── Gather live context for the LLM????
async function gatherLiveContext(service: string, namespace: string): Promise<string> {
  const lines: string[] = []
  try {
    const K8S = await resolveK8sUrl()
    if (!K8S) return '(K8s unavailable)'

    // Pod status
    const pods = await fetch(`${K8S}/api/v1/namespaces/${encodeURIComponent(namespace)}/pods`,
      { signal: AbortSignal.timeout(K8S_TIMEOUT_MS) }).then(r => r.ok ? r.json() : null).catch(() => null)

    if (pods?.items) {
      lines.push(`PODS in ${namespace}:\n${summarizePods(pods.items).join('\n')}`)

      // Logs from the previous (crashed) container of the worst pod usually name the real cause.
      const sick = (pods.items as any[]).find(p => isUnhealthyPod(p) && (p.status?.containerStatuses?.[0]?.restartCount ?? 0) > 0)
      if (sick) {
        const container = sick.spec?.containers?.[0]?.name
        const logUrl = `${K8S}/api/v1/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(sick.metadata.name)}/log?previous=true&tailLines=40${container ? `&container=${encodeURIComponent(container)}` : ''}`
        const logText = await fetch(logUrl, { signal: AbortSignal.timeout(K8S_TIMEOUT_MS) })
          .then(r => r.ok ? r.text() : '').catch(() => '')
        const tail = sanitizeLogTail(logText)
        if (tail.length) lines.push(`PREVIOUS CONTAINER LOGS (${sick.metadata.name}, last ${tail.length} lines):\n${tail.map(l => `  ${l}`).join('\n')}`)
      }
    }

    // Recent deployments
    const deps = await fetch(`${K8S}/apis/apps/v1/namespaces/${encodeURIComponent(namespace)}/deployments`,
      { signal: AbortSignal.timeout(K8S_TIMEOUT_MS) }).then(r => r.ok ? r.json() : null).catch(() => null)

    if (deps?.items) lines.push(`DEPLOYMENTS in ${namespace}:\n${summarizeDeployments(deps.items).join('\n')}`)

    // Recent events
    const events = await fetch(
      `${K8S}/api/v1/namespaces/${encodeURIComponent(namespace)}/events?limit=50`,
      { signal: AbortSignal.timeout(K8S_TIMEOUT_MS) }
    ).then(r => r.ok ? r.json() : null).catch(() => null)

    if (events?.items) {
      const evtSummary = summarizeWarningEvents(events.items)
      if (evtSummary.length) lines.push(`RECENT WARNING EVENTS:\n${evtSummary.join('\n')}`)
    }
  } catch { /* non-critical */ }

  return lines.join('\n\n') || '(no live context available)'
}

// ?? GET ? list all plans ??????????????????????????????????????????????????????
export async function GET() {
  const deny = await assertSession()
  if (deny) return deny

  const plans = readPlans()
  return NextResponse.json({ plans: [...plans].reverse() })
}

// ?? POST handler ??????????????????????????????????????????????????????????????
export async function POST(req: Request) {
  if (!hasInternalSecret(req.headers)) {
    const deny = await assertOperator()
    if (deny) return deny
  }

  const cfg = readConfig()
  if (!cfg.auto_plan_enabled) {
    return NextResponse.json({ ok: true, skipped: true, reason: 'AI plan generation disabled in settings' })
  }

  const allowedActions = Object.keys(ACTION_VOCAB) // all actions available for planning

  // Gather open incidents
  const { incidents: autoIncidents } = await buildAutoIncidents()
  const manualEntries = Array.from(manualStore.values())
  const manualIds     = new Set(manualEntries.map(i => i.id))
  const all: IncidentDoc[] = [
    ...autoIncidents.filter(i => !manualIds.has(i.id)),
    ...manualEntries,
  ]
  const open = all.filter(i => i.state !== 'resolved')

  // Build set of already-planned incident IDs
  // A plan only covers the incident's current occurrence: plans older than the last reopen are superseded.
  const reopenedAt = (inc: IncidentDoc) =>
    Math.max(0, ...inc.timeline.filter(e => e.title === 'Alerts firing again').map(e => Date.parse(e.ts) || 0))
  const reopenTs = new Map(open.map(i => [i.id, reopenedAt(i)]))
  const existingPlans = readPlans()
  const plannedIds = new Set<string>()
  for (const p of existingPlans) {
    if (p.status === 'dismissed' || p.status === 'failed') continue
    if (Date.parse(p.createdAt) < (reopenTs.get(p.incidentId) ?? 0)) {
      if (p.status === 'pending') updatePlan(p.id, { status: 'dismissed' })
      continue
    }
    plannedIds.add(p.incidentId)
  }

  const nowIso = new Date().toISOString()
  const generated: { incidentId: string; planId: string; confidence: number }[] = []

  for (const inc of open) {
    if (plannedIds.has(inc.id)) continue          // already has an active plan
    if (inc.severity !== 'critical' && inc.severity !== 'high' && inc.severity !== 'medium') continue  // low/info never get plans

    // Determine namespace from labels or service name
    const alertNamespace = (inc.alerts ?? []).map(a => a.labels?.namespace).find(Boolean)
    const namespace = inc.labels?.namespace ?? alertNamespace ?? inc.service ?? 'default'

    const liveContext = await gatherLiveContext(inc.service, namespace)
    const result      = await generateIncidentPlan(inc, liveContext, allowedActions)

    if (!result || result.confidence === 0) continue

    const clusterTarget = await resolveClusterTarget()
    const policy = getAutonomyPolicy(cfg, clusterTarget.environment)
    const planNs = result.namespace
    const mutatingSteps = result.steps.filter(s => isMutatingAction(s.action))
    const isProd = isProductionTarget('', planNs, policy) || mutatingSteps.some(s => isProductionTarget(s.action, s.namespace || planNs, policy))

    // Auto-execute only when the legacy switches AND the autonomy policy (level, catalogue, budget) all agree.
    const autoExec      = cfg.auto_execute_plans ?? false
    const execThreshold = cfg.auto_execute_threshold ?? 85
    let autoDecision: string | undefined
    let autoAllowed = false
    if (mutatingSteps.length) {
      const blocked = mutatingSteps.map(s => checkAutoExecution(s.action, s.namespace || planNs, policy)).find(d => !d.ok)
      const budget  = checkAutoBudget(recentAutoActionTimes(), policy)
      if (blocked)                                   autoDecision = undefined   // the action card explains the autonomy level
      else if (!autoExec)                            autoDecision = 'Auto-execution of AI plans is switched off; waiting for a human.'
      else if (result.confidence < execThreshold)    autoDecision = `Confidence ${result.confidence}% is below the auto-execute threshold of ${execThreshold}%; waiting for a human.`
      else if (exceedsAutoRisk(result.steps, cfg.auto_execute_max_risk)) autoDecision = `A step is riskier than the auto-execute limit (${cfg.auto_execute_max_risk ?? 'low'}); waiting for a human.`
      else if (!budget.ok)                           autoDecision = `${budget.reason} Waiting for a human.`
      else { autoAllowed = true; autoDecision = 'VynK8s is fixing this automatically (dry-run, verify, auto-undo).' }
    }

    const plan: RemediationPlan = {
      id:            generateId(),
      incidentId:    inc.id,
      incidentTitle: inc.title,
      severity:      inc.severity,
      service:       inc.service,
      createdAt:     nowIso,
      reasoning:     result.reasoning,
      confidence:    result.confidence,
      steps:         result.steps,
      status:        'pending',
      namespace:     result.namespace,
      evidence:      result.evidence,
      impact:        result.impact,
      environment:   isProd ? 'production' : 'non-production',
      cluster:       clusterTarget,
      ...(autoDecision ? { autoDecision } : {}),
    }

    appendPlan(plan)
    plannedIds.add(inc.id)

    if (autoAllowed) {
      plan.status     = 'approved'
      plan.approvedBy = 'system'
      updatePlan(plan.id, { status: 'approved', approvedBy: 'system' })
      // Not awaited so execution doesn't block plan generation; a failed hand-off drops the plan back to manual approval.
      const planId = plan.id
      const handBack = (why: string) => {
        console.error(`[autonomous] auto-approve of plan ${planId} failed: ${why}`)
        if (readPlans().find(p => p.id === planId)?.status === 'approved') {
          updatePlan(planId, { status: 'pending', approvedBy: undefined })
        }
      }
      internalFetch(`/api/autonomous/plan/${planId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ auto: true }),
        timeoutMs: 120_000,
      }).then(r => { if (!r.ok) handBack(`HTTP ${r.status}`) }).catch(e => handBack(e.message))
    }

    generated.push({ incidentId: inc.id, planId: plan.id, confidence: result.confidence })
  }

  // Tell a human about plans waiting for approval: once when pending, and once more as a reminder.
  const REMIND_AFTER_MS = 60 * 60_000
  const openById = new Map(open.map(i => [i.id, i]))
  const appBase  = (process.env.NEXTAUTH_URL ?? 'http://localhost:4030').replace(/\/$/, '')
  let planNotices = 0
  for (const p of readPlans()) {
    if (p.status !== 'pending') continue
    const inc = openById.get(p.incidentId)
    if (!inc) continue   // incident resolved: nothing left to approve
    const first  = !p.notifiedAt
    const remind = !first && !p.reminderSentAt && Date.now() - Date.parse(p.notifiedAt!) > REMIND_AFTER_MS
    if (!first && !remind) continue
    const detail = [
      `Root cause: ${p.reasoning || 'No explanation provided'}`,
      `Confidence: ${p.confidence}%`,
      'Proposed remediation:',
      ...p.steps.map((step, index) => {
        const target = step.target ? ` (${step.namespace ?? p.namespace}/${step.target})` : ''
        return `${index + 1}. ${step.action}${target} - ${step.reason}`
      }),
    ].join('\n').slice(0, 1200)
    // Marked before sending so a failing channel cannot cause a notification every cycle.
    updatePlan(p.id, first ? { notifiedAt: nowIso } : { reminderSentAt: nowIso })
    await notifyIncident({
      id:       p.id,
      title:    `${remind ? 'Reminder: ' : ''}AI plan awaiting approval for ${p.incidentTitle}`,
      detail,
      severity: inc.severity,
      service:  p.service,
      state:    `pending approval (${p.confidence}% confidence)`,
      url:      `${appBase}/autonomous?plan=${encodeURIComponent(p.id)}`,
      card:     buildActionCard(p, getAutonomyPolicy(cfg, p.cluster?.environment), appBase),
    }, 'plan.pending')
    planNotices++
  }

  return NextResponse.json({
    ok:        true,
    checked:   open.length,
    generated: generated.length,
    planNotices,
    plans:     generated,
    ranAt:     nowIso,
  })
}
