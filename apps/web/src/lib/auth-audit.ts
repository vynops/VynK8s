import { appendAuditLog } from '@/app/api/settings/config/shared'
import { createRateLimiter } from './rate-limit'

export interface AuthAuditIdentity {
  id?: string | null
  email?: string | null
}

type AuditRequestContext = { headers: { get(name: string): string | null } }

const failedSignInLimit = createRateLimiter(5, 15 * 60 * 1000)

export function appendAuthAuditSafely(
  identity: AuthAuditIdentity,
  action: string,
  detail: string,
  writer: typeof appendAuditLog = appendAuditLog,
  request?: AuditRequestContext,
) {
  try {
    writer({
      ts: new Date().toISOString(),
      user: identity.email?.trim().toLowerCase() || identity.id || 'unknown',
      action,
      detail,
    }, request)
  } catch {
    // Audit I/O must not prevent authentication from completing.
  }
}

export function logSuccessfulSignIn(identity: AuthAuditIdentity, request?: AuditRequestContext) {
  appendAuthAuditSafely(identity, 'auth.login', 'Credentials sign-in', appendAuditLog, request)
}

export function logSignOut(identity: AuthAuditIdentity, request?: AuditRequestContext) {
  appendAuthAuditSafely(identity, 'auth.logout', 'Session signed out', appendAuditLog, request)
}

export function logFailedSignIn(identity?: AuthAuditIdentity, request?: AuditRequestContext) {
  const limiterKey = identity?.id || 'unknown'
  if (!failedSignInLimit(limiterKey).ok) return
  appendAuthAuditSafely(identity ?? {}, 'auth.login_failed', 'Credentials rejected', appendAuditLog, request)
}
