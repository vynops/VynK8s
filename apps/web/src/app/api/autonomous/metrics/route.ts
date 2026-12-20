import { NextResponse } from 'next/server'
import { assertSession } from '@/lib/rbac'
import { readPlans } from '@/app/api/autonomous/plan/shared'
import { computeAutonomyMetrics } from '@/lib/autonomy-metrics'

/** GET ?days=7 - is autonomy actually helping? */
export async function GET(req: Request) {
  const deny = await assertSession()
  if (deny) return deny
  const days = Math.min(90, Math.max(1, parseInt(new URL(req.url).searchParams.get('days') ?? '7', 10) || 7))
  return NextResponse.json({ days, ...computeAutonomyMetrics(readPlans(), Date.now() - days * 86_400_000) })
}
