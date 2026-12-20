import type { RemediationPlan } from '@/app/api/autonomous/plan/shared'

export function computeAutonomyMetrics(plans: RemediationPlan[], sinceMs: number) {
  const recent = plans.filter(p => Date.parse(p.createdAt) >= sinceMs)
  const executed = recent.filter(p => p.status === 'done' || p.status === 'failed')
  const fixMinutes = executed
    .filter(p => p.status === 'done' && p.executedAt)
    .map(p => (Date.parse(p.executedAt!) - Date.parse(p.createdAt)) / 60_000)
    .filter(m => m >= 0)
  const rated = recent.filter(p => p.feedback)
  return {
    alerts:            recent.length,
    autoFixed:         executed.filter(p => p.approvedBy === 'system' && p.status === 'done').length,
    humanApproved:     executed.filter(p => p.approvedBy && p.approvedBy !== 'system').length,
    pending:           recent.filter(p => p.status === 'pending').length,
    dismissed:         recent.filter(p => p.status === 'dismissed').length,
    failed:            executed.filter(p => p.status === 'failed').length,
    verifiedHealthy:   recent.filter(p => p.verification?.status === 'healthy').length,
    rolledBack:        recent.filter(p => p.verification?.status === 'rolled_back').length,
    stillDegraded:     recent.filter(p => p.verification?.status === 'degraded').length,
    avgMinutesToFix:   fixMinutes.length ? Math.round(fixMinutes.reduce((a, b) => a + b, 0) / fixMinutes.length) : null,
    diagnosisAccuracy: rated.length ? Math.round(100 * rated.filter(p => p.feedback!.helpful).length / rated.length) : null,
    ratedPlans:        rated.length,
  }
}
