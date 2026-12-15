import { NextResponse } from 'next/server'
import { assertSession } from '@/lib/rbac'
import { scanThreats } from '@/lib/threat-scan'

/** Suspicious workloads and RBAC across all namespaces (system ones included), with the API user who made each change when known. */
export async function GET(req: Request) {
  const deny = await assertSession()
  if (deny) return deny
  const scan = await scanThreats(new URL(req.url).searchParams.get('force') === '1')
  return NextResponse.json(scan, { status: scan.ok ? 200 : 503 })
}
