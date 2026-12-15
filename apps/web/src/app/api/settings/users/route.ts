import { NextResponse } from 'next/server'
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import bcrypt from 'bcryptjs'
import { assertAdmin, assertOperator, assertSession, assertSuperAdmin, getSessionUserId } from '@/lib/rbac'
import { appendAuditLog } from '@/app/api/settings/config/shared'
import { auth } from '@/lib/auth'
import { isConfiguredSuperAdmin, isDesignatedSuperAdmin } from '@/lib/super-admin'

const DATA_DIR       = join(process.cwd(), 'data')
const USERS_FILE     = join(DATA_DIR, 'users.json')
const PASSWORDS_FILE = join(DATA_DIR, 'passwords.json')

type StoredUser = {
  id: string
  name: string
  email: string
  role: 'admin' | 'operator' | 'viewer'
  team: string
  avatar: string
  createdAt: string
  status?: 'active' | 'blocked'
  sessionVersion?: number
  isSuperAdmin?: boolean
}

function readUsers(): StoredUser[] {
  try {
    if (!existsSync(USERS_FILE)) return []
    const parsed = JSON.parse(readFileSync(USERS_FILE, 'utf8'))
    return Array.isArray(parsed) ? parsed.map((user: StoredUser) => ({
      ...user,
      status: user.status === 'blocked' ? 'blocked' : 'active',
      sessionVersion: Number.isInteger(user.sessionVersion) ? user.sessionVersion : 0,
      isSuperAdmin: user.isSuperAdmin === true,
    })) : []
  } catch { return [] }
}

function writeUsers(users: StoredUser[]) {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true })
  writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf8')
}

function readPasswords(): Record<string, string> {
  try {
    if (!existsSync(PASSWORDS_FILE)) return {}
    return JSON.parse(readFileSync(PASSWORDS_FILE, 'utf8'))
  } catch { return {} }
}

function writePasswords(p: Record<string, string>) {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true })
  writeFileSync(PASSWORDS_FILE, JSON.stringify(p, null, 2), 'utf8')
}

function makeAvatar(name: string): string {
  return name.trim().split(/\s+/).map(n => n[0]).join('').slice(0, 2).toUpperCase()
}

// ?? GET ? list users (any authenticated user can view) ?????????????????????
export async function GET() {
  const deny = await assertSession()
  if (deny) return deny
  const users = readUsers()
  return NextResponse.json(users.map(user => ({
    ...user,
    isSuperAdmin: isConfiguredSuperAdmin(users, user.id),
    isDesignatedSuperAdmin: isDesignatedSuperAdmin(users, user.id),
  })))
}

// ?? POST ? create user (admin only) ??????????????????????????????????????
export async function POST(req: Request) {
  const deny = await assertAdmin()
  if (deny) return deny

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }
  const { name, email, role, team, password } = body as {
    name: string; email: string; role?: string; team?: string; password: string
  }

  if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string' || !name.trim() || !email.trim() || !password.trim()) {
    return NextResponse.json({ error: 'name, email, and password are required' }, { status: 400 })
  }
  if (password.length < 8) {
    return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
  }

  const users = readUsers()
  if (users.find(u => u.email.toLowerCase() === email.trim().toLowerCase())) {
    return NextResponse.json({ error: 'A user with this email already exists' }, { status: 409 })
  }

  const id = `user-${Date.now()}`
  const newUser: StoredUser = {
    id,
    name:      name.trim(),
    email:     email.trim().toLowerCase(),
    role:      (['admin', 'operator', 'viewer'].includes(role ?? '') ? role! : 'viewer') as StoredUser['role'],
    team:      team?.trim() ?? '',
    avatar:    makeAvatar(name),
    createdAt: new Date().toISOString(),
    status:    'active',
    sessionVersion: 0,
    isSuperAdmin: false,
  }

  const hash = await bcrypt.hash(password, 12)
  const passwords = readPasswords()
  passwords[id] = hash
  writePasswords(passwords)

  users.push(newUser)
  writeUsers(users)

  const session = await auth()
  appendAuditLog({ ts: new Date().toISOString(), user: (session?.user as any)?.email ?? 'unknown', action: 'user.create', detail: `created user ${newUser.email} (${newUser.role})` }, req)

  return NextResponse.json({ ...newUser, isSuperAdmin: false, isDesignatedSuperAdmin: false }, { status: 201 })
}

