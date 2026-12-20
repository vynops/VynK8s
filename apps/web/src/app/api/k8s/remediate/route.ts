import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { assertOperator } from '@/lib/rbac'
import { clusterTargetFor, resolveK8sUrl } from '@/lib/cluster'
import { checkNamespaceMutation, checkReplicaScale } from '@/lib/k8s-write-policy'
import { readConfig, appendAuditLog } from '@/app/api/settings/config/shared'
import { checkHumanApproval, getAutonomyPolicy } from '@/lib/autonomy-policy'

type Action = 'restart_deployment' | 'scale_deployment' | 'delete_pod' | 'cordon_node' | 'uncordon_node'

interface RemediateBody {
  action: Action
  name: string
  namespace?: string
  replicas?: number
}

const K8S_NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/

export async function POST(req: Request) {
  const deny = await assertOperator()
  if (deny) return deny
  const session = await auth()
  const role = (session?.user as any)?.role as string | undefined
  const user = (session?.user as any)?.email ?? 'operator'
  const K8S = await resolveK8sUrl()
  if (!K8S) return NextResponse.json({ error: 'K8S_API_URL not configured' }, { status: 503 })

  let body: RemediateBody
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }

  const { action, name, namespace = 'default', replicas } = body
  if (!action || !name) return NextResponse.json({ error: 'action and name are required' }, { status: 400 })
  if (!K8S_NAME.test(name) || !K8S_NAME.test(namespace)) return NextResponse.json({ error: 'Invalid resource name or namespace' }, { status: 400 })
  if (action !== 'cordon_node' && action !== 'uncordon_node') {
    const policy = checkNamespaceMutation(namespace)
    if (!policy.ok) return NextResponse.json({ error: policy.error }, { status: policy.status })
  }

  const approval = checkHumanApproval([{ action, namespace }], role, getAutonomyPolicy(readConfig(), clusterTargetFor(K8S).environment))
  if (!approval.ok) return NextResponse.json({ error: approval.reason }, { status: 403 })

  let endpoint = ''
  let method: 'PATCH' | 'DELETE' = 'PATCH'
  let patchBody: object | null = null

  switch (action) {
    case 'restart_deployment':
      endpoint  = `/apis/apps/v1/namespaces/${namespace}/deployments/${name}`
      patchBody = { spec: { template: { metadata: { annotations: { 'kubectl.kubernetes.io/restartedAt': new Date().toISOString() } } } } }
      break
    case 'scale_deployment':
      if (typeof replicas !== 'number') return NextResponse.json({ error: 'replicas required for scale_deployment' }, { status: 400 })
      {
        const policy = checkReplicaScale(namespace, replicas)
        if (!policy.ok) return NextResponse.json({ error: policy.error }, { status: policy.status })
      }
      endpoint  = `/apis/apps/v1/namespaces/${namespace}/deployments/${name}/scale`
      patchBody = { spec: { replicas } }
      break
    case 'delete_pod':
      endpoint = `/api/v1/namespaces/${namespace}/pods/${name}`
      method   = 'DELETE'
      break
    case 'cordon_node':
      endpoint  = `/api/v1/nodes/${name}`
      patchBody = { spec: { unschedulable: true } }
      break
    case 'uncordon_node':
      endpoint  = `/api/v1/nodes/${name}`
      patchBody = { spec: { unschedulable: false } }
      break
    default:
      return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 })
  }

  const send = (dryRun: boolean) => fetch(`${K8S}${endpoint}${dryRun ? '?dryRun=All' : ''}`, {
    method,
    headers: patchBody ? { 'Content-Type': 'application/strategic-merge-patch+json' } : {},
    body:    patchBody ? JSON.stringify(patchBody) : undefined,
    signal:  AbortSignal.timeout(10000),
  })
  const audit = (outcome: string) => appendAuditLog({
    ts: new Date().toISOString(), user, action: `k8s.remediate.${action}`,
    detail: `${outcome} ${namespace}/${name}${typeof replicas === 'number' ? ` replicas=${replicas}` : ''}`,
  }, req)

  try {
    // Server-side dry-run catches admission/validation errors before anything changes.
    const dry = await send(true)
    if (!dry.ok) {
      const errText = await dry.text().catch(() => '')
      audit(`dry-run-rejected(${dry.status})`)
      return NextResponse.json({ status: 'failed', action, name, namespace, httpStatus: dry.status, error: `Dry-run rejected: ${errText.slice(0, 300)}` }, { status: 502 })
    }
    const t0 = Date.now()
    const r = await send(false)
    const latencyMs = Date.now() - t0
    if (r.ok) {
      audit('executed')
      return NextResponse.json({
        status: 'executed', action, name, namespace, latencyMs,
        message: `✅ ${action} executed on ${name} in ${namespace} (${latencyMs}ms)`,
      })
    }
    const errText = await r.text().catch(() => '')
    audit(`failed(${r.status})`)
    return NextResponse.json({ status: 'failed', action, name, namespace, httpStatus: r.status, error: errText.slice(0, 300) }, { status: 502 })
  } catch (e: any) {
    audit('error')
    return NextResponse.json({ status: 'error', action, name, namespace, error: e.message }, { status: 500 })
  }
}
