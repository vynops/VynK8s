import type { AlertDoc } from '@/app/api/incidents/shared'
import { describeActor } from '@/lib/k8s-audit-store'
import { falcoSeverity, recentFalcoGroups } from '@/lib/falco-store'
import { scanThreats } from '@/lib/threat-scan'
import type { ThreatFinding } from '@/lib/threat-detector'

// A Falco rule stops counting as firing once it has been quiet this long, so its incident can resolve.
export const FALCO_QUIET_MS = 30 * 60 * 1000

const WORKLOAD_LABEL: Record<string, string> = {
  Pod: 'pod', Deployment: 'deployment', StatefulSet: 'statefulset', DaemonSet: 'daemonset', Job: 'job_name', CronJob: 'job_name',
}

const pascal = (rule: string) => rule.split('-').map(part => part[0].toUpperCase() + part.slice(1)).join('')

export function threatToAlert(finding: ThreatFinding, now = Date.now()): AlertDoc {
  const created = Date.parse(finding.createdAt)
  const labels: Record<string, string> = { alertname: `VynK8sThreat${pascal(finding.rule)}`, source: 'vynk8s-threat-scan' }
  if (finding.namespace) labels.namespace = finding.namespace
  if (WORKLOAD_LABEL[finding.kind]) labels[WORKLOAD_LABEL[finding.kind]] = finding.name
  else labels.service = `${finding.kind.toLowerCase()}/${finding.name}`
  const who = finding.changedBy
    ? ` Changed by ${describeActor(finding.changedBy)} at ${finding.changedBy.ts} (${finding.changedBy.verb}).`
    : finding.attribution ? ` ${finding.attribution}` : ''
  return {
    id: `threat-${finding.id}`,
    name: labels.alertname,
    severity: finding.severity,
    state: 'firing',
    summary: `${finding.title}: ${finding.detail}.${who}`,
    labels,
    startsAt: new Date(Number.isFinite(created) ? created : now).toISOString(),
    source: 'vynk8s-threat-scan',
    affectedServices: ['security'],
  }
}

export function falcoToAlert(group: ReturnType<typeof recentFalcoGroups>[number]): AlertDoc {
  const labels: Record<string, string> = { alertname: `Falco: ${group.rule}`, source: 'falco', priority: group.priority }
  if (group.namespace) labels.namespace = group.namespace
  if (group.pod) labels.pod = group.pod
  if (group.container) labels.container = group.container
  return {
    id: `falco-${group.rule}-${group.namespace}/${group.pod}`,
    name: labels.alertname,
    severity: falcoSeverity(group.priority),
    state: 'firing',
    summary: `${group.rule} (${group.count}x, last ${group.ts}): ${group.output}`,
    labels,
    startsAt: group.firstSeen,
    source: 'falco',
    affectedServices: ['security'],
  }
}

/** Alerts for the "security-runtime" incident: threat-scan findings plus recent Falco hits. Never throws. */
export async function collectSecurityAlerts(now = Date.now()): Promise<AlertDoc[]> {
  const alerts: AlertDoc[] = []
  try {
    const scan = await scanThreats()
    alerts.push(...scan.findings.map(finding => threatToAlert(finding, now)))
  } catch { /* a failed scan must not hide Prometheus incidents */ }
  try {
    alerts.push(...recentFalcoGroups(FALCO_QUIET_MS, now).map(falcoToAlert))
  } catch { /* unreadable Falco buffer */ }
  return alerts
}
