/**
 * Single source of truth for what VynK8s may do on its own, what needs a human,
 * and what it must never do. Pure functions only; callers supply config and state.
 */
import type { RuntimeConfig } from '@/app/api/settings/config/shared'

export type AutonomyLevel = 'notify' | 'approve' | 'auto-safe'
export const AUTONOMY_LEVELS: readonly AutonomyLevel[] = ['notify', 'approve', 'auto-safe']
export const DEFAULT_MAX_AUTO_ACTIONS_PER_HOUR = 3
export const DEFAULT_VERIFY_SECONDS = 180

/** Cluster environments (Settings → Clusters) that are NOT production. Anything else, including unknown, is production. */
export const NON_PRODUCTION_ENVIRONMENTS: readonly string[] = ['staging', 'development', 'lab']

export function isProductionEnvironment(environment: string | undefined): boolean {
  return !NON_PRODUCTION_ENVIRONMENTS.includes((environment ?? '').trim().toLowerCase())
}

export interface AutonomyPolicy {
  killSwitch:            boolean
  /** Set from the target cluster's Environment field; unknown or unregistered clusters count as production. */
  productionCluster:     boolean
  /** Optional extra namespaces treated as production inside a non-production cluster. Can only make rules stricter. */
  prodPatterns:          string[]
  prodLevel:             AutonomyLevel
  nonProdLevel:          AutonomyLevel
  maxAutoActionsPerHour: number
  verifySeconds:         number
}

type Gate = 'auto' | 'approve' | 'never'

interface CatalogueEntry { label: string; mutating: boolean; nonProd: Gate; prod: Gate }

/** Fixed list of actions VynK8s knows. Anything not listed is treated as "never". */
export const ACTION_CATALOGUE: Record<string, CatalogueEntry> = {
  check_pod_status:      { label: 'Check pod status',           mutating: false, nonProd: 'auto',    prod: 'auto' },
  check_pod_logs:        { label: 'Read pod logs',              mutating: false, nonProd: 'auto',    prod: 'auto' },
  check_rollout_history: { label: 'Read rollout history',       mutating: false, nonProd: 'auto',    prod: 'auto' },
  check_events:          { label: 'Read warning events',        mutating: false, nonProd: 'auto',    prod: 'auto' },
  check_resource_usage:  { label: 'Read resource limits',       mutating: false, nonProd: 'auto',    prod: 'auto' },
  verify_health:         { label: 'Verify health',              mutating: false, nonProd: 'auto',    prod: 'auto' },
  restart_deployment:    { label: 'Rolling restart',            mutating: true,  nonProd: 'auto',    prod: 'approve' },
  scale_deployment:      { label: 'Scale replicas',             mutating: true,  nonProd: 'auto',    prod: 'approve' },
  rollback_deployment:   { label: 'Roll back to previous revision', mutating: true, nonProd: 'auto', prod: 'approve' },
  delete_stuck_pod:      { label: 'Clean up stuck Terminating pod', mutating: true, nonProd: 'auto', prod: 'approve' },
  patch_memory_limit:    { label: 'Raise memory limit',         mutating: true,  nonProd: 'approve', prod: 'approve' },
  delete_crashed_pod:    { label: 'Delete crash-looping pod',   mutating: true,  nonProd: 'approve', prod: 'approve' },
  delete_pod:            { label: 'Delete pod',                 mutating: true,  nonProd: 'approve', prod: 'approve' },
  cordon_node:           { label: 'Cordon node',                mutating: true,  nonProd: 'approve', prod: 'approve' },
  uncordon_node:         { label: 'Uncordon node',              mutating: true,  nonProd: 'approve', prod: 'approve' },
}

export type Decision = { ok: true } | { ok: false; reason: string }

const asLevel = (value: unknown): AutonomyLevel =>
  AUTONOMY_LEVELS.includes(value as AutonomyLevel) ? value as AutonomyLevel : 'notify'

