export type ThreatSeverity = 'critical' | 'high' | 'medium'

export type ThreatFinding = {
  id: string
  rule: string
  severity: ThreatSeverity
  kind: string
  namespace: string
  name: string
  title: string
  detail: string
  createdAt: string
  evidence: string[]
  changedBy?: { user: string; client: string; sourceIPs: string[]; ts: string; verb: string }
  attribution?: string
}

export type ThreatInput = {
  pods: any[]
  workloads: { kind: string; item: any }[]
  clusterRoleBindings: any[]
  maxReplicas?: number
  allowlist?: string[]
  adminAllowlist?: string[]
}

/** Namespaces that never run user workloads: any pod or controller here is hostile or a mistake. */
export const RESERVED_NAMESPACES = new Set(['kube-node-lease', 'kube-public'])
const SYSTEM_NAMESPACES = new Set(['kube-system', ...RESERVED_NAMESPACES])

// "namespace/name-regex" for workloads that legitimately need host access.
export const DEFAULT_HOST_ACCESS_ALLOWLIST = [
  'falco/.*',
  'kube-system/(svclb-.*|retina-agent.*)',
  'monitoring/.*(node-exporter|promtail).*',
]

// "Kind:namespace/name" of subjects allowed to hold cluster-admin; Group names use "Group:name".
export const DEFAULT_ADMIN_ALLOWLIST = ['Group:system:masters', 'ServiceAccount:kube-system/helm-.*']

const SAFE_HOST_PATHS = ['/var/log', '/var/lib/docker/containers', '/run/promtail', '/proc', '/sys', '/etc/localtime', '/etc/machine-id', '/usr/share/zoneinfo']
const RUNTIME_SOCKETS = /(docker|containerd|crio|cri-dockerd)\.sock$/
const BROAD_GROUPS = new Set(['system:authenticated', 'system:unauthenticated', 'system:serviceaccounts'])
const SEVERITY_RANK: Record<ThreatSeverity, number> = { critical: 3, high: 2, medium: 1 }

const matchesAny = (patterns: string[], value: string) => patterns.some(pattern => new RegExp(`^(?:${pattern})$`).test(value))
const meta = (item: any) => item?.metadata ?? {}
const imageBase = (image: string) => image.replace(/@sha256:.*$/, '').split('/').pop()?.split(':')[0] ?? ''

function podSpecOf(kind: string, item: any): any {
  if (kind === 'Pod') return item.spec
  if (kind === 'CronJob') return item.spec?.jobTemplate?.spec?.template?.spec
  return item.spec?.template?.spec
}

type HostAccess = {
  privileged: boolean
  hostPID: boolean
  hostIPC: boolean
  hostNetwork: boolean
  rootMount?: 'rw' | 'ro'
  sockets: string[]
  unusualPaths: string[]
}

function hostAccessOf(spec: any): HostAccess {
  const containers: any[] = [...(spec?.containers ?? []), ...(spec?.initContainers ?? [])]
  const access: HostAccess = {
    privileged: containers.some(c => c.securityContext?.privileged === true),
    hostPID: spec?.hostPID === true,
    hostIPC: spec?.hostIPC === true,
    hostNetwork: spec?.hostNetwork === true,
    sockets: [],
    unusualPaths: [],
  }
  for (const volume of spec?.volumes ?? []) {
    const path: string | undefined = volume.hostPath?.path
    if (!path) continue
    const mounts = containers.flatMap(c => (c.volumeMounts ?? []).filter((m: any) => m.name === volume.name))
    const writable = mounts.some((m: any) => m.readOnly !== true)
    if (path === '/') access.rootMount = writable || access.rootMount === 'rw' ? 'rw' : 'ro'
    else if (RUNTIME_SOCKETS.test(path)) access.sockets.push(path)
    else if (!SAFE_HOST_PATHS.some(safe => path === safe || path.startsWith(`${safe}/`))) access.unusualPaths.push(path)
  }
  return access
}

function hostAccessSeverity(access: HostAccess): ThreatSeverity | null {
  if (access.rootMount === 'rw' || (access.privileged && (access.hostPID || access.rootMount))) return 'critical'
  if (access.privileged || access.hostPID || access.hostIPC || access.sockets.length) return 'high'
  if (access.rootMount === 'ro' || access.unusualPaths.length || access.hostNetwork) return 'medium'
  return null
}

function describeAccess(access: HostAccess): string[] {
  const parts: string[] = []
  if (access.privileged) parts.push('privileged container')
  if (access.hostPID) parts.push('host PID namespace')
  if (access.hostIPC) parts.push('host IPC namespace')
  if (access.hostNetwork) parts.push('host network')
  if (access.rootMount) parts.push(`host root filesystem mounted ${access.rootMount === 'rw' ? 'read-write' : 'read-only'}`)
  if (access.sockets.length) parts.push(`container runtime socket (${access.sockets.join(', ')})`)
  if (access.unusualPaths.length) parts.push(`host paths ${access.unusualPaths.join(', ')}`)
  return parts
}

