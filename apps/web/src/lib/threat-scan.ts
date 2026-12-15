import { resolveK8sUrl, K8S_TIMEOUT_MS } from '@/lib/cluster'
import { auditStatus, queryAuditEvents } from '@/lib/k8s-audit-store'
import { DEFAULT_ADMIN_ALLOWLIST, DEFAULT_HOST_ACCESS_ALLOWLIST, detectSuspiciousWorkloads, type ThreatFinding } from '@/lib/threat-detector'

const CACHE_MS = 30_000
const RESOURCE_BY_KIND: Record<string, string> = {
  Pod: 'pods', Deployment: 'deployments', StatefulSet: 'statefulsets', DaemonSet: 'daemonsets',
  Job: 'jobs', CronJob: 'cronjobs', ClusterRoleBinding: 'clusterrolebindings',
}
const WORKLOAD_SOURCES: { kind: string; path: string }[] = [
  { kind: 'Deployment', path: '/apis/apps/v1/deployments' },
  { kind: 'StatefulSet', path: '/apis/apps/v1/statefulsets' },
  { kind: 'DaemonSet', path: '/apis/apps/v1/daemonsets' },
  { kind: 'Job', path: '/apis/batch/v1/jobs' },
  { kind: 'CronJob', path: '/apis/batch/v1/cronjobs' },
]

export type ThreatScan = { ok: boolean; scannedAt: string; findings: ThreatFinding[]; audit: { enabled: boolean; lastReceivedAt?: string } }

const cache = globalThis as typeof globalThis & { vynk8sThreatScan?: { key: string; at: number; scan: ThreatScan } }

const csv = (value: string | undefined, fallback: string[]) => value?.split(',').map(entry => entry.trim()).filter(Boolean) ?? fallback

async function list(base: string, path: string): Promise<any[] | null> {
  try {
    const response = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(K8S_TIMEOUT_MS), headers: { Accept: 'application/json' }, cache: 'no-store' })
    if (!response.ok) return null
    const body = await response.json()
    return Array.isArray(body?.items) ? body.items : null
  } catch {
    return null
  }
}

/** Attributes each finding to the API user that last wrote the object, when the audit trail has it. */
export function attributeFindings(findings: ThreatFinding[]): void {
  const status = auditStatus()
  for (const finding of findings) {
    const resource = RESOURCE_BY_KIND[finding.kind]
    const writes = resource ? queryAuditEvents({
      namespaces: finding.namespace ? [finding.namespace] : undefined,
      resources: [resource],
      name: finding.name,
      verbs: ['create', 'update', 'patch'],
      limit: 1,
    }).filter(event => finding.namespace || !event.namespace) : []
    const change = writes[0]
    if (change) finding.changedBy = { user: change.user, client: change.client, sourceIPs: change.sourceIPs, ts: change.ts, verb: change.verb }
    else finding.attribution = status.enabled
      ? 'No matching API write in the retained audit trail (it may predate audit logging).'
      : 'API audit logging is not delivering events, so the creator cannot be identified. Run deploy/k3s-audit/enable-k3d-audit.sh.'
  }
}

/** Scans every namespace, system ones included, for the abuse patterns in lib/threat-detector. */
export async function scanThreats(force = false): Promise<ThreatScan> {
  const base = await resolveK8sUrl()
  if (!base) return { ok: false, scannedAt: new Date().toISOString(), findings: [], audit: { enabled: false } }
  const cached = cache.vynk8sThreatScan
  if (!force && cached && cached.key === base && Date.now() - cached.at < CACHE_MS) return cached.scan

  const [pods, bindings, ...workloadLists] = await Promise.all([
    list(base, '/api/v1/pods'),
    list(base, '/apis/rbac.authorization.k8s.io/v1/clusterrolebindings'),
    ...WORKLOAD_SOURCES.map(source => list(base, source.path)),
  ])
  const ok = pods !== null
  const workloads = WORKLOAD_SOURCES.flatMap((source, index) => (workloadLists[index] ?? []).map(item => ({ kind: source.kind, item })))
  const findings = ok ? detectSuspiciousWorkloads({
    pods: pods ?? [],
    workloads,
    clusterRoleBindings: bindings ?? [],
    maxReplicas: Number(process.env.THREAT_MAX_REPLICAS) || undefined,
    allowlist: csv(process.env.THREAT_ALLOWLIST, DEFAULT_HOST_ACCESS_ALLOWLIST),
    adminAllowlist: csv(process.env.THREAT_ADMIN_ALLOWLIST, DEFAULT_ADMIN_ALLOWLIST),
  }) : []
  attributeFindings(findings)
  const status = auditStatus()
  const scan: ThreatScan = { ok, scannedAt: new Date().toISOString(), findings, audit: { enabled: status.enabled, lastReceivedAt: status.lastReceivedAt } }
  if (ok) cache.vynk8sThreatScan = { key: base, at: Date.now(), scan }
  return scan
}
