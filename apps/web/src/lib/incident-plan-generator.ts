import { generateText } from 'ai'
import { createOpenAI } from '@ai-sdk/openai'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createAnthropicModel } from '@/lib/anthropic'
import { readConfig } from '@/app/api/settings/config/shared'
import type { IncidentDoc } from '@/app/api/incidents/shared'
import { getAIUsageFailure, recordAIUsage } from '@/lib/ai-usage'
import { MAX_MANAGED_REPLICAS } from '@/lib/k8s-write-policy'
import {
  ACTION_VOCAB,
  resolvePlanModel,
} from '@/app/api/autonomous/plan/shared'
import type { PlanStep } from '@/app/api/autonomous/plan/shared'

function getPlanModel(): { model: any; provider: string; modelName: string } | null {
  const cfg = readConfig()
  const provider = cfg.ai_provider ?? process.env.AI_PROVIDER ?? 'groq'
  const apiKey = cfg.ai_api_key
    ?? (provider === 'groq' ? cfg.groq_api_key : undefined)
    ?? process.env.AI_API_KEY
    ?? (provider === 'groq' ? process.env.GROQ_API_KEY : undefined)
    ?? (provider === 'google' ? process.env.GOOGLE_GENERATIVE_AI_API_KEY : undefined)
    ?? (provider === 'anthropic' ? process.env.ANTHROPIC_API_KEY : undefined)
    ?? ''
  const model = resolvePlanModel(cfg, provider, process.env)
  const baseUrl = provider === 'custom' ? (cfg.ai_base_url ?? process.env.AI_BASE_URL ?? '') : ''

  if (!apiKey) return null
  if (provider === 'google') return { model: createGoogleGenerativeAI({ apiKey })(model), provider, modelName: model }
  if (provider === 'anthropic') return { model: createAnthropicModel(apiKey, model), provider, modelName: model }

  return {
    model: createOpenAI({
      apiKey,
      baseURL: baseUrl || (provider === 'groq' ? 'https://api.groq.com/openai/v1' : undefined),
    })(model),
    provider,
    modelName: model,
  }
}

export function getIncidentPlanModelInfo(): { provider: string; model: string } | null {
  const selectedModel = getPlanModel()
  return selectedModel ? { provider: selectedModel.provider, model: selectedModel.modelName } : null
}

const ALERT_CONTEXT_LABELS = ['namespace', 'deployment', 'statefulset', 'daemonset', 'pod', 'container', 'job_name'] as const

function alertLines(inc: IncidentDoc): string {
  const lines = (inc.alerts ?? []).slice(0, 8).map(a => {
    const where = ALERT_CONTEXT_LABELS.filter(k => a.labels?.[k]).map(k => `${k}=${a.labels[k]}`).join(' ')
    return `- ${a.name} (${a.severity})${where ? ` ${where}` : ''}`
  })
  return lines.length ? lines.join('\n') : '(none listed)'
}