// ?? PATCH ? update user profile or change password (admin only) ??????????
export async function PATCH(req: Request) {
  const deny = await assertAdmin()
  if (deny) return deny

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  const { id, password, name, email, role, team, status } = body as {
    id: string; password?: string
    name?: string; email?: string; role?: string; team?: string
    status?: string
  }

  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 })
  if (password?.trim() && password.length < 8) {
    return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
  }

  const users = readUsers()
  const idx = users.findIndex(u => u.id === id)
  if (idx === -1) return NextResponse.json({ error: 'User not found' }, { status: 404 })

  if (email) {
    const conflict = users.find(u => u.id !== id && u.email.toLowerCase() === email.trim().toLowerCase())
    if (conflict) return NextResponse.json({ error: 'Email already in use' }, { status: 409 })
  }

  const u = users[idx]
  if (status !== undefined) {
    const superDeny = await assertSuperAdmin()
    if (superDeny) return superDeny
    if (status !== 'active' && status !== 'blocked') {
      return NextResponse.json({ error: 'status must be active or blocked' }, { status: 400 })
    }
    if (isDesignatedSuperAdmin(users, id) && status === 'blocked') {
      return NextResponse.json({ error: 'Cannot block the super-admin account' }, { status: 400 })
    }
    if (password !== undefined || name !== undefined || email !== undefined || role !== undefined || team !== undefined) {
      return NextResponse.json({ error: 'Account status must be changed separately from profile fields' }, { status: 400 })
    }
    if (status === 'blocked' && u.status !== 'blocked') u.sessionVersion = (u.sessionVersion ?? 0) + 1
    u.status = status
    writeUsers(users)
    const session = await auth()
    const actor = (session?.user as any)?.email ?? 'unknown'
    appendAuditLog({
      ts: new Date().toISOString(),
      user: actor,
      action: status === 'blocked' ? 'user.block' : 'user.unblock',
      detail: `${status === 'blocked' ? 'blocked' : 'unblocked'} user ${u.email}`,
    }, req)
    return NextResponse.json({
      ...u,
      isSuperAdmin: isConfiguredSuperAdmin(users, u.id),
      isDesignatedSuperAdmin: isDesignatedSuperAdmin(users, u.id),
    })
  }

  if (isDesignatedSuperAdmin(users, id) && role !== undefined && role !== 'admin') {
    return NextResponse.json({ error: 'Cannot demote the super-admin account' }, { status: 400 })
  }
  const requesterId = await getSessionUserId()
  if (isDesignatedSuperAdmin(users, id) && password?.trim() && requesterId !== id) {
    return NextResponse.json({ error: 'Only the super-admin can change its own password' }, { status: 403 })
  }
  if (name)             { u.name = name.trim(); u.avatar = makeAvatar(name) }
  if (email)            u.email = email.trim().toLowerCase()
  if (role && ['admin', 'operator', 'viewer'].includes(role)) u.role = role as StoredUser['role']
  if (team !== undefined) u.team = team.trim()

  writeUsers(users)

  if (password?.trim()) {
    const hash = await bcrypt.hash(password, 12)
    const passwords = readPasswords()
    passwords[id] = hash
    writePasswords(passwords)
  }

  const session = await auth()
  const actor = (session?.user as any)?.email ?? 'unknown'
  if (password?.trim()) {
    appendAuditLog({ ts: new Date().toISOString(), user: actor, action: 'user.password_change', detail: `changed password for user ${u.email}` })
  } else {
    appendAuditLog({ ts: new Date().toISOString(), user: actor, action: 'user.update', detail: `updated profile for user ${u.email}` })
  }

  return NextResponse.json({
    ...u,
    isSuperAdmin: isConfiguredSuperAdmin(users, u.id),
    isDesignatedSuperAdmin: isDesignatedSuperAdmin(users, u.id),
  })
}

// ?? DELETE ? remove user (admin only, cannot self-delete) ?????????????????
export async function DELETE(req: Request) {
  const deny = await assertAdmin()
  if (deny) return deny

  const { id } = await req.json().catch(() => ({})) as { id?: string }
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 })
  const users = readUsers()
  if (isDesignatedSuperAdmin(users, id)) {
    return NextResponse.json({ error: 'Cannot delete the super-admin account' }, { status: 400 })
  }
  const requesterId = await getSessionUserId()
  if (id === requesterId) {
    return NextResponse.json({ error: 'Cannot delete your own account' }, { status: 400 })
  }

  if (!users.find(u => u.id === id)) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 })
  }

  const deletedUser = users.find(u => u.id === id)
  writeUsers(users.filter(u => u.id !== id))

  const passwords = readPasswords()
  delete passwords[id]
  writePasswords(passwords)

  const session = await auth()
  appendAuditLog({ ts: new Date().toISOString(), user: (session?.user as any)?.email ?? 'unknown', action: 'user.delete', detail: `deleted user ${deletedUser?.email ?? id}` }, req)

  return NextResponse.json({ ok: true })
}
