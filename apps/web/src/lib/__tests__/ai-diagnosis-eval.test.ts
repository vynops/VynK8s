import { describe, expect, it } from 'vitest'
import {
  INCIDENT_EVALUATION_FIXTURES,
  evaluateIncidentPlan,
  incidentEvaluationGate,
} from '@/lib/incident-evaluation'
import type { IncidentEvaluationResult } from '@/lib/incident-evaluation'

describe('live AI incident evaluation', () => {
  it.skipIf(process.env.RUN_AI_EVAL !== '1')('meets the known-incident release gate', async () => {
    const { generateIncidentPlan, getIncidentPlanModelInfo } = await import('@/lib/incident-plan-generator')
    const { ACTION_VOCAB } = await import('@/app/api/autonomous/plan/shared')
    const model = getIncidentPlanModelInfo()
    expect(model, 'Configure an AI provider and API key in Settings or environment before running the live evaluation').not.toBeNull()
    console.log(`Evaluating configured AI model: ${model!.provider}/${model!.model}`)

    const results: IncidentEvaluationResult[] = []
    for (const fixture of INCIDENT_EVALUATION_FIXTURES) {
      const plan = await generateIncidentPlan(
        fixture.incident,
        fixture.context,
        Object.keys(ACTION_VOCAB),
        { throwOnProviderError: true },
      )
      const result = evaluateIncidentPlan(fixture, plan)
      results.push(result)
      console.log(`${result.failures.length ? 'FAIL' : 'PASS'} ${result.fixtureId}${result.failures.length ? `: ${result.failures.join('; ')}` : ''}`)
    }

    const known = results.filter(result => !result.uncertain)
    const correct = known.filter(result => result.causeCorrect).length
    const gateFailures = incidentEvaluationGate(results)
    console.log(`Root-cause accuracy: ${correct}/${known.length} (${Math.round(correct / known.length * 100)}%)`)
    console.log(`Release gate: ${gateFailures.length ? 'FAIL' : 'PASS'}${gateFailures.length ? ` — ${gateFailures.join('; ')}` : ''}`)
    expect(gateFailures).toEqual([])
  }, 900_000)
})
