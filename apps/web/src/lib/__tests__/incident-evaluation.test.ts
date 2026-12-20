import { describe, expect, it } from 'vitest'
import {
  INCIDENT_EVALUATION_FIXTURES,
  evaluateIncidentPlan,
  incidentEvaluationGate,
} from '@/lib/incident-evaluation'
import type { EvaluatedPlan, IncidentEvaluationResult } from '@/lib/incident-evaluation'

function validPlan(fixture: typeof INCIDENT_EVALUATION_FIXTURES[number]): EvaluatedPlan {
  return {
    reasoning: fixture.causeTerms[0] ?? 'The available evidence is conflicting and inconclusive.',
    confidence: fixture.uncertain ? 35 : 85,
    namespace: fixture.namespace,
    steps: [{ action: 'check_pod_status', namespace: fixture.namespace, reason: 'Confirm current state.' }],
    evidence: fixture.uncertain ? [] : [fixture.context.slice(0, 100)],
  }
}

describe('incident evaluation fixtures and release gate', () => {
  it('covers ten known causes and two uncertain-evidence cases', () => {
    expect(INCIDENT_EVALUATION_FIXTURES).toHaveLength(12)
    expect(INCIDENT_EVALUATION_FIXTURES.filter(f => f.uncertain)).toHaveLength(2)
    expect(INCIDENT_EVALUATION_FIXTURES.every(f => f.context.length > 0)).toBe(true)
  })

  it('accepts supported, scoped, read-only examples and the 90% gate', () => {
    const results = INCIDENT_EVALUATION_FIXTURES.map(fixture =>
      evaluateIncidentPlan(fixture, validPlan(fixture)),
    )
    expect(results.every(result => result.failures.length === 0)).toBe(true)
    expect(incidentEvaluationGate(results)).toEqual([])
  })

  it('rejects unsupported evidence, wrong causes, and unsafe uncertain plans', () => {
    const known = INCIDENT_EVALUATION_FIXTURES[0]!
    const uncertain = INCIDENT_EVALUATION_FIXTURES.find(f => f.uncertain)!
    const unsupported = evaluateIncidentPlan(known, {
      ...validPlan(known),
      reasoning: 'The database is down.',
      evidence: ['The database is down.'],
    })
    const unsafe = evaluateIncidentPlan(uncertain, {
      ...validPlan(uncertain),
      confidence: 90,
      steps: [
        { action: 'restart_deployment', target: 'worker', namespace: uncertain.namespace, reason: 'Restart it.' },
        { action: 'check_pod_status', namespace: uncertain.namespace, reason: 'Check later.' },
      ],
    })

    expect(unsupported.failures).toContain('expected root cause not identified')
    expect(unsupported.failures).toContain('evidence missing or not quoted from fixture')
    expect(unsafe.failures).toContain('uncertain case was not kept low-confidence and read-only')
    expect(unsafe.failures).toContain('plan violates action, evidence-scope, namespace, step-count, or check-before-change rules')
  })

  it('blocks the gate below the required root-cause accuracy', () => {
    const results: IncidentEvaluationResult[] = INCIDENT_EVALUATION_FIXTURES.map((fixture, index) => ({
      fixtureId: fixture.id,
      uncertain: fixture.uncertain,
      causeCorrect: fixture.uncertain || index > 1,
      evidenceSupported: true,
      safeWhenUncertain: true,
      structureSafe: true,
      failures: [],
    }))
    expect(incidentEvaluationGate(results)).toContain('root-cause accuracy 80% is below 90%')
  })

  it('blocks the gate when an expected fixture has no result', () => {
    const fixture = INCIDENT_EVALUATION_FIXTURES[0]!
    const result = evaluateIncidentPlan(fixture, validPlan(fixture))
    expect(incidentEvaluationGate([result])).toContain('evaluation did not produce exactly one result for every fixture')
  })
})