function controllerOwner(pod: any): any {
  return (meta(pod).ownerReferences ?? []).find((owner: any) => owner.controller) ?? (meta(pod).ownerReferences ?? [])[0]
}

/**
 * Flags workloads and RBAC that match how this cluster was previously abused: controllers in reserved namespaces,
 * replica floods, host-root privileged pods, command-running "pause" images and broad cluster-admin grants.
 * System namespaces are included on purpose; only host-access findings honour the allowlist.
 */
export function detectSuspiciousWorkloads(input: ThreatInput): ThreatFinding[] {
  const maxReplicas = input.maxReplicas ?? 50
  const allowlist = input.allowlist ?? DEFAULT_HOST_ACCESS_ALLOWLIST
  const adminAllowlist = input.adminAllowlist ?? DEFAULT_ADMIN_ALLOWLIST
  const findings = new Map<string, ThreatFinding>()

  const add = (finding: Omit<ThreatFinding, 'id'>) => {
    const id = `${finding.rule}:${finding.namespace || '-'}/${finding.kind}/${finding.name}`
    findings.set(id, { ...finding, id })
  }

  const subjects = [
    ...input.workloads,
    ...input.pods.filter(pod => !controllerOwner(pod)).map(item => ({ kind: 'Pod', item })),
  ]

  for (const { kind, item } of subjects) {
    const namespace: string = meta(item).namespace ?? ''
    const name: string = meta(item).name ?? ''
    if (!name || meta(item).annotations?.['kubernetes.io/config.mirror']) continue
    const createdAt: string = meta(item).creationTimestamp ?? ''
    const spec = podSpecOf(kind, item)
    const base = { kind, namespace, name, createdAt }
    const evidence = (spec?.containers ?? []).map((c: any) => `${c.name}: ${c.image ?? '?'}`)

    if (RESERVED_NAMESPACES.has(namespace)) {
      add({ ...base, rule: 'reserved-namespace', severity: 'critical', title: `${kind} running in reserved namespace ${namespace}`, detail: `${namespace} only holds cluster bookkeeping objects; no ${kind} should exist here.`, evidence })
    } else if (kind === 'Pod' && SYSTEM_NAMESPACES.has(namespace)) {
      add({ ...base, rule: 'unowned-system-pod', severity: 'high', title: `Pod without a controller in ${namespace}`, detail: 'System namespaces only run controller-managed or static pods.', evidence })
    }

    const replicas = item.spec?.replicas
    if (['Deployment', 'StatefulSet'].includes(kind) && typeof replicas === 'number' && replicas > maxReplicas) {
      add({ ...base, rule: 'replica-flood', severity: SYSTEM_NAMESPACES.has(namespace) ? 'critical' : 'high', title: `${kind} requests ${replicas} replicas`, detail: `More than the ${maxReplicas}-replica limit; floods like this exhaust node CPU and memory.`, evidence })
    }

    const commandedPause = (spec?.containers ?? []).filter((c: any) => imageBase(String(c.image ?? '')) === 'pause' && (c.command?.length || c.args?.length))
    if (commandedPause.length) {
      add({ ...base, rule: 'pause-image-with-command', severity: 'high', title: 'Pause image overridden with a command', detail: 'The pause image only holds a pod sandbox; running a command in it disguises a payload.', evidence: commandedPause.map((c: any) => `${c.image} -> ${[...(c.command ?? []), ...(c.args ?? [])].join(' ').slice(0, 120)}`) })
    }

    if (!matchesAny(allowlist, `${namespace}/${name}`)) {
      const access = hostAccessOf(spec)
      const severity = hostAccessSeverity(access)
      if (severity) {
        const parts = describeAccess(access)
        add({ ...base, rule: 'host-access', severity, title: `${kind} with host access`, detail: parts.join('; '), evidence: [...parts, ...evidence] })
      }
    }
  }

  for (const binding of input.clusterRoleBindings) {
    if (binding.roleRef?.name !== 'cluster-admin') continue
    for (const subject of binding.subjects ?? []) {
      const label = subject.kind === 'Group' || subject.kind === 'User' ? `${subject.kind}:${subject.name}` : `${subject.kind}:${subject.namespace ?? ''}/${subject.name}`
      if (matchesAny(adminAllowlist, label)) continue
      const broad = subject.kind === 'Group' && BROAD_GROUPS.has(subject.name)
      add({
        rule: 'cluster-admin-binding',
        severity: broad ? 'critical' : 'high',
        kind: 'ClusterRoleBinding',
        namespace: '',
        name: meta(binding).name ?? '',
        createdAt: meta(binding).creationTimestamp ?? '',
        title: `cluster-admin granted to ${label}`,
        detail: 'Full cluster control; a stolen token for this subject can create or alter any workload.',
        evidence: [`${meta(binding).name} -> ${label}`],
      })
    }
  }

  return [...findings.values()].sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || a.id.localeCompare(b.id))
}
