import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { resolveK8sUrl } from '@/lib/cluster'
import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import path from 'path'
import { z } from 'zod'

const HISTORY_DIR = path.join(process.cwd(), '.data', 'chat-history')
const MAX_CONVERSATIONS = 20

// ── Schema ────────────────────────────────────────────────────
const MessageSchema = z.object({
  id:      z.string(),
  role:    z.enum(['user', 'assistant', 'system']),
  content: z.string(),
})

const ConversationSchema = z.object({
  id:       z.string(),
  title:    z.string(),
  ts:       z.string(),
  mode:     z.string().optional(),
  messages: z.array(MessageSchema),
})

const BodySchema = z.object({
  conversations: z.array(ConversationSchema).max(MAX_CONVERSATIONS),
})

/** History is private to one user on one cluster, so conversations never leak across users or clusters. */
async function historyFile(user: { email?: string | null; id?: string | null }): Promise<string> {
  const who = user.id || user.email || 'anonymous'
  const cluster = await resolveK8sUrl().catch(() => '')
  const key = createHash('sha256').update(`${who}|${cluster}`).digest('hex').slice(0, 32)
  return path.join(HISTORY_DIR, `${key}.json`)
}

async function readHistory(file: string): Promise<object[]> {
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

// ── GET /api/ai/chat/history ──────────────────────────────────
export async function GET() {
  const session = await auth()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const conversations = await readHistory(await historyFile(session.user))
  return NextResponse.json({ conversations })
}

// ── POST /api/ai/chat/history ─────────────────────────────────
export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let body: unknown
  try { body = await req.json() } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const parsed = BodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid payload', details: parsed.error.flatten() }, { status: 400 })
  }

  const conversations = parsed.data.conversations.slice(0, MAX_CONVERSATIONS)
  const file = await historyFile(session.user)

  // Atomic write: write to temp file then rename
  const tmp = file + '.tmp'
  try {
    await fs.mkdir(HISTORY_DIR, { recursive: true })
    await fs.writeFile(tmp, JSON.stringify(conversations), 'utf8')
    await fs.rename(tmp, file)
  } catch {
    await fs.unlink(tmp).catch(() => {})
    return NextResponse.json({ error: 'Failed to save history' }, { status: 500 })
  }

  return NextResponse.json({ ok: true, saved: conversations.length })
}
