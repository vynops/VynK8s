import { NextResponse } from 'next/server'
import { auth }          from '@/lib/auth'
import { assertAdmin } from '@/lib/rbac'
import { readConfig, writeConfig, appendAuditLog } from '@/app/api/settings/config/shared'
import { AUTONOMY_LEVELS, getAutonomyPolicy, isProductionEnvironment, type AutonomyLevel } from '@/lib/autonomy-policy'
import { listClusterTargets } from '@/lib/cluster'

export async function GET() {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const cfg = readConfig()
  const policy = getAutonomyPolicy(cfg)
  return NextResponse.json({
    enabled:             !!cfg.autonomous_enabled,
    dryRun:              cfg.autonomous_dry_run !== false,
    confidenceThreshold: cfg.autonomous_confidence_threshold ?? 80,
    allowedActions:      cfg.autonomous_allowed_actions ?? ['restart_deployment'],
    killSwitch:            policy.killSwitch,
    prodLevel:             policy.prodLevel,
    nonProdLevel:          policy.nonProdLevel,
    prodNamespaces:        policy.prodPatterns.join(','),
    clusters:              listClusterTargets().map(c => ({ name: c.name, environment: c.environment, production: isProductionEnvironment(c.environment) })),
    maxAutoActionsPerHour: policy.maxAutoActionsPerHour,
    verifySeconds:         policy.verifySeconds,
  })
}

const isLevel = (v: unknown): v is AutonomyLevel => AUTONOMY_LEVELS.includes(v as AutonomyLevel)

// Changing what VynK8s may do on its own is an admin decision and is always audited.
export async function POST(req: Request) {
  const deny = await assertAdmin()
  if (deny) return deny
  const session = await auth()

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  const cfg  = readConfig()
  const changed: string[] = []
  const set = <K extends keyof typeof cfg>(key: K, value: (typeof cfg)[K]) => { cfg[key] = value; changed.push(String(key)) }

  if (typeof body.enabled             === 'boolean') set('autonomous_enabled', body.enabled)
  if (typeof body.dryRun              === 'boolean') set('autonomous_dry_run', body.dryRun)
  if (typeof body.confidenceThreshold === 'number')  set('autonomous_confidence_threshold', Math.max(50, Math.min(100, body.confidenceThreshold)))
  if (Array.isArray(body.allowedActions))            set('autonomous_allowed_actions', body.allowedActions.filter((a: unknown) => typeof a === 'string'))
  if (typeof body.killSwitch          === 'boolean') set('autonomy_kill_switch', body.killSwitch)
  if (body.prodLevel    !== undefined) {
    if (!isLevel(body.prodLevel)) return NextResponse.json({ error: 'prodLevel must be notify, approve or auto-safe' }, { status: 400 })
    set('autonomy_prod_level', body.prodLevel)
  }
  if (body.nonProdLevel !== undefined) {
    if (!isLevel(body.nonProdLevel)) return NextResponse.json({ error: 'nonProdLevel must be notify, approve or auto-safe' }, { status: 400 })
    set('autonomy_nonprod_level', body.nonProdLevel)
  }
  if (typeof body.prodNamespaces === 'string') {
    // Optional: extra namespaces treated as production inside non-production clusters. Empty clears the list.
    const parts   = body.prodNamespaces.split(',').map((p: string) => p.trim().toLowerCase()).filter(Boolean)
    const cleaned = parts.filter((p: string) => /^[a-z0-9*.-]{1,63}$/.test(p))
    if (cleaned.length !== parts.length) return NextResponse.json({ error: 'Extra prod namespaces may contain only letters, digits, ".", "-" and "*"' }, { status: 400 })
    set('autonomy_prod_namespaces', cleaned.join(','))
  }
  if (Number.isInteger(body.maxAutoActionsPerHour)) set('autonomy_max_auto_actions_per_hour', Math.max(0, Math.min(50, body.maxAutoActionsPerHour)))
  if (Number.isInteger(body.verifySeconds))         set('autonomy_verify_seconds', Math.max(30, Math.min(900, body.verifySeconds)))

  writeConfig(cfg)
  appendAuditLog({
    ts:     new Date().toISOString(),
    user:   (session?.user as any)?.email ?? 'admin',
    action: 'autonomous.config.update',
    fields: changed,
    detail: changed.map(k => `${k}=${JSON.stringify((cfg as any)[k])}`).join(' ').slice(0, 500),
  }, req)
  return NextResponse.json({ ok: true, changed })
}
