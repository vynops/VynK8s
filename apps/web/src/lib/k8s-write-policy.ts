const PROTECTED_NAMESPACES = new Set([
  'kube-system',
  'kube-public',
  'kube-node-lease',
])

export const MAX_MANAGED_REPLICAS = 20

export type PolicyResult =
  | { ok: true }
  | { ok: false; status: 400 | 403; error: string }

export function checkNamespaceMutation(namespace: string): PolicyResult {
  if (PROTECTED_NAMESPACES.has(namespace)) {
    return {
      ok: false,
      status: 403,
      error: `VynK8s blocks mutations in protected namespace "${namespace}"`,
    }
  }
  return { ok: true }
}

export function checkReplicaScale(namespace: string, replicas: number): PolicyResult {
  const namespaceCheck = checkNamespaceMutation(namespace)
  if (!namespaceCheck.ok) return namespaceCheck
  if (!Number.isInteger(replicas) || replicas < 0 || replicas > MAX_MANAGED_REPLICAS) {
    return {
      ok: false,
      status: 400,
      error: `replicas must be an integer between 0 and ${MAX_MANAGED_REPLICAS}`,
    }
  }
  return { ok: true }
}

type JsonObject = Record<string, unknown>

function asObject(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonObject
    : undefined
}

function getPodSpec(kind: string, manifest: JsonObject): JsonObject | undefined {
  const spec = asObject(manifest.spec)
  if (!spec) return undefined
  if (kind === 'Pod') return spec

  if (kind === 'CronJob') {
    const jobTemplate = asObject(spec.jobTemplate)
    const jobSpec = asObject(jobTemplate?.spec)
    const template = asObject(jobSpec?.template)
    return asObject(template?.spec)
  }

  const template = asObject(spec.template)
  return asObject(template?.spec)
}

export function checkWorkloadManifest(
  namespace: string,
  kind: string,
  manifest: unknown,
): PolicyResult {
  const namespaceCheck = checkNamespaceMutation(namespace)
  if (!namespaceCheck.ok) return namespaceCheck

  const object = asObject(manifest)
  const workloadSpec = object && asObject(object.spec)
  if (
    workloadSpec &&
    ['Deployment', 'StatefulSet', 'ReplicaSet'].includes(kind) &&
    workloadSpec.replicas !== undefined
  ) {
    if (typeof workloadSpec.replicas !== 'number') {
      return { ok: false, status: 400, error: 'replicas must be a number' }
    }
    const scaleCheck = checkReplicaScale(namespace, workloadSpec.replicas)
    if (!scaleCheck.ok) return scaleCheck
  }

  const podSpec = object && getPodSpec(kind, object)
  if (!podSpec) return { ok: true }

  if (podSpec.hostPID === true || podSpec.hostNetwork === true || podSpec.hostIPC === true) {
    return {
      ok: false,
      status: 403,
      error: 'VynK8s blocks workload manifests that share host namespaces',
    }
  }

  const volumes = Array.isArray(podSpec.volumes) ? podSpec.volumes : []
  if (volumes.some(volume => asObject(volume)?.hostPath !== undefined)) {
    return {
      ok: false,
      status: 403,
      error: 'VynK8s blocks workload manifests that mount host paths',
    }
  }

  const containers = [
    ...(Array.isArray(podSpec.initContainers) ? podSpec.initContainers : []),
    ...(Array.isArray(podSpec.containers) ? podSpec.containers : []),
  ]
  const hasElevatedContainer = containers.some(container => {
    const securityContext = asObject(asObject(container)?.securityContext)
    const capabilities = asObject(securityContext?.capabilities)
    return securityContext?.privileged === true ||
      (Array.isArray(capabilities?.add) && capabilities.add.length > 0)
  })
  if (hasElevatedContainer) {
    return {
      ok: false,
      status: 403,
      error: 'VynK8s blocks privileged containers and added Linux capabilities',
    }
  }

  return { ok: true }
}
