/** Pure formatters that turn raw K8s API objects into the evidence lines the planner sees. */

function containerState(cs: any): string {
  if (cs?.state?.waiting?.reason) return cs.state.waiting.reason
  if (cs?.state?.terminated?.reason) return `Terminated:${cs.state.terminated.reason}`
  if (cs?.state?.running) return 'Running'
  return 'Unknown'
}

export function isUnhealthyPod(pod: any): boolean {
  if (pod?.status?.phase === 'Failed' || pod?.status?.phase === 'Pending') return true
  return (pod?.status?.containerStatuses ?? []).some((cs: any) =>
    !cs.ready || (cs.restartCount ?? 0) > 3 || !!cs.state?.waiting?.reason)
}

/** One line per pod: readiness, restarts, current state, last termination reason/exit code and limits. */
export function summarizePods(items: any[], limit = 8): string[] {
  const sorted = [...items].sort((a, b) => Number(isUnhealthyPod(b)) - Number(isUnhealthyPod(a)))
  return sorted.slice(0, limit).map(p => {
    const cs   = (p.status?.containerStatuses ?? [])[0]
    const spec = p.spec?.containers?.[0]
    const last = cs?.lastState?.terminated
    const parts = [
      `pod=${p.metadata?.name}`,
      `phase=${p.status?.phase ?? '?'}`,
      `ready=${cs?.ready ?? '?'}`,
      `restarts=${cs?.restartCount ?? 0}`,
      `state=${containerState(cs)}`,
    ]
    if (last?.reason) parts.push(`lastTerminated=${last.reason}(exit ${last.exitCode ?? '?'})`)
    if (spec?.resources?.limits?.memory) parts.push(`memLimit=${spec.resources.limits.memory}`)
    if (spec?.resources?.limits?.cpu) parts.push(`cpuLimit=${spec.resources.limits.cpu}`)
    if (spec?.image) parts.push(`image=${String(spec.image).split('/').pop()}`)
    return `  ${parts.join(' ')}`
  })
}

export function summarizeDeployments(items: any[], limit = 6): string[] {
  return items.slice(0, limit).map(d => {
    const rev = d.metadata?.annotations?.['deployment.kubernetes.io/revision']
    const memLimit = d.spec?.template?.spec?.containers?.[0]?.resources?.limits?.memory
    return `  deploy=${d.metadata?.name} desired=${d.spec?.replicas ?? '?'} available=${d.status?.availableReplicas ?? 0} updated=${d.status?.updatedReplicas ?? 0}${rev ? ` revision=${rev}` : ''}${memLimit ? ` memLimit=${memLimit}` : ''}`
  })
}

export function summarizeWarningEvents(items: any[], limit = 6): string[] {
  return items
    .filter(e => e.type !== 'Normal')
    .slice(-limit)
    .map(e => `  [${e.reason}] ${e.involvedObject?.kind ?? ''}/${e.involvedObject?.name}: ${String(e.message ?? '').slice(0, 120)}${e.count > 1 ? ` (x${e.count})` : ''}`)
}

/** Keeps the tail of a log and drops obvious secrets before it reaches the LLM. */
export function sanitizeLogTail(text: string, lines = 20): string[] {
  return text.split('\n').filter(l => l.trim()).slice(-lines).map(l =>
    l.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [redacted]')
     .replace(/((?:password|passwd|secret|token|api[_-]?key)["']?\s*[:=]\s*)\S+/gi, '$1[redacted]')
     .slice(0, 200))
}
