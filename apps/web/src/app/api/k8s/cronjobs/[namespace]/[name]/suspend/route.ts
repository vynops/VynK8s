import { NextRequest, NextResponse } from 'next/server'
import { assertOperator } from '@/lib/rbac'
import { resolveK8sUrl } from '@/lib/cluster'
import { checkNamespaceMutation } from '@/lib/k8s-write-policy'


export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ namespace: string; name: string }> },
) {
  const K8S  = await resolveK8sUrl()
  const deny = await assertOperator()
  if (deny) return deny
  if (!K8S) return NextResponse.json({ ok: true, source: 'mock' })
  const { namespace, name } = await params
  const policy = checkNamespaceMutation(namespace)
  if (!policy.ok) return NextResponse.json({ ok: false, error: policy.error }, { status: policy.status })
  const { suspend } = await req.json().catch(() => ({ suspend: true }))

  try {
    const r = await fetch(
      `${K8S}/apis/batch/v1/namespaces/${namespace}/cronjobs/${name}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/merge-patch+json', Accept: 'application/json' },
        body: JSON.stringify({ spec: { suspend: !!suspend } }),
      },
    )
    const j = await r.json()
    return NextResponse.json(r.ok ? { ok: true } : { ok: false, error: j.message })
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 })
  }
}
