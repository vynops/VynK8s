import { NextResponse } from 'next/server'
import { assertSession } from '@/lib/rbac'
import { hasIngestToken, readIngestBody } from '@/lib/ingest-auth'
import { auditStatus, ingestAuditEvents, queryAuditEvents } from '@/lib/k8s-audit-store'

/** Kubernetes API-server audit webhook target (see deploy/k3s-audit). */
export async function POST(req: Request) {
  if (!process.env.SECURITY_INGEST_TOKEN) return NextResponse.json({ error: 'SECURITY_INGEST_TOKEN is not configured' }, { status: 503 })
  if (!hasIngestToken(req.headers, new URL(req.url).pathname)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await readIngestBody(req)
  if (body === undefined) return NextResponse.json({ error: 'Invalid or oversized audit payload' }, { status: 400 })
  return NextResponse.json({ ok: true, ...ingestAuditEvents(body) })
}

/** Who changed what: filter by namespace, resource, name, user or time window. */
export async function GET(req: Request) {
  const deny = await assertSession()
  if (deny) return deny
  const params = new URL(req.url).searchParams
  const list = (key: string) => params.get(key)?.split(',').map(v => v.trim()).filter(Boolean)
  const sinceMinutes = Number(params.get('sinceMinutes'))
  return NextResponse.json({
    status: auditStatus(),
    changes: queryAuditEvents({
      namespaces: list('namespace'),
      resources: list('resource'),
      name: params.get('name') ?? undefined,
      verbs: list('verb'),
      user: params.get('user') ?? undefined,
      since: Number.isFinite(sinceMinutes) && sinceMinutes > 0 ? Date.now() - sinceMinutes * 60_000 : undefined,
      limit: Number(params.get('limit')) || 100,
    }),
  })
}
