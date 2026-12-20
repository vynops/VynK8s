'use client'

import { useEffect, useState } from 'react'
import { ShieldCheck, OctagonX, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

type Level = 'notify' | 'approve' | 'auto-safe'
interface Guardrails {
  killSwitch: boolean; prodLevel: Level; nonProdLevel: Level
  prodNamespaces: string; maxAutoActionsPerHour: number; verifySeconds: number
}
interface ClusterEnv { name: string; environment: string; production: boolean }
interface Metrics {
  days: number; alerts: number; autoFixed: number; humanApproved: number; pending: number; failed: number
  verifiedHealthy: number; rolledBack: number; stillDegraded: number
  avgMinutesToFix: number | null; diagnosisAccuracy: number | null; ratedPlans: number
}

const LEVEL_HELP: Record<Level, string> = {
  notify:      'Notify only — alert with fix & manual steps; VynK8s never changes the cluster',
  approve:     'Approve — VynK8s executes only after a human clicks Approve & Execute',
  'auto-safe': 'Auto-safe — low-risk catalogue fixes run automatically (budgeted, verified, auto-undo)',
}

export function AutonomyGuardrails({ isAdmin }: { isAdmin: boolean }) {
  const [g, setG]           = useState<Guardrails | null>(null)
  const [m, setM]           = useState<Metrics | null>(null)
  const [clusters, setClusters] = useState<ClusterEnv[]>([])
  const [saving, setSaving] = useState(false)
  const [msg, setMsg]       = useState<{ ok: boolean; text: string } | null>(null)

  async function load() {
    const [c, mm] = await Promise.all([
      fetch('/api/autonomous/config').then(r => r.ok ? r.json() : null).catch(() => null),
      fetch('/api/autonomous/metrics?days=7').then(r => r.ok ? r.json() : null).catch(() => null),
    ])
    if (c) setG({ killSwitch: c.killSwitch, prodLevel: c.prodLevel, nonProdLevel: c.nonProdLevel, prodNamespaces: c.prodNamespaces, maxAutoActionsPerHour: c.maxAutoActionsPerHour, verifySeconds: c.verifySeconds })
    if (c && Array.isArray(c.clusters)) setClusters(c.clusters)
    if (mm) setM(mm)
  }
  useEffect(() => { load() }, [])

  async function save(update: Partial<Guardrails>) {
    if (!g) return
    const next = { ...g, ...update }
    setG(next); setSaving(true); setMsg(null)
    try {
      const r = await fetch('/api/autonomous/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(update) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`)
      setMsg({ ok: true, text: 'Saved (audited).' })
    } catch (e: any) {
      setMsg({ ok: false, text: e.message }); load()
    } finally { setSaving(false); setTimeout(() => setMsg(null), 3000) }
  }

  if (!g) return null
  const disabled = !isAdmin || saving
  const levelSelect = (key: 'prodLevel' | 'nonProdLevel') => (
    <select value={g[key]} disabled={disabled} onChange={e => save({ [key]: e.target.value as Level })}
      title={LEVEL_HELP[g[key]]}
      className="bg-surface-800 border border-surface-700 rounded px-1.5 py-0.5 text-xs text-white disabled:opacity-60">
      <option value="notify">notify</option>
      <option value="approve">approve</option>
      <option value="auto-safe">auto-safe</option>
    </select>
  )

  return (
    <div className="bg-surface-900 border border-surface-700 rounded-2xl overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4 border-b border-surface-700">
        <h2 className="text-sm font-semibold text-white flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-green-400" /> Autonomy Guardrails
          {saving && <Loader2 className="w-3 h-3 animate-spin text-surface-400" />}
        </h2>
        <button disabled={disabled} onClick={() => save({ killSwitch: !g.killSwitch })}
          className={cn('flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-60',
            g.killSwitch ? 'bg-red-500 text-white' : 'bg-red-500/15 text-red-400 hover:bg-red-500/25')}>
          <OctagonX className="w-3.5 h-3.5" /> {g.killSwitch ? 'Kill switch ON — click to resume' : 'Stop all automation'}
        </button>
      </div>

      <div className="px-5 py-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-surface-400">
        <label className="flex items-center gap-2">Production {levelSelect('prodLevel')}</label>
        <label className="flex items-center gap-2">Non-production {levelSelect('nonProdLevel')}</label>
        <label className="flex items-center gap-2" title="Optional. Namespaces in non-production clusters that should still get production rules. Comma-separated; * allowed.">Extra prod namespaces (optional)
          <input defaultValue={g.prodNamespaces} disabled={disabled} key={g.prodNamespaces} placeholder="none"
            onBlur={e => e.target.value !== g.prodNamespaces && save({ prodNamespaces: e.target.value })}
            className="w-40 bg-surface-800 border border-surface-700 rounded px-1.5 py-0.5 text-xs text-white font-mono disabled:opacity-60" />
        </label>
        <label className="flex items-center gap-2">Max auto-fixes/hour
          <input type="number" min={0} max={50} defaultValue={g.maxAutoActionsPerHour} disabled={disabled} key={`m${g.maxAutoActionsPerHour}`}
            onBlur={e => Number(e.target.value) !== g.maxAutoActionsPerHour && save({ maxAutoActionsPerHour: Number(e.target.value) })}
            className="w-14 bg-surface-800 border border-surface-700 rounded px-1.5 py-0.5 text-xs text-white disabled:opacity-60" />
        </label>
        <label className="flex items-center gap-2">Verify window (s)
          <input type="number" min={30} max={900} defaultValue={g.verifySeconds} disabled={disabled} key={`v${g.verifySeconds}`}
            onBlur={e => Number(e.target.value) !== g.verifySeconds && save({ verifySeconds: Number(e.target.value) })}
            className="w-16 bg-surface-800 border border-surface-700 rounded px-1.5 py-0.5 text-xs text-white disabled:opacity-60" />
        </label>
        {msg && <span className={msg.ok ? 'text-green-400' : 'text-red-400'}>{msg.text}</span>}
      </div>
      <p className="px-5 pb-3 text-2xs text-surface-500">
        Production: {LEVEL_HELP[g.prodLevel]}. Non-production: {LEVEL_HELP[g.nonProdLevel]}.
        A cluster is production when its Environment (Settings → Clusters) is <strong>production</strong> or not set; staging, development and lab are non-production.
        Production changes always need an admin. {!isAdmin && 'Only admins can change these settings.'}
      </p>
      {clusters.length > 0 && (
        <div className="px-5 pb-3 flex flex-wrap gap-1.5 text-2xs">
          {clusters.map(c => (
            <span key={c.name} title={`Environment: ${c.environment}`}
              className={cn('px-1.5 py-0.5 rounded border', c.production ? 'bg-red-500/10 text-red-400 border-red-500/30' : 'bg-green-500/10 text-green-400 border-green-500/30')}>
              {c.name}: {c.production ? 'production' : c.environment}
            </span>
          ))}
        </div>
      )}

      {m && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-px bg-surface-800 border-t border-surface-800">
          {[
            ['Alerts (7d)',        m.alerts],
            ['Auto-fixed',         m.autoFixed],
            ['Human-approved',     m.humanApproved],
            ['Pending',            m.pending],
            ['Verified healthy',   m.verifiedHealthy],
            ['Auto-rolled back',   m.rolledBack],
            ['Avg time to fix',    m.avgMinutesToFix === null ? '—' : `${m.avgMinutesToFix} min`],
            ['Diagnosis accuracy', m.diagnosisAccuracy === null ? '—' : `${m.diagnosisAccuracy}% (${m.ratedPlans})`],
          ].map(([label, value]) => (
            <div key={label as string} className="bg-surface-900 px-3 py-2">
              <div className="text-2xs text-surface-500">{label}</div>
              <div className="text-sm font-semibold text-white">{value}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
