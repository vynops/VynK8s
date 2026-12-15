import type { IncidentDoc } from '@/app/api/incidents/shared'
import { resolveK8sUrl, resolvePromUrl, K8S_TIMEOUT_MS } from '@/lib/cluster'
import { queryAuditEvents } from '@/lib/k8s-audit-store'

/** A Kubernetes API write that happened shortly before the incident, with who made it. */
export type ChangeRef = {
  ts: string
  user: string
  client: string
  verb: string
  resource: string
  namespace?: string
  name?: string
  sourceIPs: string[]
}

const LOOKBACK_MS = 6 * 3_600_000
const SNAPSHOT_TTL_MS = 60_000
const WORKLOAD_LABELS = ['deployment', 'statefulset', 'daemonset', 'job_name', 'pod'] as const
const CLUSTER_SCOPED = ['clusterrolebindings', 'clusterroles', 'namespaces', 'nodes', 'validatingwebhookconfigurations', 'mutatingwebhookconfigurations']
const SAFE_NAME = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/

type Snapshot = { at: number; key: string; pods: any[]; services: any[]; ingresses: any[]; replicasets: any[] }
const cache = globalThis as typeof globalThis & { vynk8sImpactSnapshot?: Snapshot }

async function list(base: string, path: string): Promise<any[]> {
  try {
    const response = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(K8S_TIMEOUT_MS), headers: { Accept: 'application/json' }, cache: 'no-store' })
    if (!response.ok) return []
    const body = await response.json()
    return Array.isArray(body?.items) ? body.items : []
  } catch {
    return []
  }
}

async function snapshot(): Promise<Snapshot | null> {
  const base = await resolveK8sUrl()
  if (!base) return null
  const known = cache.vynk8sImpactSnapshot
  if (known && known.key === base && Date.now() - known.at < SNAPSHOT_TTL_MS) return known
  const [pods, services, ingresses, replicasets] = await Promise.all([
    list(base, '/api/v1/pods'),
    list(base, '/api/v1/services'),
    list(base, '/apis/networking.k8s.io/v1/ingresses'),
    list(base, '/apis/apps/v1/replicasets'),
  ])
  return (cache.vynk8sImpactSnapshot = { at: Date.now(), key: base, pods, services, ingresses, replicasets })
}

export function incidentScope(incident: Pick<IncidentDoc, 'alerts'>): { namespaces: string[]; workloads: string[] } {
  const namespaces = new Set<string>()
  const workloads = new Set<string>()
  for (const alert of incident.alerts ?? []) {
    const labels = alert.labels ?? {}
    if (labels.namespace) namespaces.add(labels.namespace)
    for (const key of WORKLOAD_LABELS) if (labels[key]) workloads.add(labels[key])
  }
  return { namespaces: [...namespaces].slice(0, 10), workloads: [...workloads].slice(0, 20) }
}

const matchesWorkload = (name: string, workloads: string[]) => !workloads.length || workloads.some(w => name === w || name.startsWith(`${w}-`) || w.startsWith(`${name}-`))

export function recentChangesFor(scope: { namespaces: string[] }, startMs: number, now = Date.now()): ChangeRef[] {
  return queryAuditEvents({
    namespaces: scope.namespaces.length ? scope.namespaces : undefined,
    resources: scope.namespaces.length ? undefined : CLUSTER_SCOPED,
    verbs: ['create', 'update', 'patch', 'delete'],
    since: startMs - LOOKBACK_MS,
    until: now,
    limit: 10,
  }).map(({ ts, user, client, verb, resource, namespace, name, sourceIPs }) => ({ ts, user, client, verb, resource, namespace, name, sourceIPs }))
}

export function linkedDeploymentsFor(replicasets: any[], scope: { namespaces: string[]; workloads: string[] }, startMs: number, now = Date.now()): string[] {
  if (!scope.namespaces.length) return []
  const latest = new Map<string, { at: number; text: string }>()
  for (const rs of replicasets) {
    const namespace = rs.metadata?.namespace
    const owner = (rs.metadata?.ownerReferences ?? []).find((o: any) => o.kind === 'Deployment')
    const created = Date.parse(rs.metadata?.creationTimestamp ?? '')
    if (!owner || !scope.namespaces.includes(namespace) || !matchesWorkload(owner.name, scope.workloads)) continue
    if (!Number.isFinite(created) || created < startMs - LOOKBACK_MS || created > now) continue
    const revision = rs.metadata?.annotations?.['deployment.kubernetes.io/revision']
    const image = rs.spec?.template?.spec?.containers?.[0]?.image ?? 'unknown image'
    const key = `${namespace}/${owner.name}`
    if ((latest.get(key)?.at ?? 0) < created) latest.set(key, { at: created, text: `${key} rev ${revision ?? '?'} (${image}) rolled out ${new Date(created).toISOString()}` })
  }
  return [...latest.values()].sort((a, b) => b.at - a.at).slice(0, 5).map(entry => entry.text)
}

