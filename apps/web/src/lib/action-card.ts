/**
 * Turns a remediation plan into the "action card" every alert carries:
 * what happened, why, impact, evidence, the fix, exact manual steps, and what VynK8s will do.
 */
import type { RemediationPlan } from '@/app/api/autonomous/plan/shared'
import { ACTION_VOCAB } from '@/app/api/autonomous/plan/shared'
import {
  type AutonomyPolicy, autonomyLevelFor, checkAutoExecution, isMutatingAction, isProductionTarget, manualCommands,
} from '@/lib/autonomy-policy'

export interface ActionCard {
  what:        string
  /** Cluster and namespace, so engineers run the manual steps against the right kubectl context. */
  where:       string
  why:         string
  impact:      string
  evidence:    string[]
  fix:         string
  manualSteps: string[]
  risk:        'low' | 'medium' | 'high'
  confidence:  number
  environment: 'production' | 'non-production'
  autoFix:     string
  reviewUrl?:  string
}

type PlanLike = Pick<RemediationPlan, 'id' | 'incidentTitle' | 'reasoning' | 'confidence' | 'steps' | 'namespace'>
  & Partial<Pick<RemediationPlan, 'evidence' | 'impact' | 'service' | 'autoDecision' | 'cluster'>>

const RISK_RANK = { low: 0, medium: 1, high: 2 } as const

export function buildActionCard(plan: PlanLike, policy: AutonomyPolicy, baseUrl?: string): ActionCard {
  const ns = plan.namespace || 'default'
  const mutating = plan.steps.filter(s => isMutatingAction(s.action))
  const prod = plan.steps.some(s => isProductionTarget(s.action, s.namespace || ns, policy)) || isProductionTarget('', ns, policy)
  const risk = plan.steps.reduce<'low' | 'medium' | 'high'>((acc, s) => {
    const r = ACTION_VOCAB[s.action]?.risk ?? 'high'
    return RISK_RANK[r] > RISK_RANK[acc] ? r : acc
  }, 'low')

  const manualSteps: string[] = []
  plan.steps.forEach((step, i) => {
    manualSteps.push(`# ${i + 1}. ${step.action}${step.target ? ` (${step.target})` : ''} - ${step.reason}`)
    manualSteps.push(...manualCommands(step, ns))
  })

  let autoFix: string
  if (!mutating.length) {
    autoFix = 'Diagnosis only: no cluster change is proposed.'
  } else if (plan.autoDecision) {
    autoFix = plan.autoDecision
  } else {
    const level = autonomyLevelFor(mutating[0]!.action, mutating[0]!.namespace || ns, policy)
    const blocked = mutating.map(s => checkAutoExecution(s.action, s.namespace || ns, policy)).find(d => !d.ok)
    if (level === 'notify') {
      autoFix = `Notify-only for ${prod ? 'production' : 'non-production'}: run the manual steps below. An admin can raise the autonomy level to "approve" to enable one-click execution in VynK8s.`
    } else if (level === 'approve' || blocked) {
      autoFix = `Waiting for approval${prod ? ' (admin required for production)' : ''}. Approve in VynK8s to let it run the fix with dry-run, health verification and automatic undo, or run the manual steps yourself.`
    } else {
      autoFix = 'Eligible for automatic safe fix (auto-safe level) with dry-run, verification and automatic undo.'
    }
  }

  return {
    what:        plan.incidentTitle,
    where:       `${plan.cluster ? `Cluster "${plan.cluster.name}" (${plan.cluster.environment}), ` : ''}namespace "${ns}"`,
    why:         plan.reasoning || 'Root cause not determined.',
    impact:      plan.impact || (plan.service ? `Service "${plan.service}" in namespace "${ns}" may be degraded.` : `Workloads in namespace "${ns}" may be degraded.`),
    evidence:    (plan.evidence ?? []).slice(0, 6),
    fix:         mutating.length
      ? mutating.map(s => `${s.action}${s.target ? ` ${s.namespace || ns}/${s.target}` : ''}${typeof s.replicas === 'number' ? ` -> ${s.replicas} replicas` : ''}`).join('; ')
      : 'No change needed; investigate with the steps below.',
    manualSteps,
    risk,
    confidence:  plan.confidence,
    environment: prod ? 'production' : 'non-production',
    autoFix,
    reviewUrl:   baseUrl ? `${baseUrl.replace(/\/$/, '')}/autonomous?plan=${encodeURIComponent(plan.id)}` : undefined,
  }
}

const clip = (text: string, max: number) => text.length > max ? `${text.slice(0, max - 15)}\n...(truncated)` : text

/** Slack Block Kit sections for a card; each text block stays under Slack's 3000-char limit. */
export function slackCardBlocks(card: ActionCard): object[] {
  const md = (text: string) => ({ type: 'section', text: { type: 'mrkdwn', text: clip(text, 2900) } })
  const blocks: object[] = [
    md(`*What happened*\n${card.what}\n\n*Where*\n${card.where}\n\n*Why (likely cause)*\n${card.why}\n\n*Impact*\n${card.impact}`),
  ]
  if (card.evidence.length) blocks.push(md(`*Evidence*\n${card.evidence.map(e => `- ${e}`).join('\n')}`))
  blocks.push(md(`*Proposed fix* (risk: ${card.risk}, confidence: ${card.confidence}%, ${card.environment})\n${card.fix}`))
  blocks.push(md(`*Do it yourself - exact steps*\n\`\`\`${clip(card.manualSteps.join('\n'), 2700)}\`\`\``))
  blocks.push(md(`*Let VynK8s fix it*\n${card.autoFix}`))
  if (card.reviewUrl) {
    blocks.push({ type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: 'Review & approve in VynK8s' }, url: card.reviewUrl, style: 'primary' }] })
  }
  return blocks
}

/** Plain-text rendering for Teams, email and logs. */
export function cardText(card: ActionCard): string {
  return [
    `WHAT HAPPENED: ${card.what}`,
    `WHERE: ${card.where}`,
    `WHY: ${card.why}`,
    `IMPACT: ${card.impact}`,
    ...(card.evidence.length ? ['EVIDENCE:', ...card.evidence.map(e => `- ${e}`)] : []),
    `PROPOSED FIX (risk ${card.risk}, confidence ${card.confidence}%, ${card.environment}): ${card.fix}`,
    'DO IT YOURSELF - EXACT STEPS:',
    ...card.manualSteps,
    `LET VYNK8S FIX IT: ${card.autoFix}`,
    ...(card.reviewUrl ? [`Review & approve: ${card.reviewUrl}`] : []),
  ].join('\n')
}
