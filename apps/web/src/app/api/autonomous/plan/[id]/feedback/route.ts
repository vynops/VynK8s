import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { readPlans, updatePlan } from '@/app/api/autonomous/plan/shared'

/** POST { helpful: boolean, note?: string } - was this diagnosis/fix right? Feeds accuracy metrics. */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await context.params
  const body = await req.json().catch(() => null)
  if (typeof body?.helpful !== 'boolean') return NextResponse.json({ error: 'helpful (boolean) is required' }, { status: 400 })
  if (!readPlans().some(p => p.id === id)) return NextResponse.json({ error: 'Plan not found' }, { status: 404 })

  const feedback = {
    helpful: body.helpful,
    ...(typeof body.note === 'string' && body.note.trim() ? { note: body.note.trim().slice(0, 500) } : {}),
    by: (session.user as any).email ?? 'user',
    at: new Date().toISOString(),
  }
  updatePlan(id, { feedback })
  return NextResponse.json({ ok: true, feedback })
}