export function exposureFor(snap: Pick<Snapshot, 'pods' | 'services' | 'ingresses'>, scope: { namespaces: string[]; workloads: string[] }): { services: string[]; ingresses: { namespace: string; name: string }[]; hosts: string[] } {
  const services: string[] = []
  const serviceKeys = new Set<string>()
  for (const namespace of scope.namespaces) {
    const podLabels = snap.pods
      .filter(pod => pod.metadata?.namespace === namespace && matchesWorkload(pod.metadata?.name ?? '', scope.workloads))
      .map(pod => pod.metadata?.labels ?? {})
    for (const service of snap.services) {
      if (service.metadata?.namespace !== namespace) continue
      const selector: Record<string, string> = service.spec?.selector ?? {}
      const entries = Object.entries(selector)
      if (!entries.length || !podLabels.some(labels => entries.every(([k, v]) => labels[k] === v))) continue
      services.push(`${namespace}/${service.metadata.name}`)
      serviceKeys.add(`${namespace}/${service.metadata.name}`)
    }
  }
  const ingresses: { namespace: string; name: string }[] = []
  const hosts = new Set<string>()
  for (const ingress of snap.ingresses) {
    const namespace = ingress.metadata?.namespace
    const backends: string[] = [
      ingress.spec?.defaultBackend?.service?.name,
      ...(ingress.spec?.rules ?? []).flatMap((rule: any) => (rule.http?.paths ?? []).map((p: any) => p.backend?.service?.name)),
    ].filter(Boolean)
    if (!backends.some(name => serviceKeys.has(`${namespace}/${name}`))) continue
    ingresses.push({ namespace, name: ingress.metadata.name })
    for (const rule of ingress.spec?.rules ?? []) if (rule.host) hosts.add(rule.host)
  }
  return { services: services.slice(0, 10), ingresses: ingresses.slice(0, 5), hosts: [...hosts].slice(0, 10) }
}

async function promScalar(base: string, query: string): Promise<number> {
  try {
    const response = await fetch(`${base}/api/v1/query?query=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(K8S_TIMEOUT_MS), cache: 'no-store' })
    const body = await response.json()
    return parseFloat(body?.data?.result?.[0]?.value?.[1] ?? '0') || 0
  } catch {
    return 0
  }
}

/** Requests per minute and error share on the ingresses that front the affected workloads. */
async function ingressLoad(ingresses: { namespace: string; name: string }[]): Promise<{ requestsPerMin: number; errorRatePct: number } | null> {
  const base = await resolvePromUrl()
  const safe = ingresses.filter(i => SAFE_NAME.test(i.namespace) && SAFE_NAME.test(i.name))
  if (!base || !safe.length) return null
  let total = 0
  let errors = 0
  await Promise.all(safe.map(async ({ namespace, name }) => {
    const nginx = `nginx_ingress_controller_requests_total{exported_namespace="${namespace}",ingress="${name}"`
    const traefik = `traefik_service_requests_total{exported_service=~"${namespace}-${name}@.*"`
    const [n, ne, t, te] = await Promise.all([
      promScalar(base, `sum(rate(${nginx}}[5m]))`),
      promScalar(base, `sum(rate(${nginx},status=~"[45].."}[5m]))`),
      promScalar(base, `sum(rate(${traefik}}[5m]))`),
      promScalar(base, `sum(rate(${traefik},code=~"[45].."}[5m]))`),
    ])
    total += n + t
    errors += ne + te
  }))
  return { requestsPerMin: Math.round(total * 60), errorRatePct: total > 0 ? Math.round((errors / total) * 1000) / 10 : 0 }
}

type Impact = { recentChanges?: ChangeRef[]; linkedDeployments?: string[]; blastRadius?: Partial<IncidentDoc['blastRadius']> }
const enriched = globalThis as typeof globalThis & { vynk8sImpactCache?: Map<string, { at: number; value: Impact }> }

/**
 * Fills what changed (and who changed it), which deployments rolled out, and how much ingress traffic fronts the
 * affected workloads. Real user counts need RUM, so `affectedUsers` is left alone. Best effort: failures leave fields empty.
 */
export async function enrichIncidentImpact(incident: IncidentDoc, now = Date.now()): Promise<void> {
  const scope = incidentScope(incident)
  const startMs = Date.parse(incident.createdAt) || now
  const key = `${incident.id}|${scope.namespaces.join(',')}|${scope.workloads.join(',')}`
  const memo = (enriched.vynk8sImpactCache ??= new Map())
  const hit = memo.get(key)
  if (hit && now - hit.at < SNAPSHOT_TTL_MS) return apply(incident, hit.value)

  const value: Impact = { recentChanges: recentChangesFor(scope, startMs, now) }
  try {
    const snap = scope.namespaces.length ? await snapshot() : null
    if (snap) {
      value.linkedDeployments = linkedDeploymentsFor(snap.replicasets, scope, startMs, now)
      const exposure = exposureFor(snap, scope)
      const load = await ingressLoad(exposure.ingresses)
      value.blastRadius = {
        dependentServices: exposure.services,
        exposedHosts: exposure.hosts,
        ...(load ? { affectedRequestsPerMin: load.requestsPerMin, errorRatePct: load.errorRatePct } : {}),
      }
    }
  } catch { /* leave impact empty rather than fail the incident cycle */ }
  if (memo.size > 200) memo.clear()
  memo.set(key, { at: now, value })
  apply(incident, value)
}

function apply(incident: IncidentDoc, value: Impact): void {
  if (value.recentChanges) incident.recentChanges = value.recentChanges
  if (value.linkedDeployments) incident.linkedDeployments = value.linkedDeployments
  if (value.blastRadius) incident.blastRadius = { ...incident.blastRadius, ...value.blastRadius }
}
