import { NextResponse } from 'next/server'
import { resolveK8sUrl, resolvePromUrl, resolveJaegerUrl, K8S_TIMEOUT_MS } from '@/lib/cluster'


const SYSTEM_NS = new Set([
  'kube-system', 'kube-public', 'kube-node-lease', 'local-path-storage',
  'cert-manager', 'longhorn-system',
])

async function k8sGet(path: string) {
  const K8S = await resolveK8sUrl()
  try {
    const r = await fetch(`${K8S}${path}`, { signal: AbortSignal.timeout(K8S_TIMEOUT_MS) })
    return r.ok ? r.json() : { items: [] }
  } catch { return { items: [] } }
}

async function promQuery(q: string): Promise<any[]> {
  const PROM = await resolvePromUrl()
  try {
    const r = await fetch(`${PROM}/api/v1/query?query=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(K8S_TIMEOUT_MS) })
    const j = await r.json()
    return j.data?.result ?? []
  } catch { return [] }
}

/** Observed service-to-service calls from Jaeger's dependency graph (last hour). */
async function jaegerDependencies(): Promise<{ available: boolean; deps: { parent: string; child: string; callCount: number }[] }> {
  try {
    const JAEGER = await resolveJaegerUrl()
    if (!JAEGER) return { available: false, deps: [] }
    const r = await fetch(`${JAEGER}/api/dependencies?endTs=${Date.now()}&lookback=3600000`, { signal: AbortSignal.timeout(4000) })
    if (!r.ok) return { available: false, deps: [] }
    const j = await r.json()
    return { available: true, deps: Array.isArray(j.data) ? j.data : [] }
  } catch { return { available: false, deps: [] } }
}

/** Hierarchical layout: namespace bands, type tiers within each band */
function layoutNodes(nodes: any[]) {
  const TIER_Y: Record<string, number> = {
    gateway: 90, ingress: 90, service: 230, external: 230, queue: 370, database: 470,
  }
  const namespaces = [...new Set<string>(nodes.map(n => n.namespace))]
  let offsetX = 70

  for (const ns of namespaces) {
    const nsNodes = nodes.filter(n => n.namespace === ns)
    const byTier: Record<string, any[]> = {}
    for (const n of nsNodes) (byTier[n.type] ??= []).push(n)

    const order = ['gateway', 'ingress', 'service', 'external', 'queue', 'database']
    let col = 0
    for (const tier of order) {
      const grp = byTier[tier] ?? []
      for (let i = 0; i < grp.length; i++) {
        grp[i].x = offsetX + col * 175
        grp[i].y = TIER_Y[tier] ?? 230
        col++
      }
    }

    const colCount = Object.values(byTier).reduce((s, g) => s + g.length, 0)
    offsetX += (colCount || 1) * 175 + 60
  }
}

export async function GET() {
  const [
    svcData, deployData, stsData, podData, ingressData,
    readyMetrics, restartMetrics, netTxMetrics, netRxMetrics, cpuMetrics,
    jaeger,
  ] = await Promise.all([
    k8sGet('/api/v1/services'),
    k8sGet('/apis/apps/v1/deployments'),
    k8sGet('/apis/apps/v1/statefulsets'),
    k8sGet('/api/v1/pods'),
    k8sGet('/apis/networking.k8s.io/v1/ingresses'),
    promQuery('kube_deployment_status_replicas_ready / kube_deployment_spec_replicas'),
    promQuery('sum by (namespace, pod) (increase(kube_pod_container_status_restarts_total[24h]))'),
    promQuery('sum by (namespace, pod) (rate(container_network_transmit_bytes_total[5m]))'),
    promQuery('sum by (namespace, pod) (rate(container_network_receive_bytes_total[5m]))'),
    promQuery('sum by (namespace, pod) (rate(container_cpu_usage_seconds_total[5m]))'),
    jaegerDependencies(),
  ])

  // ── Health map: ns/name → health ─────────────────────────────────────────
  const healthMap: Record<string, 'healthy' | 'degraded' | 'critical'> = {}

  for (const m of readyMetrics) {
    const ratio = parseFloat(m.value?.[1] ?? '1')
    const ns = m.metric?.namespace; const name = m.metric?.deployment
    if (ns && name) {
      healthMap[`${ns}/${name}`] = ratio >= 1 ? 'healthy' : ratio > 0 ? 'degraded' : 'critical'
    }
  }
  for (const d of (deployData.items ?? []) as any[]) {
    const key = `${d.metadata.namespace}/${d.metadata.name}`
    if (healthMap[key]) continue
    const des = d.spec.replicas ?? 1; const rdy = d.status?.readyReplicas ?? 0
    healthMap[key] = des === 0 ? 'healthy' : rdy >= des ? 'healthy' : rdy > 0 ? 'degraded' : 'critical'
  }
  for (const s of (stsData.items ?? []) as any[]) {
    const key = `${s.metadata.namespace}/${s.metadata.name}`
    if (healthMap[key]) continue
    const des = s.spec.replicas ?? 1; const rdy = s.status?.readyReplicas ?? 0
    healthMap[key] = des === 0 ? 'healthy' : rdy >= des ? 'healthy' : rdy > 0 ? 'degraded' : 'critical'
  }

  // ── Pod-level metrics: key = "ns/pod" ────────────────────────────────────
  const podMet: Record<string, { restarts: number; txBps: number; rxBps: number; cpu: number }> = {}
  const getM = (k: string) => (podMet[k] ??= { restarts: 0, txBps: 0, rxBps: 0, cpu: 0 })

  for (const m of restartMetrics)
    getM(`${m.metric?.namespace}/${m.metric?.pod}`).restarts = Math.max(0, Math.round(parseFloat(m.value?.[1] ?? '0')))
  for (const m of netTxMetrics)
    getM(`${m.metric?.namespace}/${m.metric?.pod}`).txBps = parseFloat(m.value?.[1] ?? '0')
  for (const m of netRxMetrics)
    getM(`${m.metric?.namespace}/${m.metric?.pod}`).rxBps = parseFloat(m.value?.[1] ?? '0')
  for (const m of cpuMetrics)
    getM(`${m.metric?.namespace}/${m.metric?.pod}`).cpu = parseFloat(m.value?.[1] ?? '0')

  // ── Build nodes ───────────────────────────────────────────────────────────
  const pods = (podData.items ?? []) as any[]

  function matchSel(sel: Record<string, string>, labels: Record<string, string>) {
    return Object.entries(sel).every(([k, v]) => labels[k] === v)
  }

  const svcs = ((svcData.items ?? []) as any[]).filter(s => !SYSTEM_NS.has(s.metadata.namespace))
  const seen = new Set<string>()
  const nodes: any[] = []

  for (const svc of svcs) {
    const name = svc.metadata.name
    const ns   = svc.metadata.namespace
    const id   = `${ns}--${name}`
    if (seen.has(id)) continue
    seen.add(id)

    const ln = name.toLowerCase()
    let type = 'service'
    if (ln.includes('ingress') || ln.includes('gateway') || ln.includes('traefik') ||
        ln.includes('nginx') || ln === 'nginx-ingress' || ln.includes('kong') || ln.includes('envoy'))
      type = 'gateway'
    else if (ln.includes('postgres') || ln.includes('mysql') || ln.includes('mongo') ||
             ln.includes('redis') || ln.includes('cache') || ln.includes('elastic') ||
             ln.includes('minio') || ln.includes('cassandra') || ln.includes('clickhouse'))
      type = 'database'
    else if (ln.includes('kafka') || ln.includes('rabbitmq') || ln.includes('nats') ||
             ln.includes('pulsar') || ln.includes('amqp') || ln.includes('activemq'))
      type = 'queue'

    // Match pods to this service via label selector
    const selector = svc.spec?.selector ?? {}
    const hasSel   = Object.keys(selector).length > 0
    const svcPods  = hasSel
      ? pods.filter(p => p.metadata?.namespace === ns && matchSel(selector, p.metadata?.labels ?? {}))
      : []

    const podCount  = svcPods.length
    const readyPods = svcPods.filter((p: any) =>
      (p.status?.conditions ?? []).some((c: any) => c.type === 'Ready' && c.status === 'True')
    ).length

    // Aggregate pod-level metrics for this service
    let txBps = 0, rxBps = 0, restarts = 0, cpu = 0
    for (const p of svcPods) {
      const m = podMet[`${ns}/${p.metadata.name}`]
      if (m) { txBps += m.txBps; rxBps += m.rxBps; restarts += m.restarts; cpu += m.cpu }
    }

    const health = healthMap[`${ns}/${name}`]
      ?? (podCount > 0 && readyPods < podCount ? 'degraded' : 'healthy')

    nodes.push({
      id, label: name, type, status: health, namespace: ns, resource: 'Service',
      podCount, readyPods,
      txKbps:      Math.round(txBps / 1024 * 10) / 10,
      rxKbps:      Math.round(rxBps / 1024 * 10) / 10,
      restarts24h: restarts,
      cpuCores:    Math.round(cpu * 1000) / 1000,
      x: 0, y: 0,
    })
  }

  // ── Ingress resources: declared edges from the cluster's own routing rules ──
  const edges: any[] = []
  let eId = 1
  const serviceIds = new Set(nodes.map(n => n.id))
  let ingressEdges = 0

  for (const ing of (ingressData.items ?? []) as any[]) {
    const ns: string = ing.metadata?.namespace
    if (!ns || SYSTEM_NS.has(ns)) continue
    const name: string = ing.metadata.name
    const id = `${ns}--ingress:${name}`

    // backend service -> "host/path" routes that reach it
    const routes = new Map<string, string[]>()
    const addRoute = (svc: string | undefined, route: string) => {
      if (!svc) return
      routes.set(svc, [...(routes.get(svc) ?? []), route])
    }
    addRoute(ing.spec?.defaultBackend?.service?.name, 'default backend')
    for (const rule of (ing.spec?.rules ?? []) as any[])
      for (const p of (rule.http?.paths ?? []) as any[])
        addRoute(p.backend?.service?.name, `${rule.host ?? '*'}${p.path ?? '/'}`)

    const missing = [...routes.keys()].filter(svc => !serviceIds.has(`${ns}--${svc}`))
    nodes.push({
      id, label: name, type: 'gateway', resource: 'Ingress',
      status: missing.length > 0 ? 'degraded' : 'healthy',
      namespace: ns, podCount: 0, readyPods: 0,
      txKbps: 0, rxKbps: 0, restarts24h: 0, cpuCores: 0,
      hosts: ((ing.spec?.rules ?? []) as any[]).map(r => r.host).filter(Boolean),
      note: missing.length > 0 ? `Backend service not found: ${missing.join(', ')}` : undefined,
      x: 0, y: 0,
    })

    for (const [svc, rs] of routes) {
      const target = `${ns}--${svc}`
      if (!serviceIds.has(target)) continue
      edges.push({
        id: `e${eId++}`, source: id, target, protocol: 'HTTP',
        kind: 'ingress', confidence: 'declared', detail: rs.join(', '),
      })
      ingressEdges++
    }
  }

  // ── Layout ────────────────────────────────────────────────────────────────
  layoutNodes(nodes)

  // ── Trace edges: calls actually observed by Jaeger (matched by exact Service name) ──
  const byServiceName = new Map<string, any[]>()
  for (const n of nodes) {
    if (n.resource !== 'Service') continue
    byServiceName.set(n.label.toLowerCase(), [...(byServiceName.get(n.label.toLowerCase()) ?? []), n])
  }
  const resolveService = (traceName: string) => {
    const c = byServiceName.get(String(traceName).toLowerCase())
    return c?.length === 1 ? c[0] : null // ambiguous names (same Service in two namespaces) are skipped
  }
  let traceEdges = 0
  for (const dep of jaeger.deps) {
    const src = resolveService(dep.parent); const tgt = resolveService(dep.child)
    if (!src || !tgt || src.id === tgt.id) continue
    edges.push({
      id: `e${eId++}`, source: src.id, target: tgt.id, protocol: 'traced',
      kind: 'trace', confidence: 'observed', callCount: dep.callCount,
    })
    traceEdges++
  }

  // ── Summary ───────────────────────────────────────────────────────────────
  const healthy  = nodes.filter(n => n.status === 'healthy').length
  const degraded = nodes.filter(n => n.status === 'degraded').length
  const critical = nodes.filter(n => n.status === 'critical').length
  const namespaces = [...new Set<string>(nodes.map(n => n.namespace))]
  const totalTxKbps = Math.round(nodes.reduce((s, n) => s + n.txKbps, 0))
  const totalRxKbps = Math.round(nodes.reduce((s, n) => s + n.rxKbps, 0))

  return NextResponse.json({
    topology: { nodes, edges, updatedAt: new Date().toISOString() },
    summary:  { healthy, degraded, critical, totalTxKbps, totalRxKbps, namespaces },
    // Edges are only ever declared (Ingress rules) or observed (Jaeger traces); none are inferred.
    edgeSources: {
      ingress: ingressEdges, trace: traceEdges,
      jaegerAvailable: jaeger.available,
      tracedDependencies: jaeger.deps.length,
      unmatchedDependencies: jaeger.deps.length - traceEdges,
    },
  })
}