/** `clusterEnvironment` is the target cluster's Environment field; omitted or unknown means production. */
export function getAutonomyPolicy(cfg: RuntimeConfig, clusterEnvironment?: string): AutonomyPolicy {
  const patterns = (cfg.autonomy_prod_namespaces ?? '')
    .split(',').map(p => p.trim().toLowerCase()).filter(Boolean)
  const max = cfg.autonomy_max_auto_actions_per_hour
  const verify = cfg.autonomy_verify_seconds
  return {
    killSwitch:            cfg.autonomy_kill_switch === true,
    productionCluster:     isProductionEnvironment(clusterEnvironment),
    prodPatterns:          patterns,
    prodLevel:             asLevel(cfg.autonomy_prod_level),
    nonProdLevel:          asLevel(cfg.autonomy_nonprod_level),
    maxAutoActionsPerHour: Number.isInteger(max) && max! >= 0 ? max! : DEFAULT_MAX_AUTO_ACTIONS_PER_HOUR,
    verifySeconds:         Number.isInteger(verify) && verify! >= 30 ? verify! : DEFAULT_VERIFY_SECONDS,
  }
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
  return new RegExp(`^${escaped}$`)
}

export function isProductionNamespace(namespace: string, patterns: string[]): boolean {
  const ns = (namespace || 'default').toLowerCase()
  return patterns.some(p => globToRegExp(p).test(ns))
}

/** Node actions have no namespace, so they follow the cluster's Environment, not the optional namespace list. */
const CLUSTER_SCOPED = new Set(['cordon_node', 'uncordon_node'])

export function isProductionTarget(action: string, namespace: string, policy: AutonomyPolicy): boolean {
  if (policy.productionCluster) return true
  return !CLUSTER_SCOPED.has(action) && isProductionNamespace(namespace, policy.prodPatterns)
}

export function autonomyLevelFor(action: string, namespace: string, policy: AutonomyPolicy): AutonomyLevel {
  return isProductionTarget(action, namespace, policy) ? policy.prodLevel : policy.nonProdLevel
}

export function isMutatingAction(action: string): boolean {
  return ACTION_CATALOGUE[action]?.mutating ?? true
}

function gateFor(action: string, namespace: string, policy: AutonomyPolicy): Gate {
  const entry = ACTION_CATALOGUE[action]
  if (!entry) return 'never'
  return isProductionTarget(action, namespace, policy) ? entry.prod : entry.nonProd
}

const envLabel = (action: string, namespace: string, policy: AutonomyPolicy) =>
  isProductionTarget(action, namespace, policy) ? 'production' : 'non-production'

/** May VynK8s run this action with no human involved? */
export function checkAutoExecution(action: string, namespace: string, policy: AutonomyPolicy): Decision {
  if (!isMutatingAction(action) && ACTION_CATALOGUE[action]) return { ok: true }
  if (policy.killSwitch) return { ok: false, reason: 'Autonomy kill switch is on; automatic actions are stopped.' }
  const level = autonomyLevelFor(action, namespace, policy)
  if (level !== 'auto-safe') {
    return { ok: false, reason: `Autonomy level for ${envLabel(action, namespace, policy)} (namespace "${namespace}") is "${level}"; automatic changes are not allowed.` }
  }
  const gate = gateFor(action, namespace, policy)
  if (gate !== 'auto') {
    return { ok: false, reason: `"${action}" is ${gate === 'never' ? 'not in the safe-action catalogue' : 'approval-only'} for ${envLabel(action, namespace, policy)}.` }
  }
  return { ok: true }
}

/** May this user approve VynK8s running these actions? Read-only steps are always allowed. */
export function checkHumanApproval(
  steps: { action: string; namespace: string }[],
  role: string | undefined,
  policy: AutonomyPolicy,
): Decision {
  if (role !== 'admin' && role !== 'operator') return { ok: false, reason: 'Only operators or admins can approve fixes.' }
  for (const step of steps) {
    if (!isMutatingAction(step.action) && ACTION_CATALOGUE[step.action]) continue
    if (gateFor(step.action, step.namespace, policy) === 'never') {
      return { ok: false, reason: `"${step.action}" is not in the safe-action catalogue and cannot be run by VynK8s.` }
    }
    const level = autonomyLevelFor(step.action, step.namespace, policy)
    if (level === 'notify') {
      return { ok: false, reason: `Autonomy level for ${envLabel(step.action, step.namespace, policy)} (namespace "${step.namespace}") is "notify": run the manual steps yourself, or ask an admin to raise the level to "approve".` }
    }
    if (isProductionTarget(step.action, step.namespace, policy) && role !== 'admin') {
      return { ok: false, reason: `Production fixes (namespace "${step.namespace}") require admin approval.` }
    }
  }
  return { ok: true }
}

