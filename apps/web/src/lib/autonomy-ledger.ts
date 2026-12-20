import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { readConfig } from '@/app/api/settings/config/shared'
import { checkAutoBudget, checkAutoExecution, getAutonomyPolicy, type AutonomyPolicy, type Decision } from '@/lib/autonomy-policy'
import { resolveClusterTarget } from '@/lib/cluster'

/** Every automatic (no-human) cluster change, from any engine, is recorded here so one hourly budget covers them all. */
const LEDGER = () => join(process.cwd(), 'data', 'autonomy.ledger.jsonl')

export function recentAutoActionTimes(now = Date.now()): number[] {
  try {
    const file = LEDGER()
    if (!existsSync(file)) return []
    return readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap(line => {
      try { const t = Date.parse(JSON.parse(line).ts); return now - t < 3_600_000 ? [t] : [] } catch { return [] }
    })
  } catch { return [] }
}

export function recordAutoAction(entry: { source: string; action: string; namespace: string; target: string }) {
  try {
    mkdirSync(join(process.cwd(), 'data'), { recursive: true })
    appendFileSync(LEDGER(), JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n', 'utf8')
  } catch { /* the budget fails open only for logging errors; policy checks still apply */ }
}

/** Autonomy policy for the cluster this request targets. */
export async function loadAutonomyPolicy(): Promise<AutonomyPolicy> {
  return getAutonomyPolicy(readConfig(), (await resolveClusterTarget()).environment)
}

/** Policy + budget gate for an automatic action on the targeted cluster. */
export async function allowAutoAction(action: string, namespace: string): Promise<Decision> {
  const policy = await loadAutonomyPolicy()
  const decision = checkAutoExecution(action, namespace, policy)
  if (!decision.ok) return decision
  return checkAutoBudget(recentAutoActionTimes(), policy)
}