export async function generateIncidentPlan(
  inc: IncidentDoc,
  liveContext: string,
  allowedActions: string[],
  options: { throwOnProviderError?: boolean } = {},
): Promise<{ reasoning: string; confidence: number; steps: PlanStep[]; namespace: string; evidence: string[]; impact: string } | null> {
  const selectedModel = getPlanModel()
  if (!selectedModel) return null

  const vocabList = Object.entries(ACTION_VOCAB)
    .filter(([id]) => allowedActions.includes(id) || ACTION_VOCAB[id]?.risk === 'low')
    .map(([id, v]) => `- ${id}: ${v.description} [risk: ${v.risk}]`)
    .join('\n')

  const prompt = `You are an expert SRE generating a Kubernetes remediation plan.

INCIDENT:
- ID: ${inc.id}
- Title: ${inc.title}
- Severity: ${inc.severity}
- Service: ${inc.service}
- Duration: ${inc.durationMinutes} minutes
- SLA breached: ${inc.slaBreached}
- Alert count: ${inc.alertCount}

LIVE CLUSTER CONTEXT:
${liveContext}

FIRING ALERTS:
${alertLines(inc)}

AVAILABLE ACTIONS (you may ONLY use these):
${vocabList}

Respond with a JSON object (no markdown, no code blocks) with this exact shape:
{
  "reasoning": "one sentence explaining what is wrong and why this plan will fix it",
  "evidence": ["<short fact copied from the LIVE CLUSTER CONTEXT or FIRING ALERTS that supports the diagnosis>"],
  "impact": "<one sentence: which service/users are affected and how>",
  "confidence": <integer 0-100>,
  "namespace": "<kubernetes namespace, default if unknown>",
  "steps": [
    { "action": "<action_id>", "target": "<deployment_name or empty>", "namespace": "<ns>", "reason": "<why this step>", "replicas": <integer, ONLY include for scale_deployment, omit for all other actions> }
  ]
}

Rules:
- Maximum 5 steps
- Always start with at least one read/check step before any remediation
- Only include remediation steps if confidence > 60
- Target must be a real deployment name from the context, or empty string
- Evidence must quote facts present in the context above (termination reasons, log lines, events, restart counts); never invent evidence
- If the context does not show the cause, say so in reasoning and keep confidence at 50 or below
- If evidence conflicts, explain the conflict, keep confidence at 50 or below, and do not recommend remediation
- If you cannot determine a safe plan, return confidence: 0 and steps: []`

  const startedAt = Date.now()
  let usageRecorded = false
  try {
    const result = await generateText({
      model: selectedModel.model,
      prompt,
      ...(selectedModel.provider === 'anthropic' ? {} : { temperature: 0.2 }),
      maxTokens: 800,
      abortSignal: AbortSignal.timeout(20_000),
    })
    recordAIUsage({
      source: 'autonomous_plan',
      provider: selectedModel.provider,
      model: selectedModel.modelName,
      status: 'success',
      promptTokens: result.usage.promptTokens,
      completionTokens: result.usage.completionTokens,
      totalTokens: result.usage.totalTokens,
      durationMs: Date.now() - startedAt,
    })
    usageRecorded = true
    const parsed = JSON.parse(result.text.trim())

    const steps: PlanStep[] = (parsed.steps ?? [])
      .filter((s: any) => s.action && ACTION_VOCAB[s.action as keyof typeof ACTION_VOCAB])
      .map((s: any) => ({
        action:    s.action as keyof typeof ACTION_VOCAB,
        target:    s.target    ? String(s.target)    : undefined,
        namespace: s.namespace ? String(s.namespace) : undefined,
        reason:    String(s.reason ?? ''),
        ...(s.action === 'scale_deployment' && s.replicas != null
          ? { replicas: Math.max(1, Math.min(MAX_MANAGED_REPLICAS, parseInt(s.replicas, 10) || 1)) }
          : {}),
      }))
      .slice(0, 5)

    if (!steps.length) return null

    const evidence: string[] = (Array.isArray(parsed.evidence) ? parsed.evidence : [])
      .filter((e: unknown) => typeof e === 'string' && e.trim())
      .map((e: string) => e.trim().slice(0, 200))
      .slice(0, 6)
    const confidence = Math.min(100, Math.max(0, parseInt(parsed.confidence) || 0))

    return {
      reasoning:  String(parsed.reasoning ?? '').slice(0, 300),
      confidence: evidence.length ? confidence : Math.min(confidence, 50),
      namespace:  String(parsed.namespace ?? 'default'),
      steps,
      evidence,
      impact:     String(parsed.impact ?? '').slice(0, 300),
    }
  } catch (e: any) {
    if (!usageRecorded) {
      recordAIUsage({
        source: 'autonomous_plan',
        provider: selectedModel.provider,
        model: selectedModel.modelName,
        durationMs: Date.now() - startedAt,
        ...getAIUsageFailure(e),
      })
    }
    console.error(`[autonomous] plan generation failed for ${inc.id}: ${e?.message ?? e}`)
    if (options.throwOnProviderError) {
      throw new Error('Configured AI provider request failed during evaluation; check connectivity and model access.')
    }
    return null
  }
}
