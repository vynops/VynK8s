import { NextResponse } from 'next/server'
import { assertSession } from '@/lib/rbac'
import { hasIngestToken, readIngestBody } from '@/lib/ingest-auth'
import { falcoStatus, ingestFalcoEvent, minFalcoPriority, recentFalcoGroups } from '@/lib/falco-store'

/** Falcosidekick webhook target; one Falco event per request. */
export async function POST(req: Request) {
  if (!process.env.SECURITY_INGEST_TOKEN) return NextResponse.json({ error: 'SECURITY_INGEST_TOKEN is not configured' }, { status: 503 })
  if (!hasIngestToken(req.headers)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await readIngestBody(req)
  const result = body === undefined ? 'invalid' : ingestFalcoEvent(body)
  if (result === 'invalid') return NextResponse.json({ error: 'Invalid Falco event' }, { status: 400 })
  return NextResponse.json({ ok: true, result })
}

export async function GET() {
  const deny = await assertSession()
  if (deny) return deny
  return NextResponse.json({ status: falcoStatus(), minPriority: minFalcoPriority(), recent: recentFalcoGroups(24 * 3_600_000) })
}
