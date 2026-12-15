'use client'

import { ShieldAlert, ShieldCheck } from 'lucide-react'
import { useLiveData } from '@/hooks/useLiveData'
import { cn, timeAgo } from '@/lib/utils'
import type { ThreatScan } from '@/lib/threat-scan'

const EMPTY: ThreatScan = { ok: true, scannedAt: '', findings: [], audit: { enabled: false } }
const SEVERITY_CLASS: Record<string, string> = {
  critical: 'text-danger bg-danger/10 border-danger/20',
  high: 'text-warning bg-warning/10 border-warning/20',
  medium: 'text-blue-400 bg-blue-400/10 border-blue-400/20',
}

/** Suspicious workloads and cluster-admin grants across every namespace, with who made the change when audit logging is on. */
export function ThreatFindingsPanel() {
  const { data, isLive, loading } = useLiveData<ThreatScan>('/api/security/threats', EMPTY, undefined, 60_000)
  const scanned = isLive && data !== EMPTY && data.scannedAt !== ''
  const findings = data.findings

  return (
    <div className={cn('rounded-2xl border p-5', findings.length ? 'bg-danger/5 border-danger/30' : 'bg-surface-900 border-surface-800')}>
      <div className="flex items-start gap-3">
        {findings.length ? <ShieldAlert className="w-5 h-5 text-danger flex-shrink-0 mt-0.5" /> : <ShieldCheck className={cn('w-5 h-5 flex-shrink-0 mt-0.5', scanned ? 'text-success' : 'text-surface-500')} />}
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-bold text-white">Suspicious workloads and access</h2>
          <p className="text-xs text-surface-400 mt-0.5">
            {!scanned ? (loading ? 'Scanning every namespace…' : 'Scan unavailable; the cluster could not be read.')
              : findings.length ? `${findings.length} finding${findings.length > 1 ? 's' : ''} across all namespaces, including kube-system, kube-public and kube-node-lease.`
              : 'Nothing suspicious found in any namespace, including kube-system, kube-public and kube-node-lease.'}
            {scanned && !data.audit.enabled && ' API audit logging is not delivering events, so the creator of a change cannot be identified.'}
          </p>
        </div>
      </div>
      {findings.length > 0 && (
        <ul className="mt-4 space-y-2">
          {findings.map(f => (
            <li key={f.id} className="rounded-xl bg-surface-900 border border-surface-800 p-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={cn('text-2xs px-2 py-0.5 rounded-full border font-semibold uppercase', SEVERITY_CLASS[f.severity])}>{f.severity}</span>
                <span className="text-sm font-medium text-white">{f.title}</span>
                <span className="text-2xs font-mono text-surface-400">{f.kind} {f.namespace ? `${f.namespace}/` : ''}{f.name}</span>
              </div>
              <p className="text-xs text-surface-400 mt-1">{f.detail}</p>
              <p className="text-2xs text-surface-500 mt-1">
                {f.createdAt && <span suppressHydrationWarning>Created {timeAgo(f.createdAt)} · </span>}
                {f.changedBy
                  ? <span className="text-surface-300">Changed by {f.changedBy.user} via {f.changedBy.client}{f.changedBy.sourceIPs[0] ? ` from ${f.changedBy.sourceIPs[0]}` : ''} ({f.changedBy.verb})</span>
                  : f.attribution}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
