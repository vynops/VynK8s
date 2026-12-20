/**
 * After VynK8s changes a deployment it watches the result. If the workload ends up worse
 * than before the change, the pre-change pod template / replica count is restored.
 */

export interface DeploymentSnapshot {
  namespace: string
  name:      string
  replicas:  number
  template:  unknown
  available: number
}

export interface DeploymentStatus { desired: number; updated: number; available: number }

export interface VerifyDeps {
  getStatus:   (ns: string, name: string) => Promise<DeploymentStatus | null>
  restore:     (snap: DeploymentSnapshot) => Promise<void>
  killSwitch:  () => boolean
  sleep?:      (ms: number) => Promise<void>
}

export type VerifyOutcome = { status: 'healthy' | 'degraded' | 'rolled_back'; detail: string }

export const isHealthy = (s: DeploymentStatus) => s.desired > 0 && s.updated >= s.desired && s.available >= s.desired

export async function verifyAndUndo(
  snapshots: DeploymentSnapshot[],
  deps: VerifyDeps,
  windowMs: number,
  pollMs = 15_000,
): Promise<VerifyOutcome> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise(r => setTimeout(r, ms)))
  const deadline = Date.now() + windowMs
  let last = new Map<string, DeploymentStatus | null>()

  for (;;) {
    last = new Map(await Promise.all(snapshots.map(async s => [`${s.namespace}/${s.name}`, await deps.getStatus(s.namespace, s.name)] as const)))
    if ([...last.values()].every(s => s && isHealthy(s))) {
      return { status: 'healthy', detail: snapshots.map(s => `${s.namespace}/${s.name} healthy`).join('; ') }
    }
    if (Date.now() + pollMs > deadline) break
    await sleep(pollMs)
  }

  const worse = snapshots.filter(s => {
    const now = last.get(`${s.namespace}/${s.name}`)
    return !now || now.available < s.available
  })
  const describe = (s: DeploymentSnapshot) => {
    const now = last.get(`${s.namespace}/${s.name}`)
    return `${s.namespace}/${s.name} available ${s.available} -> ${now?.available ?? '?'} of ${now?.desired ?? '?'}`
  }

  if (!worse.length) return { status: 'degraded', detail: `Not healthy after the fix, but not worse than before: ${snapshots.map(describe).join('; ')}` }
  if (deps.killSwitch()) return { status: 'degraded', detail: `Worse after the fix; automatic undo skipped because the kill switch is on: ${worse.map(describe).join('; ')}` }

  const undone: string[] = []
  const failed: string[] = []
  for (const s of worse) {
    try { await deps.restore(s); undone.push(`${s.namespace}/${s.name}`) } catch (e: any) { failed.push(`${s.namespace}/${s.name} (${e?.message ?? 'error'})`) }
  }
  if (!undone.length) return { status: 'degraded', detail: `Worse after the fix and undo failed: ${failed.join('; ')}` }
  return {
    status: 'rolled_back',
    detail: `Worse after the fix (${worse.map(describe).join('; ')}); restored previous state of ${undone.join(', ')}${failed.length ? `; undo failed for ${failed.join(', ')}` : ''}`,
  }
}