/** Global cap on automatic changes per rolling hour. */
export function checkAutoBudget(recentAutoActionTimes: number[], policy: AutonomyPolicy, now = Date.now()): Decision {
  const used = recentAutoActionTimes.filter(t => now - t < 3_600_000).length
  return used < policy.maxAutoActionsPerHour
    ? { ok: true }
    : { ok: false, reason: `Automatic action budget reached (${used}/${policy.maxAutoActionsPerHour} in the last hour).` }
}

/** Blast-radius guard for scaling: never to zero, and no more than double (or +3) in one step. */
export function checkScaleChange(current: number, next: number): Decision {
  if (next < 1) return { ok: false, reason: 'Scaling to zero replicas is not allowed for automated fixes.' }
  const maxStep = Math.max(3, current)
  if (Math.abs(next - current) > maxStep) {
    return { ok: false, reason: `Scale change ${current} → ${next} exceeds the safe step of ±${maxStep}.` }
  }
  return { ok: true }
}

const K8S_NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/

/** Only DNS-1123 names reach copy-paste commands; anything else becomes a placeholder. */
function safeName(value: string | undefined, placeholder: string): string {
  return value && K8S_NAME.test(value) ? value : placeholder
}

/** Exact kubectl commands an engineer can run to do the step manually. */
export function manualCommands(step: { action: string; target?: string; namespace?: string; replicas?: number }, fallbackNs: string): string[] {
  const ns = safeName(step.namespace || fallbackNs, '<namespace>')
  const t  = safeName(step.target, '<deployment>')
  switch (step.action) {
    case 'check_pod_status':      return [`kubectl get pods -n ${ns} -o wide`]
    case 'check_pod_logs':        return [`kubectl logs -n ${ns} ${safeName(step.target, '<pod>')} --tail=100 --previous`]
    case 'check_rollout_history': return [`kubectl rollout history deployment/${t} -n ${ns}`]
    case 'check_events':          return [`kubectl get events -n ${ns} --field-selector type=Warning --sort-by=.lastTimestamp`]
    case 'check_resource_usage':  return [`kubectl top pods -n ${ns}`, `kubectl get deployment/${t} -n ${ns} -o jsonpath='{.spec.template.spec.containers[*].resources}'`]
    case 'restart_deployment':    return [`kubectl rollout restart deployment/${t} -n ${ns}`, `kubectl rollout status deployment/${t} -n ${ns} --timeout=180s`]
    case 'rollback_deployment':   return [`kubectl rollout undo deployment/${t} -n ${ns}`, `kubectl rollout status deployment/${t} -n ${ns} --timeout=180s`]
    case 'scale_deployment':      return [`kubectl scale deployment/${t} --replicas=${Number.isInteger(step.replicas) ? step.replicas : '<replicas>'} -n ${ns}`]
    case 'patch_memory_limit':    return [
      `kubectl get deployment/${t} -n ${ns} -o jsonpath='{.spec.template.spec.containers[0].resources.limits.memory}'`,
      `kubectl set resources deployment/${t} -n ${ns} --limits=memory=<current + 256Mi>`,
      `kubectl rollout status deployment/${t} -n ${ns} --timeout=180s`,
    ]
    case 'delete_crashed_pod':    return [`kubectl get pods -n ${ns} | grep CrashLoopBackOff`, `kubectl delete pod <pod-name> -n ${ns}`]
    case 'verify_health':         return [`kubectl rollout status deployment/${t} -n ${ns} --timeout=180s`, `kubectl get deployment/${t} -n ${ns}`]
    default:                      return [`# No manual command known for "${step.action}"`]
  }
}
