'use client'

import { useState, useMemo, useEffect, useCallback, Fragment, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Boxes, Search, RefreshCw, Activity, Shield, Server, Network, CheckCircle2, Download,
  ChevronDown, ChevronRight, X, Box, Cpu, MemoryStick, Plug, FolderOpen, Eye, EyeOff,
  TerminalSquare, FileCode2, Trash2, RotateCcw, Minus, Plus, Lock, Globe, Layers, GitBranch, ScrollText, FileSearch, Wifi,
  AlertTriangle, Loader2, Zap, Copy } from 'lucide-react'
import { exportCSV } from '@/lib/utils'
import { useDashboardStore, getClusterHeaders } from '@/store'
import { useLiveData } from '@/hooks/useLiveData'
import { StatusDot } from '@/components/widgets/IncidentRow'
import { cn, timeAgo } from '@/lib/utils'
import { Sparkline, MiniBar } from '@/components/charts/Sparkline'
import { YamlViewer } from '@/components/k8s/YamlViewer'
import { ExecTerminal } from '@/components/k8s/ExecTerminal'
import type { K8sRoleRule } from '@/types'
import { LogViewer } from '@/components/k8s/LogViewer'
import { DescribeViewer } from '@/components/k8s/DescribeViewer'
import type { K8sPod, K8sNode, K8sDeployment, K8sStatefulSet, K8sDaemonSet, K8sConfigMap,
  K8sService, K8sNamespace, LimitRange, K8sSecretCount, K8sServiceAccount, K8sComponentStatus,
  ResourceQuota, K8sContainer, K8sRole, K8sRoleBinding, K8sIngress, K8sNetworkPolicy, K8sContainerMetrics, K8sCluster,
  K8sHPA, K8sJob, K8sCronJob, K8sPDB, K8sPriorityClass, TlsCert } from '@/types'

const TABS = ['Clusters', 'Pods', 'Workloads', 'Services', 'Namespaces', 'Policy', 'RBAC'] as const

function fmtCpu(cores: number | null | undefined): string {
  if (cores == null) return '—'
  if (cores < 0.001) return `${Math.round(cores * 1e6)}µ`
  if (cores < 1)     return `${Math.round(cores * 1000)}m`
  return `${cores.toFixed(2)}`
}
function fmtMem(bytes: number | null | undefined): string {
  if (bytes == null) return '—'
  if (bytes < 1024)       return `${bytes}B`
  if (bytes < 1048576)    return `${(bytes / 1024).toFixed(0)}Ki`
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(0)}Mi`
  return `${(bytes / 1073741824).toFixed(1)}Gi`
}
type Tab = typeof TABS[number]

// ── Container drawer ────────────────────────────────────────
function ContainerDrawer({ container, pod, namespace, onClose, onExec, onLog }: {
  container: K8sContainer; pod: string; namespace: string; onClose: () => void; onExec: () => void; onLog: () => void
}) {
  const [showEnv, setShowEnv] = useState(false)
  const [metrics, setMetrics] = useState<K8sContainerMetrics | null>(null)
  const stateColor = container.state === 'running' ? 'text-success' : container.state === 'terminated' ? 'text-danger' : 'text-warning'

  useEffect(() => {
    fetch(`/api/k8s/pods/${encodeURIComponent(namespace)}/${encodeURIComponent(pod)}/metrics`, { headers: getClusterHeaders() })
      .then(r => r.json())
      .then(j => {
        const m = (j.metrics ?? []).find((m: K8sContainerMetrics) => m.container === container.name)
        if (m) setMetrics(m)
      })
      .catch(() => null)
  }, [namespace, pod, container.name])

  return (
    <div className="fixed inset-y-0 right-0 w-[500px] bg-surface-900 border-l border-surface-700 z-50 flex flex-col shadow-2xl">
      <div className="flex items-center justify-between px-5 py-4 border-b border-surface-800">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2"><Box className="w-4 h-4 text-brand-400" />{container.name}</h3>
          <p className="text-2xs text-surface-500 font-mono mt-0.5 truncate max-w-[360px]">{container.image}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <button onClick={onLog} title="View logs" className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-surface-700 text-brand-400 hover:text-white">
            <ScrollText className="w-4 h-4" />
          </button>
          <button onClick={onExec} title="Open terminal" className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-surface-700 text-success hover:text-white">
            <TerminalSquare className="w-4 h-4" />
          </button>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-surface-700 text-surface-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {/* State strip */}
        <div className="grid grid-cols-3 gap-3">
          {[['State', <span key="s" className={`font-semibold ${stateColor}`}>{container.stateReason ?? container.state}</span>],
            ['Ready', container.ready ? <span key="r" className="text-success font-semibold">Yes</span> : <span key="r" className="text-danger font-semibold">No</span>],
            ['Restarts', <span key="rs" className={container.restarts > 5 ? 'text-danger font-bold' : container.restarts > 0 ? 'text-warning font-semibold' : 'text-surface-400'}>{container.restarts}</span>],
          ].map(([label, val]) => (
            <div key={String(label)} className="bg-surface-800 rounded-xl p-3">
              <div className="text-2xs text-surface-500 mb-1">{label}</div>
              <div className="text-sm">{val}</div>
            </div>
          ))}
        </div>

        {/* Live metrics from Prometheus */}
        {metrics && (
          <div>
            <h4 className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-3 flex items-center gap-1.5"><Activity className="w-3 h-3 text-success" />Live Usage (30min)</h4>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-surface-800 rounded-xl p-3 space-y-1.5">
                <div className="flex items-center justify-between text-2xs">
                  <span className="text-surface-500">CPU Actual</span>
                  <span className="font-mono font-semibold text-surface-200">{metrics.cpuUsageCores.toFixed(3)} cores{metrics.cpuUsagePct !== undefined && <span className="text-warning ml-1">({metrics.cpuUsagePct}%)</span>}</span>
                </div>
                {metrics.sparkCpu.length > 1 && <Sparkline data={metrics.sparkCpu} color="#22c55e" width={180} height={28} />}
              </div>
              <div className="bg-surface-800 rounded-xl p-3 space-y-1.5">
                <div className="flex items-center justify-between text-2xs">
                  <span className="text-surface-500">Mem Actual</span>
                  <span className="font-mono font-semibold text-surface-200">{metrics.memUsageMiB.toFixed(0)} MiB{metrics.memUsagePct !== undefined && <span className="text-warning ml-1">({metrics.memUsagePct}%)</span>}</span>
                </div>
                {metrics.sparkMem.length > 1 && <Sparkline data={metrics.sparkMem} color="#a78bfa" width={180} height={28} />}
              </div>
            </div>
          </div>
        )}

        {/* Resource requests/limits */}
        <div>
          <h4 className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-2 flex items-center gap-1.5"><Cpu className="w-3 h-3" />Resource Requests / Limits</h4>
          <div className="grid grid-cols-2 gap-2">
            {[['CPU Request', container.cpuRequest], ['CPU Limit', container.cpuLimit], ['Mem Request', container.memRequest], ['Mem Limit', container.memLimit]].map(([l, v]) => (
              <div key={String(l)} className="bg-surface-800 rounded-lg px-3 py-2 flex justify-between">
                <span className="text-2xs text-surface-500">{l}</span>
                <span className="text-2xs font-mono text-surface-300">{v ?? <span className="text-surface-600">unset</span>}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Probes */}
        {(container.livenessProbe || container.readinessProbe || container.startupProbe) && (
          <div>
            <h4 className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-2 flex items-center gap-1.5"><Eye className="w-3 h-3" />Health Probes</h4>
            <div className="space-y-1.5">
              {[['Liveness', container.livenessProbe], ['Readiness', container.readinessProbe], ['Startup', container.startupProbe]].filter(([, v]) => v).map(([l, v]) => (
                <div key={String(l)} className="bg-surface-800 rounded-lg px-3 py-2 flex justify-between">
                  <span className="text-2xs text-surface-500">{l}</span>
                  <span className="text-2xs font-mono text-surface-300">{v}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Ports */}
        {container.ports.length > 0 && (
          <div>
            <h4 className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-2 flex items-center gap-1.5"><Plug className="w-3 h-3" />Ports</h4>
            <div className="flex flex-wrap gap-2">
              {container.ports.map((p, i) => (
                <span key={i} className="bg-surface-800 text-2xs font-mono px-2 py-1 rounded-lg text-brand-300">
                  {p.name ? `${p.name}: ` : ''}{p.containerPort}/{p.protocol}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Volume Mounts */}
        {container.volumeMounts.length > 0 && (
          <div>
            <h4 className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-2 flex items-center gap-1.5"><FolderOpen className="w-3 h-3" />Volume Mounts</h4>
            <div className="space-y-1">
              {container.volumeMounts.map((m, i) => (
                <div key={i} className="bg-surface-800 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-2xs font-mono text-surface-300 truncate">{m.mountPath}</span>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <span className="text-2xs text-surface-500">{m.name}</span>
                    {m.readOnly && <span className="text-2xs text-warning bg-warning/10 px-1 rounded">RO</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Env Vars */}
        {container.env.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-2xs font-semibold text-surface-400 uppercase tracking-wider flex items-center gap-1.5"><EyeOff className="w-3 h-3" />Env Vars ({container.env.length})</h4>
              <button onClick={() => setShowEnv(v => !v)} className="text-2xs text-brand-400 hover:text-brand-300">{showEnv ? 'Hide' : 'Show'}</button>
            </div>
            {showEnv && (
              <div className="space-y-1 max-h-[300px] overflow-y-auto">
                {container.env.map((e, i) => (
                  <div key={i} className="bg-surface-800 rounded-lg px-3 py-1.5 flex items-start justify-between gap-2">
                    <span className="text-2xs font-mono text-brand-300 flex-shrink-0">{e.name}</span>
                    <span className="text-2xs font-mono text-surface-400 truncate text-right">
                      {e.valueFrom ? <span className="text-surface-600 italic">from {e.valueFrom}</span> : (e.value ?? <span className="text-surface-600">-</span>)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

// ── CrashFix modal ──────────────────────────────────────────
function CrashFixModal({ pod, namespace, onClose, onLog }: {
  pod: string; namespace: string; onClose: () => void; onLog: () => void
}) {
  const [restarting, setRestarting] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Derive deployment name: strip last two hash segments (RS hash + pod hash)
  const deployName = pod.replace(/-[a-z0-9]{5}$/, '').replace(/-[a-z0-9]{9,10}$/, '')

  const doRestart = async () => {
    setRestarting(true); setError(null)
    const r = await fetch(
      `/api/k8s/deployments/${encodeURIComponent(namespace)}/${encodeURIComponent(deployName)}/restart`,
      { method: 'POST', headers: getClusterHeaders() }
    )
    const j = await r.json().catch(() => ({}))
    if (r.ok && j.ok !== false) { setDone(true) } else { setError(j.error ?? `HTTP ${r.status}`) }
    setRestarting(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative bg-surface-900 border border-danger/30 rounded-2xl p-6 w-96 shadow-2xl space-y-4">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-danger/20 flex items-center justify-center flex-shrink-0">
            <Zap className="w-4 h-4 text-danger" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">CrashLoopBackOff — Quick Fix</h3>
            <p className="text-2xs text-surface-500 mt-0.5">Pod: <span className="font-mono text-surface-300">{pod}</span></p>
          </div>
          <button onClick={onClose} className="ml-auto text-surface-600 hover:text-white"><X className="w-4 h-4" /></button>
        </div>

        {!done ? (
          <>
            <div className="space-y-2 text-xs text-surface-400">
              <p>Detected deployment: <span className="font-mono text-brand-300">{deployName}</span></p>
              <p className="text-surface-500">A rolling restart will recycle all pods in the deployment. Check logs first if the root cause is unknown.</p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => { onLog(); onClose() }}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs text-brand-400 bg-brand-500/10 hover:bg-brand-500/20 border border-brand-500/20 transition-all">
                <ScrollText className="w-3.5 h-3.5" /> View Logs
              </button>
              <button onClick={doRestart} disabled={restarting}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-white bg-danger/80 hover:bg-danger disabled:opacity-40 transition-all">
                {restarting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                {restarting ? 'Restarting…' : 'Restart Deployment'}
              </button>
            </div>
            {error && <p className="text-xs text-danger bg-danger/10 px-3 py-2 rounded-xl">{error.includes('404') ? `Deployment "${deployName}" not found — try restarting the pod directly.` : error}</p>}
          </>
        ) : (
          <div className="text-center space-y-3 py-2">
            <CheckCircle2 className="w-10 h-10 text-success mx-auto" />
            <p className="text-sm font-semibold text-white">Rolling restart triggered</p>
            <p className="text-xs text-surface-400">Pods will recycle shortly. Watch the pod list for status changes.</p>
            <button onClick={onClose} className="px-4 py-2 bg-surface-800 hover:bg-surface-700 rounded-xl text-xs text-white transition-all">Done</button>
          </div>
        )}
      </div>
    </div>
  )
}

// ── Scale modal ────────────────────────────────────────────
function ScaleModal({ deployment, onClose, onDone }: { deployment: K8sDeployment; onClose: () => void; onDone: () => void }) {
  const [replicas, setReplicas] = useState(deployment.desired)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const apply = async () => {
    setLoading(true); setError(null)
    try {
      const r = await fetch(`/api/k8s/deployments/${deployment.namespace}/${deployment.name}/scale`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', ...getClusterHeaders() },
        body: JSON.stringify({ replicas }),
      })
      const j = await r.json()
      if (j.ok) { onDone(); onClose() } else setError(j.error ?? 'Failed')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative bg-surface-900 border border-surface-700 rounded-2xl p-6 w-80 shadow-2xl space-y-4">
        <h3 className="text-sm font-bold text-white">Scale: {deployment.name}</h3>
        <div className="flex items-center justify-between">
          <span className="text-xs text-surface-400">Replicas</span>
          <div className="flex items-center gap-2">
            <button onClick={() => setReplicas(r => Math.max(0, r - 1))} className="w-7 h-7 flex items-center justify-center bg-surface-700 hover:bg-surface-600 rounded-lg text-white"><Minus className="w-3 h-3" /></button>
            <span className="w-8 text-center text-lg font-bold text-white tabular-nums">{replicas}</span>
            <button onClick={() => setReplicas(r => r + 1)} className="w-7 h-7 flex items-center justify-center bg-surface-700 hover:bg-surface-600 rounded-lg text-white"><Plus className="w-3 h-3" /></button>
          </div>
        </div>
        {error && <p className="text-xs text-danger">{error}</p>}
        <div className="flex gap-2 pt-1">
          <button onClick={onClose} className="flex-1 px-3 py-2 rounded-xl text-xs text-surface-400 hover:text-white bg-surface-800 hover:bg-surface-700">Cancel</button>
          <button onClick={apply} disabled={loading} className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-white bg-brand-500 hover:bg-brand-600 disabled:opacity-40">{loading ? 'Scaling…' : 'Apply'}</button>
        </div>
      </div>
    </div>
  )
}

function ScaleSTSModal({ sts, onClose, onDone }: { sts: K8sStatefulSet; onClose: () => void; onDone: () => void }) {
  const [replicas, setReplicas] = useState(sts.desired)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const apply = async () => {
    setLoading(true); setError(null)
    try {
      const r = await fetch(`/api/k8s/statefulsets/${sts.namespace}/${sts.name}/scale`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', ...getClusterHeaders() },
        body: JSON.stringify({ replicas }),
      })
      const j = await r.json()
      if (j.ok) { onDone(); onClose() } else setError(j.error ?? 'Failed')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative bg-surface-900 border border-surface-700 rounded-2xl p-6 w-80 shadow-2xl space-y-4">
        <h3 className="text-sm font-bold text-white">Scale StatefulSet: {sts.name}</h3>
        <div className="flex items-center justify-between">
          <span className="text-xs text-surface-400">Replicas</span>
          <div className="flex items-center gap-2">
            <button onClick={() => setReplicas(r => Math.max(0, r - 1))} className="w-7 h-7 flex items-center justify-center bg-surface-700 hover:bg-surface-600 rounded-lg text-white"><Minus className="w-3 h-3" /></button>
            <span className="w-8 text-center text-lg font-bold text-white tabular-nums">{replicas}</span>
            <button onClick={() => setReplicas(r => r + 1)} className="w-7 h-7 flex items-center justify-center bg-surface-700 hover:bg-surface-600 rounded-lg text-white"><Plus className="w-3 h-3" /></button>
          </div>
        </div>
        {error && <p className="text-xs text-danger">{error}</p>}
        <div className="flex gap-2 pt-1">
          <button onClick={onClose} className="flex-1 px-3 py-2 rounded-xl text-xs text-surface-400 hover:text-white bg-surface-800 hover:bg-surface-700">Cancel</button>
          <button onClick={apply} disabled={loading} className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-white bg-brand-500 hover:bg-brand-600 disabled:opacity-40">{loading ? 'Scaling…' : 'Apply'}</button>
        </div>
      </div>
    </div>
  )
}

const SECRET_TYPE_SHORT: Record<string, string> = {
  'kubernetes.io/tls':                   'TLS',
  'kubernetes.io/service-account-token': 'SA token',
  'kubernetes.io/dockerconfigjson':      'Registry',
  'kubernetes.io/dockercfg':             'Registry',
  'kubernetes.io/basic-auth':            'Basic auth',
  'kubernetes.io/ssh-auth':              'SSH auth',
  'bootstrap.kubernetes.io/token':       'Bootstrap',
  'Opaque':                              'Opaque',
}

function LiveDot({ live }: { live: boolean }) {
  if (!live) return null
  return <span className="relative flex h-2 w-2"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75" /><span className="relative inline-flex rounded-full h-2 w-2 bg-success" /></span>
}

const CLI_COMMANDS = [
  { id: 'cluster-info', label: 'Cluster info', args: 'cluster-info', namespace: false },
  { id: 'nodes', label: 'Nodes', args: 'get nodes -o wide', namespace: false },
  { id: 'namespaces', label: 'Namespaces', args: 'get namespaces', namespace: false },
  { id: 'deployments', label: 'Deployments', args: 'get deployments -o wide', namespace: true },
  { id: 'pods', label: 'Pods', args: 'get pods -o wide', namespace: true },
  { id: 'services', label: 'Services', args: 'get services -o wide', namespace: true },
  { id: 'events', label: 'Recent events', args: 'get events --sort-by=.metadata.creationTimestamp', namespace: true },
  { id: 'top-nodes', label: 'Node usage', args: 'top nodes', namespace: false },
] as const

function ClusterCliModal({ cluster, context, onContextChange, onClose }: {
  cluster: K8sCluster; context: string; onContextChange: (value: string) => void; onClose: () => void
}) {
  const [commandId, setCommandId] = useState<string>('nodes')
  const [namespace, setNamespace] = useState('')
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle')
  const [running, setRunning] = useState(false)
  const [runOutput, setRunOutput] = useState('')
  const [runError, setRunError] = useState('')
  const selected = CLI_COMMANDS.find(command => command.id === commandId) ?? CLI_COMMANDS[1]
  const safeContext = /^[A-Za-z0-9._/@:-]+$/.test(context.trim())
  const safeNamespace = !namespace || /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(namespace)
  const scope = selected.namespace ? (namespace ? `-n ${namespace}` : '-A') : ''
  const command = safeContext && safeNamespace
    ? `kubectl --context=${context.trim()} ${selected.args}${scope ? ` ${scope}` : ''}`
    : ''

  const copyCommand = async () => {
    if (!command) return
    try {
      await navigator.clipboard.writeText(command)
      setCopyState('copied')
      window.setTimeout(() => setCopyState('idle'), 1800)
    } catch { setCopyState('error') }
  }

  const runCommand = async () => {
    setRunning(true)
    setRunError('')
    setRunOutput('')
    try {
      const response = await fetch('/api/k8s/cli', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clusterId: cluster.id, commandId, namespace }),
      })
      const data = await response.json()
      if (!response.ok) setRunError(data.error ?? `Command failed (${response.status})`)
      else setRunOutput(data.output ?? '')
    } catch { setRunError('Could not reach VynK8s. Check your connection and try again.') }
    finally { setRunning(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="cluster-cli-title">
      <button className="absolute inset-0 bg-black/70" onClick={onClose} aria-label="Close CLI workbench" />
      <div className="relative w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-surface-700 bg-surface-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-surface-800 px-5 py-4">
          <div className="flex items-center gap-3">
            <TerminalSquare className="h-5 w-5 text-brand-400" />
            <div>
              <h2 id="cluster-cli-title" className="text-sm font-bold text-white">kubectl workbench</h2>
              <p className="mt-0.5 text-2xs text-surface-500">{cluster.name} · read-only cluster commands</p>
            </div>
          </div>
          <button onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-lg text-surface-400 hover:bg-surface-800 hover:text-white" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-2xs font-semibold text-surface-400">Local kubeconfig context</span>
              <input value={context} onChange={e => { onContextChange(e.target.value); setCopyState('idle') }} placeholder="e.g. eks-prod-us-east" className="w-full rounded-lg border border-surface-700 bg-surface-950 px-3 py-2 font-mono text-xs text-white placeholder-surface-600 outline-none focus:border-brand-500" />
              <span className="mt-1 block text-2xs text-surface-600">Used only for the copied command on your computer.</span>
              {context && !safeContext && <span className="mt-1 block text-2xs text-warning">Use letters, numbers, dot, underscore, slash, colon, @ or hyphen.</span>}
            </label>
            {selected.namespace && (
              <label className="block">
                <span className="mb-1.5 block text-2xs font-semibold text-surface-400">Namespace <span className="font-normal text-surface-600">(optional; blank means all)</span></span>
                <input value={namespace} onChange={e => { setNamespace(e.target.value); setRunOutput(''); setRunError('') }} placeholder="production" className="w-full rounded-lg border border-surface-700 bg-surface-950 px-3 py-2 font-mono text-xs text-white placeholder-surface-600 outline-none focus:border-brand-500" />
                {namespace && !safeNamespace && <span className="mt-1 block text-2xs text-warning">Use a lowercase Kubernetes namespace name.</span>}
              </label>
            )}
          </div>

          <div>
            <p className="mb-2 text-2xs font-semibold uppercase tracking-wide text-surface-500">Read-only commands</p>
            <div className="flex flex-wrap gap-2">
              {CLI_COMMANDS.map(item => (
                <button key={item.id} onClick={() => { setCommandId(item.id); setCopyState('idle'); setRunOutput(''); setRunError('') }} aria-pressed={commandId === item.id} className={cn('rounded-lg border px-3 py-2 text-xs transition-colors', commandId === item.id ? 'border-brand-500/40 bg-brand-500/10 text-brand-300' : 'border-surface-700 text-surface-400 hover:bg-surface-800 hover:text-white')}>
                  {item.label}
                </button>
              ))}
            </div>
            {commandId === 'top-nodes' && <p className="mt-2 text-2xs text-surface-500">Requires metrics-server to be available in the target cluster.</p>}
          </div>

          <div>
            <p className="mb-2 text-2xs font-semibold uppercase tracking-wide text-surface-500">Command preview</p>
            <div className="flex flex-col gap-3 rounded-xl border border-surface-800 bg-surface-950 p-3 sm:flex-row sm:items-center">
              <code className="min-w-0 flex-1 break-all font-mono text-xs text-success">{command || 'Enter a valid local context name to build the command.'}</code>
              <button onClick={copyCommand} disabled={!command} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-surface-700 px-3 py-2 text-xs font-semibold text-surface-200 hover:bg-surface-800 disabled:cursor-not-allowed disabled:opacity-40">
                <Copy className="h-3.5 w-3.5" /> {copyState === 'copied' ? 'Copied' : copyState === 'error' ? 'Copy failed' : 'Copy command'}
              </button>
              <button onClick={runCommand} disabled={running || !safeNamespace} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-brand-500 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-40">
                <TerminalSquare className="h-3.5 w-3.5" /> {running ? 'Running…' : 'Run in VynK8s'}
              </button>
            </div>
          </div>

          {(running || runOutput || runError) && (
            <div className="overflow-hidden rounded-xl border border-surface-800 bg-black/40">
              <div className="border-b border-surface-800 px-3 py-2 text-2xs font-semibold uppercase tracking-wide text-surface-500">Output</div>
              {running ? <p className="px-3 py-4 text-xs text-surface-400">Querying {cluster.name}…</p>
                : runError ? <p className="whitespace-pre-wrap px-3 py-3 font-mono text-xs text-danger">{runError}</p>
                  : <pre className="max-h-72 overflow-auto whitespace-pre px-3 py-3 font-mono text-xs leading-relaxed text-surface-200">{runOutput}</pre>}
            </div>
          )}

          <div className="rounded-lg border border-surface-800 bg-surface-950/60 p-3 text-2xs leading-relaxed text-surface-500">
            <strong className="text-surface-300">Run in VynK8s</strong> queries the selected registered cluster using your signed-in session and a fixed read-only command list. <strong className="text-surface-300">Copy command</strong> uses the local context above and runs only when pasted into your terminal. No kubeconfig credentials are uploaded, and arbitrary shell commands are not accepted.
          </div>
        </div>
      </div>
    </div>
  )
}

function KubernetesInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [workloadDeepLinkKind, workloadDeepLinkName] = (searchParams.get('workload') ?? '').split('/')
  const workloadDeepLinkNamespace = searchParams.get('ns')
  const workloadDeepLinkKey = workloadDeepLinkNamespace && workloadDeepLinkName
    ? `${workloadDeepLinkNamespace}/${workloadDeepLinkName}`
    : null
  const [tab, setTab] = useState<Tab>(() => {
    const t = searchParams.get('tab')
    return (TABS as readonly string[]).includes(t ?? '') ? t as Tab : 'Pods'
  })
  const [search, setSearch] = useState(() => searchParams.get('pod') ?? '')
  const [expandedPod, setExpandedPod] = useState<string | null>(() => searchParams.get('pod') ?? null)
  const [nsFilter, setNsFilter] = useState<string | null>(() => searchParams.get('ns') ?? null)
  const [selectedContainer, setSelectedContainer] = useState<{ container: K8sContainer; pod: string; namespace: string } | null>(null)
  const [expandedDeploy, setExpandedDeploy] = useState<string | null>(() => workloadDeepLinkKind === 'Deployment' ? workloadDeepLinkKey : null)
  const [logTarget, setLogTarget] = useState<{ pod: string; namespace: string; container?: string } | null>(null)
  const [describeTarget, setDescribeTarget] = useState<{ kind: string; namespace: string; name: string } | null>(null)
  const [yamlTarget, setYamlTarget] = useState<{ kind: string; namespace: string; name: string } | null>(null)
  const [execTarget, setExecTarget] = useState<{ pod: string; namespace: string; container?: string } | null>(null)
  const [scaleTarget, setScaleTarget] = useState<K8sDeployment | null>(null)
  const [deletePod, setDeletePod] = useState<{ namespace: string; name: string } | null>(null)
  const [crashFix,  setCrashFix]  = useState<{ pod: string; namespace: string } | null>(null)
  const [deletingPod, setDeletingPod] = useState(false)
  const [restartingDeploy, setRestartingDeploy] = useState<string | null>(null)
  const [cordoningNode, setCordoningNode] = useState<string | null>(null)
  const { clusters, setClusters, addCluster, removeCluster, activeCluster } = useDashboardStore()
  const [showConnectModal, setShowConnectModal] = useState(false)
  const [connectSuccess, setConnectSuccess] = useState(false)
  const [connectLoading, setConnectLoading] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)
  const [connectForm, setConnectForm] = useState({ name: '', url: '', promUrl: '', provider: 'on-prem', region: '' })
  const [probingCluster, setProbingCluster] = useState<string | null>(null)
  const [cliCluster, setCliCluster] = useState<K8sCluster | null>(null)

  // Load persisted registered clusters from server on mount
  useEffect(() => {
    fetch('/api/settings/clusters')
      .then(r => r.ok ? r.json() : [])
      .then((data: K8sCluster[]) => { if (Array.isArray(data)) setClusters(data) })
      .catch(() => null)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleRegisterCluster = useCallback(async () => {
    setConnectError(null)
    setConnectLoading(true)
    try {
      const r = await fetch('/api/settings/clusters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name:     connectForm.name,
          k8sUrl:   connectForm.url,
          promUrl:  connectForm.promUrl,
          provider: connectForm.provider,
          region:   connectForm.region,
        }),
      })
      if (!r.ok) {
        const e = await r.json()
        setConnectError(e.error ?? 'Registration failed')
        return
      }
      const cluster: K8sCluster = await r.json()
      addCluster(cluster)
      setConnectSuccess(true)
    } catch {
      setConnectError('Network error — check that the proxy URL is reachable from this server')
    } finally {
      setConnectLoading(false)
    }
  }, [connectForm, addCluster])

  const handleRemoveCluster = useCallback(async (id: string) => {
    try {
      await fetch('/api/settings/clusters', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      removeCluster(id)
    } catch { /* ignore */ }
  }, [removeCluster])

  const handleReprobeCluster = useCallback(async (id: string) => {
    setProbingCluster(id)
    try {
      const r = await fetch('/api/settings/clusters', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      if (r.ok) {
        const updated = await r.json()
        setClusters(clusters.map((c: K8sCluster) => c.id === id ? updated : c))
      }
    } catch { /* ignore */ }
    setProbingCluster(null)
  }, [clusters, setClusters])
  const [selectedClusterId, setSelectedClusterId] = useState<string>(activeCluster?.id ?? '')
  const [kubeContexts, setKubeContexts] = useState<Record<string, string>>({})
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('vynk8s-kube-contexts') ?? '{}')
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
        setKubeContexts(Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, string] => typeof entry[1] === 'string')))
      }
    } catch { /* ignore invalid browser-local context preferences */ }
  }, [])
  const saveKubeContext = useCallback((id: string, value: string) => {
    const context = value.trim()
    setKubeContexts(current => ({ ...current, [id]: context }))
    try {
      const saved = JSON.parse(localStorage.getItem('vynk8s-kube-contexts') ?? '{}')
      if (context) saved[id] = context
      else delete saved[id]
      localStorage.setItem('vynk8s-kube-contexts', JSON.stringify(saved))
    } catch { /* local browser storage is optional */ }
  }, [])
  const [sortCol, setSortCol]           = useState<'name'|'namespace'|'status'|'node'|'restarts'|'cpu'|'mem'|'age'>('status')
  const [sortDir, setSortDir]           = useState<'asc'|'desc'>('asc')
  const [statusFilter, setStatusFilter] = useState<string | null>(null)
  const [nodeFilter, setNodeFilter]     = useState<string | null>(null)
  const [podEvents, setPodEvents]       = useState<Record<string, any[]>>({})
  const [loadingEvents, setLoadingEvents] = useState<string | null>(null)
  const [showAllEvents, setShowAllEvents] = useState<Record<string, boolean>>({})
  const [deletingEvicted, setDeletingEvicted] = useState(false)
  const [deployHistory, setDeployHistory] = useState<Record<string, any[]>>({})
  const [loadingHistory, setLoadingHistory] = useState<string | null>(null)
  const [rollingBack, setRollingBack] = useState<string | null>(null)
  const [expandedSTS, setExpandedSTS] = useState<string | null>(() => workloadDeepLinkKind === 'StatefulSet' ? workloadDeepLinkKey : null)
  const [scaleStsTarget, setScaleStsTarget] = useState<K8sStatefulSet | null>(null)
  const [restartingSts, setRestartingSts] = useState<string | null>(null)
  const [wSearch, setWSearch]             = useState(() => workloadDeepLinkKey ? workloadDeepLinkName : '')
  const [wNsFilter, setWNsFilter]         = useState<string | null>(() => searchParams.get('ns') ?? null)
  const [wSortCol, setWSortCol]           = useState<'name'|'namespace'|'ready'|'status'|'age'>('name')
  const [wSortDir, setWSortDir]           = useState<'asc'|'desc'>('asc')
  const [wStatusFilter, setWStatusFilter] = useState<'Healthy'|'Degraded'|'Rolling'|null>(null)
  const [wStsSortCol, setWStsSortCol]     = useState<'name'|'namespace'|'ready'>('name')
  const [wStsSortDir, setWStsSortDir]     = useState<'asc'|'desc'>('asc')
  const [wDsSortCol, setWDsSortCol]       = useState<'name'|'namespace'|'ready'>('name')
  const [wDsSortDir, setWDsSortDir]       = useState<'asc'|'desc'>('asc')
  const [deletingDeploy, setDeletingDeploy] = useState<string | null>(null)
  const [deletingSTS, setDeletingSTS]     = useState<string | null>(null)
  const [deletingDS, setDeletingDS]       = useState<string | null>(null)
  const [opToast, setOpToast]             = useState<{ message: string; ok: boolean } | null>(null)
  const [expandedDS, setExpandedDS]       = useState<string | null>(() => workloadDeepLinkKind === 'DaemonSet' ? workloadDeepLinkKey : null)
  const [expandedCron, setExpandedCron]   = useState<string | null>(null)
  const [wloadEvents, setWloadEvents]     = useState<Record<string, any[]>>({})
  const [loadingWEvents, setLoadingWEvents] = useState<string | null>(null)
  const [triggeringCron, setTriggeringCron] = useState<string | null>(null)
  const [suspendingCron, setSuspendingCron] = useState<string | null>(null)
  const [deletingJob, setDeletingJob]     = useState<string | null>(null)
  const [restartingDS, setRestartingDS]   = useState<string | null>(null)
  const [expandedSvc, setExpandedSvc]     = useState<string | null>(() => searchParams.get('service') ?? null)
  const [svcEndpoints, setSvcEndpoints]   = useState<Record<string, { ready: any[]; notReady: any[]; ports: string[] }>>({})
  const [loadingSvcEp, setLoadingSvcEp]   = useState<string | null>(null)
  const [expandedIng, setExpandedIng]     = useState<string | null>(null)
  const [ingMetrics, setIngMetrics]       = useState<Record<string, any>>({})
  const [loadingIngMetrics, setLoadingIngMetrics] = useState<string | null>(null)
  const [svcSearch, setSvcSearch]           = useState(() => searchParams.get('service') ?? '')
  const [svcTypeFilter, setSvcTypeFilter]   = useState<string | null>(null)
  const [svcNsFilter, setSvcNsFilter]       = useState<string | null>(() => searchParams.get('ns') ?? null)
  const [ingSearch, setIngSearch]           = useState('')
  const [svcSortCol, setSvcSortCol]         = useState<'name'|'namespace'|'type'|'endpoints'|'age'>('name')
  const [svcSortDir, setSvcSortDir]         = useState<'asc'|'desc'>('asc')
  const [certSearch, setCertSearch]         = useState('')
  const [certSortDir, setCertSortDir]       = useState<'asc'|'desc'>('asc')
  const [namespaceSearch, setNamespaceSearch] = useState('')
  const [netpolSearch, setNetpolSearch]     = useState('')
  const [netpolNsFilter, setNetpolNsFilter] = useState<string | null>(null)
  const [expandedNetpol, setExpandedNetpol] = useState<string | null>(null)
  const [expandedNs, setExpandedNs]         = useState<string | null>(null)
  const [roleSearch, setRoleSearch]         = useState('')
  const [bindingSearch, setBindingSearch]   = useState('')
  const [saSearch, setSaSearch]             = useState('')
  const [roleNsFilter, setRoleNsFilter]     = useState<string | null>(null)
  const [expandedBinding, setExpandedBinding] = useState<string | null>(null)
  const [expandedRole, setExpandedRole]     = useState<string | null>(null)
  const [whoCanVerb, setWhoCanVerb]         = useState('')
  const [whoCanResource, setWhoCanResource] = useState('')
  const [whoCanNs, setWhoCanNs]             = useState('')
  const [expandedSecretNs, setExpandedSecretNs] = useState<string | null>(null)
  const [expandedSA, setExpandedSA]         = useState<string | null>(null)
  const [crdGroupFilter, setCrdGroupFilter] = useState<string | null>(null)
  const [expandedWebhook, setExpandedWebhook] = useState<string | null>(null)
  const [secCtxNsFilter, setSecCtxNsFilter] = useState<string | null>(null)
  const [cmSearch, setCmSearch]             = useState('')
  const [cmNsFilter, setCmNsFilter]         = useState<string | null>(null)
  const [cmExpanded, setCmExpanded]         = useState<string | null>(null)
  const [depMapNs, setDepMapNs]             = useState<string | null>(null)

  const { data: podsData, isLive: podsLive, refresh: refreshPods, error: podsErr } = useLiveData(
    '/api/k8s/pods',
    { podsByNode: {} as Record<string, K8sPod[]>, pods: [] as K8sPod[] },
    (r) => ({ podsByNode: r.podsByNode ?? {}, pods: r.pods ?? [] }),
  )

  // Resolve name-only expandedPod (from ?pod= URL param) to namespace/name once pods load
  useEffect(() => {
    if (!expandedPod || expandedPod.includes('/')) return
    const match = (podsData.pods as K8sPod[]).find(p => p.name === expandedPod && (!nsFilter || p.namespace === nsFilter))
    if (match) setExpandedPod(`${match.namespace}/${match.name}`)
  }, [podsData.pods, expandedPod, nsFilter])

  const { data: nodesData, isLive: nodesLive, refresh: refreshNodes } = useLiveData(
    '/api/k8s/nodes',
    { nodes: [] as K8sNode[] },
    (r) => ({ nodes: r.nodes ?? [] }),
  )

  const { data: workloadsData, isLive: workloadsLive, refresh: refreshWorkloads } = useLiveData(
    '/api/k8s/workloads',
    { deployments: [] as K8sDeployment[], statefulsets: [] as K8sStatefulSet[], daemonsets: [] as K8sDaemonSet[], configmaps: [] as K8sConfigMap[], hpas: [] as K8sHPA[], jobs: [] as K8sJob[], cronJobs: [] as K8sCronJob[], pdbs: [] as K8sPDB[] },
    (r) => ({ deployments: r.deployments ?? [], statefulsets: r.statefulsets ?? [], daemonsets: r.daemonsets ?? [], configmaps: r.configmaps ?? [], hpas: r.hpas ?? [], jobs: r.jobs ?? [], cronJobs: r.cronJobs ?? [], pdbs: r.pdbs ?? [] }),
  )

  const { data: networkData, isLive: networkLive } = useLiveData(
    '/api/k8s/network',
    { nodes: [], services: [] as K8sService[] },
    (r) => ({ nodes: r.nodes ?? [], services: r.services ?? [] }),
  )

  // Resolve name-only expandedSvc (from ?service= URL param) to namespace/name once services load
  useEffect(() => {
    if (!expandedSvc || expandedSvc.includes('/')) return
    const match = (networkData.services as K8sService[]).find(s => s.name === expandedSvc && (!svcNsFilter || s.namespace === svcNsFilter))
    if (match) setExpandedSvc(`${match.namespace}/${match.name}`)
  }, [networkData.services, expandedSvc, svcNsFilter])

  const { data: ingressData } = useLiveData(
    '/api/k8s/ingress',
    { ingresses: [] as K8sIngress[] },
    (r) => ({ ingresses: r.ingresses ?? [] }),
  )

  const { data: tlsCertsData } = useLiveData(
    '/api/k8s/tls-certs',
    { certs: [] as TlsCert[] },
    (r) => ({ certs: r.certs ?? [] }),
  )

  const { data: quotasData, isLive: quotasLive } = useLiveData(
    '/api/k8s/quotas',
    { quotas: [] as ResourceQuota[], namespaces: [] as K8sNamespace[], limitranges: [] as LimitRange[] },
    (r) => ({ quotas: r.quotas ?? [], namespaces: r.namespaces ?? [], limitranges: r.limitranges ?? [] }),
  )

  const { data: netpolData } = useLiveData(
    '/api/k8s/networkpolicies',
    { policies: [] as K8sNetworkPolicy[] },
    (r) => ({ policies: r.networkPolicies ?? [] }),
  )

  const { data: pcData } = useLiveData(
    '/api/k8s/priorityclasses',
    { priorityClasses: [] as K8sPriorityClass[] },
    (r) => ({ priorityClasses: r.priorityClasses ?? [] }),
  )

  const { data: securityData, isLive: securityLive } = useLiveData(
    '/api/k8s/security',
    { secrets: [] as K8sSecretCount[], serviceAccounts: [] as K8sServiceAccount[], components: [] as K8sComponentStatus[], roles: [] as K8sRole[], clusterRoles: [] as K8sRole[], roleBindings: [] as K8sRoleBinding[], clusterRoleBindings: [] as K8sRoleBinding[] },
    (r) => ({ secrets: r.secrets ?? [], serviceAccounts: r.serviceAccounts ?? [], components: r.components ?? [], roles: r.roles ?? [], clusterRoles: r.clusterRoles ?? [], roleBindings: r.roleBindings ?? [], clusterRoleBindings: r.clusterRoleBindings ?? [] }),
  )

  const { data: clusterMeta, isLive: clusterMetaLive } = useLiveData(
    '/api/k8s/cluster',
    { id: activeCluster?.id ?? '—', name: 'k3d-vynk8s', provider: 'on-prem' as const, region: '—', version: '—', namespaceCount: 0 },
    (r) => ({ id: r.id ?? activeCluster?.id ?? '—', name: r.name ?? activeCluster?.name ?? '—', provider: (r.provider ?? 'on-prem') as 'on-prem', region: r.region ?? '—', version: r.version ?? '—', namespaceCount: r.namespaceCount ?? 0 }),
  )

  const { data: diagData, refresh: refreshDiag } = useLiveData(
    '/api/k8s/cluster/diagnostics',
    {
      apiServer: { requestRatePerSec: null as number | null, p99LatencyMs: null as number | null, errorRatePct: null as number | null },
      components: [] as { name: string; healthy: boolean; message: string }[],
      nodeVersions: [] as { node: string; kubeletVersion: string; kernelVersion: string; osImage: string }[],
      versionSkew: false,
      addons: [] as { key: string; label: string; found: boolean; ready: boolean; podName: string | null }[],
      schedulerPending: { active: 0, backoff: 0, gated: 0, unschedulable: 0 },
      nodeConditions: [] as { node: string; condition: string; status: boolean; reason: string; message: string }[],
      nodeTaints: [] as { node: string; key: string; effect: string; value?: string }[],
      events: [] as { namespace: string; name: string; kind: string; reason: string; message: string; count: number; lastTime: string; firstTime: string }[],
    },
    (r) => ({
      apiServer:        r.apiServer        ?? { requestRatePerSec: null, p99LatencyMs: null, errorRatePct: null },
      components:       r.components       ?? [],
      nodeVersions:     r.nodeVersions     ?? [],
      versionSkew:      r.versionSkew      ?? false,
      addons:           r.addons           ?? [],
      schedulerPending: r.schedulerPending ?? { active: 0, backoff: 0, gated: 0, unschedulable: 0 },
      nodeConditions:   r.nodeConditions   ?? [],
      nodeTaints:       r.nodeTaints       ?? [],
      events:           r.events           ?? [],
    }),
    60_000,
  )

  const { data: containerSecData } = useLiveData(
    '/api/k8s/container-security',
    { findings: [] as { pod: string; namespace: string; container: string; risks: string[] }[], summary: { privilegedCount: 0, runAsRootCount: 0, allowPrivEscCount: 0, hostNetworkCount: 0, hostPathCount: 0, noSeccompCount: 0, noReadOnlyRootFsCount: 0 } },
    (r) => ({ findings: r.findings ?? [], summary: r.summary ?? { privilegedCount: 0, runAsRootCount: 0, allowPrivEscCount: 0, hostNetworkCount: 0, hostPathCount: 0, noSeccompCount: 0, noReadOnlyRootFsCount: 0 } }),
  )

  const { data: crdsData } = useLiveData(
    '/api/k8s/crds',
    { crds: [] as { name: string; group: string; scope: string; kind: string; plural: string; versions: { name: string; storage: boolean; deprecated: boolean }[]; established: boolean; createdAt: string }[] },
    (r) => ({ crds: r.crds ?? [] }),
  )

  const { data: webhooksData } = useLiveData(
    '/api/k8s/webhooks',
    { validating: [] as any[], mutating: [] as any[] },
    (r) => ({ validating: r.validating ?? [], mutating: r.mutating ?? [] }),
  )

  const { data: configmapsData } = useLiveData(
    '/api/k8s/configmaps',
    { configmaps: [] as { name: string; namespace: string; keyCount: number; sizeBytes: number; keys: string[]; data: Record<string,string>; createdAt: string | null; immutable: boolean }[] },
    (r) => ({ configmaps: r.configmaps ?? [] }),
  )

  const { data: costData } = useLiveData(
    '/api/k8s/cost-estimate',
    { byWorkload: [] as { namespace: string; kind: string; name: string; podCount: number; cpuMillis: number; memMiB: number; cpuCores: number; memGiB: number; costPerHr: number; costPerMo: number }[], byNamespace: [] as { namespace: string; workloadCount: number; cpuCores: number; memGiB: number; costPerMo: number }[], totalCostPerMo: 0 as number },
    (r: any) => ({ byWorkload: (r.byWorkload ?? []) as { namespace: string; kind: string; name: string; podCount: number; cpuMillis: number; memMiB: number; cpuCores: number; memGiB: number; costPerHr: number; costPerMo: number }[], byNamespace: (r.byNamespace ?? []) as { namespace: string; workloadCount: number; cpuCores: number; memGiB: number; costPerMo: number }[], totalCostPerMo: (r.totalCostPerMo ?? 0) as number }),
  )

  const { data: depMapData } = useLiveData(
    '/api/k8s/dependency-map',
    { workloads: [] as { name: string; namespace: string; kind: string; deps: { secrets: string[]; configmaps: string[]; pvcs: string[] } }[] },
    (r) => ({ workloads: r.workloads ?? [] }),
  )

  const { data: deprecationsData } = useLiveData(
    '/api/k8s/api-deprecations',
    { serverVersion: '' as string, findings: [] as { apiVersion: string; kind: string; namespace: string; name: string; removedIn: string; replacedBy: string; severity: 'removed' | 'deprecated' }[] },
    (r) => ({ serverVersion: r.serverVersion ?? '', findings: r.findings ?? [] }),
  )

  const handleDeletePod = useCallback(async () => {
    if (!deletePod) return
    setDeletingPod(true)
    const r = await fetch(`/api/k8s/pods/${encodeURIComponent(deletePod.namespace)}/${encodeURIComponent(deletePod.name)}/delete`, { method: 'DELETE', headers: getClusterHeaders() }).catch(() => null)
    setDeletingPod(false)
    setDeletePod(null)
    setOpToast({ message: r?.ok ? `Deleted ${deletePod.name}` : `Delete failed${r ? ` (HTTP ${r.status})` : ''}`, ok: !!r?.ok })
    setTimeout(() => setOpToast(null), 4000)
    setTimeout(() => refreshPods(), 1500)
  }, [deletePod, refreshPods])

  const handleRestartDeploy = useCallback(async (deploy: K8sDeployment) => {
    setRestartingDeploy(deploy.name)
    const r = await fetch(`/api/k8s/deployments/${encodeURIComponent(deploy.namespace)}/${encodeURIComponent(deploy.name)}/restart`, { method: 'POST', headers: getClusterHeaders() })
    setRestartingDeploy(null)
    setOpToast({ message: r.ok ? `Restarted ${deploy.name}` : `Restart failed`, ok: r.ok })
    setTimeout(() => setOpToast(null), 4000)
    setTimeout(() => refreshWorkloads(), 2000)
  }, [refreshWorkloads])

  const handleDeleteDeploy = useCallback(async (d: K8sDeployment) => {
    const key = `${d.namespace}/${d.name}`
    setDeletingDeploy(key)
    const r = await fetch(`/api/k8s/deployments/${encodeURIComponent(d.namespace)}/${encodeURIComponent(d.name)}`, { method: 'DELETE', headers: getClusterHeaders() })
    setDeletingDeploy(null)
    setOpToast({ message: r.ok ? `Deleted ${d.name}` : `Delete failed`, ok: r.ok })
    setTimeout(() => setOpToast(null), 4000)
    setTimeout(() => refreshWorkloads(), 1500)
  }, [refreshWorkloads])

  const handleRestartSts = useCallback(async (sts: K8sStatefulSet) => {
    const key = `${sts.namespace}/${sts.name}`
    setRestartingSts(key)
    const r = await fetch(`/api/k8s/statefulsets/${encodeURIComponent(sts.namespace)}/${encodeURIComponent(sts.name)}/restart`, { method: 'POST', headers: getClusterHeaders() })
    setRestartingSts(null)
    setOpToast({ message: r.ok ? `Restarted ${sts.name}` : `Restart failed`, ok: r.ok })
    setTimeout(() => setOpToast(null), 4000)
    setTimeout(() => refreshWorkloads(), 2000)
  }, [refreshWorkloads])

  const handleDeleteSTS = useCallback(async (s: K8sStatefulSet) => {
    const key = `${s.namespace}/${s.name}`
    setDeletingSTS(key)
    const r = await fetch(`/api/k8s/statefulsets/${encodeURIComponent(s.namespace)}/${encodeURIComponent(s.name)}`, { method: 'DELETE', headers: getClusterHeaders() })
    setDeletingSTS(null)
    setOpToast({ message: r.ok ? `Deleted ${s.name}` : `Delete failed`, ok: r.ok })
    setTimeout(() => setOpToast(null), 4000)
    setTimeout(() => refreshWorkloads(), 1500)
  }, [refreshWorkloads])

  const handleRollback = useCallback(async (deploy: K8sDeployment, rsName: string) => {
    const key = `${deploy.namespace}/${deploy.name}`
    setRollingBack(key)
    const r = await fetch(`/api/k8s/deployments/${encodeURIComponent(deploy.namespace)}/${encodeURIComponent(deploy.name)}/rollback`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...getClusterHeaders() },
      body: JSON.stringify({ rsName }),
    })
    setRollingBack(null)
    setOpToast({ message: r.ok ? `Rolled back ${deploy.name}` : `Rollback failed`, ok: r.ok })
    setTimeout(() => setOpToast(null), 4000)
    setDeployHistory(prev => { const n = { ...prev }; delete n[key]; return n })
    setTimeout(() => refreshWorkloads(), 2000)
  }, [refreshWorkloads])

  const handleTriggerCron = useCallback(async (c: K8sCronJob) => {
    const key = `${c.namespace}/${c.name}`
    setTriggeringCron(key)
    const r = await fetch(`/api/k8s/cronjobs/${encodeURIComponent(c.namespace)}/${encodeURIComponent(c.name)}/trigger`, { method: 'POST', headers: getClusterHeaders() })
    setTriggeringCron(null)
    setOpToast({ message: r.ok ? `Triggered ${c.name}` : `Trigger failed`, ok: r.ok })
    setTimeout(() => setOpToast(null), 4000)
    setTimeout(() => refreshWorkloads(), 2000)
  }, [refreshWorkloads])

  const handleSuspendCron = useCallback(async (c: K8sCronJob, suspend: boolean) => {
    const key = `${c.namespace}/${c.name}`
    setSuspendingCron(key)
    await fetch(`/api/k8s/cronjobs/${encodeURIComponent(c.namespace)}/${encodeURIComponent(c.name)}/suspend`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...getClusterHeaders() },
      body: JSON.stringify({ suspend }),
    })
    setSuspendingCron(null)
    setTimeout(() => refreshWorkloads(), 1500)
  }, [refreshWorkloads])

  const handleDeleteJob = useCallback(async (j: K8sJob) => {
    const key = `${j.namespace}/${j.name}`
    setDeletingJob(key)
    await fetch(`/api/k8s/jobs/${encodeURIComponent(j.namespace)}/${encodeURIComponent(j.name)}`, { method: 'DELETE', headers: getClusterHeaders() })
    setDeletingJob(null)
    setTimeout(() => refreshWorkloads(), 1500)
  }, [refreshWorkloads])

  const handleRestartDS = useCallback(async (ds: K8sDaemonSet) => {
    const key = `${ds.namespace}/${ds.name}`
    setRestartingDS(key)
    const r = await fetch(`/api/k8s/daemonsets/${encodeURIComponent(ds.namespace)}/${encodeURIComponent(ds.name)}/restart`, { method: 'POST', headers: getClusterHeaders() })
    setRestartingDS(null)
    setOpToast({ message: r.ok ? `Restarted ${ds.name}` : `Restart failed`, ok: r.ok })
    setTimeout(() => setOpToast(null), 4000)
    setTimeout(() => refreshWorkloads(), 2000)
  }, [refreshWorkloads])

  const handleDeleteDS = useCallback(async (ds: K8sDaemonSet) => {
    const key = `${ds.namespace}/${ds.name}`
    setDeletingDS(key)
    const r = await fetch(`/api/k8s/daemonsets/${encodeURIComponent(ds.namespace)}/${encodeURIComponent(ds.name)}`, { method: 'DELETE', headers: getClusterHeaders() })
    setDeletingDS(null)
    setOpToast({ message: r.ok ? `Deleted ${ds.name}` : `Delete failed`, ok: r.ok })
    setTimeout(() => setOpToast(null), 4000)
    setTimeout(() => refreshWorkloads(), 1500)
  }, [refreshWorkloads])

  const handleCordonNode = useCallback(async (node: K8sNode) => {
    setCordoningNode(node.name)
    await fetch(`/api/k8s/nodes/${encodeURIComponent(node.name)}/cordon`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...getClusterHeaders() },
      body: JSON.stringify({ action: node.unschedulable ? 'uncordon' : 'cordon' }),
    })
    setCordoningNode(null)
    setTimeout(() => refreshNodes(), 1500)
  }, [refreshNodes])

  // Lazy-load events when a pod row is expanded
  useEffect(() => {
    if (!expandedPod) return
    if (podEvents[expandedPod] !== undefined) return
    const slash  = expandedPod.indexOf('/')
    const ns     = expandedPod.slice(0, slash)
    const podNm  = expandedPod.slice(slash + 1)
    setLoadingEvents(expandedPod)
    fetch(`/api/k8s/pod-events?namespace=${encodeURIComponent(ns)}&name=${encodeURIComponent(podNm)}`, { headers: getClusterHeaders() })
      .then(r => r.json())
      .then(j => setPodEvents(prev => ({ ...prev, [expandedPod]: j.events ?? [] })))
      .catch(() => setPodEvents(prev => ({ ...prev, [expandedPod]: [] })))
      .finally(() => setLoadingEvents(null))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedPod])

  // Lazy-load rollout history when a deployment row is expanded
  useEffect(() => {
    if (!expandedDeploy) return
    if (deployHistory[expandedDeploy] !== undefined) return
    const slash = expandedDeploy.indexOf('/')
    const ns    = expandedDeploy.slice(0, slash)
    const name  = expandedDeploy.slice(slash + 1)
    setLoadingHistory(expandedDeploy)
    fetch(`/api/k8s/deployments/${encodeURIComponent(ns)}/${encodeURIComponent(name)}/history`, { headers: getClusterHeaders() })
      .then(r => r.json())
      .then(j => setDeployHistory(prev => ({ ...prev, [expandedDeploy]: j.revisions ?? [] })))
      .catch(() => setDeployHistory(prev => ({ ...prev, [expandedDeploy]: [] })))
      .finally(() => setLoadingHistory(null))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedDeploy])

  // Lazy-load warning events when a deployment row is expanded
  useEffect(() => {
    if (!expandedDeploy) return
    if (wloadEvents[expandedDeploy] !== undefined) return
    const slash = expandedDeploy.indexOf('/')
    const ns    = expandedDeploy.slice(0, slash)
    const nm    = expandedDeploy.slice(slash + 1)
    setLoadingWEvents(expandedDeploy)
    fetch(`/api/k8s/workload-events?namespace=${encodeURIComponent(ns)}&kind=Deployment&name=${encodeURIComponent(nm)}`, { headers: getClusterHeaders() })
      .then(r => r.json())
      .then(j => setWloadEvents(prev => ({ ...prev, [expandedDeploy]: j.events ?? [] })))
      .catch(() => setWloadEvents(prev => ({ ...prev, [expandedDeploy]: [] })))
      .finally(() => setLoadingWEvents(null))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedDeploy])

  // Lazy-load warning events for StatefulSet expand
  useEffect(() => {
    if (!expandedSTS) return
    const evKey = `sts:${expandedSTS}`
    if (wloadEvents[evKey] !== undefined) return
    const slash = expandedSTS.indexOf('/')
    const ns    = expandedSTS.slice(0, slash)
    const nm    = expandedSTS.slice(slash + 1)
    setLoadingWEvents(evKey)
    fetch(`/api/k8s/workload-events?namespace=${encodeURIComponent(ns)}&kind=StatefulSet&name=${encodeURIComponent(nm)}`, { headers: getClusterHeaders() })
      .then(r => r.json())
      .then(j => setWloadEvents(prev => ({ ...prev, [evKey]: j.events ?? [] })))
      .catch(() => setWloadEvents(prev => ({ ...prev, [evKey]: [] })))
      .finally(() => setLoadingWEvents(null))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedSTS])

  // Lazy-load warning events for DaemonSet expand
  useEffect(() => {
    if (!expandedDS) return
    const evKey = `ds:${expandedDS}`
    if (wloadEvents[evKey] !== undefined) return
    const slash = expandedDS.indexOf('/')
    const ns    = expandedDS.slice(0, slash)
    const nm    = expandedDS.slice(slash + 1)
    setLoadingWEvents(evKey)
    fetch(`/api/k8s/workload-events?namespace=${encodeURIComponent(ns)}&kind=DaemonSet&name=${encodeURIComponent(nm)}`, { headers: getClusterHeaders() })
      .then(r => r.json())
      .then(j => setWloadEvents(prev => ({ ...prev, [evKey]: j.events ?? [] })))
      .catch(() => setWloadEvents(prev => ({ ...prev, [evKey]: [] })))
      .finally(() => setLoadingWEvents(null))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedDS])

  // Lazy-load endpoint detail when a Service row is expanded
  useEffect(() => {
    if (!expandedSvc || svcEndpoints[expandedSvc] !== undefined) return
    const slash = expandedSvc.indexOf('/')
    const ns   = expandedSvc.slice(0, slash)
    const nm   = expandedSvc.slice(slash + 1)
    setLoadingSvcEp(expandedSvc)
    fetch(`/api/k8s/services/${encodeURIComponent(ns)}/${encodeURIComponent(nm)}/endpoints`, { headers: getClusterHeaders() })
      .then(r => r.json())
      .then(d => setSvcEndpoints(prev => ({ ...prev, [expandedSvc]: d })))
      .catch(() => setSvcEndpoints(prev => ({ ...prev, [expandedSvc]: { ready: [], notReady: [], ports: [] } })))
      .finally(() => setLoadingSvcEp(null))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedSvc])

  // Lazy-load ingress traffic metrics when an Ingress row is expanded
  useEffect(() => {
    if (!expandedIng || ingMetrics[expandedIng] !== undefined) return
    const slash = expandedIng.indexOf('/')
    const ns   = expandedIng.slice(0, slash)
    const nm   = expandedIng.slice(slash + 1)
    setLoadingIngMetrics(expandedIng)
    fetch(`/api/k8s/ingress-metrics?namespace=${encodeURIComponent(ns)}&name=${encodeURIComponent(nm)}`, { headers: getClusterHeaders() })
      .then(r => r.json())
      .then(d => setIngMetrics(prev => ({ ...prev, [expandedIng]: d })))
      .catch(() => setIngMetrics(prev => ({ ...prev, [expandedIng]: { metrics: null, hasController: false } })))
      .finally(() => setLoadingIngMetrics(null))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedIng])

  // Flatten podsByNode into a sorted list
  const allPods: (K8sPod & { nodeName: string })[] = useMemo(() => {
    const list: (K8sPod & { nodeName: string })[] = []
    for (const [node, pods] of Object.entries(podsData.podsByNode)) {
      for (const pod of (pods as K8sPod[])) list.push({ ...pod, nodeName: node })
    }
    list.sort((a, b) => {
      if (a.status === 'Running' && b.status !== 'Running') return -1
      if (a.status !== 'Running' && b.status === 'Running') return 1
      return a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name)
    })
    return list
  }, [podsData.podsByNode])

  // Status buckets for filter chips
  const statusCounts = useMemo(() => ({
    Running:    allPods.filter(p => p.status === 'Running').length,
    Pending:    allPods.filter(p => p.status === 'Pending').length,
    Degraded:   allPods.filter(p => p.status === 'Degraded').length,
    CrashLoop:  allPods.filter(p => p.status === 'CrashLoopBackOff').length,
    OOMKilled:  allPods.filter(p => p.status === 'OOMKilled' || !!p.oomKilled).length,
    Evicted:    allPods.filter(p => p.status === 'Evicted').length,
    Failed:     allPods.filter(p => p.status === 'Failed').length,
    Other:      allPods.filter(p => !['Running','Pending','CrashLoopBackOff','OOMKilled','Evicted','Succeeded','Degraded','Failed'].includes(p.status)).length,
  }), [allPods])

  const podNamespaces = useMemo(() =>
    Array.from(new Set(allPods.map(p => p.namespace))).sort()
  , [allPods])

  const handleDeleteAllEvicted = useCallback(async () => {
    const evicted = allPods.filter(p => p.status === 'Evicted')
    if (!evicted.length) return
    setDeletingEvicted(true)
    await Promise.allSettled(evicted.map(p =>
      fetch(`/api/k8s/pods/${encodeURIComponent(p.namespace)}/${encodeURIComponent(p.name)}/delete`, { method: 'DELETE', headers: getClusterHeaders() })
    ))
    setDeletingEvicted(false)
    setTimeout(() => refreshPods(), 1500)
  }, [allPods, refreshPods])

  // Workloads search + filter + sort
  const workloadNamespaces = useMemo(() =>
    Array.from(new Set([
      ...workloadsData.deployments.map((d: K8sDeployment) => d.namespace),
      ...workloadsData.statefulsets.map((s: K8sStatefulSet) => s.namespace),
      ...workloadsData.daemonsets.map((d: K8sDaemonSet) => d.namespace),
    ])).sort()
  , [workloadsData.deployments, workloadsData.statefulsets, workloadsData.daemonsets])

  const filteredDeploys = useMemo(() => {
    let list = [...workloadsData.deployments] as K8sDeployment[]
    if (wNsFilter) list = list.filter(d => d.namespace === wNsFilter)
    if (wSearch) {
      const q = wSearch.toLowerCase()
      list = list.filter(d =>
        d.name.toLowerCase().includes(q) ||
        d.namespace.toLowerCase().includes(q) ||
        (d.image ?? '').toLowerCase().includes(q) ||
        (d.helmRelease ?? '').toLowerCase().includes(q)
      )
    }
    if (wStatusFilter === 'Healthy')  list = list.filter(d => d.ready === d.desired && d.desired > 0 && !d.rollingOut)
    if (wStatusFilter === 'Degraded') list = list.filter(d => d.ready < d.desired && !d.rollingOut)
    if (wStatusFilter === 'Rolling')  list = list.filter(d => !!d.rollingOut)
    list.sort((a, b) => {
      let cmp = 0
      if (wSortCol === 'name')      cmp = a.name.localeCompare(b.name)
      if (wSortCol === 'namespace') cmp = a.namespace.localeCompare(b.namespace)
      if (wSortCol === 'ready')     cmp = (a.ready / Math.max(a.desired, 1)) - (b.ready / Math.max(b.desired, 1))
      if (wSortCol === 'age')       cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      if (wSortCol === 'status') {
        const rank = (d: K8sDeployment) => d.rollingOut ? 1 : d.ready < d.desired ? 2 : 0
        cmp = rank(a) - rank(b)
      }
      return wSortDir === 'asc' ? cmp : -cmp
    })
    return list
  }, [workloadsData.deployments, wSearch, wNsFilter, wSortCol, wSortDir, wStatusFilter])

  const filteredSTS = useMemo(() => {
    let list = [...workloadsData.statefulsets] as K8sStatefulSet[]
    if (wNsFilter) list = list.filter(s => s.namespace === wNsFilter)
    if (wSearch) { const q = wSearch.toLowerCase(); list = list.filter(s => s.name.toLowerCase().includes(q) || s.namespace.toLowerCase().includes(q)) }
    if (wStatusFilter === 'Healthy')  list = list.filter(s => s.ready === s.desired && s.desired > 0 && !s.rollingOut)
    if (wStatusFilter === 'Degraded') list = list.filter(s => s.ready < s.desired && !s.rollingOut)
    list.sort((a, b) => {
      let cmp = 0
      if (wStsSortCol === 'name')      cmp = a.name.localeCompare(b.name)
      if (wStsSortCol === 'namespace') cmp = a.namespace.localeCompare(b.namespace)
      if (wStsSortCol === 'ready')     cmp = (a.ready / Math.max(a.desired, 1)) - (b.ready / Math.max(b.desired, 1))
      return wStsSortDir === 'asc' ? cmp : -cmp
    })
    return list
  }, [workloadsData.statefulsets, wSearch, wNsFilter, wStatusFilter, wStsSortCol, wStsSortDir])

  const filteredDS = useMemo(() => {
    let list = [...workloadsData.daemonsets] as K8sDaemonSet[]
    if (wNsFilter) list = list.filter(d => d.namespace === wNsFilter)
    if (wSearch) { const q = wSearch.toLowerCase(); list = list.filter(d => d.name.toLowerCase().includes(q) || d.namespace.toLowerCase().includes(q)) }
    if (wStatusFilter === 'Healthy')  list = list.filter(d => d.ready === d.desired && d.desired > 0)
    if (wStatusFilter === 'Degraded') list = list.filter(d => d.ready < d.desired)
    list.sort((a, b) => {
      let cmp = 0
      if (wDsSortCol === 'name')      cmp = a.name.localeCompare(b.name)
      if (wDsSortCol === 'namespace') cmp = a.namespace.localeCompare(b.namespace)
      if (wDsSortCol === 'ready')     cmp = (a.ready / Math.max(a.desired, 1)) - (b.ready / Math.max(b.desired, 1))
      return wDsSortDir === 'asc' ? cmp : -cmp
    })
    return list
  }, [workloadsData.daemonsets, wSearch, wNsFilter, wStatusFilter, wDsSortCol, wDsSortDir])

  const filteredSvcs = useMemo(() => {
    let list = networkData.services as K8sService[]
    if (svcTypeFilter) list = list.filter(s => s.type === svcTypeFilter)
    if (svcNsFilter)   list = list.filter(s => s.namespace === svcNsFilter)
    if (svcSearch) { const q = svcSearch.toLowerCase(); list = list.filter(s => s.name.toLowerCase().includes(q) || s.namespace.toLowerCase().includes(q)) }
    return [...list].sort((a, b) => {
      let cmp = 0
      if (svcSortCol === 'name')      cmp = a.name.localeCompare(b.name)
      if (svcSortCol === 'namespace') cmp = a.namespace.localeCompare(b.namespace)
      if (svcSortCol === 'type')      cmp = a.type.localeCompare(b.type)
      if (svcSortCol === 'endpoints') cmp = a.readyEndpoints - b.readyEndpoints
      if (svcSortCol === 'age')       cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      return svcSortDir === 'asc' ? cmp : -cmp
    })
  }, [networkData.services, svcSearch, svcTypeFilter, svcNsFilter, svcSortCol, svcSortDir])

  const navigateToKubernetesTab = (nextTab: Tab, params: Record<string, string>) => {
    setTab(nextTab)
    router.replace(`?${new URLSearchParams({ tab: nextTab, ...params }).toString()}`, { scroll: false })
  }

  const openNamespacePods = (namespace: string, podName?: string) => {
    setSearch(podName ?? '')
    setNsFilter(namespace)
    setStatusFilter(null)
    setNodeFilter(null)
    setExpandedPod(podName ? `${namespace}/${podName}` : null)
    navigateToKubernetesTab('Pods', { ns: namespace, ...(podName ? { pod: podName } : {}) })
  }

  const openNamespaceWorkloads = (namespace: string, kind?: string, workloadName?: string) => {
    const key = kind && workloadName ? `${namespace}/${workloadName}` : null
    setWNsFilter(namespace)
    setWSearch(workloadName ?? '')
    setWStatusFilter(null)
    setExpandedDeploy(kind === 'Deployment' ? key : null)
    setExpandedSTS(kind === 'StatefulSet' ? key : null)
    setExpandedDS(kind === 'DaemonSet' ? key : null)
    navigateToKubernetesTab('Workloads', {
      ns: namespace,
      ...(kind && workloadName ? { workload: `${kind}/${workloadName}` } : {}),
    })
  }

  const openNamespaceServices = (namespace: string, serviceName?: string) => {
    setSvcNsFilter(namespace)
    setSvcSearch(serviceName ?? '')
    setSvcTypeFilter(null)
    setExpandedSvc(serviceName ? `${namespace}/${serviceName}` : null)
    navigateToKubernetesTab('Services', {
      ns: namespace,
      ...(serviceName ? { service: serviceName } : {}),
    })
  }

  const filteredIngresses = useMemo(() => {
    if (!ingSearch) return ingressData.ingresses as K8sIngress[]
    const q = ingSearch.toLowerCase()
    return (ingressData.ingresses as K8sIngress[]).filter(ing =>
      ing.name.toLowerCase().includes(q) ||
      ing.namespace.toLowerCase().includes(q) ||
      ing.rules.some(r => r.host?.toLowerCase().includes(q))
    )
  }, [ingressData.ingresses, ingSearch])

  const certUsage = useMemo(() => {
    const usage: Record<string, number> = {}
    for (const ing of ingressData.ingresses as K8sIngress[]) {
      for (const tls of (ing.tls ?? [])) {
        const key = `${ing.namespace}/${tls.secretName}`
        usage[key] = (usage[key] ?? 0) + 1
      }
    }
    return usage
  }, [ingressData.ingresses])

  // LimitRange compliance: count BestEffort pods in namespaces that have a LimitRange
  const limitRangeCompliance = useMemo(() => {
    const nsWithLR = new Set(quotasData.limitranges.map((lr: LimitRange) => lr.namespace))
    const beByNs: Record<string, number> = {}
    for (const pod of (podsData.pods as any[])) {
      if (nsWithLR.has(pod.namespace) && pod.qosClass === 'BestEffort') {
        beByNs[pod.namespace] = (beByNs[pod.namespace] ?? 0) + 1
      }
    }
    return beByNs
  }, [podsData.pods, quotasData.limitranges])

  // Per-namespace summary: pod counts + workload counts + service counts
  const nsSummary = useMemo(() => {
    const s: Record<string, { podTotal: number; podRunning: number; depCount: number; stsCount: number; dsCount: number; svcCount: number }> = {}
    const get = (ns: string) => (s[ns] ??= { podTotal: 0, podRunning: 0, depCount: 0, stsCount: 0, dsCount: 0, svcCount: 0 })
    for (const pod of (podsData.pods as any[])) { get(pod.namespace).podTotal++; if (pod.status === 'Running') get(pod.namespace).podRunning++ }
    for (const d of workloadsData.deployments  as K8sDeployment[])  { get(d.namespace).depCount++   }
    for (const st of workloadsData.statefulsets as K8sStatefulSet[]) { get(st.namespace).stsCount++  }
    for (const ds of workloadsData.daemonsets  as K8sDaemonSet[])   { get(ds.namespace).dsCount++   }
    for (const svc of networkData.services      as K8sService[])     { get(svc.namespace).svcCount++ }
    return s
  }, [podsData.pods, workloadsData.deployments, workloadsData.statefulsets, workloadsData.daemonsets, networkData.services])

  // Cross-cutting policy analysis
  const policyInsights = useMemo(() => {
    const nsList = quotasData.namespaces as K8sNamespace[]
    const SYSNS  = new Set(['kube-system', 'kube-public', 'kube-node-lease'])
    const userNs = nsList.filter(ns => !SYSNS.has(ns.name))
    const totalNs = userNs.length

    const psaCounts = { restricted: 0, baseline: 0, privileged: 0, none: 0 }
    for (const ns of userNs) {
      const lvl = ns.labels?.['pod-security.kubernetes.io/enforce']
      if      (lvl === 'restricted') psaCounts.restricted++
      else if (lvl === 'baseline')   psaCounts.baseline++
      else if (lvl === 'privileged') psaCounts.privileged++
      else                           psaCounts.none++
    }

    const nsWithNP    = new Set((netpolData.policies as K8sNetworkPolicy[]).map(np => np.namespace))
    const isolatedNs  = userNs.filter(ns => nsWithNP.has(ns.name)).length
    const openNamespaces = userNs.filter(ns => !nsWithNP.has(ns.name)).map(ns => ns.name)

    // Namespaces with a default-deny policy (wildcard podSelector + empty ingress or egress rules)
    const defaultDenyNs = new Set<string>()
    for (const np of (netpolData.policies as K8sNetworkPolicy[])) {
      if (Object.keys(np.podSelector ?? {}).length !== 0) continue
      const hasIngressDeny = (np.policyTypes ?? []).includes('Ingress') && (np.ingress?.length ?? 0) === 0
      const hasEgressDeny  = (np.policyTypes ?? []).includes('Egress')  && (np.egress?.length  ?? 0) === 0
      if (hasIngressDeny || hasEgressDeny) defaultDenyNs.add(np.namespace)
    }
    const defaultDenyCoverage = userNs.filter(ns => defaultDenyNs.has(ns.name)).length

    const nsWithQuota  = new Set((quotasData.quotas as ResourceQuota[]).map(q => q.namespace))
    const quotaCoverage = userNs.filter(ns => nsWithQuota.has(ns.name)).length
    const uncappedNamespaces = userNs.filter(ns => !nsWithQuota.has(ns.name)).map(ns => ns.name)

    const nsWithLR   = new Set((quotasData.limitranges as LimitRange[]).map(lr => lr.namespace))
    const lrCoverage = userNs.filter(ns => nsWithLR.has(ns.name)).length

    const highUtilNs = (quotasData.quotas as ResourceQuota[]).filter(q => [
      q.cpuRequestLimit > 0 ? q.cpuRequestUsed / q.cpuRequestLimit : 0,
      q.memRequestLimit > 0 ? q.memRequestUsed / q.memRequestLimit : 0,
      q.podLimit        > 0 ? q.podUsed        / q.podLimit        : 0,
    ].some(p => p > 0.8)).map(q => q.namespace)

    const matchesPDB = (ns: string, sel: Record<string, string>) =>
      (workloadsData.pdbs as K8sPDB[]).some(pdb =>
        pdb.namespace === ns && Object.keys(pdb.selector).length > 0 &&
        Object.entries(pdb.selector).every(([k, v]) => sel[k] === v)
      )
    const userDeploys = (workloadsData.deployments as any[]).filter(d => !SYSNS.has(d.namespace))
    const userSTS     = (workloadsData.statefulsets as any[]).filter(s => !SYSNS.has(s.namespace))
    const totalWorkloads = userDeploys.length + userSTS.length
    const workloadsWithoutPDB = [
      ...userDeploys.filter(d => !matchesPDB(d.namespace, d.selector ?? {})).map(d => ({ ns: d.namespace, name: d.name, kind: 'Deploy' as const })),
      ...userSTS.filter(s    => !matchesPDB(s.namespace, s.selector ?? {})).map(s => ({ ns: s.namespace, name: s.name, kind: 'STS'    as const })),
    ]
    const workloadCoveredByPDB = totalWorkloads - workloadsWithoutPDB.length

    return { totalNs, psaCounts, isolatedNs, defaultDenyCoverage,
             quotaCoverage, lrCoverage,
             openNamespaces, uncappedNamespaces, highUtilNs,
             workloadsWithoutPDB, workloadCoveredByPDB, totalWorkloads }
  }, [quotasData.namespaces, quotasData.quotas, quotasData.limitranges,
      netpolData.policies, workloadsData.deployments, workloadsData.statefulsets, workloadsData.pdbs])

  // RBAC risk analysis
  const rbacInsights = useMemo(() => {
    const allRoles    = [...securityData.roles, ...securityData.clusterRoles] as K8sRole[]
    const allBindings = [...securityData.roleBindings, ...securityData.clusterRoleBindings] as K8sRoleBinding[]

    const clusterAdminBindings = allBindings.filter(rb => rb.roleRef.name === 'cluster-admin')

    const wildcardRoles = allRoles.filter(r =>
      r.rules.some(rule => rule.verbs.includes('*') || rule.resources.includes('*'))
    )
    const secretRoles = allRoles.filter(r =>
      r.rules.some(rule =>
        (rule.resources.includes('secrets') || rule.resources.includes('*')) &&
        rule.verbs.some((v: string) => ['get', 'list', 'watch', '*'].includes(v))
      )
    )
    const boundRoleKeys = new Set(allBindings.map(rb => `${rb.roleRef.kind}/${rb.namespace ?? ''}/${rb.roleRef.name}`))
    const orphanedRoles  = allRoles.filter(r => !boundRoleKeys.has(`${r.isCluster ? 'ClusterRole' : 'Role'}/${r.namespace ?? ''}/${r.name}`))

    // Privilege escalation: roles that can impersonate, escalate, or bind
    const PRIV_ESC_VERBS = new Set(['impersonate', 'escalate', 'bind'])
    const escalationRoles = allRoles.filter(r =>
      r.rules.some(rule => rule.verbs.some((v: string) => PRIV_ESC_VERBS.has(v)))
    )

    // Service account → bound-role count + binding details
    const saBoundCount: Record<string, number> = {}
    const saBindings: Record<string, { bindingName: string; roleName: string; roleKind: string; bindingNs?: string }[]> = {}
    for (const rb of allBindings) {
      for (const subj of rb.subjects) {
        if (subj.kind === 'ServiceAccount') {
          const key = `${subj.namespace ?? ''}/${subj.name}`
          saBoundCount[key] = (saBoundCount[key] ?? 0) + 1
          if (!saBindings[key]) saBindings[key] = []
          saBindings[key].push({ bindingName: rb.name, roleName: rb.roleRef.name, roleKind: rb.roleRef.kind, bindingNs: rb.namespace })
        }
      }
    }

    // Unused SAs: no bindings referencing them, and not a default SA
    const unusedSAs = (securityData.serviceAccounts as K8sServiceAccount[]).filter(sa => {
      const key = `${sa.namespace}/${sa.name}`
      return (saBoundCount[key] ?? 0) === 0 && sa.name !== 'default'
    })

    return { clusterAdminBindings, wildcardRoles, secretRoles, escalationRoles,
             orphanedRoles, unusedSAs, saBoundCount, saBindings,
             totalRoles: allRoles.length, totalBindings: allBindings.length,
             totalSAs: (securityData.serviceAccounts as K8sServiceAccount[]).length }
  }, [securityData.roles, securityData.clusterRoles, securityData.roleBindings, securityData.clusterRoleBindings, securityData.serviceAccounts])

  // "Who can do X" — traverse bindings → roles → rules
  const whoCanResults = useMemo(() => {
    if (!whoCanVerb.trim() && !whoCanResource.trim()) return []
    const allRolesArr    = [...securityData.roles, ...securityData.clusterRoles] as K8sRole[]
    const allBindingsArr = [...securityData.roleBindings, ...securityData.clusterRoleBindings] as K8sRoleBinding[]
    const clusterRoleMap = new Map<string, K8sRole>()
    const roleMap        = new Map<string, K8sRole>()
    for (const r of allRolesArr) {
      if (r.isCluster) clusterRoleMap.set(r.name, r)
      else roleMap.set(`${r.namespace}/${r.name}`, r)
    }
    const verbQ = whoCanVerb.trim().toLowerCase()
    const resQ  = whoCanResource.trim().toLowerCase()
    function roleAllows(role: K8sRole): boolean {
      return role.rules.some(rule => {
        const verbOk = !verbQ || rule.verbs.some(v => v === '*' || v.toLowerCase() === verbQ)
        const resOk  = !resQ  || rule.resources.some(r => r === '*' || r.toLowerCase() === resQ)
        return verbOk && resOk
      })
    }
    const results: { subject: string; kind: string; via: string; bindingNs?: string }[] = []
    const seen = new Set<string>()
    for (const binding of allBindingsArr) {
      if (whoCanNs && binding.namespace && binding.namespace !== whoCanNs) continue
      let role: K8sRole | undefined
      if (binding.roleRef.kind === 'ClusterRole') role = clusterRoleMap.get(binding.roleRef.name)
      else role = roleMap.get(`${binding.namespace}/${binding.roleRef.name}`)
      if (!role || !roleAllows(role)) continue
      for (const subj of binding.subjects) {
        const key = `${subj.kind}/${subj.name}/${subj.namespace ?? ''}`
        if (!seen.has(key)) {
          seen.add(key)
          results.push({ subject: subj.name, kind: subj.kind, via: `${binding.name} → ${role.name}`, bindingNs: binding.namespace })
        }
      }
    }
    return results
  }, [whoCanVerb, whoCanResource, whoCanNs, securityData.roles, securityData.clusterRoles, securityData.roleBindings, securityData.clusterRoleBindings])

  const parseCpu = (s?: string | null): number | null => {
    if (!s) return null
    if (s.endsWith('m')) return parseInt(s) / 1000
    return parseFloat(s)
  }
  const parseMem = (s?: string | null): number | null => {
    if (!s) return null
    if (s.endsWith('Ki')) return parseInt(s) * 1024
    if (s.endsWith('Mi')) return parseInt(s) * 1024 * 1024
    if (s.endsWith('Gi')) return parseInt(s) * 1024 * 1024 * 1024
    if (s.endsWith('Ti')) return parseInt(s) * 1024 * 1024 * 1024 * 1024
    if (s.endsWith('k'))  return parseInt(s) * 1000
    if (s.endsWith('M'))  return parseInt(s) * 1000 * 1000
    if (s.endsWith('G'))  return parseInt(s) * 1000 * 1000 * 1000
    return parseInt(s)
  }

  const filteredPods = useMemo(() => {
    const searched = allPods.filter(p => {
      const q = search.toLowerCase()
      const matchText = !search ||
        p.name.toLowerCase().includes(q) ||
        p.namespace.toLowerCase().includes(q) ||
        p.nodeName.toLowerCase().includes(q)
      const matchStatus = !statusFilter ||
        (statusFilter === 'Running'   && p.status === 'Running') ||
        (statusFilter === 'Pending'   && p.status === 'Pending') ||
        (statusFilter === 'CrashLoop' && p.status === 'CrashLoopBackOff') ||
        (statusFilter === 'OOMKilled' && (p.status === 'OOMKilled' || !!p.oomKilled)) ||
        (statusFilter === 'Evicted'   && p.status === 'Evicted') ||
        (statusFilter === 'Degraded'  && p.status === 'Degraded') ||
        (statusFilter === 'Failed'    && p.status === 'Failed') ||
        (statusFilter === 'Other'     && !['Running','Pending','CrashLoopBackOff','OOMKilled','Evicted','Succeeded','Degraded','Failed'].includes(p.status))
      const matchNs   = !nsFilter   || p.namespace === nsFilter
      const matchNode = !nodeFilter || p.nodeName  === nodeFilter
      return matchText && matchStatus && matchNs && matchNode
    })
    searched.sort((a, b) => {
      let cmp = 0
      if      (sortCol === 'name')      cmp = a.name.localeCompare(b.name)
      else if (sortCol === 'namespace') cmp = a.namespace.localeCompare(b.namespace)
      else if (sortCol === 'status')    cmp = a.status.localeCompare(b.status)
      else if (sortCol === 'node')      cmp = a.nodeName.localeCompare(b.nodeName)
      else if (sortCol === 'restarts')  cmp = a.restarts - b.restarts
      else if (sortCol === 'cpu')       cmp = (a.cpuUsageCores ?? -1) - (b.cpuUsageCores ?? -1)
      else if (sortCol === 'mem')       cmp = (a.memUsageBytes ?? -1) - (b.memUsageBytes ?? -1)
      else if (sortCol === 'age')       cmp = new Date(a.age).getTime() - new Date(b.age).getTime()
      return sortDir === 'asc' ? cmp : -cmp
    })
    return searched
  }, [allPods, search, statusFilter, sortCol, sortDir, nsFilter, nodeFilter])

  const totalPods = allPods.length
  const runningPods = allPods.filter(p => p.status === 'Running').length

  // Cluster-level resource aggregation from live nodes data
  const clusterCpuCores = (nodesData.nodes as any[]).reduce((a, n) => a + (n.cpuCapacity ?? 0), 0)
  const clusterCpuUsed = (nodesData.nodes as any[]).reduce((a, n) => a + (n.cpuUsed ?? 0), 0)
  const clusterMemTotalGi = (nodesData.nodes as any[]).reduce((a, n) => a + (n.memoryCapacity ?? 0), 0)
  const clusterMemUsedGi = (nodesData.nodes as any[]).reduce((a, n) => a + (n.memoryUsed ?? 0), 0)
  const clusterStatus: 'healthy' | 'degraded' | 'unknown' = nodesData.nodes.length === 0
    ? 'unknown'
    : (nodesData.nodes as any[]).every(n => n.status === 'Ready') ? 'healthy' : 'degraded'

  const liveForTab: Record<Tab, boolean> = {
    Clusters: nodesLive,
    Pods: podsLive,
    Workloads: workloadsLive,
    Services: networkLive,
    Namespaces: quotasLive,
    Policy: quotasLive,
    RBAC: securityLive,
  }

  // Build live cluster entry from real-time data for fleet table
  const liveClusterEntry = useMemo<K8sCluster>(() => ({
    id: activeCluster?.id ?? clusterMeta.id,
    name: clusterMeta.name,
    provider: clusterMeta.provider as any,
    region: clusterMeta.region,
    version: clusterMeta.version,
    status: clusterStatus,
    nodeCount: nodesData.nodes.length,
    podCount: totalPods,
    namespaceCount: clusterMeta.namespaceCount,
    cpuCapacity: clusterCpuCores,
    cpuUsed: clusterCpuUsed,
    memoryCapacity: clusterMemTotalGi,
    memoryUsed: clusterMemUsedGi,
    storageCapacity: 0, storageUsed: 0, networkInMbps: 0, networkOutMbps: 0,
    createdAt: activeCluster?.createdAt ?? clusterMeta.id,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [clusterMeta.name, clusterMeta.provider, clusterMeta.region, clusterMeta.version, clusterMeta.namespaceCount, clusterStatus, nodesData.nodes.length, totalPods, clusterCpuCores, clusterCpuUsed, clusterMemTotalGi, clusterMemUsedGi])

  const fleetClusters = useMemo(
    () => [liveClusterEntry, ...clusters.filter(c => c.id !== liveClusterEntry.id && c.name !== liveClusterEntry.name)],
    [liveClusterEntry, clusters],
  )

  return (
    <>
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-3 sm:px-6 py-3 sm:py-4 border-b border-surface-800">
        <div>
          <h1 className="text-lg font-bold text-white flex items-center gap-2">
            <Boxes className="w-5 h-5 text-brand-400" /> Kubernetes
          </h1>
          <p className="text-xs text-surface-500 mt-0.5">
            {nodesData.nodes.length} nodes {'·'} {totalPods} pods ({runningPods} running)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-surface-500" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Filter pods, namespaces, nodes..."
              className="w-60 bg-surface-800 border border-surface-700 rounded-xl pl-8 pr-3 py-1.5 text-sm text-white placeholder-surface-500 outline-none focus:border-brand-500"
            />
          </div>
          <button
            onClick={refreshPods}
            className="w-8 h-8 flex items-center justify-center bg-surface-800 hover:bg-surface-700 border border-surface-700 rounded-xl text-surface-400 hover:text-white transition-all"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          {podsErr && (
            <span className="flex items-center gap-1.5 px-2.5 py-1 bg-warning/5 border border-warning/20 rounded-xl text-xs text-warning/80">
              <AlertTriangle className="w-3 h-3" /> {podsErr}
            </span>
          )}
        </div>
      </div>

      {/* Cluster summary row */}
      <div className="flex gap-3 px-3 sm:px-6 py-3 border-b border-surface-800 overflow-x-auto scrollbar-none">
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-surface-900 border border-surface-800 flex-shrink-0 hover:border-brand-500/40 cursor-pointer transition-all" onClick={() => { setTab('Clusters'); router.replace(`?tab=Clusters`, { scroll: false }) }}>
          <StatusDot status={clusterStatus} />
          <span className="text-xs font-medium text-white">{clusterMeta.name}</span>
          <span className="text-2xs text-surface-500">{nodesData.nodes.length || '…'}n · {totalPods || '…'}p</span>
          {(nodesLive || clusterMetaLive) && <LiveDot live />}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 px-3 sm:px-6 pt-2 sm:pt-3 border-b border-surface-800 overflow-x-auto scrollbar-none flex-shrink-0">
        {TABS.map(t => (
          <button
            key={t}
            onClick={() => { setTab(t); router.replace(`?tab=${encodeURIComponent(t)}`, { scroll: false }) }}
            className={cn('px-3 py-2 text-sm font-medium border-b-2 transition-all flex items-center gap-1.5',
              tab === t ? 'border-brand-500 text-brand-400' : 'border-transparent text-surface-400 hover:text-surface-300'
            )}
          >
            {t}
            {liveForTab[t] && <LiveDot live />}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3 sm:p-6">

        {/* â”€â”€ PODS TAB â”€â”€ */}
        {tab === 'Pods' && (
          <div className="space-y-3">
            {/* Node topology spread mini-summary */}
            {nodesData.nodes.length > 0 && (
              <div className="rounded-2xl bg-surface-900 border border-surface-800 px-4 py-3 flex items-center gap-6 overflow-x-auto">
                <span className="text-2xs font-semibold text-surface-500 uppercase tracking-wider flex-shrink-0">Pod Spread</span>
                {(nodesData.nodes as any[]).filter(n => allPods.some(p => p.nodeName === n.name)).map(n => {
                  const count = allPods.filter(p => p.nodeName === n.name).length
                  const pct   = totalPods > 0 ? Math.round((count / totalPods) * 100) : 0
                  const isActive = nodeFilter === n.name
                  return (
                    <div key={n.name}
                      onClick={() => setNodeFilter(isActive ? null : n.name)}
                      className={cn('flex items-center gap-2 min-w-0 cursor-pointer rounded-lg px-1.5 py-0.5 transition-all', isActive ? 'bg-brand-500/20' : 'hover:bg-surface-800')}>
                      <div className={cn('w-2 h-2 rounded-full flex-shrink-0', n.status === 'Ready' ? 'bg-success' : 'bg-danger')} />
                      <span className="text-2xs font-mono text-surface-300 truncate">{n.name.replace(`${activeCluster?.name ?? ''}-`, '')}</span>
                      <div className="w-20 h-1.5 rounded-full bg-surface-800 flex-shrink-0">
                        <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-2xs text-surface-400 tabular-nums flex-shrink-0">{count}p</span>
                    </div>
                  )
                })}
                {(() => {
                  const unscheduled = allPods.filter(p => p.nodeName === '__unscheduled__').length
                  if (unscheduled === 0) return null
                  return (
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-2 h-2 rounded-full flex-shrink-0 bg-warning" />
                      <span className="text-2xs font-mono text-warning/80">unscheduled</span>
                      <span className="text-2xs text-surface-400 tabular-nums flex-shrink-0">{unscheduled}p</span>
                    </div>
                  )
                })()}
                <span className="ml-auto text-2xs text-surface-600">{totalPods} total</span>
              </div>
            )}
            {/* P2: Pod KPI tiles */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {([
                { key: 'Running',   label: 'Running',   value: statusCounts.Running,   color: 'text-success',      bg: statusCounts.Running > 0   ? 'bg-success/5 border-success/20'         : 'bg-surface-900 border-surface-800' },
                { key: 'Pending',   label: 'Pending',   value: statusCounts.Pending,   color: statusCounts.Pending > 0   ? 'text-warning' : 'text-surface-500', bg: statusCounts.Pending > 0   ? 'bg-warning/5 border-warning/20'         : 'bg-surface-900 border-surface-800' },
                { key: 'CrashLoop', label: 'CrashLoop', value: statusCounts.CrashLoop, color: statusCounts.CrashLoop > 0 ? 'text-danger'  : 'text-surface-500', bg: statusCounts.CrashLoop > 0 ? 'bg-danger/5 border-danger/20'           : 'bg-surface-900 border-surface-800' },
                { key: 'OOMKilled', label: 'OOMKilled', value: statusCounts.OOMKilled, color: statusCounts.OOMKilled > 0 ? 'text-red-400'  : 'text-surface-500', bg: statusCounts.OOMKilled > 0 ? 'bg-red-900/20 border-red-700/30'         : 'bg-surface-900 border-surface-800' },
                { key: 'Evicted',   label: 'Evicted',   value: statusCounts.Evicted,   color: statusCounts.Evicted > 0   ? 'text-orange-400' : 'text-surface-500', bg: statusCounts.Evicted > 0 ? 'bg-orange-900/20 border-orange-700/30'   : 'bg-surface-900 border-surface-800' },
                { key: 'Failed',    label: 'Failed',    value: statusCounts.Failed,    color: statusCounts.Failed > 0    ? 'text-danger'  : 'text-surface-500', bg: statusCounts.Failed > 0    ? 'bg-danger/5 border-danger/20'           : 'bg-surface-900 border-surface-800' },
              ] as const).map(k => (
                <button key={k.key} onClick={() => setStatusFilter(statusFilter === k.key ? null : k.key as any)}
                  className={cn('rounded-xl border px-3 py-2 text-left transition-all hover:brightness-110 flex-1', k.bg, statusFilter === k.key && 'ring-1 ring-brand-500/50')}>
                  <div className={cn('text-xl font-bold tabular-nums', k.color)}>{k.value}</div>
                  <div className="text-2xs text-surface-500 mt-0.5">{k.label}</div>
                </button>
              ))}
            </div>
            <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
            {/* Toolbar: status chips + export */}
            <div className="px-4 py-3 border-b border-surface-800 flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-white flex items-center gap-2 mr-2">
                <Activity className="w-4 h-4 text-brand-400" /> Pods
                <span className="text-2xs text-surface-500 font-normal">
                  {filteredPods.length}{filteredPods.length !== totalPods ? ` of ${totalPods}` : ''} total {'·'} {runningPods} running
                </span>
              </span>
              <select
                value={nsFilter ?? ''}
                onChange={e => setNsFilter(e.target.value || null)}
                className="h-6 px-1.5 bg-surface-800 border border-surface-700 rounded-lg text-2xs text-surface-300 outline-none focus:border-brand-500 cursor-pointer"
              >
                <option value="">All namespaces</option>
                {podNamespaces.map(ns => <option key={ns} value={ns}>{ns}</option>)}
              </select>
              {([
                { key: null,        label: 'All',       color: 'bg-surface-700 text-surface-300',  active: 'bg-surface-500 text-white',     count: totalPods              },
                { key: 'Running',   label: 'Running',   color: 'bg-surface-800 text-surface-400',  active: 'bg-success text-black',         count: statusCounts.Running   },
                { key: 'Degraded',  label: 'Degraded',  color: 'bg-surface-800 text-surface-400',  active: 'bg-yellow-600 text-white',      count: statusCounts.Degraded  },
                { key: 'Pending',   label: 'Pending',   color: 'bg-surface-800 text-surface-400',  active: 'bg-warning text-black',         count: statusCounts.Pending   },
                { key: 'CrashLoop', label: 'CrashLoop', color: 'bg-surface-800 text-surface-400',  active: 'bg-danger text-white',          count: statusCounts.CrashLoop },
                { key: 'OOMKilled', label: 'OOMKilled', color: 'bg-surface-800 text-surface-400',  active: 'bg-red-700 text-white',         count: statusCounts.OOMKilled },
                { key: 'Evicted',   label: 'Evicted',   color: 'bg-surface-800 text-surface-400',  active: 'bg-orange-600 text-white',      count: statusCounts.Evicted   },
                { key: 'Failed',    label: 'Failed',    color: 'bg-surface-800 text-surface-400',  active: 'bg-danger text-white',          count: statusCounts.Failed    },
                { key: 'Other',     label: 'Other Err', color: 'bg-surface-800 text-surface-400',  active: 'bg-surface-500 text-white',     count: statusCounts.Other     },
              ] as const).filter(c => c.key === null || c.count > 0).map(chip => (
                <button key={String(chip.key)}
                  onClick={() => setStatusFilter(statusFilter === chip.key ? null : chip.key as string | null)}
                  className={cn('px-2.5 py-1 rounded-full text-2xs font-semibold transition-all flex items-center gap-1 border border-transparent',
                    statusFilter === chip.key ? chip.active : `${chip.color} hover:border-surface-600`
                  )}>
                  {chip.label}
                  {chip.count > 0 && <span className="opacity-70 tabular-nums">{chip.count}</span>}
                </button>
              ))}
              {nsFilter && (
                <button
                  onClick={() => setNsFilter(null)}
                  className="px-2.5 py-1 rounded-full text-2xs font-semibold bg-brand-500/20 text-brand-300 border border-brand-500/30 flex items-center gap-1 hover:bg-brand-500/30 transition-all"
                >
                  ns: {nsFilter} <X className="w-3 h-3" />
                </button>
              )}
              {nodeFilter && (
                <button
                  onClick={() => setNodeFilter(null)}
                  className="px-2.5 py-1 rounded-full text-2xs font-semibold bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center gap-1 hover:bg-purple-500/30 transition-all"
                >
                  node: {nodeFilter.replace(`${activeCluster?.name ?? ''}-`, '')} <X className="w-3 h-3" />
                </button>
              )}
              {statusFilter === 'Evicted' && statusCounts.Evicted > 0 && (
                <button
                  onClick={handleDeleteAllEvicted}
                  disabled={deletingEvicted}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-full text-2xs font-semibold bg-danger/10 text-danger border border-danger/20 hover:bg-danger/20 transition-all disabled:opacity-50"
                >
                  {deletingEvicted ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                  Delete all evicted
                </button>
              )}
              <button
                onClick={() => exportCSV(filteredPods.map(p => ({ pod: p.name, namespace: p.namespace, status: p.status, node: p.nodeName, restarts: p.restarts, cpu: fmtCpu(p.cpuUsageCores), mem: fmtMem(p.memUsageBytes), age: p.age })), 'pods.csv')}
                className="ml-auto flex items-center gap-1.5 px-2.5 py-1.5 bg-surface-800 hover:bg-surface-700 border border-surface-700 rounded-lg text-xs text-surface-400 hover:text-white transition-all"
              >
                <Download className="w-3 h-3" /> CSV
              </button>
            </div>
            <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-surface-800 bg-surface-950">
                  {([
                    { key: 'name',      label: 'Pod'       },
                    { key: 'namespace', label: 'Namespace' },
                    { key: 'status',    label: 'Status'    },
                    { key: 'node',      label: 'Node'      },
                    { key: null,        label: 'Ready'     },
                    { key: 'restarts',  label: 'Restarts'  },
                    { key: 'cpu',       label: 'CPU'       },
                    { key: 'mem',       label: 'Mem'       },
                    { key: 'age',       label: 'Age'       },
                    { key: null,        label: ''          },
                  ] as const).map((h, i) => h.key ? (
                    <th key={h.key}
                      onClick={() => { if (sortCol === h.key) setSortDir(d => d === 'asc' ? 'desc' : 'asc'); else { setSortCol(h.key as any); setSortDir('asc') } }}
                      className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider cursor-pointer hover:text-surface-300 select-none">
                      <span className="flex items-center gap-1">
                        {h.label}
                        <span className="text-surface-600">{sortCol === h.key ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                      </span>
                    </th>
                  ) : (
                    <th key={i} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredPods.map(pod => {
                  const isRunning   = pod.status === 'Running'
                  const isSucceeded = pod.status === 'Succeeded'
                  const isFailed    = pod.status === 'Failed'
                  const isOOM      = pod.status === 'OOMKilled' || pod.oomKilled
                  const isCrash    = pod.status === 'CrashLoopBackOff'
                  const isPending  = pod.status === 'Pending'
                  const isEvicted  = pod.status === 'Evicted'
                  const isImageErr = pod.status === 'ImagePullBackOff' || pod.status === 'ErrImagePull'
                  const ago = Math.round((Date.now() - new Date(pod.age).getTime()) / 60000)
                  const ageStr = ago < 60 ? `${ago}m` : ago < 1440 ? `${Math.round(ago / 60)}h` : `${Math.round(ago / 1440)}d`
                  const podKey = `${pod.namespace}/${pod.name}`
                  const isExpanded = expandedPod === podKey
                  const hasInitContainers = (pod.initContainers ?? []).length > 0
                  const hasSpike = (pod.restartsLast10m ?? 0) > 0
                  return (
                    <Fragment key={podKey}>
                      <tr
                        onClick={() => setExpandedPod(isExpanded ? null : podKey)}
                        className={cn('border-b border-surface-800/50 hover:bg-surface-800/40 cursor-pointer transition-colors',
                          isOOM && 'bg-red-950/30',
                        )}
                      >
                        <td className="px-4 py-2.5 font-mono text-xs text-white max-w-[200px]">
                          <div className="flex items-center gap-1.5">
                            {isExpanded ? <ChevronDown className="w-3 h-3 text-brand-400 flex-shrink-0" /> : <ChevronRight className="w-3 h-3 text-surface-500 flex-shrink-0" />}
                            <span className="truncate" title={pod.name}>{pod.name}</span>
                            {hasInitContainers && <span className="text-2xs text-purple-400 flex-shrink-0" title="Has init containers">[i]</span>}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-surface-400 text-xs">{pod.namespace}</td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-1.5">
                            {isOOM ? (
                              <span className="text-2xs px-2 py-0.5 rounded-full font-semibold bg-red-900/40 text-red-300 border border-red-700/40">OOMKilled</span>
                            ) : isCrash ? (
                              <span className="text-2xs px-2 py-0.5 rounded-full font-semibold bg-danger/10 text-danger border border-danger/20 animate-pulse">CrashLoop</span>
                            ) : isEvicted ? (
                              <span className="text-2xs px-2 py-0.5 rounded-full font-semibold bg-orange-900/40 text-orange-300 border border-orange-700/40">Evicted</span>
                            ) : isImageErr ? (
                              <span className="text-2xs px-2 py-0.5 rounded-full font-semibold bg-warning/10 text-warning border border-warning/20">ImagePull</span>
                            ) : isPending ? (
                              <span className="text-2xs px-2 py-0.5 rounded-full font-semibold bg-warning/10 text-warning border border-warning/20">{pod.status}</span>
                            ) : isSucceeded ? (
                              <span className="text-2xs px-2 py-0.5 rounded-full font-semibold bg-surface-700 text-surface-400 border border-surface-600">Succeeded</span>
                            ) : isFailed ? (
                              <span className="text-2xs px-2 py-0.5 rounded-full font-semibold bg-danger/10 text-danger border border-danger/20">Failed</span>
                            ) : (
                              <span className={cn('text-2xs px-2 py-0.5 rounded-full font-semibold',
                                isRunning ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger',
                              )}>{pod.status}</span>
                            )}
                            {isPending && pod.schedulingFailureReason && (
                              <span className="text-2xs text-warning" title={pod.schedulingFailureReason}>&#x26A0;</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-surface-500 text-xs font-mono">{pod.nodeName.replace(`${activeCluster?.name ?? ''}-`, '')}</td>
                        <td className="px-4 py-2.5 text-surface-400 text-xs tabular-nums">{isSucceeded || isFailed ? <span className="text-surface-600">—</span> : pod.ready}</td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <span className={cn('tabular-nums text-xs font-semibold', pod.restarts > 5 ? 'text-danger' : pod.restarts > 0 ? 'text-warning' : 'text-surface-600')}>{pod.restarts}</span>
                            {hasSpike && (
                              <span className="text-danger text-xs" title={`+${pod.restartsLast10m} restarts in last 10m`}>&#x1F525;</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-surface-400">
                          {pod.cpuUsageCores != null ? fmtCpu(pod.cpuUsageCores) : <span className="text-surface-700">—</span>}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-surface-400">
                          {pod.memUsageBytes != null ? fmtMem(pod.memUsageBytes) : <span className="text-surface-700">—</span>}
                        </td>
                        <td className="px-4 py-2.5 text-surface-500 text-xs">
                          <div className="flex items-center gap-1.5">
                            <span>{ageStr}</span>
                            {pod.qosClass && (
                              <span className={cn('text-2xs px-1 py-0.5 rounded font-semibold',
                                pod.qosClass === 'Guaranteed' ? 'bg-success/10 text-success' :
                                pod.qosClass === 'Burstable'  ? 'bg-amber-500/10 text-amber-400' :
                                'bg-danger/10 text-danger'
                              )} title={`QoS: ${pod.qosClass}`}>{pod.qosClass[0]}</span>
                            )}
                            {(() => {
                              const img = pod.containers?.[0]?.image ?? ''
                              const reg = img.includes('/') ? img.split('/')[0]! : 'docker.io'
                              const isPrivate = reg !== 'docker.io' && !reg.includes('gcr.io') && !reg.includes('ghcr.io') && !reg.includes('quay.io') && !reg.includes('k8s.gcr.io') && !reg.includes('registry.k8s.io')
                              const label = reg === 'docker.io' ? 'hub' : reg.includes('gcr.io') ? 'gcr' : reg.includes('ghcr.io') ? 'ghcr' : reg.includes('quay.io') ? 'quay' : reg.includes('registry.k8s.io') || reg.includes('k8s.gcr.io') ? 'k8s' : reg.split('.')[0]!
                              if (!img) return null
                              return <span className={cn('text-2xs px-1 py-0.5 rounded font-mono', isPrivate ? 'bg-purple-500/10 text-purple-400' : 'bg-surface-700 text-surface-500')} title={reg}>{label}</span>
                            })()}
                          </div>
                        </td>
                        <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                          <div className="flex items-center gap-1">
                            {(isCrash || isOOM || pod.restarts > 5) && /^.+-[a-z0-9]{9,10}-[a-z0-9]{5}$/.test(pod.name) && (
                              <button onClick={() => setCrashFix({ pod: pod.name, namespace: pod.namespace })}
                                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-danger/10 hover:bg-danger/20 border border-danger/20 text-danger text-2xs font-semibold transition-all"
                                title="Quick fix — restart deployment">
                                <Zap className="w-3 h-3" /> Fix
                              </button>
                            )}
                            <button onClick={() => setLogTarget({ pod: pod.name, namespace: pod.namespace })}
                              className="p-1.5 rounded-lg text-surface-600 hover:text-brand-300 hover:bg-brand-400/10 transition-all" title="View logs">
                              <ScrollText className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => setExecTarget({ pod: pod.name, namespace: pod.namespace })}
                              className="p-1.5 rounded-lg text-surface-600 hover:text-success hover:bg-success/10 transition-all" title="Open terminal">
                              <TerminalSquare className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => setDescribeTarget({ kind: 'Pod', namespace: pod.namespace, name: pod.name })}
                              className="p-1.5 rounded-lg text-surface-600 hover:text-amber-400 hover:bg-amber-400/10 transition-all" title="Describe">
                              <FileSearch className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => setYamlTarget({ kind: 'Pod', namespace: pod.namespace, name: pod.name })}
                              className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="View YAML">
                              <FileCode2 className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => setDeletePod({ namespace: pod.namespace, name: pod.name })}
                              className="p-1.5 rounded-lg text-surface-600 hover:text-danger hover:bg-danger/10 transition-all" title="Delete pod">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr key={`${podKey}-expand`} className="bg-surface-950">
                          <td colSpan={10} className="px-6 py-3 border-b border-surface-700">
                            <div className="space-y-3">
                              {/* Pod metadata strip */}
                              <div className="flex flex-wrap items-center gap-3 text-2xs text-surface-500 pb-2 border-b border-surface-800">
                                {pod.podIP && <span>IP: <span className="font-mono text-surface-300">{pod.podIP}</span></span>}
                                {pod.qosClass && (
                                  <span className={cn('flex items-center gap-1 px-2 py-0.5 rounded-full border font-semibold',
                                    pod.qosClass === 'Guaranteed' ? 'bg-success/10 border-success/20 text-success' :
                                    pod.qosClass === 'Burstable'  ? 'bg-amber-500/10 border-amber-500/20 text-amber-400' :
                                    'bg-danger/10 border-danger/20 text-danger'
                                  )}>QoS: {pod.qosClass}</span>
                                )}
                                {pod.schedulingFailureReason && (
                                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-warning/10 border border-warning/20 text-warning font-semibold max-w-xs truncate" title={pod.schedulingFailureReason}>
                                    ⚠ Scheduling: {pod.schedulingFailureReason}
                                  </span>
                                )}
                                {pod.pdbName
                                  ? <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-success/10 border border-success/20 text-success font-semibold">
                                      <Shield className="w-3 h-3" /> PDB: {pod.pdbName}
                                    </span>
                                  : <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-700 border border-surface-600 text-surface-400">
                                      <Shield className="w-3 h-3 text-surface-600" /> No PDB
                                    </span>
                                }
                                {(pod.topologySpreadConstraints ?? []).length > 0 && (
                                  <span className="flex items-center gap-1">
                                    Spread:
                                    {(pod.topologySpreadConstraints ?? []).map((t, i) => (
                                      <span key={i} className="bg-surface-800 rounded px-1.5 py-0.5 font-mono text-brand-300">
                                        {t.topologyKey} maxSkew={t.maxSkew}
                                      </span>
                                    ))}
                                  </span>
                                )}
                                {pod.labels && Object.keys(pod.labels).length > 0 && (
                                  <span className="flex items-center gap-1 flex-wrap">
                                    Labels:
                                    {Object.entries(pod.labels).slice(0, 4).map(([k, v]) => (
                                      <span key={k} className="bg-surface-800 rounded px-1.5 py-0.5 font-mono text-brand-300">{k}={v}</span>
                                    ))}
                                  </span>
                                )}
                              </div>
                              {/* Scheduling Config: tolerations + nodeSelector */}
                              {((pod.tolerations ?? []).filter((t: any) => t.key && !t.key.startsWith('node.kubernetes.io/')).length > 0 || Object.keys(pod.nodeSelector ?? {}).length > 0) && (
                                <div>
                                  <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block" /> Scheduling Config
                                  </p>
                                  <div className="flex flex-wrap gap-1.5 text-2xs">
                                    {Object.entries(pod.nodeSelector ?? {}).map(([k, v]) => (
                                      <span key={k} className="bg-amber-500/10 border border-amber-500/20 text-amber-300 rounded px-1.5 py-0.5 font-mono">
                                        nodeSelector: {k}={String(v)}
                                      </span>
                                    ))}
                                    {(pod.tolerations ?? []).filter((t: any) => t.key && !t.key.startsWith('node.kubernetes.io/')).map((t: any, i: number) => (
                                      <span key={i} className={cn('rounded px-1.5 py-0.5 font-mono border',
                                        t.effect === 'NoSchedule'       ? 'bg-red-900/20 text-red-300 border-red-700/30' :
                                        t.effect === 'NoExecute'        ? 'bg-orange-900/20 text-orange-300 border-orange-700/30' :
                                        t.effect === 'PreferNoSchedule' ? 'bg-yellow-900/20 text-yellow-300 border-yellow-700/30' :
                                        'bg-surface-800 text-surface-400 border-surface-700'
                                      )}>
                                        tolerate: {t.key}{t.value ? `=${t.value}` : ''}{t.effect ? `:${t.effect}` : ''}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                              {/* Pod Conditions */}
                              {(pod.conditions ?? []).length > 0 && (
                                <div>
                                  <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                                    <span className="w-1.5 h-1.5 rounded-full bg-surface-500 inline-block" />
                                    Conditions
                                  </p>
                                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
                                    {(pod.conditions ?? []).map((cond: any) => {
                                      const ok = cond.status === 'True'
                                      const unknown = cond.status === 'Unknown'
                                      const ago = cond.lastTransitionTime
                                        ? (() => { const m = Math.round((Date.now() - new Date(cond.lastTransitionTime).getTime()) / 60000); return m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m/60)}h` : `${Math.round(m/1440)}d` })()
                                        : null
                                      return (
                                        <div key={cond.type} className={cn('rounded-lg px-3 py-2 border',
                                          ok ? 'bg-success/5 border-success/20' :
                                          unknown ? 'bg-surface-800 border-surface-700' :
                                          'bg-danger/5 border-danger/20'
                                        )}>
                                          <div className="flex items-center gap-1.5 mb-0.5">
                                            <span className={cn('w-1.5 h-1.5 rounded-full flex-shrink-0',
                                              ok ? 'bg-success' : unknown ? 'bg-surface-500' : 'bg-danger'
                                            )} />
                                            <span className="text-2xs font-semibold text-surface-300 truncate">{cond.type}</span>
                                          </div>
                                          {cond.reason && <p className="text-2xs text-surface-500 truncate" title={cond.message ?? ''}>{cond.reason}</p>}
                                          {ago && <p className="text-2xs text-surface-600 mt-0.5">{ago} ago</p>}
                                        </div>
                                      )
                                    })}
                                  </div>
                                </div>
                              )}

                              {/* Warning Events (lazy-loaded) */}
                              {(() => {
                                const evts = podEvents[podKey]
                                const isLoading = loadingEvents === podKey
                                const warns = (evts ?? []).filter((e: any) => e.type === 'Warning')
                                if (!evts && isLoading) return (
                                  <p className="text-2xs text-surface-600 italic mb-2">Loading events…</p>
                                )
                                if (!warns.length) return evts !== undefined ? (
                                  <p className="text-2xs text-surface-600 italic mb-2">No warning events</p>
                                ) : null
                                const visible = showAllEvents[podKey] ? warns : warns.slice(0, 6)
                                return (
                                  <div className="mb-2">
                                    <p className="text-2xs font-semibold text-warning uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                                      <span className="w-1.5 h-1.5 rounded-full bg-warning inline-block" />
                                      Warning Events ({warns.length})
                                    </p>
                                    <div className="space-y-1">
                                      {visible.map((e: any, i: number) => (
                                        <div key={i} className="bg-surface-800/80 rounded-lg px-3 py-1.5 flex items-start gap-3 text-2xs border border-surface-700/50">
                                          <span className="text-warning font-semibold flex-shrink-0 w-28 truncate" title={e.reason}>{e.reason}</span>
                                          <span className="text-surface-400 flex-1 min-w-0 truncate" title={e.message}>{e.message}</span>
                                          <span className="text-surface-600 flex-shrink-0 tabular-nums">×{e.count}</span>
                                        </div>
                                      ))}
                                    </div>
                                    {warns.length > 6 && !showAllEvents[podKey] && (
                                      <button onClick={() => setShowAllEvents(prev => ({ ...prev, [podKey]: true }))}
                                        className="text-2xs text-brand-400 hover:text-brand-300 hover:underline mt-0.5">
                                        Show all {warns.length} events
                                      </button>
                                    )}
                                  </div>
                                )
                              })()}

                              {/* Init containers */}
                              {(pod.initContainers ?? []).length > 0 && (
                                <div>
                                  <p className="text-2xs font-semibold text-purple-400 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                                    <span className="w-1.5 h-1.5 rounded-full bg-purple-400 inline-block" />
                                    Init Containers ({(pod.initContainers ?? []).length})
                                  </p>
                                  <div className="overflow-x-auto">
                                  <table className="w-full text-xs mb-2">
                                    <thead>
                                      <tr className="border-b border-surface-800">
                                        {['Name', 'Image', 'State', 'Restarts', 'Last Exit'].map(h => (
                                          <th key={h} className="px-3 py-1.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                                        ))}
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {(pod.initContainers ?? []).map((c: K8sContainer) => (
                                        <tr key={c.name} className="border-b border-surface-800/30 hover:bg-surface-800/60 cursor-pointer" onClick={e => { e.stopPropagation(); setSelectedContainer({ container: c, pod: pod.name, namespace: pod.namespace }) }}>
                                          <td className="px-3 py-2 font-mono text-purple-300 font-semibold">{c.name}</td>
                                          <td className="px-3 py-2 font-mono text-surface-400 max-w-[180px] truncate" title={c.image}>{c.image.split('/').pop()}</td>
                                          <td className="px-3 py-2">
                                            <span className={cn('text-2xs px-1.5 py-0.5 rounded-full font-semibold',
                                              c.stateReason === 'Completed' || c.state === 'terminated' ? 'bg-surface-700 text-surface-400' :
                                              c.state === 'running' ? 'bg-success/10 text-success' :
                                              'bg-danger/10 text-danger',
                                            )}>{c.stateReason ?? c.state}</span>
                                          </td>
                                          <td className={cn('px-3 py-2 tabular-nums font-semibold', c.restarts > 0 ? 'text-warning' : 'text-surface-600')}>{c.restarts}</td>
                                          <td className="px-3 py-2 text-surface-500">{c.lastTerminatedReason ?? '—'}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                  </div>
                                </div>
                              )}
                              {/* Regular containers */}
                              <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-brand-400 inline-block" />
                                Containers ({(pod.containers ?? []).length})
                              </p>
                              <div className="overflow-x-auto">
                              <table className="w-full text-xs">
                                <thead>
                                  <tr className="border-b border-surface-800">
                                    {['Name', 'Image', 'State', 'Ready', 'Restarts', 'CPU Req/Lim', 'Mem Req/Lim', 'Ports', ''].map(h => (
                                      <th key={h} className="px-3 py-1.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {(pod.containers ?? []).map((c: K8sContainer) => (
                                    <tr key={c.name} className="border-b border-surface-800/30 hover:bg-surface-800/60 cursor-pointer" onClick={e => { e.stopPropagation(); setSelectedContainer({ container: c, pod: pod.name, namespace: pod.namespace }) }}>
                                      <td className="px-3 py-2 font-mono text-white font-semibold">{c.name}</td>
                                      <td className="px-3 py-2 font-mono text-surface-400 max-w-[180px] truncate" title={c.image}>{c.image.split('/').pop()}</td>
                                      <td className="px-3 py-2">
                                        <div className="flex items-center gap-1">
                                          <span className={cn('text-2xs px-1.5 py-0.5 rounded-full font-semibold',
                                            c.state === 'running' ? 'bg-success/10 text-success' :
                                            c.stateReason === 'OOMKilled' || c.lastTerminatedReason === 'OOMKilled' ? 'bg-red-900/40 text-red-300 border border-red-700/40' :
                                            c.stateReason === 'CrashLoopBackOff' ? 'bg-danger/10 text-danger animate-pulse' :
                                            c.state === 'terminated' ? 'bg-danger/10 text-danger' : 'bg-warning/10 text-warning',
                                          )}>{c.stateReason ?? c.state}</span>
                                          {(c.stateReason === 'OOMKilled' || c.lastTerminatedReason === 'OOMKilled') && (
                                            <span className="text-2xs text-red-400" title="OOM exit">&#x26A0;</span>
                                          )}
                                        </div>
                                      </td>
                                      <td className="px-3 py-2 text-center">{c.ready ? <span className="text-success font-bold">&#x2713;</span> : <span className="text-danger font-bold">&#x2717;</span>}</td>
                                      <td className={cn('px-3 py-2 tabular-nums font-semibold', c.restarts > 5 ? 'text-danger' : c.restarts > 0 ? 'text-warning' : 'text-surface-600')}>{c.restarts}</td>
                                      <td className="px-3 py-2 font-mono text-surface-400">{c.cpuRequest ?? '-'} / {c.cpuLimit ?? '-'}</td>
                                      <td className="px-3 py-2 font-mono text-surface-400">{c.memRequest ?? '-'} / {c.memLimit ?? '-'}</td>
                                      <td className="px-3 py-2 font-mono text-surface-500">{c.ports.map(p => p.containerPort).join(', ') || '-'}</td>
                                      <td className="px-3 py-2 text-brand-400 text-2xs hover:underline">detail &#x2192;</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
                {filteredPods.length === 0 && (
                  <tr><td colSpan={10} className="px-4 py-10 text-center text-surface-600 text-sm">No pods found</td></tr>
                )}
              </tbody>
            </table>
            </div>
          </div>
          </div>
        )}
        {/* â”€â”€ CLUSTERS TAB â”€â”€ */}
        {/* ── CLUSTERS TAB ── */}
        {tab === 'Clusters' && (
          <div className="space-y-4">
            {/* ── Cluster Fleet ── */}
            <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-brand-400" />
                  <span className="text-sm font-semibold text-white">Cluster Fleet</span>
                  <span className="text-2xs text-surface-500 ml-1">{fleetClusters.length} registered</span>
                </div>
                <button
                  onClick={() => { setConnectSuccess(false); setConnectError(null); setConnectForm({ name: '', url: '', promUrl: '', provider: 'on-prem', region: '' }); setShowConnectModal(true) }}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-brand-400 bg-brand-500/10 hover:bg-brand-500/20 rounded-lg border border-brand-500/20 transition-all"
                >
                  <Plus className="w-3 h-3" /> Register Cluster
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-surface-800 bg-surface-950">
                      {['', 'Cluster', 'Provider', 'Region', 'Version', 'Nodes', 'Pods', 'NS', 'CPU', 'Memory', 'Status', 'Score', 'Probed', ''].map(h => (
                        <th key={h} className="px-3 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {fleetClusters.map((c: K8sCluster) => {
                      const connected  = c.id === (activeCluster?.id ?? liveClusterEntry.id)
                      const expanded   = selectedClusterId === c.id
                      const cpuPct     = c.cpuCapacity     > 0 ? Math.round((c.cpuUsed     / c.cpuCapacity)     * 100) : 0
                      const memPct     = c.memoryCapacity  > 0 ? Math.round((c.memoryUsed  / c.memoryCapacity)  * 100) : 0
                      const pvdLabel: Record<string, string> = { aws: 'AWS', azure: 'AZ', gcp: 'GCP', 'on-prem': 'On-Prem' }
                      const pvdColor: Record<string, string> = {
                        aws:      'text-amber-400 bg-amber-400/10 border-amber-400/20',
                        azure:    'text-blue-400 bg-blue-400/10 border-blue-400/20',
                        gcp:      'text-green-400 bg-green-400/10 border-green-400/20',
                        'on-prem':'text-brand-400 bg-brand-400/10 border-brand-400/20',
                      }
                      const probedAgo = c.lastProbed ? timeAgo(c.lastProbed) : null
                      // K1: composite health score
                      let score = 100
                      if      (c.status === 'critical') score -= 30
                      else if (c.status === 'degraded') score -= 15
                      else if (c.status === 'unknown')  score -= 5
                      if      (cpuPct > 90) score -= 20; else if (cpuPct > 75) score -= 10
                      if      (memPct > 90) score -= 20; else if (memPct > 75) score -= 10
                      score = Math.max(0, score)
                      const scoreRing = score >= 80 ? '#22c55e' : score >= 60 ? '#f59e0b' : '#ef4444'
                      const scoreCls  = score >= 80 ? 'text-success' : score >= 60 ? 'text-warning' : 'text-danger'
                      return (
                        <Fragment key={c.id}>
                        <tr
                          onClick={() => setSelectedClusterId(expanded ? '' : c.id)}
                          className={cn(
                            'border-b border-surface-800/50 hover:bg-surface-800/40 cursor-pointer transition-colors',
                            expanded && 'bg-brand-500/5',
                          )}
                        >
                          <td className="px-3 py-3">
                            <div className={cn('w-2 h-2 rounded-full', connected ? 'bg-success' : 'bg-surface-600')} />
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-white font-medium whitespace-nowrap">{c.name}</span>
                              {connected && <LiveDot live />}
                              {!connected && <span className="text-2xs text-surface-600 italic">not selected</span>}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <span className={cn('text-2xs px-1.5 py-0.5 rounded border font-medium', pvdColor[c.provider] ?? 'text-surface-400 bg-surface-700 border-surface-600')}>
                              {pvdLabel[c.provider] ?? c.provider}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-surface-400 font-mono text-xs whitespace-nowrap">{c.region}</td>
                          <td className="px-3 py-3 font-mono text-surface-300 whitespace-nowrap">{c.version}</td>
                          <td className="px-3 py-3 tabular-nums text-surface-300 text-right">{c.nodeCount}</td>
                          <td className="px-3 py-3 tabular-nums text-surface-300 text-right">{c.podCount}</td>
                          <td className="px-3 py-3 tabular-nums text-surface-300 text-right">{c.namespaceCount || '—'}</td>
                          <td className="px-3 py-3 min-w-[90px]">
                            <div className="flex items-center gap-1.5">
                              <div className="w-12 h-1.5 rounded-full bg-surface-800">
                                <div className={cn('h-full rounded-full', cpuPct > 85 ? 'bg-danger' : cpuPct > 70 ? 'bg-warning' : 'bg-brand-500')} style={{ width: `${cpuPct}%` }} />
                              </div>
                              <span className="text-2xs tabular-nums text-surface-400">{cpuPct > 0 ? `${cpuPct}%` : '—'}</span>
                            </div>
                          </td>
                          <td className="px-3 py-3 min-w-[90px]">
                            <div className="flex items-center gap-1.5">
                              <div className="w-12 h-1.5 rounded-full bg-surface-800">
                                <div className={cn('h-full rounded-full', memPct > 85 ? 'bg-danger' : memPct > 70 ? 'bg-warning' : 'bg-purple-500')} style={{ width: `${memPct}%` }} />
                              </div>
                              <span className="text-2xs tabular-nums text-surface-400">{memPct > 0 ? `${memPct}%` : '—'}</span>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <span className={cn('text-2xs px-2 py-0.5 rounded-full border font-semibold whitespace-nowrap',
                              c.status === 'healthy'  ? 'bg-success/10 text-success border-success/20' :
                              c.status === 'degraded' ? 'bg-warning/10 text-warning border-warning/20' :
                              c.status === 'critical' ? 'bg-danger/10 text-danger border-danger/20 animate-pulse' :
                              'bg-surface-700 text-surface-500 border-surface-600',
                            )}>{c.status}</span>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-1.5">
                              <svg width="30" height="30" viewBox="0 0 30 30" className="flex-shrink-0">
                                <circle cx="15" cy="15" r="11" fill="none" stroke="#1a1f2e" strokeWidth="3.5" />
                                <circle cx="15" cy="15" r="11" fill="none" stroke={scoreRing} strokeWidth="3.5"
                                  strokeDasharray={`${(score / 100 * 69.12).toFixed(1)} 69.12`}
                                  strokeLinecap="round"
                                  transform="rotate(-90 15 15)" />
                                <text x="15" y="19" textAnchor="middle" fontSize="8" fill={scoreRing} fontWeight="bold" fontFamily="ui-monospace,monospace">{score}</text>
                              </svg>
                              <span className={cn('text-2xs font-semibold', scoreCls)}>{score >= 80 ? 'Good' : score >= 60 ? 'Fair' : 'Poor'}</span>
                            </div>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            {connected
                              ? <span className="text-2xs text-success flex items-center gap-1"><Wifi className="w-3 h-3" /> live</span>
                              : <span className="text-2xs text-surface-600">{probedAgo ?? '—'}</span>
                            }
                          </td>
                          <td className="px-3 py-3" onClick={e => e.stopPropagation()}>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => setCliCluster(c)}
                                title="Open kubectl workbench"
                                aria-label={`Open kubectl workbench for ${c.name}`}
                                className="w-6 h-6 flex items-center justify-center rounded-lg hover:bg-brand-500/10 text-surface-500 hover:text-brand-400 transition-colors"
                              >
                                <TerminalSquare className="w-3.5 h-3.5" />
                              </button>
                              {!connected && (
                                <>
                                  <button
                                    onClick={() => handleReprobeCluster(c.id)}
                                    disabled={probingCluster === c.id}
                                    title="Re-probe cluster"
                                    className="w-6 h-6 flex items-center justify-center rounded-lg hover:bg-brand-500/10 text-surface-500 hover:text-brand-400 transition-colors disabled:opacity-40"
                                  >
                                    {probingCluster === c.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                                  </button>
                                  <button onClick={() => handleRemoveCluster(c.id)} title="Remove cluster" className="w-6 h-6 flex items-center justify-center rounded-lg hover:bg-danger/10 text-surface-500 hover:text-danger transition-colors"><Trash2 className="w-3 h-3" /></button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                        {/* Expanded details row */}
                        {expanded && (
                          <tr className="border-b border-surface-800/50 bg-surface-950/60">
                            <td colSpan={14} className="px-6 py-3">
                              <div className="grid grid-cols-3 gap-4 text-2xs">
                                <div>
                                  <p className="text-surface-500 font-semibold uppercase tracking-wider mb-1.5">Connection</p>
                                  <div className="space-y-1 font-mono">
                                    {c.k8sUrl  && <p className="text-surface-400 truncate" title={c.k8sUrl}><span className="text-surface-600">k8s </span>{c.k8sUrl}</p>}
                                    {c.promUrl && <p className="text-surface-400 truncate" title={c.promUrl}><span className="text-surface-600">prom </span>{c.promUrl}</p>}
                                    {!c.k8sUrl && <p className="text-surface-600 italic">Live cluster — kubectl proxy</p>}
                                  </div>
                                </div>
                                <div>
                                  <p className="text-surface-500 font-semibold uppercase tracking-wider mb-1.5">Resources</p>
                                  <div className="space-y-1">
                                    <p className="text-surface-400">CPU: <span className="text-surface-200">{c.cpuUsed.toFixed(1)} / {c.cpuCapacity} cores</span></p>
                                    <p className="text-surface-400">Mem: <span className="text-surface-200">{c.memoryUsed.toFixed(2)} / {c.memoryCapacity.toFixed(2)} GiB</span></p>
                                    <p className="text-surface-400">Namespaces: <span className="text-surface-200">{c.namespaceCount}</span></p>
                                  </div>
                                </div>
                                <div>
                                  <p className="text-surface-500 font-semibold uppercase tracking-wider mb-1.5">Metadata</p>
                                  <div className="space-y-1">
                                    {(c as any).environment && <p className="text-surface-400">Env: <span className="text-surface-200">{(c as any).environment}</span></p>}
                                    {(c as any).description && <p className="text-surface-400 truncate">{(c as any).description}</p>}
                                    {c.lastProbed && <p className="text-surface-400">Last probed: <span className="text-surface-200">{timeAgo(c.lastProbed)}</span></p>}
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {/* Aggregate footer */}
              <div className="px-4 py-2.5 bg-surface-950 border-t border-surface-800 flex items-center gap-6 text-2xs text-surface-500">
                <span>Total: <span className="text-surface-300 font-semibold">{fleetClusters.reduce((a, c) => a + c.nodeCount, 0)} nodes</span></span>
                <span><span className="text-surface-300 font-semibold">{fleetClusters.reduce((a, c) => a + c.podCount, 0).toLocaleString()}</span> pods</span>
                <span><span className="text-surface-300 font-semibold">{fleetClusters.reduce((a, c) => a + (c.namespaceCount || 0), 0)}</span> namespaces</span>
                <span><span className={cn('font-semibold', fleetClusters.filter(c => c.status === 'degraded' || c.status === 'critical').length > 0 ? 'text-warning' : 'text-success')}>{fleetClusters.filter(c => c.status === 'degraded' || c.status === 'critical').length}</span> clusters degraded</span>
                {(() => {
                  const scores = fleetClusters.map(c => {
                    const cp = c.cpuCapacity    > 0 ? Math.round(c.cpuUsed    / c.cpuCapacity    * 100) : 0
                    const mp = c.memoryCapacity > 0 ? Math.round(c.memoryUsed / c.memoryCapacity * 100) : 0
                    let s = 100
                    if      (c.status === 'critical') s -= 30
                    else if (c.status === 'degraded') s -= 15
                    else if (c.status === 'unknown')  s -= 5
                    if (cp > 90) s -= 20; else if (cp > 75) s -= 10
                    if (mp > 90) s -= 20; else if (mp > 75) s -= 10
                    return Math.max(0, s)
                  })
                  const avg = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
                  const avgCls = avg >= 80 ? 'text-success' : avg >= 60 ? 'text-warning' : 'text-danger'
                  return <span>Fleet health: <span className={cn('font-semibold tabular-nums', avgCls)}>{avg}/100</span></span>
                })()}
                <span className="ml-auto text-surface-600 italic">Counts and usage shown are from the last probe of each cluster. Re-probe in Settings → Clusters to refresh.</span>
              </div>
            </div>

            {/* Active cluster header */}
            <div className="flex items-center gap-3 px-1">
              <Server className="w-4 h-4 text-brand-400" />
              <span className="text-sm font-semibold text-white">Active Cluster:</span>
              <span className="font-mono text-brand-300 text-sm">{clusterMeta.name}</span>
              <LiveDot live />
              <span className="text-2xs text-surface-500 ml-1">Live telemetry below</span>
            </div>

            {/* Main cluster card */}
            <div className="max-w-xl">
              <div className="rounded-2xl bg-surface-900 border border-surface-800 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      {clusterMeta.name}
                      {(nodesLive || clusterMetaLive) && <LiveDot live />}
                    </h3>
                    <p className="text-2xs text-surface-500 mt-0.5">
                      {clusterMeta.provider} · {clusterMeta.region} · k8s {clusterMeta.version}
                    </p>
                  </div>
                  <StatusDot status={clusterStatus} />
                </div>

                {/* Stats grid */}
                <div className="grid grid-cols-4 gap-2 text-center">
                  {([
                    ['Nodes',   String(nodesData.nodes.length || '—')],
                    ['Pods',    String(totalPods || '—')],
                    ['Running', String(runningPods)],
                    ['NS',      String(clusterMeta.namespaceCount || '—')],
                  ] as [string, string][]).map(([l, v]) => (
                    <div key={l} className="bg-surface-800 rounded-xl py-2">
                      <div className="text-sm font-bold text-white">{v}</div>
                      <div className="text-2xs text-surface-500">{l}</div>
                    </div>
                  ))}
                </div>

                {/* Resource utilization */}
                <div className="space-y-2">
                  {([
                    ['CPU',    clusterCpuUsed,   clusterCpuCores,   'cores', 'bg-brand-500'],
                    ['Memory', clusterMemUsedGi, clusterMemTotalGi, 'GiB',   'bg-purple-500'],
                  ] as [string, number, number, string, string][]).map(([label, used, total, unit, color]) => {
                    const pct = total > 0 ? (used / total) * 100 : 0
                    return (
                      <div key={label}>
                        <div className="flex justify-between text-2xs mb-1">
                          <span className="text-surface-500">{label}</span>
                          <span className="text-surface-400">{used.toFixed(label === 'Memory' ? 2 : 1)} / {total.toFixed(label === 'Memory' ? 2 : 1)} {unit} ({Math.round(pct)}%)</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-surface-800">
                          <div className={cn('h-full rounded-full transition-all', pct > 85 ? 'bg-danger' : pct > 70 ? 'bg-warning' : color)} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* Per-node breakdown */}
            <div className="grid grid-cols-3 gap-3">
              {(nodesData.nodes as any[]).map(n => {
                const cpuPct = n.cpuCapacity > 0 ? Math.round((n.cpuUsed / n.cpuCapacity) * 100) : 0
                const memPct = n.memoryCapacity > 0 ? Math.round((n.memoryUsed / n.memoryCapacity) * 100) : 0
                return (
                  <div key={n.name} className="rounded-2xl bg-surface-900 border border-surface-800 p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className={cn('w-2 h-2 rounded-full flex-shrink-0', n.status === 'Ready' ? 'bg-success' : 'bg-danger')} />
                        <span className="text-xs font-mono text-white truncate">{n.name.replace(`${activeCluster?.name ?? ''}-`, '')}</span>
                      </div>
                      <span className={cn('text-2xs px-1.5 py-0.5 rounded-full border font-medium',
                        n.role === 'control-plane' ? 'bg-purple-500/10 text-purple-400 border-purple-500/20' : 'bg-brand-500/10 text-brand-400 border-brand-500/20'
                      )}>{n.role === 'control-plane' ? 'cp' : 'worker'}</span>
                    </div>
                    <div className="space-y-1.5">
                      {[['CPU', cpuPct, 'bg-brand-500'], ['Mem', memPct, 'bg-purple-500']].map(([lbl, pct, col]) => (
                        <div key={String(lbl)}>
                          <div className="flex justify-between text-2xs mb-0.5">
                            <span className="text-surface-500">{lbl}</span>
                            <span className="text-surface-400">{pct}%</span>
                          </div>
                          <div className="h-1 rounded-full bg-surface-800">
                            <div className={cn('h-full rounded-full', Number(pct) > 85 ? 'bg-danger' : Number(pct) > 70 ? 'bg-warning' : String(col))} style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="text-2xs text-surface-600">{n.kubeletVersion ?? '—'}</div>
                  </div>
                )
              })}
            </div>

            {/* ── API Server Metrics ── */}
            <div className="rounded-2xl bg-surface-900 border border-surface-800 p-4">
              <div className="flex items-center gap-2 mb-3">
                <Server className="w-4 h-4 text-brand-400" />
                <span className="text-sm font-semibold text-white">API Server</span>
                <span className="text-2xs text-surface-500 ml-1">5-min window</span>
                {diagData.apiServer.requestRatePerSec === null && (
                  <span className="ml-auto text-2xs text-surface-600 italic">Requires Prometheus</span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-3">
                {([
                  {
                    label: 'Request Rate',
                    val: diagData.apiServer.requestRatePerSec,
                    fmt: (v: number) => `${v.toFixed(2)}/s`,
                    color: (v: number) => v > 200 ? 'text-danger' : v > 100 ? 'text-warning' : 'text-success',
                    sub: 'req/s',
                  },
                  {
                    label: 'P99 Latency',
                    val: diagData.apiServer.p99LatencyMs,
                    fmt: (v: number) => `${v.toFixed(1)} ms`,
                    color: (v: number) => v > 500 ? 'text-danger' : v > 100 ? 'text-warning' : 'text-success',
                    sub: 'milliseconds',
                  },
                  {
                    label: 'Error Rate',
                    val: diagData.apiServer.errorRatePct,
                    fmt: (v: number) => `${v.toFixed(2)}%`,
                    color: (v: number) => v > 5 ? 'text-danger' : v > 1 ? 'text-warning' : 'text-success',
                    sub: '5xx responses',
                  },
                ] as any[]).map(kpi => (
                  <div key={kpi.label} className="bg-surface-800 rounded-xl px-4 py-3">
                    <div className="text-2xs text-surface-500 mb-1">{kpi.label}</div>
                    <div className={cn('text-xl font-bold tabular-nums', kpi.val !== null ? kpi.color(kpi.val) : 'text-surface-600')}>
                      {kpi.val !== null ? kpi.fmt(kpi.val) : '—'}
                    </div>
                    <div className="text-2xs text-surface-600 mt-0.5">{kpi.sub}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* ── Control Plane Health + Add-on Checklist ── */}
            <div className="grid grid-cols-2 gap-4">

              {/* Component statuses (etcd, scheduler, controller-manager) */}
              <div className="rounded-2xl bg-surface-900 border border-surface-800 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Activity className="w-4 h-4 text-purple-400" />
                  <span className="text-sm font-semibold text-white">Control Plane Components</span>
                </div>
                <div className="space-y-2">
                  {diagData.components.length === 0 && (
                    <div className="flex items-center gap-2 rounded-xl bg-surface-800 px-3 py-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-surface-600 flex-shrink-0" />
                      <span className="text-xs text-surface-500 italic">componentstatuses API not available (K8s ≥1.19)</span>
                    </div>
                  )}
                  {diagData.components.map((c: { name: string; healthy: boolean; message: string }) => (
                    <div key={c.name} className="flex items-center justify-between rounded-xl bg-surface-800 px-3 py-2">
                      <span className="text-xs font-mono text-surface-300">{c.name}</span>
                      <div className="flex items-center gap-1.5">
                        {c.healthy
                          ? <span className="text-2xs px-2 py-0.5 rounded-full bg-success/10 text-success border border-success/20 font-semibold">Healthy</span>
                          : <span className="text-2xs px-2 py-0.5 rounded-full bg-danger/10 text-danger border border-danger/20 font-semibold animate-pulse">Unhealthy</span>
                        }
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Add-on checklist */}
              <div className="rounded-2xl bg-surface-900 border border-surface-800 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <CheckCircle2 className="w-4 h-4 text-brand-400" />
                  <span className="text-sm font-semibold text-white">Add-on Health</span>
                  {diagData.addons.filter((a: any) => a.found && !a.ready).length > 0 && (
                    <span className="ml-auto text-2xs px-1.5 py-0.5 rounded-full bg-danger/10 text-danger border border-danger/20 font-semibold">
                      {diagData.addons.filter((a: any) => a.found && !a.ready).length} not ready
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {diagData.addons.map((a: { key: string; label: string; found: boolean; ready: boolean; podName: string | null }) => (
                    <div key={a.key} className={cn('flex items-center gap-2 rounded-xl px-3 py-2',
                      a.found && a.ready  ? 'bg-success/5 border border-success/15' :
                      a.found && !a.ready ? 'bg-warning/5 border border-warning/15' :
                      'bg-surface-800 border border-surface-700',
                    )}>
                      <div className={cn('w-1.5 h-1.5 rounded-full flex-shrink-0',
                        a.found && a.ready ? 'bg-success' : a.found ? 'bg-warning' : 'bg-surface-600',
                      )} />
                      <span className={cn('text-xs', a.found ? 'text-surface-200' : 'text-surface-500')}>{a.label}</span>
                      {!a.found && <span className="ml-auto text-2xs text-surface-600">not found</span>}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* ── Node Version Skew ── */}
            <div className={cn('rounded-2xl bg-surface-900 border p-4', diagData.versionSkew ? 'border-warning' : 'border-surface-800')}>
              <div className="flex items-center gap-2 mb-3">
                <GitBranch className="w-4 h-4 text-amber-400" />
                <span className="text-sm font-semibold text-white">Node Version Skew</span>
                {diagData.versionSkew
                  ? <span className="ml-2 text-2xs px-2 py-0.5 rounded-full bg-warning/10 text-warning border border-warning/30 font-semibold animate-pulse">SKEW DETECTED</span>
                  : <span className="ml-2 text-2xs px-2 py-0.5 rounded-full bg-success/10 text-success border border-success/20 font-semibold">No Skew</span>
                }
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-surface-800">
                    {['Node', 'Kubelet Version', 'Kernel', 'OS Image'].map(h => (
                      <th key={h} className="px-3 py-1.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {diagData.nodeVersions.length === 0 && (
                    <tr><td colSpan={4} className="px-3 py-4 text-center text-surface-600 italic text-xs">Loading…</td></tr>
                  )}
                  {diagData.nodeVersions.map((n: { node: string; kubeletVersion: string; kernelVersion: string; osImage: string }) => {
                    // Find the highest semver among all nodes to identify outdated ones
                    const parseKv = (v: string) => { const m = v.match(/(\d+)\.(\d+)/); return m ? parseInt(m[1])*1000+parseInt(m[2]) : 0 }
                    const maxKv = Math.max(...diagData.nodeVersions.map((x: any) => parseKv(x.kubeletVersion)))
                    const isLatest = parseKv(n.kubeletVersion) === maxKv
                    return (
                      <tr key={n.node} className="border-b border-surface-800/40 hover:bg-surface-800/30">
                        <td className="px-3 py-2 font-mono text-white text-xs">{n.node.replace(`${activeCluster?.name ?? ''}-`, '')}</td>
                        <td className={cn('px-3 py-2 font-mono text-xs font-semibold', isLatest ? 'text-success' : 'text-warning')}>
                          {n.kubeletVersion}
                        </td>
                        <td className="px-3 py-2 font-mono text-surface-500 text-xs">{n.kernelVersion}</td>
                        <td className="px-3 py-2 text-surface-400 text-xs">{n.osImage}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* ── Scheduler Queue Depth ── */}
            <div className="rounded-2xl bg-surface-900 border border-surface-800 p-4">
              <div className="flex items-center gap-2 mb-3">
                <Layers className="w-4 h-4 text-brand-400" />
                <span className="text-sm font-semibold text-white">Scheduler Queue</span>
                <span className="text-2xs text-surface-500 ml-1">pending pods by queue</span>
                {(diagData.schedulerPending.unschedulable > 0 || diagData.schedulerPending.gated > 0) && (
                  <span className="ml-auto text-2xs px-2 py-0.5 rounded-full bg-warning/10 text-warning border border-warning/30 font-semibold animate-pulse">
                    {diagData.schedulerPending.unschedulable + diagData.schedulerPending.gated} blocked
                  </span>
                )}
              </div>
              {diagData.apiServer.requestRatePerSec === null && diagData.apiServer.p99LatencyMs === null && (
                <p className="text-2xs text-surface-600 italic mb-2">Requires Prometheus — values below may show 0 if unavailable</p>
              )}
              <div className="grid grid-cols-4 gap-3">
                {([
                  { label: 'Active',        val: diagData.schedulerPending.active,        color: 'text-brand-400',   bg: 'bg-brand-500/10',   border: 'border-brand-500/20'   },
                  { label: 'Backoff',       val: diagData.schedulerPending.backoff,       color: 'text-amber-400',   bg: 'bg-amber-500/10',   border: 'border-amber-500/20'   },
                  { label: 'Gated',         val: diagData.schedulerPending.gated,         color: 'text-purple-400',  bg: 'bg-purple-500/10',  border: 'border-purple-500/20'  },
                  { label: 'Unschedulable', val: diagData.schedulerPending.unschedulable, color: diagData.schedulerPending.unschedulable > 0 ? 'text-danger' : 'text-surface-400', bg: diagData.schedulerPending.unschedulable > 0 ? 'bg-danger/10' : 'bg-surface-800', border: diagData.schedulerPending.unschedulable > 0 ? 'border-danger/30' : 'border-surface-700' },
                ] as any[]).map(q => (
                  <div key={q.label} className={cn('rounded-xl border px-3 py-3 text-center', q.bg, q.border)}>
                    <div className={cn('text-2xl font-bold tabular-nums', q.color)}>{q.val}</div>
                    <div className="text-2xs text-surface-500 mt-0.5">{q.label}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* ── Node Conditions (pressure / unavailable) ── */}
            {(diagData.nodeConditions.length > 0 || diagData.nodeTaints.length > 0) && (
              <div className={cn('rounded-2xl bg-surface-900 border p-4', diagData.nodeConditions.length > 0 ? 'border-danger/40' : 'border-surface-800')}>
                <div className="flex items-center gap-2 mb-3">
                  <AlertTriangle className="w-4 h-4 text-danger" />
                  <span className="text-sm font-semibold text-white">Node Conditions</span>
                  {diagData.nodeConditions.length > 0 && (
                    <span className="ml-1 text-2xs px-2 py-0.5 rounded-full bg-danger/10 text-danger border border-danger/20 font-semibold">
                      {diagData.nodeConditions.length} active
                    </span>
                  )}
                </div>
                {diagData.nodeConditions.length > 0 && (
                  <div className="space-y-2 mb-3">
                    {diagData.nodeConditions.map((nc: any, i: number) => (
                      <div key={i} className="flex items-start gap-3 rounded-xl bg-danger/5 border border-danger/15 px-3 py-2">
                        <span className="text-2xs font-mono text-surface-400 w-24 flex-shrink-0 truncate">{nc.node.replace(`${activeCluster?.name ?? ''}-`, '')}</span>
                        <span className="text-2xs font-semibold text-danger w-28 flex-shrink-0">{nc.condition}</span>
                        <span className="text-2xs text-surface-400 truncate">{nc.reason}{nc.message ? ` — ${nc.message}` : ''}</span>
                      </div>
                    ))}
                  </div>
                )}
                {diagData.nodeTaints.length > 0 && (
                  <>
                    <p className="text-2xs font-semibold text-surface-500 uppercase tracking-wider mb-2">Taints</p>
                    <div className="flex flex-wrap gap-2">
                      {diagData.nodeTaints.map((t: any, i: number) => (
                        <span key={i} className={cn('text-2xs px-2 py-0.5 rounded border font-mono',
                          t.effect === 'NoSchedule' ? 'bg-danger/10 border-danger/25 text-danger' :
                          t.effect === 'PreferNoSchedule' ? 'bg-warning/10 border-warning/25 text-warning' :
                          'bg-surface-800 border-surface-700 text-surface-400'
                        )} title={`${t.node}: ${t.key}=${t.value ?? ''}`}>
                          {t.node.replace(`${activeCluster?.name ?? ''}-`, '')}: {t.key}
                          <span className="text-surface-600 ml-1">:{t.effect}</span>
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ── Cluster Warning Events ── */}
            {diagData.events.length > 0 && (
              <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
                <div className="flex items-center gap-2 px-4 py-3 border-b border-surface-800">
                  <AlertTriangle className="w-4 h-4 text-warning" />
                  <span className="text-sm font-semibold text-white">Warning Events</span>
                  <span className="text-2xs text-surface-500 ml-1">{diagData.events.length} recent</span>
                  <button onClick={() => refreshDiag()} className="ml-auto w-6 h-6 flex items-center justify-center rounded-lg hover:bg-surface-700 text-surface-500 hover:text-white transition-colors" title="Refresh events">
                    <RefreshCw className="w-3 h-3" />
                  </button>
                </div>
                <div className="divide-y divide-surface-800/40 max-h-72 overflow-y-auto">
                  {diagData.events.map((ev: any, i: number) => (
                    <div key={i} className="px-4 py-2.5 hover:bg-surface-800/30 grid grid-cols-[auto_1fr_auto] gap-3 items-start">
                      <div className="min-w-0">
                        <span className="text-2xs font-semibold text-warning bg-warning/10 border border-warning/20 px-1.5 py-0.5 rounded">{ev.reason}</span>
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs text-surface-300 truncate">{ev.message}</p>
                        <p className="text-2xs text-surface-600 mt-0.5 font-mono">{ev.kind}/{ev.name}{ev.namespace ? ` · ${ev.namespace}` : ''}</p>
                      </div>
                      <div className="text-right flex-shrink-0">
                        {ev.count > 1 && <span className="text-2xs text-surface-500">×{ev.count}</span>}
                        {ev.lastTime && <p className="text-2xs text-surface-600 mt-0.5">{timeAgo(ev.lastTime)}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

          </div>
        )}

        {/* ── WORKLOADS TAB ── */}
        {tab === 'Workloads' && (
          <div className="space-y-4">

            {/* Operation feedback toast */}
            {opToast && (
              <div className={cn('flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-semibold',
                opToast.ok ? 'bg-success/10 border-success/20 text-success' : 'bg-danger/10 border-danger/20 text-danger'
              )}>
                {opToast.ok ? <CheckCircle2 className="w-4 h-4 flex-shrink-0" /> : <AlertTriangle className="w-4 h-4 flex-shrink-0" />}
                {opToast.message}
              </div>
            )}

            {/* KPI strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: 'Deployments',  value: workloadsData.deployments.length,  sub: `${workloadsData.deployments.filter((d: K8sDeployment) => d.ready === d.desired && d.desired > 0).length} healthy${workloadsData.deployments.filter((d: K8sDeployment) => d.ready < d.desired && d.desired > 0).length > 0 ? ` · ${workloadsData.deployments.filter((d: K8sDeployment) => d.ready < d.desired && d.desired > 0).length} degraded` : ''}`,  color: workloadsData.deployments.some((d: K8sDeployment) => d.ready < d.desired && d.desired > 0) ? 'text-warning' : 'text-brand-400' },
                { label: 'StatefulSets', value: workloadsData.statefulsets.length, sub: `${workloadsData.statefulsets.filter((s: K8sStatefulSet) => s.ready === s.desired && s.desired > 0).length} healthy${workloadsData.statefulsets.filter((s: K8sStatefulSet) => s.ready < s.desired && s.desired > 0).length > 0 ? ` · ${workloadsData.statefulsets.filter((s: K8sStatefulSet) => s.ready < s.desired && s.desired > 0).length} degraded` : ''}`, color: workloadsData.statefulsets.some((s: K8sStatefulSet) => s.ready < s.desired && s.desired > 0) ? 'text-warning' : 'text-purple-400' },
                { label: 'DaemonSets',   value: workloadsData.daemonsets.length,   sub: `${workloadsData.daemonsets.filter((d: K8sDaemonSet) => d.ready === d.desired && d.desired > 0).length} healthy${workloadsData.daemonsets.filter((d: K8sDaemonSet) => d.ready < d.desired && d.desired > 0).length > 0 ? ` · ${workloadsData.daemonsets.filter((d: K8sDaemonSet) => d.ready < d.desired && d.desired > 0).length} degraded` : ''}`,      color: workloadsData.daemonsets.some((d: K8sDaemonSet) => d.ready < d.desired && d.desired > 0) ? 'text-warning' : 'text-amber-400' },
                { label: 'HPAs',         value: workloadsData.hpas.length,         sub: `${workloadsData.hpas.filter((h: K8sHPA) => h.currentReplicas >= h.minReplicas).length} active${workloadsData.hpas.some((h: K8sHPA) => h.currentReplicas >= h.maxReplicas) ? ` · ${workloadsData.hpas.filter((h: K8sHPA) => h.currentReplicas >= h.maxReplicas).length} at max` : ''}`,                      color: workloadsData.hpas.some((h: K8sHPA) => h.currentReplicas >= h.maxReplicas) ? 'text-danger' : 'text-cyan-400' },
                { label: 'Jobs',         value: workloadsData.jobs.length,         sub: `${workloadsData.jobs.filter((j: K8sJob) => j.status === 'Running').length} running`,                                  color: 'text-green-400' },
                { label: 'CronJobs',     value: workloadsData.cronJobs.length,     sub: `${workloadsData.cronJobs.filter((c: K8sCronJob) => !c.suspended).length} active`,                                    color: 'text-surface-300' },
              ].map(k => (
                <div key={k.label} className="rounded-2xl bg-surface-900 border border-surface-800 px-4 py-3">
                  <div className={`text-2xl font-bold ${k.color}`}>{k.value}</div>
                  <div className="text-xs text-surface-500 mt-0.5">{k.label}</div>
                  <div className="text-2xs text-surface-600 mt-0.5">{k.sub}</div>
                </div>
              ))}
            </div>

            {/* Search + namespace filter bar */}
            <div className="flex items-center gap-3 px-1">
              <div className="relative flex-1 max-w-xs">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-surface-500 pointer-events-none" />
                <input value={wSearch} onChange={e => setWSearch(e.target.value)}
                  placeholder="Search workloads…"
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-surface-800 border border-surface-700 text-xs text-white placeholder-surface-500 focus:outline-none focus:border-brand-500" />
                {wSearch && <button onClick={() => setWSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-surface-500 hover:text-white"><X className="w-3 h-3" /></button>}
              </div>
              <div className="flex items-center gap-1.5">
                <button onClick={() => setWNsFilter(null)}
                  className={cn('px-2.5 py-1 rounded-lg text-2xs font-semibold border transition-all', !wNsFilter ? 'bg-brand-500/20 text-brand-300 border-brand-500/30' : 'bg-surface-800 text-surface-500 border-surface-700 hover:border-surface-600')}>
                  All
                </button>
                {workloadNamespaces.map(ns => (
                  <button key={ns} onClick={() => setWNsFilter(wNsFilter === ns ? null : ns)}
                    className={cn('px-2.5 py-1 rounded-lg text-2xs font-semibold border transition-all', wNsFilter === ns ? 'bg-brand-500/20 text-brand-300 border-brand-500/30' : 'bg-surface-800 text-surface-500 border-surface-700 hover:border-surface-600')}>
                    {ns}
                  </button>
                ))}
              </div>
            </div>

            {/* Deployments */}
            <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
                <span className="text-sm font-semibold text-white">Deployments
                  <span className="text-surface-500 font-normal text-2xs ml-1">
                    ({filteredDeploys.length}{filteredDeploys.length !== workloadsData.deployments.length ? ` of ${workloadsData.deployments.length}` : ''})
                  </span>
                </span>
                <div className="flex items-center gap-1.5">
                  {([null,'Healthy','Degraded','Rolling'] as const).map(s => (
                    <button key={String(s)} onClick={() => setWStatusFilter(wStatusFilter === s ? null : s)}
                      className={cn('px-2 py-0.5 rounded-md text-2xs font-semibold border transition-all',
                        wStatusFilter === s
                          ? s === 'Healthy'  ? 'bg-success/15 text-success border-success/30'
                          : s === 'Degraded' ? 'bg-warning/15 text-warning border-warning/30'
                          : s === 'Rolling'  ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                          :                   'bg-brand-500/20 text-brand-300 border-brand-500/30'
                          : 'bg-surface-800 text-surface-500 border-surface-700 hover:border-surface-600')}>
                      {s ?? 'All'}
                    </button>
                  ))}
                  <button
                    onClick={() => exportCSV(filteredDeploys.map(d => ({ name: d.name, namespace: d.namespace, ready: `${d.ready}/${d.desired}`, status: d.rollingOut ? 'Rolling' : d.ready === d.desired ? 'Healthy' : 'Degraded', image: d.image, cpu: fmtCpu(d.actualCpuCores), mem: fmtMem(d.actualMemBytes), age: d.createdAt })), 'deployments.csv')}
                    className="flex items-center gap-1 px-2 py-0.5 rounded-md text-2xs font-semibold border bg-surface-800 text-surface-500 border-surface-700 hover:border-surface-600 transition-all">
                    <Download className="w-3 h-3" /> CSV
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-surface-800 bg-surface-950">
                    {([['name','Name'],['namespace','Namespace'],['ready','Ready'],['status','Status'],['age','Age']] as [string,string][]).map(([col, label]) => (
                      <th key={col} onClick={() => { if (wSortCol === col) setWSortDir(d => d === 'asc' ? 'desc' : 'asc'); else { setWSortCol(col as any); setWSortDir('asc') } }}
                        className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider cursor-pointer hover:text-surface-300 select-none">
                        {label}<span className="ml-1 opacity-50">{wSortCol === col ? (wSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                      </th>
                    ))}
                    <th className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">Image</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDeploys.map((d: K8sDeployment) => {
                    const healthy  = d.ready === d.desired && d.desired > 0
                    const degraded = d.ready < d.desired
                    const depKey   = `${d.namespace}/${d.name}`
                    const isExpanded = expandedDeploy === depKey
                    const linkedHPA  = workloadsData.hpas.find((h: K8sHPA) => h.namespace === d.namespace && h.targetName === d.name)
                    const hist       = deployHistory[depKey]
                    const wevts      = wloadEvents[depKey]
                    const warnCount  = wevts?.length ?? 0
                    const cpuStr     = fmtCpu(d.actualCpuCores)
                    const memStr     = fmtMem(d.actualMemBytes)
                    // Rightsizing: sum requested resources across all containers
                    const totalCpuReq = (d.containers ?? []).reduce((acc, c) => { const v = parseCpu(c.cpuRequest); return v != null ? acc + v : acc }, 0)
                    const totalMemReq = (d.containers ?? []).reduce((acc, c) => { const v = parseMem(c.memRequest); return v != null ? acc + v : acc }, 0)
                    const cpuEffPct = d.actualCpuCores != null && totalCpuReq > 0 ? Math.round((d.actualCpuCores / totalCpuReq) * 100) : null
                    const memEffPct = d.actualMemBytes != null && totalMemReq > 0 ? Math.round((d.actualMemBytes / totalMemReq) * 100) : null
                    const effLabel = (pct: number) => pct < 20 ? 'Over-prov' : pct > 80 ? 'Hot' : 'OK'
                    const effColor = (pct: number) => pct < 20 ? 'text-amber-400' : pct > 80 ? 'text-danger' : 'text-success'
                    const effBarColor = (pct: number) => pct < 20 ? 'bg-amber-400' : pct > 80 ? 'bg-danger' : 'bg-success'
                    return (
                      <Fragment key={depKey}>
                        <tr onClick={() => setExpandedDeploy(isExpanded ? null : depKey)} className="border-b border-surface-800/50 hover:bg-surface-800/40 cursor-pointer">
                          <td className="px-4 py-2.5 font-mono text-white text-xs">
                            <div className="flex items-center gap-1.5">
                              {isExpanded ? <ChevronDown className="w-3 h-3 text-brand-400 flex-shrink-0" /> : <ChevronRight className="w-3 h-3 text-surface-500 flex-shrink-0" />}
                              {d.name}
                              {(d.containerCount ?? 1) > 1 && <span className="text-2xs px-1 py-0.5 rounded bg-surface-700 text-surface-400 font-semibold">{d.containerCount}</span>}
                              {d.helmRelease && <span className="text-2xs px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/20 font-semibold">Helm</span>}
                              {warnCount > 0 && <span className="text-2xs px-1.5 py-0.5 rounded bg-warning/10 text-warning border border-warning/20 font-semibold">{warnCount}⚠</span>}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-surface-400 text-xs">{d.namespace}</td>
                          <td className="px-4 py-2.5 text-xs tabular-nums">
                            <div className="flex flex-col gap-0.5">
                              <span className={healthy ? 'text-success font-semibold' : degraded ? 'text-warning font-semibold' : 'text-surface-500'}>{d.ready}/{d.desired}</span>
                              {d.rollingOut && (
                                <div className="w-24 h-1 rounded-full bg-surface-700 overflow-hidden">
                                  <div className="h-full bg-amber-400 animate-pulse rounded-full" style={{ width: `${Math.round(((d.updated ?? 0) / Math.max(d.desired, 1)) * 100)}%` }} />
                                </div>
                              )}
                              {(cpuStr !== '—' || memStr !== '—') && <span className="text-2xs text-surface-600 font-mono">{cpuStr} cpu · {memStr}</span>}
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-1">
                              <span className={cn('text-2xs px-2 py-0.5 rounded-full border font-semibold', d.rollingOut ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' : healthy ? 'bg-success/10 text-success border-success/20' : degraded ? 'bg-warning/10 text-warning border-warning/20' : 'bg-surface-700/50 text-surface-500 border-surface-700')}>
                                {d.rollingOut ? 'Rolling' : healthy ? 'Healthy' : degraded ? 'Degraded' : 'Unavailable'}
                              </span>
                              {linkedHPA && <span className="text-2xs px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/20 font-semibold">HPA</span>}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-surface-500">
                            {(() => { const ago = Math.round((Date.now() - new Date(d.createdAt).getTime()) / 60000); return ago < 60 ? `${ago}m` : ago < 1440 ? `${Math.round(ago/60)}h` : `${Math.round(ago/1440)}d` })()}
                          </td>
                          <td className="px-4 py-2.5 text-2xs max-w-[280px]">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-surface-500 truncate" title={d.image}>{d.image.split('/').pop()}</span>
                              {(() => {
                                const wl = costData.byWorkload.find(w => w.namespace === d.namespace && w.name === d.name)
                                if (!wl || wl.costPerMo === 0) return null
                                return <span className="flex-shrink-0 text-2xs px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-semibold" title={`~${wl.costPerMo}/mo (${wl.cpuCores} cores, ${wl.memGiB} GiB)`}>${wl.costPerMo.toFixed(2)}/mo</span>
                              })()}
                            </div>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-surface-950">
                            <td colSpan={6} className="px-6 py-4 border-b border-surface-700">
                              {/* Actions */}
                              <div className="flex items-center gap-2 pb-3 border-b border-surface-800 mb-4">
                                <button onClick={e => { e.stopPropagation(); setScaleTarget(d) }}
                                  className="flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-brand-400 bg-brand-500/10 hover:bg-brand-500/20 rounded-lg border border-brand-500/20 transition-all">
                                  <Layers className="w-3 h-3" /> Scale
                                </button>
                                <button onClick={e => { e.stopPropagation(); handleRestartDeploy(d) }} disabled={restartingDeploy === d.name}
                                  className="flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 rounded-lg border border-amber-500/20 transition-all disabled:opacity-40">
                                  <RotateCcw className={cn('w-3 h-3', restartingDeploy === d.name && 'animate-spin')} />
                                  {restartingDeploy === d.name ? 'Restarting…' : 'Restart'}
                                </button>
                                <button onClick={e => { e.stopPropagation(); setYamlTarget({ kind: 'Deployment', namespace: d.namespace, name: d.name }) }}
                                  className="flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-surface-400 bg-surface-800 hover:bg-surface-700 rounded-lg border border-surface-700 transition-all">
                                  <FileCode2 className="w-3 h-3" /> YAML
                                </button>
                                <button onClick={e => { e.stopPropagation(); setDescribeTarget({ kind: 'Deployment', namespace: d.namespace, name: d.name }) }}
                                  className="flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 rounded-lg border border-amber-500/20 transition-all">
                                  <FileSearch className="w-3 h-3" /> Describe
                                </button>
                                <button onClick={e => { e.stopPropagation(); handleDeleteDeploy(d) }} disabled={deletingDeploy === depKey}
                                  className="ml-auto flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-danger bg-danger/10 hover:bg-danger/20 rounded-lg border border-danger/20 transition-all disabled:opacity-40">
                                  <Trash2 className="w-3 h-3" /> Delete
                                </button>
                              </div>
                              <div className="grid grid-cols-2 gap-6">
                                {/* Left: meta + conditions + HPA */}
                                <div className="space-y-3">
                                  <div className="flex flex-wrap items-center gap-3 text-2xs">
                                    <span className="text-surface-500">Strategy</span>
                                    <span className="bg-surface-800 px-2 py-0.5 rounded font-mono text-surface-300">{d.strategy ?? 'RollingUpdate'}</span>
                                    {d.helmRelease && (
                                      <span className="text-surface-500">Helm: <span className="text-purple-300 font-mono">{d.helmRelease}</span>
                                        {d.helmChart && <span className="ml-1 text-surface-600">({d.helmChart})</span>}
                                      </span>
                                    )}
                                  </div>
                                  {/* Resource usage + efficiency */}
                                  {(cpuStr !== '—' || memStr !== '—') && (
                                    <div className="bg-surface-800/60 rounded-lg px-3 py-2.5 space-y-2">
                                      <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider">Live Usage &amp; Efficiency</p>
                                      {/* CPU row */}
                                      {cpuStr !== '—' && (
                                        <div className="space-y-0.5">
                                          <div className="flex items-center justify-between text-2xs">
                                            <span className="text-surface-500">CPU</span>
                                            <div className="flex items-center gap-2">
                                              <span className="font-mono text-cyan-300">{cpuStr}</span>
                                              {totalCpuReq > 0 && <span className="text-surface-600">/ {fmtCpu(totalCpuReq)} req</span>}
                                              {cpuEffPct != null && <span className={cn('font-semibold', effColor(cpuEffPct))}>{cpuEffPct}% — {effLabel(cpuEffPct)}</span>}
                                            </div>
                                          </div>
                                          {cpuEffPct != null && (
                                            <div className="w-full h-1 rounded-full bg-surface-700 overflow-hidden">
                                              <div className={cn('h-full rounded-full transition-all', effBarColor(cpuEffPct))} style={{ width: `${Math.min(100, cpuEffPct)}%` }} />
                                            </div>
                                          )}
                                        </div>
                                      )}
                                      {/* Mem row */}
                                      {memStr !== '—' && (
                                        <div className="space-y-0.5">
                                          <div className="flex items-center justify-between text-2xs">
                                            <span className="text-surface-500">Mem</span>
                                            <div className="flex items-center gap-2">
                                              <span className="font-mono text-cyan-300">{memStr}</span>
                                              {totalMemReq > 0 && <span className="text-surface-600">/ {fmtMem(totalMemReq)} req</span>}
                                              {memEffPct != null && <span className={cn('font-semibold', effColor(memEffPct))}>{memEffPct}% — {effLabel(memEffPct)}</span>}
                                            </div>
                                          </div>
                                          {memEffPct != null && (
                                            <div className="w-full h-1 rounded-full bg-surface-700 overflow-hidden">
                                              <div className={cn('h-full rounded-full transition-all', effBarColor(memEffPct))} style={{ width: `${Math.min(100, memEffPct)}%` }} />
                                            </div>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                  {(d.conditions ?? []).length > 0 && (
                                    <div>
                                      <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-1.5">Conditions</p>
                                      <div className="space-y-1">
                                        {(d.conditions ?? []).map((c, i) => (
                                          <div key={i} className="flex items-center gap-2 text-2xs">
                                            <span className={cn('w-1.5 h-1.5 rounded-full flex-shrink-0', c.status === 'True' ? 'bg-success' : 'bg-warning')} />
                                            <span className="text-surface-300 font-semibold">{c.type}</span>
                                            {c.reason && <span className="text-surface-500">{c.reason}</span>}
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  {Object.keys(d.selector ?? {}).length > 0 && (
                                    <div>
                                      <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-1.5">Selector</p>
                                      <div className="flex flex-wrap gap-1">
                                        {Object.entries(d.selector ?? {}).map(([k, v]) => (
                                          <span key={k} className="bg-surface-800 rounded px-1.5 py-0.5 font-mono text-2xs text-brand-300">{k}={v}</span>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  {linkedHPA && (
                                    <div>
                                      <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-1.5">Autoscaler (HPA)</p>
                                      <div className="bg-surface-800 rounded-lg px-3 py-2 space-y-1.5">
                                        <div className="flex items-center gap-4 text-2xs">
                                          <span className="text-surface-500">Range</span>
                                          <span className="font-mono text-cyan-300">{linkedHPA.minReplicas}–{linkedHPA.maxReplicas}</span>
                                          <span className="text-surface-500">Current</span>
                                          <span className="font-mono text-white">{linkedHPA.currentReplicas} / desired {linkedHPA.desiredReplicas}</span>
                                        </div>
                                        {linkedHPA.metrics.map((m: any, mi: number) => (
                                          <div key={mi} className="flex items-center gap-2 text-2xs">
                                            <span className="text-surface-500 capitalize w-12">{m.resourceName ?? m.type}</span>
                                            {m.currentAverageUtilization != null && (
                                              <>
                                                <div className="w-20 h-1.5 rounded-full bg-surface-700 overflow-hidden">
                                                  <div className={cn('h-full rounded-full', (m.currentAverageUtilization ?? 0) > 80 ? 'bg-danger' : (m.currentAverageUtilization ?? 0) > 60 ? 'bg-warning' : 'bg-success')}
                                                    style={{ width: `${Math.min(100, m.currentAverageUtilization ?? 0)}%` }} />
                                                </div>
                                                <span className="text-white">{m.currentAverageUtilization}%</span>
                                                <span className="text-surface-500">/ {m.targetAverageUtilization}%</span>
                                              </>
                                            )}
                                            {m.currentAverageUtilization == null && m.currentAverageValue && (
                                              <span className="text-white font-mono">{m.currentAverageValue} / {m.targetAverageValue}</span>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  {/* Warning events */}
                                  {(loadingWEvents === depKey || wloadEvents[depKey] !== undefined) && (
                                    <div>
                                      <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-1.5">Warning Events</p>
                                      {loadingWEvents === depKey
                                        ? <div className="text-2xs text-surface-500 animate-pulse">Loading…</div>
                                        : (wevts ?? []).length === 0
                                        ? <p className="text-2xs text-surface-600 italic">No warning events</p>
                                        : <div className="space-y-1">
                                            {(wevts ?? []).map((ev: any, ei: number) => (
                                              <div key={ei} className="bg-warning/5 border border-warning/15 rounded px-2 py-1.5 text-2xs space-y-0.5">
                                                <div className="flex items-center justify-between">
                                                  <span className="font-semibold text-warning">{ev.reason}</span>
                                                  <span className="text-surface-600">×{ev.count}</span>
                                                </div>
                                                <div className="text-surface-400 leading-relaxed line-clamp-2">{ev.message}</div>
                                              </div>
                                            ))}
                                          </div>
                                      }
                                    </div>
                                  )}
                                </div>
                                {/* Dependency map for this deployment */}
                                {(() => {
                                  const depEntry = depMapData.workloads.find(w => w.namespace === d.namespace && w.name === d.name)
                                  if (!depEntry || (depEntry.deps.secrets.length + depEntry.deps.configmaps.length + depEntry.deps.pvcs.length) === 0) return null
                                  return (
                                    <div>
                                      <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-1.5">Dependency Map</p>
                                      <div className="bg-surface-800 rounded-lg px-3 py-2 space-y-1.5">
                                        {depEntry.deps.configmaps.length > 0 && (
                                          <div className="flex flex-wrap gap-1 items-center">
                                            <span className="text-2xs text-surface-500 w-16 flex-shrink-0">ConfigMaps</span>
                                            {depEntry.deps.configmaps.map(cm => <span key={cm} className="text-2xs font-mono bg-brand-500/10 text-brand-400 px-1.5 py-0.5 rounded border border-brand-500/20">{cm}</span>)}
                                          </div>
                                        )}
                                        {depEntry.deps.secrets.length > 0 && (
                                          <div className="flex flex-wrap gap-1 items-center">
                                            <span className="text-2xs text-surface-500 w-16 flex-shrink-0">Secrets</span>
                                            {depEntry.deps.secrets.map(s => <span key={s} className="text-2xs font-mono bg-warning/10 text-warning px-1.5 py-0.5 rounded border border-warning/20">{s}</span>)}
                                          </div>
                                        )}
                                        {depEntry.deps.pvcs.length > 0 && (
                                          <div className="flex flex-wrap gap-1 items-center">
                                            <span className="text-2xs text-surface-500 w-16 flex-shrink-0">PVCs</span>
                                            {depEntry.deps.pvcs.map(p => <span key={p} className="text-2xs font-mono bg-purple-500/10 text-purple-400 px-1.5 py-0.5 rounded border border-purple-500/20">{p}</span>)}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  )
                                })()}
                                {/* Right: containers + rollout history */}
                                <div className="space-y-3">
                                  {(d.containers ?? []).length > 0 && (
                                    <div>
                                      <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-1.5">
                                        Pod Template Containers {(d.containers ?? []).length > 1 && <span className="text-brand-400">({(d.containers ?? []).length})</span>}
                                      </p>
                                      <div className="space-y-2">
                                        {(d.containers ?? []).map((c, i) => (
                                          <div key={i} className="bg-surface-800 rounded-lg px-3 py-2 space-y-1">
                                            <div className="flex items-center justify-between">
                                              <span className="text-2xs font-mono font-semibold text-white">{c.name}</span>
                                              <span className="text-2xs font-mono text-surface-500 truncate max-w-[200px]" title={c.image}>{c.image.split('/').pop()}</span>
                                            </div>
                                            <div className="flex gap-3 text-2xs text-surface-500">
                                              <span>CPU: <span className="font-mono text-surface-300">{c.cpuRequest ?? '-'}/{c.cpuLimit ?? '-'}</span></span>
                                              <span>Mem: <span className="font-mono text-surface-300">{c.memRequest ?? '-'}/{c.memLimit ?? '-'}</span></span>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  {/* Rollout history */}
                                  <div>
                                    <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-1.5">Rollout History</p>
                                    {loadingHistory === depKey
                                      ? <div className="text-2xs text-surface-500 animate-pulse">Loading…</div>
                                      : hist && hist.length > 0
                                      ? <div className="rounded-lg border border-surface-700 overflow-hidden">
                                          <table className="w-full text-2xs">
                                            <thead><tr className="bg-surface-800 border-b border-surface-700">
                                              <th className="px-3 py-1.5 text-left font-semibold text-surface-400">Rev</th>
                                              <th className="px-3 py-1.5 text-left font-semibold text-surface-400">Image</th>
                                              <th className="px-3 py-1.5 text-left font-semibold text-surface-400">Age</th>
                                              <th className="px-3 py-1.5 text-left font-semibold text-surface-400"></th>
                                            </tr></thead>
                                            <tbody>
                                              {hist.map((rev: any) => {
                                                const ago = Math.round((Date.now() - new Date(rev.createdAt).getTime()) / 60000)
                                                const ageStr = ago < 60 ? `${ago}m` : ago < 1440 ? `${Math.round(ago/60)}h` : `${Math.round(ago/1440)}d`
                                                return (
                                                  <tr key={rev.revision} className={cn('border-b border-surface-800/60', rev.current && 'bg-brand-500/5')}>
                                                    <td className="px-3 py-1.5 font-mono text-surface-300">r{rev.revision}{rev.current && <span className="ml-1 text-brand-400">(current)</span>}</td>
                                                    <td className="px-3 py-1.5 font-mono text-surface-400 max-w-[160px] truncate" title={rev.image}>{rev.imageTag}</td>
                                                    <td className="px-3 py-1.5 text-surface-500">{ageStr}</td>
                                                    <td className="px-3 py-1.5">
                                                      {!rev.current && (
                                                        <button onClick={e => { e.stopPropagation(); handleRollback(d, rev.rsName) }}
                                                          disabled={rollingBack === depKey}
                                                          className="flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 border border-amber-500/20 font-semibold transition-all disabled:opacity-40">
                                                          <RotateCcw className="w-2.5 h-2.5" /> Rollback
                                                        </button>
                                                      )}
                                                    </td>
                                                  </tr>
                                                )
                                              })}
                                            </tbody>
                                          </table>
                                        </div>
                                      : <div className="text-2xs text-surface-600">No history available</div>
                                    }
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                  {filteredDeploys.length === 0 && (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-surface-600 text-sm">No deployments match the current filter</td></tr>
                  )}
                </tbody>
              </table>
              </div>
            </div>

            {/* HPAs */}
            {workloadsData.hpas.length > 0 && (() => {
              const filteredHPAs = (workloadsData.hpas as K8sHPA[]).filter(h =>
                (!wNsFilter || h.namespace === wNsFilter) &&
                (!wSearch   || h.name.toLowerCase().includes(wSearch.toLowerCase()) || h.targetName.toLowerCase().includes(wSearch.toLowerCase()))
              )
              if (filteredHPAs.length === 0) return null
              return (<>
              {filteredHPAs.some(h => h.currentReplicas >= h.maxReplicas) && (
                <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-danger/5 border border-danger/20 text-xs">
                  <AlertTriangle className="w-4 h-4 text-danger flex-shrink-0" />
                  <span className="font-semibold text-white">{filteredHPAs.filter(h => h.currentReplicas >= h.maxReplicas).length} HPA{filteredHPAs.filter(h => h.currentReplicas >= h.maxReplicas).length > 1 ? 's' : ''} at maximum replicas</span>
                  <span className="text-danger/80">— scaling is blocked; increase maxReplicas or reduce load</span>
                </div>
              )}
              <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800">
                  <span className="text-sm font-semibold text-white">Horizontal Pod Autoscalers <span className="text-surface-500 font-normal text-2xs">({filteredHPAs.length}{filteredHPAs.length !== workloadsData.hpas.length ? `/${workloadsData.hpas.length}` : ''})</span></span>
                </div>
                <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-surface-800 bg-surface-950">
                      {['Target', 'Namespace', 'Min/Max', 'Current/Desired', 'Metrics', 'Last Scale'].map(h => (
                        <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHPAs.map((h: K8sHPA) => {
                      const atMax = h.currentReplicas >= h.maxReplicas
                      const lastScale = h.lastScaleTime ? (() => {
                        const ago = Math.round((Date.now() - new Date(h.lastScaleTime!).getTime()) / 60000)
                        return ago < 60 ? `${ago}m ago` : ago < 1440 ? `${Math.round(ago/60)}h ago` : `${Math.round(ago/1440)}d ago`
                      })() : 'Never'
                      return (
                        <tr key={`${h.namespace}/${h.name}`} className="border-b border-surface-800/50 hover:bg-surface-800/40">
                          <td className="px-4 py-2.5">
                            <div className="text-xs font-mono text-white">{h.targetName}</div>
                            <div className="text-2xs text-surface-500">{h.targetKind}</div>
                          </td>
                          <td className="px-4 py-2.5 text-surface-400 text-xs">{h.namespace}</td>
                          <td className="px-4 py-2.5 text-xs font-mono text-surface-300 tabular-nums">{h.minReplicas} / {h.maxReplicas}</td>
                          <td className="px-4 py-2.5">
                            <span className={cn('text-xs font-mono font-semibold tabular-nums', atMax ? 'text-danger' : 'text-cyan-300')}>
                              {h.currentReplicas} / {h.desiredReplicas}
                            </span>
                            {atMax && <span className="ml-1 text-2xs text-danger">(at max)</span>}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="space-y-1">
                              {h.metrics.map((m: any, mi: number) => (
                                <div key={mi} className="flex items-center gap-2 text-2xs">
                                  <span className="text-surface-500 capitalize w-10 shrink-0">{m.resourceName ?? m.type}</span>
                                  {m.currentAverageUtilization != null ? (
                                    <>
                                      <div className="w-14 h-1.5 rounded-full bg-surface-700 overflow-hidden">
                                        <div className={cn('h-full rounded-full', (m.currentAverageUtilization ?? 0) > 80 ? 'bg-danger' : (m.currentAverageUtilization ?? 0) > 60 ? 'bg-warning' : 'bg-success')}
                                          style={{ width: `${Math.min(100, m.currentAverageUtilization ?? 0)}%` }} />
                                      </div>
                                      <span className="text-surface-300 tabular-nums">{m.currentAverageUtilization}%</span>
                                      <span className="text-surface-600">/{m.targetAverageUtilization}%</span>
                                    </>
                                  ) : m.currentAverageValue ? (
                                    <span className="font-mono text-surface-300">{m.currentAverageValue} / {m.targetAverageValue}</span>
                                  ) : <span className="text-surface-600">—</span>}
                                </div>
                              ))}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-surface-500">{lastScale}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                </div>
              </div>
              </>)
            })()}

            {/* StatefulSets + DaemonSets side by side */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">StatefulSets <span className="text-surface-500 font-normal text-2xs">({filteredSTS.length}{filteredSTS.length !== workloadsData.statefulsets.length ? `/${workloadsData.statefulsets.length}` : ''})</span></span>
                  <button onClick={() => exportCSV(filteredSTS.map(s => ({ name: s.name, namespace: s.namespace, ready: `${s.ready}/${s.desired}`, cpu: fmtCpu(s.actualCpuCores), mem: fmtMem(s.actualMemBytes) })), 'statefulsets.csv')}
                    className="flex items-center gap-1 px-2 py-0.5 rounded-md text-2xs font-semibold border bg-surface-800 text-surface-500 border-surface-700 hover:border-surface-600">
                    <Download className="w-3 h-3" /> CSV
                  </button>
                </div>
                <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-surface-800 bg-surface-950">
                      {([['name','Name'],['namespace','Namespace'],['ready','Ready']] as [string,string][]).map(([col, label]) => (
                        <th key={col} onClick={() => { if (wStsSortCol === col) setWStsSortDir(d => d === 'asc' ? 'desc' : 'asc'); else { setWStsSortCol(col as any); setWStsSortDir('asc') } }}
                          className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider cursor-pointer hover:text-surface-300 select-none">
                          {label}<span className="ml-1 opacity-50">{wStsSortCol === col ? (wStsSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                        </th>
                      ))}
                      {['Image', ''].map(h => (
                        <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSTS.map((s: K8sStatefulSet) => {
                      const healthy  = s.ready === s.desired && s.desired > 0
                      const stsKey   = `${s.namespace}/${s.name}`
                      const isExpSts = expandedSTS === stsKey
                      const stsEvKey = `sts:${stsKey}`
                      const stsEvts  = wloadEvents[stsEvKey]
                      const stsCpu   = fmtCpu(s.actualCpuCores)
                      const stsMem   = fmtMem(s.actualMemBytes)
                      return (
                        <Fragment key={stsKey}>
                          <tr onClick={() => setExpandedSTS(isExpSts ? null : stsKey)} className="border-b border-surface-800/50 hover:bg-surface-800/40 cursor-pointer">
                            <td className="px-4 py-2.5 font-mono text-white text-xs">
                              <div className="flex items-center gap-1.5">
                                {isExpSts ? <ChevronDown className="w-3 h-3 text-purple-400 flex-shrink-0" /> : <ChevronRight className="w-3 h-3 text-surface-500 flex-shrink-0" />}
                                {s.name}
                                {s.helmRelease && <span className="text-2xs px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/20 font-semibold">Helm</span>}
                                {(stsEvts?.length ?? 0) > 0 && <span className="text-2xs px-1.5 py-0.5 rounded bg-warning/10 text-warning border border-warning/20 font-semibold">{stsEvts!.length}⚠</span>}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-surface-400 text-xs">{s.namespace}</td>
                            <td className="px-4 py-2.5">
                              <div className="flex flex-col gap-0.5">
                                <span className={cn('text-xs font-semibold tabular-nums', healthy ? 'text-success' : 'text-warning')}>{s.ready}/{s.desired}</span>
                                {s.rollingOut && (
                                  <div className="w-20 h-1 rounded-full bg-surface-700 overflow-hidden">
                                    <div className="h-full bg-purple-400 animate-pulse rounded-full" style={{ width: `${Math.round((s.ready / Math.max(s.desired, 1)) * 100)}%` }} />
                                  </div>
                                )}
                                {(stsCpu !== '—' || stsMem !== '—') && <span className="text-2xs text-surface-600 font-mono">{stsCpu} cpu · {stsMem}</span>}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-surface-500 text-2xs truncate max-w-[140px]" title={s.image}>{s.image.split('/').pop()}</td>
                            <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                              <div className="flex items-center gap-1">
                                <button onClick={() => setDescribeTarget({ kind: 'StatefulSet', namespace: s.namespace, name: s.name })} className="p-1.5 rounded-lg text-surface-600 hover:text-amber-400 hover:bg-amber-400/10 transition-all" title="Describe"><FileSearch className="w-3.5 h-3.5" /></button>
                                <button onClick={() => setYamlTarget({ kind: 'StatefulSet', namespace: s.namespace, name: s.name })} className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="YAML"><FileCode2 className="w-3.5 h-3.5" /></button>
                              </div>
                            </td>
                          </tr>
                          {isExpSts && (
                            <tr className="bg-surface-950">
                              <td colSpan={5} className="px-4 py-3 border-b border-surface-700">
                                <div className="flex items-center gap-2 mb-2">
                                  <button onClick={e => { e.stopPropagation(); setScaleStsTarget(s) }}
                                    className="flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-brand-400 bg-brand-500/10 hover:bg-brand-500/20 rounded-lg border border-brand-500/20 transition-all">
                                    <Layers className="w-3 h-3" /> Scale
                                  </button>
                                  <button onClick={e => { e.stopPropagation(); handleRestartSts(s) }} disabled={restartingSts === stsKey}
                                    className="flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 rounded-lg border border-amber-500/20 transition-all disabled:opacity-40">
                                    <RotateCcw className={cn('w-3 h-3', restartingSts === stsKey && 'animate-spin')} />
                                    {restartingSts === stsKey ? 'Restarting…' : 'Restart'}
                                  </button>
                                  <button onClick={e => { e.stopPropagation(); setDescribeTarget({ kind: 'StatefulSet', namespace: s.namespace, name: s.name }) }}
                                    className="flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 rounded-lg border border-amber-500/20 transition-all">
                                    <FileSearch className="w-3 h-3" /> Describe
                                  </button>
                                  <button onClick={e => { e.stopPropagation(); setYamlTarget({ kind: 'StatefulSet', namespace: s.namespace, name: s.name }) }}
                                    className="flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-surface-400 bg-surface-800 hover:bg-surface-700 rounded-lg border border-surface-700 transition-all">
                                    <FileCode2 className="w-3 h-3" /> YAML
                                  </button>
                                  <button onClick={e => { e.stopPropagation(); handleDeleteSTS(s) }} disabled={deletingSTS === stsKey}
                                    className="ml-auto flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-danger bg-danger/10 hover:bg-danger/20 rounded-lg border border-danger/20 transition-all disabled:opacity-40">
                                    <Trash2 className="w-3 h-3" /> Delete
                                  </button>
                                </div>
                                <div className="flex gap-4 text-2xs text-surface-500 mb-2">
                                  <span>Update: <span className="text-surface-300 font-mono">{s.updateStrategy ?? 'RollingUpdate'}</span></span>
                                  <span>Pod Mgmt: <span className="text-surface-300 font-mono">{s.podManagementPolicy ?? 'OrderedReady'}</span></span>
                                  {(s.volumeClaimTemplates ?? 0) > 0 && <span>PVCs/pod: <span className="text-surface-300">{s.volumeClaimTemplates}</span></span>}
                                  {s.currentRevision && <span>Rev: <span className="font-mono text-purple-300">{s.currentRevision}</span>{s.updateRevision && s.updateRevision !== s.currentRevision && <span className="text-warning ml-1">→ {s.updateRevision}</span>}</span>}
                                </div>
                                {(stsCpu !== '—' || stsMem !== '—') && (
                                  <div className="bg-surface-800/60 rounded-lg px-3 py-2 mb-2">
                                    <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-1">Live Usage</p>
                                    <div className="flex gap-4 text-2xs">
                                      {stsCpu !== '—' && <span className="text-surface-500">CPU <span className="font-mono text-purple-300">{stsCpu}</span></span>}
                                      {stsMem !== '—' && <span className="text-surface-500">Mem <span className="font-mono text-purple-300">{stsMem}</span></span>}
                                    </div>
                                  </div>
                                )}
                                {(s.containers ?? []).length > 0 && (
                                  <div className="mb-2">
                                    <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-1.5">Pod Template Containers</p>
                                    <div className="space-y-1.5">
                                      {(s.containers ?? []).map((c, ci) => (
                                        <div key={ci} className="bg-surface-800 rounded-lg px-3 py-2 flex items-center justify-between gap-3">
                                          <span className="text-2xs font-mono font-semibold text-white">{c.name}</span>
                                          <span className="text-2xs font-mono text-surface-500 truncate" title={c.image}>{c.image.split('/').pop()}</span>
                                          <div className="flex gap-3 text-2xs text-surface-500 ml-auto flex-shrink-0">
                                            <span>CPU: <span className="font-mono text-surface-300">{c.cpuRequest ?? '-'}/{c.cpuLimit ?? '-'}</span></span>
                                            <span>Mem: <span className="font-mono text-surface-300">{c.memRequest ?? '-'}/{c.memLimit ?? '-'}</span></span>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                                {(loadingWEvents === stsEvKey || wloadEvents[stsEvKey] !== undefined) && (
                                  <div>
                                    <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-1">Warning Events</p>
                                    {loadingWEvents === stsEvKey
                                      ? <div className="text-2xs text-surface-500 animate-pulse">Loading…</div>
                                      : (stsEvts ?? []).length === 0
                                      ? <p className="text-2xs text-surface-600 italic">No warning events</p>
                                      : <div className="space-y-1">
                                          {(stsEvts ?? []).map((ev: any, ei: number) => (
                                            <div key={ei} className="bg-warning/5 border border-warning/15 rounded px-2 py-1.5 text-2xs space-y-0.5">
                                              <div className="flex items-center justify-between">
                                                <span className="font-semibold text-warning">{ev.reason}</span>
                                                <span className="text-surface-600">×{ev.count}</span>
                                              </div>
                                              <div className="text-surface-400 leading-relaxed line-clamp-2">{ev.message}</div>
                                            </div>
                                          ))}
                                        </div>
                                    }
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                    {filteredSTS.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-surface-600 text-sm">None</td></tr>}
                  </tbody>
                </table>
                </div>
              </div>

              {/* DaemonSets */}
              <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">DaemonSets <span className="text-surface-500 font-normal text-2xs">({filteredDS.length}{filteredDS.length !== workloadsData.daemonsets.length ? `/${workloadsData.daemonsets.length}` : ''})</span></span>
                  <button onClick={() => exportCSV(filteredDS.map(ds => ({ name: ds.name, namespace: ds.namespace, ready: `${ds.ready}/${ds.desired}`, unavailable: ds.unavailable ?? 0, cpu: fmtCpu(ds.actualCpuCores), mem: fmtMem(ds.actualMemBytes) })), 'daemonsets.csv')}
                    className="flex items-center gap-1 px-2 py-0.5 rounded-md text-2xs font-semibold border bg-surface-800 text-surface-500 border-surface-700 hover:border-surface-600">
                    <Download className="w-3 h-3" /> CSV
                  </button>
                </div>
                <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-surface-800 bg-surface-950">
                      {([['name','Name'],['namespace','Namespace'],['ready','Ready/Desired']] as [string,string][]).map(([col, label]) => (
                        <th key={col} onClick={() => { if (wDsSortCol === col) setWDsSortDir(d => d === 'asc' ? 'desc' : 'asc'); else { setWDsSortCol(col as any); setWDsSortDir('asc') } }}
                          className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider cursor-pointer hover:text-surface-300 select-none">
                          {label}<span className="ml-1 opacity-50">{wDsSortCol === col ? (wDsSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                        </th>
                      ))}
                      {['Image', ''].map(h => (
                        <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDS.map((ds: K8sDaemonSet) => {
                      const healthy = ds.ready === ds.desired
                      const dsKey   = `${ds.namespace}/${ds.name}`
                      const isExpDS = expandedDS === dsKey
                      const dsEvKey = `ds:${dsKey}`
                      const dsEvts  = wloadEvents[dsEvKey]
                      const dsCpu   = fmtCpu(ds.actualCpuCores)
                      const dsMem   = fmtMem(ds.actualMemBytes)
                      return (
                        <Fragment key={dsKey}>
                          <tr onClick={() => setExpandedDS(isExpDS ? null : dsKey)} className="border-b border-surface-800/50 hover:bg-surface-800/40 cursor-pointer">
                            <td className="px-4 py-2.5 font-mono text-white text-xs">
                              <div className="flex items-center gap-1.5">
                                {isExpDS ? <ChevronDown className="w-3 h-3 text-amber-400 flex-shrink-0" /> : <ChevronRight className="w-3 h-3 text-surface-500 flex-shrink-0" />}
                                {ds.name}
                                {(ds.misscheduled ?? 0) > 0 && <span className="text-2xs px-1.5 py-0.5 rounded bg-warning/10 text-warning border border-warning/20 font-semibold">{ds.misscheduled} mis</span>}
                                {(dsEvts?.length ?? 0) > 0 && <span className="text-2xs px-1.5 py-0.5 rounded bg-warning/10 text-warning border border-warning/20 font-semibold">{dsEvts!.length}⚠</span>}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-surface-400 text-xs">{ds.namespace}</td>
                            <td className="px-4 py-2.5">
                              <div className="flex flex-col gap-0.5">
                                <span className={cn('text-xs font-semibold tabular-nums', healthy ? 'text-success' : 'text-warning')}>{ds.ready}/{ds.desired}</span>
                                {(dsCpu !== '—' || dsMem !== '—') && <span className="text-2xs text-surface-600 font-mono">{dsCpu} cpu · {dsMem}</span>}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-surface-500 text-2xs truncate max-w-[140px]" title={ds.image}>{ds.image.split('/').pop()}</td>
                            <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                              <div className="flex items-center gap-1">
                                <button onClick={() => setDescribeTarget({ kind: 'DaemonSet', namespace: ds.namespace, name: ds.name })} className="p-1.5 rounded-lg text-surface-600 hover:text-amber-400 hover:bg-amber-400/10 transition-all" title="Describe"><FileSearch className="w-3.5 h-3.5" /></button>
                                <button onClick={() => setYamlTarget({ kind: 'DaemonSet', namespace: ds.namespace, name: ds.name })} className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="YAML"><FileCode2 className="w-3.5 h-3.5" /></button>
                              </div>
                            </td>
                          </tr>
                          {isExpDS && (
                            <tr className="bg-surface-950">
                              <td colSpan={5} className="px-4 py-3 border-b border-surface-700 space-y-2">
                                <div className="flex items-center gap-2 mb-1">
                                  <button onClick={e => { e.stopPropagation(); handleRestartDS(ds) }} disabled={restartingDS === dsKey}
                                    className="flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 rounded-lg border border-amber-500/20 transition-all disabled:opacity-40">
                                    <RotateCcw className={cn('w-3 h-3', restartingDS === dsKey && 'animate-spin')} />
                                    {restartingDS === dsKey ? 'Restarting…' : 'Restart'}
                                  </button>
                                  <button onClick={e => { e.stopPropagation(); setDescribeTarget({ kind: 'DaemonSet', namespace: ds.namespace, name: ds.name }) }}
                                    className="flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 rounded-lg border border-amber-500/20 transition-all">
                                    <FileSearch className="w-3 h-3" /> Describe
                                  </button>
                                  <button onClick={e => { e.stopPropagation(); setYamlTarget({ kind: 'DaemonSet', namespace: ds.namespace, name: ds.name }) }}
                                    className="flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-surface-400 bg-surface-800 hover:bg-surface-700 rounded-lg border border-surface-700 transition-all">
                                    <FileCode2 className="w-3 h-3" /> YAML
                                  </button>
                                  <button onClick={e => { e.stopPropagation(); handleDeleteDS(ds) }} disabled={deletingDS === dsKey}
                                    className="ml-auto flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-danger bg-danger/10 hover:bg-danger/20 rounded-lg border border-danger/20 transition-all disabled:opacity-40">
                                    <Trash2 className="w-3 h-3" /> Delete
                                  </button>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                  {[
                                    { label: 'Desired',      value: ds.desired,          color: 'text-surface-300' },
                                    { label: 'Ready',        value: ds.ready,            color: healthy ? 'text-success' : 'text-warning' },
                                    { label: 'Unavailable',  value: ds.unavailable ?? 0, color: (ds.unavailable ?? 0) > 0 ? 'text-danger' : 'text-surface-500' },
                                    { label: 'Misscheduled', value: ds.misscheduled ?? 0, color: (ds.misscheduled ?? 0) > 0 ? 'text-warning' : 'text-surface-500' },
                                  ].map(stat => (
                                    <div key={stat.label} className="bg-surface-800 rounded-lg px-2 py-1.5 text-center">
                                      <div className={`text-sm font-bold ${stat.color}`}>{stat.value}</div>
                                      <div className="text-2xs text-surface-600">{stat.label}</div>
                                    </div>
                                  ))}
                                </div>
                                <div className="flex gap-4 text-2xs text-surface-500 pt-1">
                                  <span>Update: <span className="text-surface-300 font-mono">{ds.updateStrategy ?? 'RollingUpdate'}</span></span>
                                </div>
                                {(dsCpu !== '—' || dsMem !== '—') && (
                                  <div className="bg-surface-800/60 rounded-lg px-3 py-2 mt-1">
                                    <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-1">Live Usage</p>
                                    <div className="flex gap-4 text-2xs">
                                      {dsCpu !== '—' && <span className="text-surface-500">CPU <span className="font-mono text-amber-300">{dsCpu}</span></span>}
                                      {dsMem !== '—' && <span className="text-surface-500">Mem <span className="font-mono text-amber-300">{dsMem}</span></span>}
                                    </div>
                                  </div>
                                )}
                                {(ds.conditions ?? []).length > 0 && (
                                  <div className="space-y-1 pt-1">
                                    {(ds.conditions ?? []).map((c, i) => (
                                      <div key={i} className="flex items-center gap-2 text-2xs">
                                        <span className={cn('w-1.5 h-1.5 rounded-full', c.status === 'True' ? 'bg-success' : 'bg-warning')} />
                                        <span className="text-surface-300 font-semibold">{c.type}</span>
                                        {c.reason && <span className="text-surface-500">{c.reason}</span>}
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {(loadingWEvents === dsEvKey || wloadEvents[dsEvKey] !== undefined) && (
                                  <div className="pt-1">
                                    <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-1">Warning Events</p>
                                    {loadingWEvents === dsEvKey
                                      ? <div className="text-2xs text-surface-500 animate-pulse">Loading…</div>
                                      : (dsEvts ?? []).length === 0
                                      ? <p className="text-2xs text-surface-600 italic">No warning events</p>
                                      : <div className="space-y-1">
                                          {(dsEvts ?? []).map((ev: any, ei: number) => (
                                            <div key={ei} className="bg-warning/5 border border-warning/15 rounded px-2 py-1.5 text-2xs space-y-0.5">
                                              <div className="flex items-center justify-between">
                                                <span className="font-semibold text-warning">{ev.reason}</span>
                                                <span className="text-surface-600">×{ev.count}</span>
                                              </div>
                                              <div className="text-surface-400 leading-relaxed line-clamp-2">{ev.message}</div>
                                            </div>
                                          ))}
                                        </div>
                                    }
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                    {filteredDS.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-surface-600 text-sm">None</td></tr>}
                  </tbody>
                </table>
                </div>
              </div>
            </div>

            {/* Jobs */}
            {workloadsData.jobs.length > 0 && (() => {
              const filteredJobs = (workloadsData.jobs as K8sJob[]).filter(j =>
                (!wNsFilter || j.namespace === wNsFilter) &&
                (!wSearch   || j.name.toLowerCase().includes(wSearch.toLowerCase()))
              )
              if (filteredJobs.length === 0) return null
              return (
              <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800">
                  <span className="text-sm font-semibold text-white">Jobs <span className="text-surface-500 font-normal text-2xs">({filteredJobs.length}{filteredJobs.length !== workloadsData.jobs.length ? `/${workloadsData.jobs.length}` : ''})</span></span>
                </div>
                <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-surface-800 bg-surface-950">
                      {['Name', 'Namespace', 'Status', 'Succeeded/Failed', 'Duration', ''].map(h => (
                        <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredJobs.map((j: K8sJob) => {
                      const statusColor: Record<string, string> = {
                        Complete: 'bg-success/10 text-success border-success/20',
                        Failed:   'bg-danger/10 text-danger border-danger/20',
                        Running:  'bg-amber-500/10 text-amber-400 border-amber-500/20',
                      }
                      const durStr = j.durationSec != null
                        ? j.durationSec < 60 ? `${j.durationSec}s` : j.durationSec < 3600 ? `${Math.round(j.durationSec/60)}m` : `${Math.round(j.durationSec/3600)}h`
                        : '—'
                      const jKey = `${j.namespace}/${j.name}`
                      return (
                        <tr key={jKey} className="border-b border-surface-800/50 hover:bg-surface-800/40">
                          <td className="px-4 py-2.5 font-mono text-white text-xs">
                            {j.name}
                            {j.ownerName && <div className="text-2xs text-surface-500">from {j.ownerName}</div>}
                          </td>
                          <td className="px-4 py-2.5 text-surface-400 text-xs">{j.namespace}</td>
                          <td className="px-4 py-2.5">
                            <span className={cn('text-2xs px-2 py-0.5 rounded-full border font-semibold', statusColor[j.status] ?? statusColor.Running)}>{j.status}</span>
                          </td>
                          <td className="px-4 py-2.5 text-xs font-mono tabular-nums">
                            <span className="text-success">{j.succeeded}</span><span className="text-surface-600"> / </span><span className="text-danger">{j.failed}</span>
                            <span className="text-surface-500 ml-1">of {j.completions}</span>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-surface-400 tabular-nums">{durStr}</td>
                          <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                            <div className="flex items-center gap-1">
                              <button onClick={() => {
                                const jobPod = allPods.find(p => p.name.startsWith(j.name + '-') && p.namespace === j.namespace)
                                setLogTarget({ pod: jobPod?.name ?? j.name, namespace: j.namespace })
                              }}
                                className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="Logs">
                                <ScrollText className="w-3.5 h-3.5" />
                              </button>
                              {(j.status === 'Complete' || j.status === 'Failed') && (
                                <button onClick={() => handleDeleteJob(j)} disabled={deletingJob === jKey}
                                  className="p-1.5 rounded-lg text-surface-600 hover:text-danger hover:bg-danger/10 transition-all disabled:opacity-40" title="Delete">
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                </div>
              </div>
              )
            })()}

            {/* CronJobs */}
            {workloadsData.cronJobs.length > 0 && (() => {
              const filteredCronJobs = (workloadsData.cronJobs as K8sCronJob[]).filter(c =>
                (!wNsFilter || c.namespace === wNsFilter) &&
                (!wSearch   || c.name.toLowerCase().includes(wSearch.toLowerCase()))
              )
              if (filteredCronJobs.length === 0) return null
              return (
              <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800">
                  <span className="text-sm font-semibold text-white">CronJobs <span className="text-surface-500 font-normal text-2xs">({filteredCronJobs.length}{filteredCronJobs.length !== workloadsData.cronJobs.length ? `/${workloadsData.cronJobs.length}` : ''})</span></span>
                </div>
                <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-surface-800 bg-surface-950">
                      {['Name', 'Namespace', 'Schedule', 'Last Run', 'Active', 'Status', ''].map(h => (
                        <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCronJobs.map((c: K8sCronJob) => {
                      const lastRun = c.lastSchedule ? (() => {
                        const ago = Math.round((Date.now() - new Date(c.lastSchedule!).getTime()) / 60000)
                        return ago < 60 ? `${ago}m ago` : ago < 1440 ? `${Math.round(ago/60)}h ago` : `${Math.round(ago/1440)}d ago`
                      })() : 'Never'
                      const cronKey  = `${c.namespace}/${c.name}`
                      const isExpCron = expandedCron === cronKey
                      const createdAgo = (() => {
                        const ago = Math.round((Date.now() - new Date(c.createdAt).getTime()) / 86400000)
                        return ago === 0 ? 'today' : `${ago}d ago`
                      })()
                      return (
                        <Fragment key={cronKey}>
                          <tr onClick={() => setExpandedCron(isExpCron ? null : cronKey)} className="border-b border-surface-800/50 hover:bg-surface-800/40 cursor-pointer">
                            <td className="px-4 py-2.5 font-mono text-white text-xs">
                              <div className="flex items-center gap-1.5">
                                {isExpCron ? <ChevronDown className="w-3 h-3 text-surface-400 flex-shrink-0" /> : <ChevronRight className="w-3 h-3 text-surface-500 flex-shrink-0" />}
                                {c.name}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-surface-400 text-xs">{c.namespace}</td>
                            <td className="px-4 py-2.5 font-mono text-surface-400 text-xs">{c.schedule}</td>
                            <td className="px-4 py-2.5 text-surface-500 text-xs">{lastRun}</td>
                            <td className="px-4 py-2.5 text-xs tabular-nums">
                              {c.active > 0
                                ? <span className="text-amber-400 font-semibold">{c.active}</span>
                                : <span className="text-surface-600">0</span>}
                            </td>
                            <td className="px-4 py-2.5">
                              <span className={cn('text-2xs px-2 py-0.5 rounded-full border font-semibold', c.suspended ? 'bg-surface-700/50 text-surface-500 border-surface-700' : 'bg-success/10 text-success border-success/20')}>
                                {c.suspended ? 'Suspended' : 'Active'}
                              </span>
                            </td>
                            <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                              <div className="flex items-center gap-1">
                                <button onClick={() => handleTriggerCron(c)} disabled={triggeringCron === cronKey || c.suspended}
                                  className="flex items-center gap-1 px-2 py-1 rounded-lg text-2xs font-semibold text-green-400 bg-green-500/10 hover:bg-green-500/20 border border-green-500/20 transition-all disabled:opacity-40" title="Trigger now">
                                  <Plus className="w-3 h-3" />{triggeringCron === cronKey ? 'Triggering…' : 'Run'}
                                </button>
                                <button onClick={() => handleSuspendCron(c, !c.suspended)} disabled={suspendingCron === cronKey}
                                  className={cn('flex items-center gap-1 px-2 py-1 rounded-lg text-2xs font-semibold border transition-all disabled:opacity-40',
                                    c.suspended ? 'text-success bg-success/10 hover:bg-success/20 border-success/20' : 'text-warning bg-warning/10 hover:bg-warning/20 border-warning/20')}
                                  title={c.suspended ? 'Resume' : 'Suspend'}>
                                  {c.suspended ? <>{'▶'} Resume</> : <>{'⏸'} Suspend</>}
                                </button>
                              </div>
                            </td>
                          </tr>
                          {isExpCron && (
                            <tr className="bg-surface-950">
                              <td colSpan={7} className="px-6 py-3 border-b border-surface-700">
                                <div className="flex items-start gap-8 text-2xs">
                                  <div className="space-y-1.5">
                                    <div className="text-surface-500 uppercase tracking-wider font-semibold mb-1">Schedule</div>
                                    <div className="font-mono text-white bg-surface-800 px-2 py-1 rounded">{c.schedule}</div>
                                  </div>
                                  <div className="space-y-1.5">
                                    <div className="text-surface-500 uppercase tracking-wider font-semibold mb-1">Job Template</div>
                                    <div className="font-mono text-surface-300 truncate max-w-[200px]" title={c.image}>{c.image.split('/').pop()}</div>
                                  </div>
                                  <div className="space-y-1.5">
                                    <div className="text-surface-500 uppercase tracking-wider font-semibold mb-1">Concurrency</div>
                                    <span className={cn('px-2 py-0.5 rounded font-mono font-semibold',
                                      c.concurrencyPolicy === 'Forbid'  ? 'bg-warning/10 text-warning' :
                                      c.concurrencyPolicy === 'Replace' ? 'bg-danger/10 text-danger' :
                                      'bg-surface-800 text-surface-300')}>
                                      {c.concurrencyPolicy ?? 'Allow'}
                                    </span>
                                  </div>
                                  <div className="space-y-1.5">
                                    <div className="text-surface-500 uppercase tracking-wider font-semibold mb-1">Created</div>
                                    <div className="text-surface-400">{createdAgo}</div>
                                  </div>
                                  {c.active > 0 && (
                                    <div className="space-y-1.5">
                                      <div className="text-surface-500 uppercase tracking-wider font-semibold mb-1">Active Jobs</div>
                                      <span className="text-amber-400 font-semibold">{c.active} running</span>
                                    </div>
                                  )}
                                  <div className="ml-auto flex items-center gap-2">
                                    <button onClick={e => { e.stopPropagation(); setYamlTarget({ kind: 'CronJob', namespace: c.namespace, name: c.name }) }}
                                      className="flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-surface-400 bg-surface-800 hover:bg-surface-700 rounded-lg border border-surface-700 transition-all">
                                      <FileCode2 className="w-3 h-3" /> YAML
                                    </button>
                                    <button onClick={e => { e.stopPropagation(); setDescribeTarget({ kind: 'CronJob', namespace: c.namespace, name: c.name }) }}
                                      className="flex items-center gap-1.5 px-3 py-1.5 text-2xs font-semibold text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 rounded-lg border border-amber-500/20 transition-all">
                                      <FileSearch className="w-3 h-3" /> Describe
                                    </button>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
                </div>
              </div>
              )
            })()}

            {/* PodDisruptionBudgets */}
            {workloadsData.pdbs.length > 0 && (() => {
              const filteredPDBs = (workloadsData.pdbs as K8sPDB[]).filter(p =>
                (!wNsFilter || p.namespace === wNsFilter) &&
                (!wSearch   || p.name.toLowerCase().includes(wSearch.toLowerCase()))
              )
              if (filteredPDBs.length === 0) return null
              return (
              <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800">
                  <span className="text-sm font-semibold text-white">Pod Disruption Budgets <span className="text-surface-500 font-normal text-2xs">({filteredPDBs.length}{filteredPDBs.length !== workloadsData.pdbs.length ? `/${workloadsData.pdbs.length}` : ''})</span></span>
                </div>
                <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-surface-800 bg-surface-950">
                      {['Name', 'Namespace', 'Min Avail / Max Unavail', 'Healthy / Expected', 'Disruptions Allowed'].map(h => (
                        <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPDBs.map((p: K8sPDB) => {
                      const ok = p.disruptionsAllowed > 0
                      return (
                        <tr key={`${p.namespace}/${p.name}`} className="border-b border-surface-800/50 hover:bg-surface-800/40">
                          <td className="px-4 py-2.5 font-mono text-white text-xs">{p.name}</td>
                          <td className="px-4 py-2.5 text-surface-400 text-xs">{p.namespace}</td>
                          <td className="px-4 py-2.5 text-xs font-mono text-surface-300">
                            {p.minAvailable != null ? <span>min: {p.minAvailable}</span> : null}
                            {p.maxUnavailable != null ? <span>max-unavail: {p.maxUnavailable}</span> : null}
                          </td>
                          <td className="px-4 py-2.5 text-xs tabular-nums">
                            <span className={p.currentHealthy >= p.desiredHealthy ? 'text-success font-semibold' : 'text-warning font-semibold'}>
                              {p.currentHealthy}
                            </span>
                            <span className="text-surface-600"> / {p.expectedPods}</span>
                          </td>
                          <td className="px-4 py-2.5">
                            <span className={cn('text-sm font-bold tabular-nums', ok ? 'text-success' : 'text-danger')}>{p.disruptionsAllowed}</span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                </div>
              </div>
              )
            })()}

            {/* ConfigMaps */}
            {(() => {
              const filteredCMs = (workloadsData.configmaps as K8sConfigMap[]).filter(cm =>
                (!wNsFilter || cm.namespace === wNsFilter) &&
                (!wSearch   || cm.name.toLowerCase().includes(wSearch.toLowerCase()))
              )
              if (filteredCMs.length === 0) return null
              return (
            <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-surface-800">
                <span className="text-sm font-semibold text-white">ConfigMaps <span className="text-surface-500 font-normal text-2xs">({filteredCMs.length}{filteredCMs.length !== workloadsData.configmaps.length ? `/${workloadsData.configmaps.length}` : ''})</span></span>
              </div>
              <div className="overflow-x-auto overflow-y-auto max-h-[320px]">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10">
                    <tr className="border-b border-surface-800 bg-surface-950">
                      {['Name', 'Namespace', 'Keys', 'Age', ''].map(h => (
                        <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCMs.map((cm: K8sConfigMap) => {
                      const ago = Math.round((Date.now() - new Date(cm.createdAt).getTime()) / 60000)
                      const ageStr = ago < 60 ? `${ago}m` : ago < 1440 ? `${Math.round(ago/60)}h` : `${Math.round(ago/1440)}d`
                      return (
                        <tr key={`${cm.namespace}/${cm.name}`} className="border-b border-surface-800/50 hover:bg-surface-800/40">
                          <td className="px-4 py-2.5 font-mono text-white text-xs">{cm.name}</td>
                          <td className="px-4 py-2.5 text-surface-400 text-xs">{cm.namespace}</td>
                          <td className="px-4 py-2.5 text-surface-400 text-xs tabular-nums">{cm.keys}</td>
                          <td className="px-4 py-2.5 text-surface-600 text-xs">{ageStr}</td>
                          <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                            <div className="flex items-center gap-1">
                              <button onClick={() => setDescribeTarget({ kind: 'ConfigMap', namespace: cm.namespace, name: cm.name })} className="p-1.5 rounded-lg text-surface-600 hover:text-amber-400 hover:bg-amber-400/10 transition-all" title="Describe"><FileSearch className="w-3.5 h-3.5" /></button>
                              <button onClick={() => setYamlTarget({ kind: 'ConfigMap', namespace: cm.namespace, name: cm.name })} className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="YAML"><FileCode2 className="w-3.5 h-3.5" /></button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
              )
            })()}

          </div>
        )}

        {/* -- SERVICES TAB -- */}
        {tab === 'Services' && (() => {
          const svcNamespaces = Array.from(new Set((networkData.services as K8sService[]).map(s => s.namespace))).sort()
          const lbCount     = (networkData.services as K8sService[]).filter(s => s.type === 'LoadBalancer').length
          const zeroEpCount = (networkData.services as K8sService[]).filter(s => s.readyEndpoints === 0 && s.type !== 'ExternalName').length
          const expiredCerts  = (tlsCertsData.certs as TlsCert[]).filter(c => c.isExpired).length
          const expiringSoon  = (tlsCertsData.certs as TlsCert[]).filter(c => c.isExpiringSoon && !c.isExpired).length
          return (
          <div className="space-y-4">
          {/* KPI strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Services', value: (networkData.services as K8sService[]).length, sub: `${lbCount} LoadBalancer${lbCount !== 1 ? 's' : ''}`, color: 'text-brand-400', ok: true },
              { label: 'Ingresses', value: (ingressData.ingresses as K8sIngress[]).length, sub: `${(ingressData.ingresses as K8sIngress[]).filter(i => (i.tls ?? []).length > 0).length} with TLS`, color: 'text-purple-400', ok: true },
              { label: '0-Endpoint Svcs', value: zeroEpCount, sub: zeroEpCount === 0 ? 'all healthy' : 'no ready pods', color: zeroEpCount > 0 ? 'text-warning' : 'text-success', ok: zeroEpCount === 0 },
              { label: 'TLS Certs', value: (tlsCertsData.certs as TlsCert[]).length, sub: expiredCerts > 0 ? `${expiredCerts} expired` : expiringSoon > 0 ? `${expiringSoon} expiring soon` : 'all valid', color: expiredCerts > 0 ? 'text-danger' : expiringSoon > 0 ? 'text-warning' : 'text-success', ok: expiredCerts === 0 && expiringSoon === 0 },
            ].map(k => (
              <div key={k.label} className="rounded-xl bg-surface-900 border border-surface-800 px-4 py-3">
                <div className="text-2xs text-surface-500 font-semibold uppercase tracking-wider mb-1">{k.label}</div>
                <div className={`text-2xl font-bold tabular-nums ${k.color}`}>{k.value}</div>
                <div className="text-2xs text-surface-500 mt-0.5">{k.sub}</div>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-surface-800 bg-surface-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-surface-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white flex items-center gap-2">
                  <Network className="w-4 h-4 text-brand-400" /> Services
                  <span className="text-2xs text-surface-500 font-normal">({filteredSvcs.length}{svcSearch || svcTypeFilter || svcNsFilter ? `/${(networkData.services as K8sService[]).length}` : ''})</span>
                </span>
                <button onClick={() => exportCSV(filteredSvcs.map(s => ({ name: s.name, namespace: s.namespace, type: s.type, clusterIP: s.clusterIP, externalIP: s.externalIP ?? '', ports: s.ports, endpoints: s.readyEndpoints, age: s.createdAt })), 'services.csv')}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-md text-2xs font-semibold border bg-surface-800 text-surface-500 border-surface-700 hover:border-surface-600">
                  <Download className="w-3 h-3" /> CSV
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[160px] max-w-xs">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-surface-500" />
                  <input value={svcSearch} onChange={e => setSvcSearch(e.target.value)} placeholder="Search name…"
                    className="w-full bg-surface-800 border border-surface-700 rounded-lg pl-8 pr-3 py-1.5 text-2xs text-white placeholder-surface-500 focus:outline-none focus:border-brand-500" />
                </div>
                <select value={svcNsFilter ?? ''} onChange={e => setSvcNsFilter(e.target.value || null)}
                  className="bg-surface-800 border border-surface-700 rounded-lg px-2 py-1.5 text-2xs text-surface-300 focus:outline-none focus:border-brand-500">
                  <option value="">All namespaces</option>
                  {svcNamespaces.map(ns => <option key={ns} value={ns}>{ns}</option>)}
                </select>
                {(['LoadBalancer','NodePort','ClusterIP','ExternalName'] as const).map(t => (
                  <button key={t} onClick={() => setSvcTypeFilter(svcTypeFilter === t ? null : t)}
                    className={cn('text-2xs px-2.5 py-1 rounded-lg border font-semibold transition-colors',
                      svcTypeFilter === t ? 'bg-brand-500/20 text-brand-400 border-brand-500/30' : 'text-surface-500 border-surface-700 hover:border-surface-600'
                    )}>{t}</button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-surface-800 bg-surface-950">
                    {([  
                      ['name',      'Name'],
                      ['namespace', 'Namespace'],
                      ['type',      'Type'],
                      [null,        'Cluster IP'],
                      [null,        'External IP'],
                      [null,        'Ports'],
                      ['endpoints', 'Endpoints'],
                      ['age',       'Age'],
                      [null,        'Selector'],
                      [null,        ''],
                    ] as [string|null, string][]).map(([col, label]) => (
                      <th key={label} onClick={col ? () => { setSvcSortCol(col as typeof svcSortCol); setSvcSortDir(d => svcSortCol === col ? (d === 'asc' ? 'desc' : 'asc') : 'asc') } : undefined}
                        className={cn('px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider select-none',
                          col ? 'cursor-pointer hover:text-surface-300' : ''
                        )}>
                        <span className="flex items-center gap-1">
                          {label}
                          {col && svcSortCol === col && (
                            <span className="opacity-60">{svcSortDir === 'asc' ? '↑' : '↓'}</span>
                          )}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredSvcs.map((svc: K8sService) => {
                    const svcKey = `${svc.namespace}/${svc.name}`
                    const isExpanded = expandedSvc === svcKey
                    const ep = svcEndpoints[svcKey]
                    const typeColor: Record<string, string> = {
                      LoadBalancer: 'bg-brand-500/10 text-brand-400 border-brand-500/20',
                      NodePort: 'bg-purple-500/10 text-purple-400 border-purple-500/20',
                      ClusterIP: 'bg-surface-700/50 text-surface-400 border-surface-700',
                      ExternalName: 'bg-warning/10 text-warning border-warning/20',
                    }
                    return (
                      <Fragment key={svcKey}>
                        <tr className="border-b border-surface-800/50 hover:bg-surface-800/40 cursor-pointer" onClick={() => setExpandedSvc(isExpanded ? null : svcKey)}>
                          <td className="px-4 py-2.5 font-mono text-white text-xs">{svc.name}</td>
                          <td className="px-4 py-2.5 text-surface-400 text-xs">{svc.namespace}</td>
                          <td className="px-4 py-2.5">
                            <span className={cn('text-2xs px-2 py-0.5 rounded-full border font-semibold', typeColor[svc.type] ?? typeColor.ClusterIP)}>
                              {svc.type}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs">
                            {svc.clusterIP === 'None'
                              ? <span className="text-2xs px-1.5 py-0.5 rounded border bg-surface-700/40 text-surface-400 border-surface-600 font-semibold">Headless</span>
                              : <span className="text-surface-300">{svc.clusterIP}</span>}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-brand-400 text-xs">
                            {(svc as any).externalIPs?.length > 0
                              ? <div className="flex flex-col gap-0.5">{((svc as any).externalIPs as string[]).map((ip, i) => <span key={i}>{ip}</span>)}</div>
                              : svc.externalIP
                              ? <span>{svc.externalIP}</span>
                              : <span className="text-surface-600">-</span>}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-surface-300 text-xs max-w-[180px] truncate" title={svc.ports}>{svc.ports || <span className="text-surface-600">-</span>}</td>
                          <td className="px-4 py-2.5 text-center">
                            <button
                              onClick={e => { e.stopPropagation(); setExpandedSvc(isExpanded ? null : svcKey) }}
                              className={cn('text-xs font-semibold tabular-nums px-2 py-0.5 rounded-full border transition-colors',
                                svc.readyEndpoints > 0
                                  ? 'text-success bg-success/5 border-success/20 hover:bg-success/15'
                                  : 'text-surface-600 bg-surface-800 border-surface-700 hover:bg-surface-700'
                              )}
                              title="View endpoint IPs"
                            >{svc.readyEndpoints}</button>
                          </td>
                          <td className="px-4 py-2.5 text-surface-500 text-xs tabular-nums">{(() => { const ago = Math.round((Date.now() - new Date(svc.createdAt).getTime()) / 86400000); return ago === 0 ? '<1d' : `${ago}d` })()}</td>
                          <td className="px-4 py-2.5 text-surface-500 text-2xs font-mono max-w-[180px] truncate" title={svc.selector ?? ''}>{svc.selector ?? <span className="text-surface-600">-</span>}</td>
                          <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                            <div className="flex items-center gap-1">
                              <button onClick={() => setDescribeTarget({ kind: 'Service', namespace: svc.namespace, name: svc.name })} className="p-1.5 rounded-lg text-surface-600 hover:text-amber-400 hover:bg-amber-400/10 transition-all" title="Describe"><FileSearch className="w-3.5 h-3.5" /></button>
                              <button onClick={() => setYamlTarget({ kind: 'Service', namespace: svc.namespace, name: svc.name })} className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="YAML"><FileCode2 className="w-3.5 h-3.5" /></button>
                            </div>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-surface-950/60">
                            <td colSpan={10} className="px-6 py-3 border-b border-surface-800/50">
                              {/* Service metadata strip */}
                              <div className="flex flex-wrap gap-x-5 gap-y-1 mb-3 pb-2.5 border-b border-surface-800/50 text-2xs">
                                <span className="text-surface-500">DNS <span className="font-mono text-surface-300">{svc.name}.{svc.namespace}.svc.cluster.local</span></span>
                                {svc.sessionAffinity && svc.sessionAffinity !== 'None' && (
                                  <span className="text-surface-500">Session Affinity <span className="font-mono text-amber-300">{svc.sessionAffinity}</span></span>
                                )}
                                {svc.externalTrafficPolicy && svc.type !== 'ClusterIP' && (
                                  <span className="text-surface-500">Traffic Policy <span className={cn('font-mono', svc.externalTrafficPolicy === 'Local' ? 'text-success' : 'text-surface-300')}>{svc.externalTrafficPolicy}</span></span>
                                )}
                                {(svc.portDetails ?? []).length > 0 && (
                                  <span className="text-surface-500">Port Map{' '}
                                    {svc.portDetails.map((p, i) => (
                                      <span key={i} className="font-mono text-surface-300 ml-1">{p.name ? `${p.name}:` : ''}{p.port}→{p.targetPort}{p.protocol !== 'TCP' ? `/${p.protocol}` : ''}{p.nodePort ? ` (NodePort:${p.nodePort})` : ''}</span>
                                    ))}
                                  </span>
                                )}
                              </div>
                              {loadingSvcEp === svcKey
                                ? <div className="text-2xs text-surface-500 animate-pulse py-1">Loading endpoints…</div>
                                : ep
                                  ? (
                                    <div className="space-y-2">
                                      <div className="flex items-center gap-3 mb-2">
                                        <span className="text-2xs font-semibold text-surface-400 uppercase tracking-wider">Endpoint Addresses</span>
                                        {ep.ports.length > 0 && <span className="text-2xs font-mono text-surface-600">ports: {ep.ports.join(' · ')}</span>}
                                        <span className={cn('text-2xs font-semibold px-2 py-0.5 rounded-full border ml-auto',
                                          ep.notReady.length > 0 ? 'text-warning bg-warning/5 border-warning/20' : 'text-success bg-success/5 border-success/20'
                                        )}>{ep.ready.length} ready{ep.notReady.length > 0 ? ` · ${ep.notReady.length} not ready` : ''}</span>
                                      </div>
                                      <div className="grid grid-cols-2 gap-4">
                                        <div>
                                          <div className="text-2xs font-semibold text-success mb-1.5 flex items-center gap-1">
                                            <span className="w-1.5 h-1.5 rounded-full bg-success inline-block" /> Ready ({ep.ready.length})
                                          </div>
                                          {ep.ready.length === 0
                                            ? <div className="text-2xs text-surface-600 italic">none</div>
                                            : <div className="space-y-1 max-h-[120px] overflow-y-auto">
                                                {ep.ready.map((a: any, i: number) => (
                                                  <div key={i} className="flex items-center gap-2 text-2xs font-mono bg-surface-900 rounded px-2 py-1">
                                                    <span className="text-surface-200">{a.ip}</span>
                                                    {a.pod && <span className="text-brand-400 truncate max-w-[150px]">{a.pod}</span>}
                                                    {a.node && <span className="text-surface-600 ml-auto flex-shrink-0">{a.node}</span>}
                                                  </div>
                                                ))}
                                              </div>
                                          }
                                        </div>
                                        <div>
                                          <div className="text-2xs font-semibold text-danger mb-1.5 flex items-center gap-1">
                                            <span className="w-1.5 h-1.5 rounded-full bg-danger inline-block" /> Not Ready ({ep.notReady.length})
                                          </div>
                                          {ep.notReady.length === 0
                                            ? <div className="text-2xs text-surface-600 italic">none</div>
                                            : <div className="space-y-1 max-h-[120px] overflow-y-auto">
                                                {ep.notReady.map((a: any, i: number) => (
                                                  <div key={i} className="flex items-center gap-2 text-2xs font-mono bg-surface-900 rounded px-2 py-1">
                                                    <span className="text-surface-200">{a.ip}</span>
                                                    {a.pod && <span className="text-danger/80 truncate max-w-[150px]">{a.pod}</span>}
                                                    {a.node && <span className="text-surface-600 ml-auto flex-shrink-0">{a.node}</span>}
                                                  </div>
                                                ))}
                                              </div>
                                          }
                                        </div>
                                      </div>
                                    </div>
                                  )
                                  : <div className="text-2xs text-surface-600 py-1">No endpoint data</div>
                              }
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                  {filteredSvcs.length === 0 && (
                    <tr><td colSpan={10} className="px-4 py-8 text-center text-surface-600 text-sm">{svcSearch || svcTypeFilter || svcNsFilter ? 'No services match the filter' : 'No services found'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Ingress */}
          <div className="rounded-xl border border-surface-800 bg-surface-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
              <Globe className="w-4 h-4 text-brand-400" />
              <span className="text-sm font-semibold text-white">Ingress</span>
              <span className="text-2xs text-surface-500 ml-1">({filteredIngresses.length}{ingSearch ? `/${(ingressData.ingresses as K8sIngress[]).length}` : ''})</span>
              <div className="ml-auto flex items-center gap-2">
                <button onClick={() => exportCSV((filteredIngresses as K8sIngress[]).map(i => ({ name: i.name, namespace: i.namespace, class: i.className ?? '', hosts: i.rules?.map((r: any) => r.host).filter(Boolean).join(';') ?? '', tls: (i.tls ?? []).length > 0 ? 'yes' : 'no', rules: (i.rules ?? []).length, lbIP: (i.loadBalancerIPs ?? []).join(';') })), 'ingresses.csv')}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-md text-2xs font-semibold border bg-surface-800 text-surface-500 border-surface-700 hover:border-surface-600">
                  <Download className="w-3 h-3" /> CSV
                </button>
                <div className="relative w-48">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-surface-500" />
                  <input value={ingSearch} onChange={e => setIngSearch(e.target.value)} placeholder="Search host / name…"
                    className="w-full bg-surface-800 border border-surface-700 rounded-lg pl-8 pr-3 py-1.5 text-2xs text-white placeholder-surface-500 focus:outline-none focus:border-brand-500" />
                </div>
              </div>
            </div>
            <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-surface-800 bg-surface-950">
                  {['Name', 'Namespace', 'Class', 'Hosts', 'TLS', 'Rules', 'Load Balancer IP', ''].map(h => (
                    <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredIngresses.map((ing: K8sIngress) => {
                  const ingKey = `${ing.namespace}/${ing.name}`
                  const isExpanded = expandedIng === ingKey
                  const im = ingMetrics[ingKey]
                  // Find matching TLS cert expiry from tlsCertsData
                  const tlsSecretNames = (ing.tls ?? []).map((t: any) => t.secretName)
                  const tlsCertExpiry = tlsCertsData.certs.find((c: TlsCert) =>
                    tlsSecretNames.includes(c.name) && c.namespace === ing.namespace
                  )
                  return (
                    <Fragment key={ingKey}>
                      <tr
                        className="border-b border-surface-800/50 hover:bg-surface-800/40 cursor-pointer"
                        onClick={() => setExpandedIng(isExpanded ? null : ingKey)}
                      >
                        <td className="px-4 py-2.5 font-mono text-white text-xs">{ing.name}</td>
                        <td className="px-4 py-2.5 text-surface-400 text-xs">{ing.namespace}</td>
                        <td className="px-4 py-2.5 font-mono text-surface-400 text-xs">{ing.className ?? <span className="text-surface-600">-</span>}</td>
                        <td className="px-4 py-2.5 text-surface-300 text-xs max-w-[160px]">
                          <div className="flex flex-wrap gap-1">
                            {(ing.rules?.map((r: any) => r.host).filter(Boolean) ?? []).slice(0, 3).map((h: string, i: number) => (
                              <a key={i} href={`https://${h}`} target="_blank" rel="noopener noreferrer"
                                onClick={e => e.stopPropagation()}
                                className="bg-surface-800 font-mono text-2xs px-1.5 py-0.5 rounded hover:bg-brand-500/10 hover:text-brand-300 transition-colors">{h}</a>
                            ))}
                            {(ing.rules?.map((r: any) => r.host).filter(Boolean) ?? []).length > 3 && (
                              <span className="text-2xs text-surface-600">+{(ing.rules?.map((r: any) => r.host).filter(Boolean) ?? []).length - 3}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          {(ing.tls ?? []).length > 0 ? (
                            <div className="flex items-center gap-1.5">
                              <Lock className="w-3 h-3 text-success" />
                              {tlsCertExpiry ? (
                                <span className={cn('text-2xs font-semibold',
                                  tlsCertExpiry.isExpired ? 'text-danger' :
                                  tlsCertExpiry.isExpiringSoon ? 'text-warning' : 'text-success'
                                )}>
                                  {tlsCertExpiry.isExpired ? 'Expired' : `${tlsCertExpiry.daysRemaining}d`}
                                </span>
                              ) : (
                                <span className="text-2xs text-success font-semibold">TLS</span>
                              )}
                            </div>
                          ) : (
                            <span className="text-surface-600 text-2xs">none</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-surface-400 text-xs tabular-nums">{(ing.rules ?? []).length}</td>
                        <td className="px-4 py-2.5 font-mono text-brand-400 text-xs">{(ing.loadBalancerIPs ?? []).join(', ') || <span className="text-surface-600">pending</span>}</td>
                        <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                          <div className="flex items-center gap-1">
                            <button onClick={() => setDescribeTarget({ kind: 'Ingress', namespace: ing.namespace, name: ing.name })} className="p-1.5 rounded-lg text-surface-600 hover:text-amber-400 hover:bg-amber-400/10 transition-all" title="Describe"><FileSearch className="w-3.5 h-3.5" /></button>
                            <button onClick={() => setYamlTarget({ kind: 'Ingress', namespace: ing.namespace, name: ing.name })} className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="YAML"><FileCode2 className="w-3.5 h-3.5" /></button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-surface-950/60">
                          <td colSpan={8} className="px-6 py-4 border-b border-surface-800/50">
                            <div className="grid grid-cols-2 gap-6">
                              {/* Traffic metrics */}
                              <div>
                                <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                                  <Activity className="w-3 h-3 text-brand-400" /> Traffic Metrics (5m rate)
                                </p>
                                {loadingIngMetrics === ingKey ? (
                                  <div className="text-2xs text-surface-500 animate-pulse">Querying Prometheus…</div>
                                ) : im?.metrics ? (
                                  <div className="grid grid-cols-3 gap-2">
                                    {[
                                      ['Req/s', im.metrics.reqPerSec.toFixed(2)],
                                      ['Error %', im.metrics.errorRate == null ? '—' : `${im.metrics.errorRate.toFixed(1)}%`],
                                      ['P95 Latency', im.metrics.p95LatencyMs == null ? '—' : `${im.metrics.p95LatencyMs}ms`],
                                    ].map(([label, val]) => (
                                      <div key={label} className="bg-surface-900 rounded-lg px-3 py-2">
                                        <div className="text-2xs text-surface-500 mb-0.5">{label}</div>
                                        <div className="text-sm font-semibold font-mono text-surface-200">{val}</div>
                                      </div>
                                    ))}
                                    <div className="col-span-3 text-2xs text-surface-600 mt-1">via {im.metrics.controller}</div>
                                  </div>
                                ) : (
                                  <div className="text-2xs text-surface-600 italic">
                                    {im?.hasController
                                      ? `${im.controllerType ?? 'Ingress'} controller detected — request metrics unavailable (v1.12+ uses OTel instead of Prometheus)`
                                      : 'No ingress controller metrics available (nginx/traefik not detected)'}
                                  </div>
                                )}
                              </div>
                              {/* Rules */}
                              <div>
                                <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-2">Routing Rules</p>
                                <div className="space-y-1.5">
                                {(ing.rules ?? []).map((rule: any, ri: number) => (
                                    <div key={ri} className="bg-surface-900 rounded-lg px-3 py-2">
                                      <div className="text-2xs font-mono text-brand-300 mb-1">{rule.host ?? '*'}</div>
                                      {(rule.paths ?? []).map((p: any, pi: number) => {
                                        const backendSvc = networkData.services.find((s: K8sService) => s.namespace === ing.namespace && s.name === p.serviceName)
                                        const backendOk = backendSvc ? backendSvc.readyEndpoints > 0 : null
                                        return (
                                          <div key={pi} className="text-2xs font-mono ml-2 flex items-center gap-1.5">
                                            <span className="text-surface-500">{p.path} → {p.serviceName}:{p.servicePort}</span>
                                            {backendOk === true  && <span className="w-1.5 h-1.5 rounded-full bg-success inline-block flex-shrink-0" title={`${backendSvc?.readyEndpoints} ready`} />}
                                            {backendOk === false && <span className="w-1.5 h-1.5 rounded-full bg-danger  inline-block flex-shrink-0" title="0 ready endpoints" />}
                                          </div>
                                        )
                                      })}
                                    </div>
                                  ))}
                                  {(ing.rules ?? []).length === 0 && <div className="text-2xs text-surface-600 italic">No rules defined</div>}
                                </div>
                              </div>
                            </div>
                            {/* Annotations */}
                            {Object.keys(ing.annotations ?? {}).length > 0 && (
                              <div className="mt-4 pt-3 border-t border-surface-800/50">
                                <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-2">Annotations</p>
                                <div className="grid grid-cols-1 gap-1 max-h-[140px] overflow-y-auto">
                                  {Object.entries(ing.annotations ?? {}).map(([k, v]) => (
                                    <div key={k} className="flex items-start gap-2 text-2xs font-mono bg-surface-900 rounded px-2 py-1">
                                      <span className={cn('flex-shrink-0', k.includes('nginx') ? 'text-brand-400' : k.includes('cert-manager') ? 'text-success' : 'text-surface-500')}>{k}</span>
                                      <span className="text-surface-300 break-all">{v}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
                {filteredIngresses.length === 0 && (
                  <tr><td colSpan={8} className="px-4 py-6 text-center text-surface-600 text-sm">{ingSearch ? 'No ingresses match the filter' : 'No ingresses found'}</td></tr>
                )}
              </tbody>
            </table>
            </div>
          </div>

          {/* TLS Certificates */}
          {(() => {
            let filteredCerts = (tlsCertsData.certs as TlsCert[])
              .filter(c => !certSearch || c.name.toLowerCase().includes(certSearch.toLowerCase()) ||
                c.subject.toLowerCase().includes(certSearch.toLowerCase()) ||
                c.dnsNames.some(d => d.toLowerCase().includes(certSearch.toLowerCase())))
            filteredCerts = [...filteredCerts].sort((a, b) =>
              certSortDir === 'asc' ? a.daysRemaining - b.daysRemaining : b.daysRemaining - a.daysRemaining
            )
            return (
          <div className="rounded-xl border border-surface-800 bg-surface-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-surface-800">
              <div className="flex items-center gap-2 mb-2">
                <Lock className="w-4 h-4 text-success" />
                <span className="text-sm font-semibold text-white">TLS Certificates</span>
                <span className="text-2xs text-surface-500 ml-1">({filteredCerts.length}{certSearch ? `/${tlsCertsData.certs.length}` : ''})</span>
                {tlsCertsData.certs.some((c: TlsCert) => c.isExpired) && (
                  <span className="ml-auto text-2xs px-2 py-0.5 rounded-full bg-danger/10 text-danger border border-danger/20 font-semibold">
                    {tlsCertsData.certs.filter((c: TlsCert) => c.isExpired).length} Expired
                  </span>
                )}
                {tlsCertsData.certs.some((c: TlsCert) => c.isExpiringSoon && !c.isExpired) && (
                  <span className={cn('text-2xs px-2 py-0.5 rounded-full bg-warning/10 text-warning border border-warning/20 font-semibold',
                    tlsCertsData.certs.some((c: TlsCert) => c.isExpired) ? '' : 'ml-auto'
                  )}>
                    {tlsCertsData.certs.filter((c: TlsCert) => c.isExpiringSoon && !c.isExpired).length} Expiring soon
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <div className="relative flex-1 max-w-xs">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-surface-500" />
                  <input value={certSearch} onChange={e => setCertSearch(e.target.value)} placeholder="Search name / domain…"
                    className="w-full bg-surface-800 border border-surface-700 rounded-lg pl-8 pr-3 py-1.5 text-2xs text-white placeholder-surface-500 focus:outline-none focus:border-brand-500" />
                </div>
                <button onClick={() => setCertSortDir(d => d === 'asc' ? 'desc' : 'asc')}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-2xs font-semibold border bg-surface-800 text-surface-500 border-surface-700 hover:border-surface-600">
                  Expiry {certSortDir === 'asc' ? '↑' : '↓'}
                </button>
                <button onClick={() => exportCSV(filteredCerts.map(c => ({ name: c.name, namespace: c.namespace, subject: c.subject, issuer: c.issuer, notAfter: c.notAfter, daysRemaining: c.daysRemaining, isExpired: c.isExpired })), 'tls-certs.csv')}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-md text-2xs font-semibold border bg-surface-800 text-surface-500 border-surface-700 hover:border-surface-600">
                  <Download className="w-3 h-3" /> CSV
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-surface-800 bg-surface-950">
                  {['Secret Name', 'Namespace', 'Subject / SANs', 'Issuer', 'Valid Until', 'Expires In', 'Used By'].map(h => (
                    <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tlsCertsData.certs.map((cert: TlsCert) => {
                  const usedBy = certUsage[`${cert.namespace}/${cert.name}`] ?? 0
                  return (
                  <tr key={`${cert.namespace}/${cert.name}`} className="border-b border-surface-800/50 hover:bg-surface-800/40">
                    <td className="px-4 py-2.5 font-mono text-white text-xs">{cert.name}</td>
                    <td className="px-4 py-2.5 text-surface-400 text-xs">{cert.namespace}</td>
                    <td className="px-4 py-2.5 text-xs max-w-[220px]">
                      <div className="text-surface-300 font-semibold truncate" title={cert.subject}>{cert.subject || '—'}</div>
                      {cert.dnsNames.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {cert.dnsNames.slice(0, 4).map((d: string, i: number) => (
                            <span key={i} className="font-mono text-2xs text-surface-500 bg-surface-800 px-1 rounded">{d}</span>
                          ))}
                          {cert.dnsNames.length > 4 && <span className="text-2xs text-surface-600">+{cert.dnsNames.length - 4}</span>}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-surface-500 truncate max-w-[140px]" title={cert.issuer}>{cert.issuer || '—'}</td>
                    <td className="px-4 py-2.5 font-mono text-surface-400 text-xs">
                      {new Date(cert.notAfter).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="space-y-1.5">
                        <span className={cn('text-xs font-semibold px-2 py-0.5 rounded-full border',
                          cert.isExpired
                            ? 'bg-danger/10 text-danger border-danger/20'
                            : cert.isExpiringSoon
                              ? 'bg-warning/10 text-warning border-warning/20'
                              : 'bg-success/10 text-success border-success/20'
                        )}>
                          {cert.isExpired ? 'Expired' : `${cert.daysRemaining}d`}
                        </span>
                        {!cert.isExpired && (
                          <div className="w-20 h-1.5 rounded-full bg-surface-700 overflow-hidden">
                            <div className={cn('h-full rounded-full transition-all',
                              cert.daysRemaining < 7 ? 'bg-danger' : cert.daysRemaining < 30 ? 'bg-warning' : 'bg-success'
                            )} style={{ width: `${Math.max(2, Math.min(100, Math.round(cert.daysRemaining / 90 * 100)))}%` }} />
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      {usedBy > 0
                        ? <span className="text-2xs font-semibold text-brand-400">{usedBy} ingress{usedBy > 1 ? 'es' : ''}</span>
                        : <span className="text-surface-600 text-2xs">—</span>}
                    </td>
                  </tr>
                  )
                })}
                {filteredCerts.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-6 text-center text-surface-600 text-sm">{certSearch ? 'No certs match the filter' : 'No TLS certificates found'}</td></tr>
                )}
              </tbody>
            </table>
            </div>
          </div>
            )
          })()}
          </div>
          )
        })()}

        {/* -- POLICY TAB -- */}
        {tab === 'Policy' && (
          <div className="space-y-4">

            {/* ── Scorecard ─────────────────────────────────────────────── */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {([
                { label: 'PSA Enforced',  value: policyInsights.psaCounts.restricted + policyInsights.psaCounts.baseline, total: policyInsights.totalNs,      sub: policyInsights.psaCounts.none > 0 ? `${policyInsights.psaCounts.none} unlabeled` : 'all labelled',     note: 'user ns' },
                { label: 'Net Isolated',  value: policyInsights.isolatedNs,            total: policyInsights.totalNs,      sub: policyInsights.openNamespaces.length > 0 ? `${policyInsights.openNamespaces.length} open` : Math.max(0, policyInsights.defaultDenyCoverage - policyInsights.isolatedNs) === 0 ? 'all isolated' : `${policyInsights.defaultDenyCoverage} default-deny`, note: 'user ns' },
                { label: 'Quota Capped',  value: policyInsights.quotaCoverage,          total: policyInsights.totalNs,      sub: policyInsights.uncappedNamespaces.length > 0 ? `${policyInsights.uncappedNamespaces.length} uncapped` : 'fully capped',                        note: 'user ns' },
                { label: 'LimitRange',    value: policyInsights.lrCoverage,             total: policyInsights.totalNs,      sub: `${policyInsights.totalNs - policyInsights.lrCoverage} without LR`,                                                                           note: 'user ns' },
                { label: 'PDB Protected', value: policyInsights.workloadCoveredByPDB,   total: policyInsights.totalWorkloads, sub: policyInsights.workloadsWithoutPDB.length > 0 ? `${policyInsights.workloadsWithoutPDB.length} exposed` : 'all covered',                     note: 'user workloads' },
              ] as { label: string; value: number; total: number; sub: string; note: string }[]).map(s => {
                const pct    = s.total > 0 ? s.value / s.total : 1
                const valCls = pct >= 0.8 ? 'text-success' : pct >= 0.5 ? 'text-warning' : 'text-danger'
                const barCls = pct >= 0.8 ? 'bg-success'   : pct >= 0.5 ? 'bg-warning'   : 'bg-danger'
                return (
                  <div key={s.label} className="rounded-xl bg-surface-900 border border-surface-800 px-4 py-3">
                    <div className="text-2xs text-surface-500 font-semibold uppercase tracking-wider mb-1.5">{s.label}</div>
                    <div className="flex items-baseline gap-1 mb-1.5">
                      <span className={cn('text-2xl font-bold tabular-nums', valCls)}>{s.value}</span>
                      <span className="text-sm text-surface-600">/{s.total}</span>
                    </div>
                    <div className="w-full h-1 rounded-full bg-surface-700 overflow-hidden mb-1.5">
                      <div className={cn('h-full rounded-full transition-all', barCls)} style={{ width: `${Math.round(pct * 100)}%` }} />
                    </div>
                    <div className="text-2xs text-surface-500">{s.sub}</div>
                    <div className="text-2xs text-surface-700 mt-0.5">{s.note}</div>
                  </div>
                )
              })}
            </div>

            {/* ── Findings panel ────────────────────────────────────────── */}
            {(() => {
              const _partialIso = Math.max(0, policyInsights.isolatedNs - policyInsights.defaultDenyCoverage)
              const _totalFindings = policyInsights.openNamespaces.length + policyInsights.uncappedNamespaces.length +
                policyInsights.workloadsWithoutPDB.length + policyInsights.highUtilNs.length + _partialIso
              if (_totalFindings === 0) return null
              return (
              <div className="rounded-2xl bg-surface-900 border border-warning/25 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-warning" />
                  <span className="text-sm font-semibold text-white">Policy Findings</span>
                  <span className="ml-0.5 text-2xs bg-warning/10 text-warning border border-warning/20 px-1.5 py-0.5 rounded-full font-semibold">
                    {_totalFindings}
                  </span>
                  <span className="ml-auto text-2xs text-surface-500">items requiring attention</span>
                </div>
                <div className="divide-y divide-surface-800/40">
                  {policyInsights.openNamespaces.length > 0 && (
                    <div className="px-4 py-3">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="w-2 h-2 rounded-full bg-danger flex-shrink-0" />
                        <span className="text-xs font-semibold text-white">{policyInsights.openNamespaces.length} namespace{policyInsights.openNamespaces.length > 1 ? 's' : ''} without NetworkPolicy</span>
                        <span className="text-2xs text-surface-500">&mdash; all cluster egress/ingress permitted</span>
                      </div>
                      <div className="flex flex-wrap gap-1 ml-4">
                        {policyInsights.openNamespaces.map(ns => (
                          <span key={ns} className="font-mono text-2xs bg-danger/10 border border-danger/20 text-danger px-1.5 py-0.5 rounded">{ns}</span>
                        ))}
                      </div>
                    </div>
                  )}
                  {policyInsights.uncappedNamespaces.length > 0 && (
                    <div className="px-4 py-3">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="w-2 h-2 rounded-full bg-warning flex-shrink-0" />
                        <span className="text-xs font-semibold text-white">{policyInsights.uncappedNamespaces.length} namespace{policyInsights.uncappedNamespaces.length > 1 ? 's' : ''} without ResourceQuota</span>
                        <span className="text-2xs text-surface-500">&mdash; resource consumption uncapped</span>
                      </div>
                      <div className="flex flex-wrap gap-1 ml-4">
                        {policyInsights.uncappedNamespaces.map(ns => (
                          <span key={ns} className="font-mono text-2xs bg-warning/10 border border-warning/20 text-warning px-1.5 py-0.5 rounded">{ns}</span>
                        ))}
                      </div>
                    </div>
                  )}
                  {policyInsights.workloadsWithoutPDB.length > 0 && (
                    <div className="px-4 py-3">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="w-2 h-2 rounded-full bg-warning flex-shrink-0" />
                        <span className="text-xs font-semibold text-white">{policyInsights.workloadsWithoutPDB.length} workload{policyInsights.workloadsWithoutPDB.length > 1 ? 's' : ''} without PodDisruptionBudget</span>
                        <span className="text-2xs text-surface-500">&mdash; vulnerable to full disruption during node drain</span>
                      </div>
                      <div className="flex flex-wrap gap-1 ml-4">
                        {policyInsights.workloadsWithoutPDB.slice(0, 12).map(w => (
                          <span key={`${w.ns}/${w.name}`} className="font-mono text-2xs bg-surface-800 border border-surface-700 text-surface-300 px-1.5 py-0.5 rounded">
                            <span className="text-surface-500">{w.ns}/</span>{w.name}
                            <span className="text-surface-600 ml-1">{w.kind}</span>
                          </span>
                        ))}
                        {policyInsights.workloadsWithoutPDB.length > 12 && (
                          <span className="text-2xs text-surface-600">+{policyInsights.workloadsWithoutPDB.length - 12} more</span>
                        )}
                      </div>
                    </div>
                  )}
                  {policyInsights.highUtilNs.length > 0 && (
                    <div className="px-4 py-3">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="w-2 h-2 rounded-full bg-amber-400 flex-shrink-0" />
                        <span className="text-xs font-semibold text-white">{policyInsights.highUtilNs.length} quota{policyInsights.highUtilNs.length > 1 ? 's' : ''} above 80% utilization</span>
                        <span className="text-2xs text-surface-500">&mdash; approaching hard limits</span>
                      </div>
                      <div className="flex flex-wrap gap-1 ml-4">
                        {policyInsights.highUtilNs.map(ns => (
                          <span key={ns} className="font-mono text-2xs bg-amber-400/10 border border-amber-400/20 text-amber-400 px-1.5 py-0.5 rounded">{ns}</span>
                        ))}
                      </div>
                    </div>
                  )}
                  {_partialIso > 0 && (
                    <div className="px-4 py-3">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="w-2 h-2 rounded-full bg-purple-400 flex-shrink-0" />
                        <span className="text-xs font-semibold text-white">{_partialIso} namespace{_partialIso > 1 ? 's' : ''} have NetworkPolicy but no default-deny</span>
                        <span className="text-2xs text-surface-500">&mdash; partial isolation; lateral movement still possible</span>
                      </div>
                      <div className="flex flex-wrap gap-1 ml-4">
                        {(quotasData.namespaces as K8sNamespace[])
                          .filter(ns => {
                            const inIsolated = (netpolData.policies as K8sNetworkPolicy[]).some(np => np.namespace === ns.name)
                            const hasDefaultDeny = (netpolData.policies as K8sNetworkPolicy[]).some(np =>
                              np.namespace === ns.name &&
                              Object.keys(np.podSelector ?? {}).length === 0 &&
                              (((np.policyTypes ?? []).includes('Ingress') && (np.ingress?.length ?? 0) === 0) ||
                               ((np.policyTypes ?? []).includes('Egress')  && (np.egress?.length  ?? 0) === 0))
                            )
                            return inIsolated && !hasDefaultDeny
                          })
                          .map(ns => (
                            <span key={ns.name} className="font-mono text-2xs bg-purple-400/10 border border-purple-400/20 text-purple-400 px-1.5 py-0.5 rounded">{ns.name}</span>
                          ))
                        }
                      </div>
                    </div>
                  )}
                </div>
              </div>
              )
            })()}
          </div>
        )}

        {tab === 'Namespaces' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                <Server className="w-4 h-4 text-brand-400" />
                <span className="text-sm font-semibold text-white">Namespaces</span>
                <span className="text-2xs text-surface-500 ml-1">({quotasData.namespaces.length})</span>
                <span className="text-2xs text-surface-500 ml-2">
                  {quotasData.namespaces.filter((n: K8sNamespace) => n.status === 'Active').length} Active
                  {' · '}
                  {quotasData.namespaces.filter((n: K8sNamespace) => n.status !== 'Active').length} Terminating
                </span>
                <div className="ml-auto relative w-48">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-surface-500 pointer-events-none" />
                  <input value={namespaceSearch} onChange={e => setNamespaceSearch(e.target.value)} placeholder="Search namespaces…"
                    className="w-full bg-surface-800 border border-surface-700 rounded-lg pl-8 pr-3 py-1.5 text-2xs text-white placeholder-surface-500 focus:outline-none focus:border-brand-500" />
                </div>
                <button onClick={() => exportCSV(quotasData.namespaces.map((n: K8sNamespace) => ({ name: n.name, status: n.status, psa: n.labels?.['pod-security.kubernetes.io/enforce'] ?? '', age: n.createdAt })), 'namespaces.csv')}
                  className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="Export CSV">
                  <Download className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-surface-800 bg-surface-950">
                    {['Name', 'Status', 'PSA', 'Pods', 'Workloads', 'Governance', 'Age', ''].map(h => (
                      <th key={h} className="px-3 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {quotasData.namespaces
                    .filter((ns: K8sNamespace) => !namespaceSearch || ns.name.toLowerCase().includes(namespaceSearch.toLowerCase()))
                    .map((ns: K8sNamespace) => {
                      const nsKey = ns.name
                      const isExpNs = expandedNs === nsKey
                      const sum = nsSummary[nsKey] ?? { podTotal: 0, podRunning: 0, depCount: 0, stsCount: 0, dsCount: 0, svcCount: 0 }
                      const nsLabels = Object.entries(ns.labels ?? {}).filter(([k]) =>
                        !k.startsWith('kubernetes.io/') && !k.startsWith('pod-security.kubernetes.io/'))
                      const psaLevel = ns.labels?.['pod-security.kubernetes.io/enforce']
                      const psaColor = psaLevel === 'restricted'
                        ? 'bg-success/10 text-success border-success/20'
                        : psaLevel === 'baseline' ? 'bg-warning/10 text-warning border-warning/20'
                        : psaLevel === 'privileged' ? 'bg-danger/10 text-danger border-danger/20' : ''
                      const podHealthy = sum.podTotal > 0 && sum.podRunning === sum.podTotal
                      const hasQuota = quotasData.quotas.some((q: ResourceQuota) => q.namespace === nsKey)
                      const hasLR    = quotasData.limitranges.some((l: LimitRange) => l.namespace === nsKey)
                      const hasNP    = netpolData.policies.some((np: K8sNetworkPolicy) => np.namespace === nsKey)
                      const createdAgo = Math.round((Date.now() - new Date(ns.createdAt).getTime()) / 86_400_000)
                      const nsPods = isExpNs
                        ? (podsData.pods as any[]).filter(p => p.namespace === nsKey)
                            .sort((a: any, b: any) => a.status === b.status ? a.name.localeCompare(b.name) : a.status === 'Running' ? 1 : -1)
                        : []
                      const nsSvcs = isExpNs ? (networkData.services as K8sService[]).filter(s => s.namespace === nsKey) : []
                      const nsWorkloads = isExpNs ? [
                        ...(workloadsData.deployments  as K8sDeployment[]).filter(d  => d.namespace  === nsKey).map(d  => ({ kind: 'Deployment',  name: d.name,  ready: `${d.ready}/${d.desired}`  })),
                        ...(workloadsData.statefulsets as K8sStatefulSet[]).filter(s  => s.namespace  === nsKey).map(s  => ({ kind: 'StatefulSet', name: s.name,  ready: `${s.ready}/${s.desired}`  })),
                        ...(workloadsData.daemonsets   as K8sDaemonSet[]).filter(ds => ds.namespace === nsKey).map(ds => ({ kind: 'DaemonSet',   name: ds.name, ready: `${ds.ready}/${ds.desired}` })),
                      ] : []
                      return (
                        <Fragment key={nsKey}>
                          <tr className={cn('border-b border-surface-800/50 hover:bg-surface-800/40 transition-colors cursor-pointer', isExpNs && 'bg-surface-800/20')}
                            onClick={() => setExpandedNs(isExpNs ? null : nsKey)}>
                            <td className="px-3 py-2.5">
                              <div className="flex items-center gap-1.5">
                                {isExpNs
                                  ? <ChevronDown className="w-3 h-3 text-surface-400 flex-shrink-0" />
                                  : <ChevronRight className="w-3 h-3 text-surface-500 flex-shrink-0" />}
                                <span className="font-mono text-white">{ns.name}</span>
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <span className={cn('text-2xs px-1.5 py-0.5 rounded-full font-semibold border',
                                ns.status === 'Active' ? 'bg-success/10 text-success border-success/20' : 'bg-warning/10 text-warning border-warning/20'
                              )}>{ns.status}</span>
                            </td>
                            <td className="px-3 py-2.5">
                              {psaLevel
                                ? <span className={cn('text-2xs px-1.5 py-0.5 rounded-full font-semibold border', psaColor)}>{psaLevel}</span>
                                : (() => {
                                    const warn  = ns.labels?.['pod-security.kubernetes.io/warn']
                                    const audit = ns.labels?.['pod-security.kubernetes.io/audit']
                                    const shown = warn ?? audit
                                    if (!shown) return <span className="text-surface-600 text-2xs">—</span>
                                    const mode = warn ? 'warn' : 'audit'
                                    const lvlCls = shown === 'restricted' ? 'text-success' : shown === 'baseline' ? 'text-warning' : 'text-surface-400'
                                    return (
                                      <div className="flex items-center gap-1">
                                        <span className={cn('text-2xs font-semibold', lvlCls)}>{shown}</span>
                                        <span className={cn('text-2xs px-1 py-0.5 rounded font-medium border',
                                          mode === 'warn' ? 'bg-warning/10 text-warning border-warning/20' : 'bg-brand-400/10 text-brand-400 border-brand-400/20'
                                        )}>{mode}</span>
                                      </div>
                                    )
                                  })()
                              }
                            </td>
                            <td className="px-3 py-2.5">
                              {sum.podTotal === 0
                                ? <span className="text-surface-600 text-2xs">—</span>
                                : <div className="flex items-center gap-1.5">
                                    <span className={cn('font-semibold text-xs tabular-nums', podHealthy ? 'text-success' : 'text-warning')}>
                                      {sum.podRunning}/{sum.podTotal}
                                    </span>
                                    <div className="w-10 h-1 rounded-full bg-surface-700 overflow-hidden">
                                      <div className={cn('h-full rounded-full', podHealthy ? 'bg-success' : 'bg-warning')}
                                        style={{ width: `${Math.round((sum.podRunning / sum.podTotal) * 100)}%` }} />
                                    </div>
                                  </div>
                              }
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex gap-1.5 font-mono text-2xs">
                                {sum.depCount > 0  && <span className="text-surface-300" title={`${sum.depCount} Deployments`}>{sum.depCount}<span className="text-surface-600">D</span></span>}
                                {sum.stsCount > 0  && <span className="text-surface-300" title={`${sum.stsCount} StatefulSets`}>{sum.stsCount}<span className="text-surface-600">S</span></span>}
                                {sum.dsCount > 0   && <span className="text-surface-300" title={`${sum.dsCount} DaemonSets`}>{sum.dsCount}<span className="text-surface-600">DS</span></span>}
                                {sum.svcCount > 0  && <span className="text-surface-500" title={`${sum.svcCount} Services`}>{sum.svcCount}<span className="text-surface-600">Svc</span></span>}
                                {sum.depCount === 0 && sum.stsCount === 0 && sum.dsCount === 0 && <span className="text-surface-600">—</span>}
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex gap-1">
                                {hasQuota && <span title="ResourceQuota" className="text-2xs font-semibold bg-success/10 text-success border border-success/20 px-1 py-0.5 rounded">QUO</span>}
                                {hasLR    && <span title="LimitRange" className="text-2xs font-semibold bg-brand-400/10 text-brand-400 border border-brand-400/20 px-1 py-0.5 rounded">LR</span>}
                                {hasNP    && <span title="NetworkPolicy" className="text-2xs font-semibold bg-purple-400/10 text-purple-400 border border-purple-400/20 px-1 py-0.5 rounded">NP</span>}
                                {!hasQuota && !hasLR && !hasNP && <span className="text-surface-600 text-2xs">—</span>}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-surface-500 text-2xs tabular-nums">
                              {createdAgo === 0 ? 'today' : `${createdAgo}d`}
                            </td>
                            <td className="px-3 py-1.5" onClick={e => e.stopPropagation()}>
                              <div className="flex items-center gap-1">
                                <button onClick={() => setDescribeTarget({ kind: 'Namespace', namespace: '', name: ns.name })}
                                  className="p-1.5 rounded-lg text-surface-600 hover:text-amber-400 hover:bg-amber-400/10 transition-all" title="Describe">
                                  <FileSearch className="w-3.5 h-3.5" />
                                </button>
                                <button onClick={() => setYamlTarget({ kind: 'Namespace', namespace: '', name: ns.name })}
                                  className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="YAML">
                                  <FileCode2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                          {isExpNs && (
                            <tr className="bg-surface-950/60 border-b border-surface-800/50">
                              <td colSpan={8} className="px-6 py-4">
                                <div className="grid grid-cols-3 gap-6">
                                  {/* Labels + Governance */}
                                  <div className="space-y-4">
                                    <div>
                                      <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-2">Labels</p>
                                      {nsLabels.length === 0
                                        ? <span className="text-surface-600 text-2xs">no custom labels</span>
                                        : <div className="flex flex-wrap gap-1">
                                            {nsLabels.map(([k, v]) => (
                                              <span key={k} className="bg-surface-800 border border-surface-700 rounded px-1.5 py-0.5 font-mono text-2xs text-surface-400">{k}={v}</span>
                                            ))}
                                          </div>
                                      }
                                    </div>
                                    {(['enforce', 'warn', 'audit'] as const).some(m => ns.labels?.[`pod-security.kubernetes.io/${m}`]) && (
                                      <div>
                                        <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-2">Pod Security Admission</p>
                                        <div className="space-y-0.5 text-2xs">
                                          {(['enforce', 'warn', 'audit'] as const).map(mode => {
                                            const val = ns.labels?.[`pod-security.kubernetes.io/${mode}`]
                                            if (!val) return null
                                            const col = mode === 'enforce' ? 'text-success' : mode === 'warn' ? 'text-warning' : 'text-brand-400'
                                            return <div key={mode}><span className={cn('w-14 inline-block font-semibold', col)}>{mode}</span><span className="text-surface-300">{val}</span></div>
                                          })}
                                        </div>
                                      </div>
                                    )}
                                    {(hasQuota || hasLR || hasNP) && (
                                      <div>
                                        <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-2">Governance</p>
                                        <div className="space-y-0.5 text-2xs">
                                          {hasQuota && <div><span className="text-success">✓</span> <span className="text-surface-400">ResourceQuota</span></div>}
                                          {hasLR && <div><span className="text-brand-400">✓</span> <span className="text-surface-400">LimitRange</span>{(limitRangeCompliance[nsKey] ?? 0) > 0 && <span className="text-warning ml-1">· {limitRangeCompliance[nsKey]} BestEffort pods</span>}</div>}
                                          {hasNP && <div><span className="text-purple-400">✓</span> <span className="text-surface-400">NetworkPolicy</span></div>}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                  {/* Pods */}
                                  <div>
                                    <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-2">
                                      <button type="button" onClick={() => openNamespacePods(nsKey)} className="hover:text-brand-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand-400 rounded">Pods</button>
                                      {nsPods.length > 0 && <span className="normal-case font-normal text-surface-500"> ({sum.podRunning}/{sum.podTotal} running)</span>}
                                    </p>
                                    {nsPods.length === 0
                                      ? <span className="text-surface-600 text-2xs">no pods</span>
                                      : <div className="space-y-0.5">
                                          {nsPods.slice(0, 9).map((pod: any) => (
                                            <div key={pod.name} className="flex items-center gap-2 group">
                                              <span className={cn('w-1.5 h-1.5 rounded-full flex-shrink-0',
                                                pod.status === 'Running' ? 'bg-success' : pod.status === 'Pending' ? 'bg-warning animate-pulse' : 'bg-danger'
                                              )} />
                                              <button type="button" onClick={() => openNamespacePods(nsKey, pod.name)} className="font-mono text-2xs text-surface-300 text-left truncate max-w-[160px] hover:text-brand-300 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand-400 rounded" title={`Open ${nsKey}/${pod.name} in Pods`}>{pod.name}</button>
                                              {pod.status !== 'Running' && <span className="text-2xs text-warning flex-shrink-0">{pod.status}</span>}
                                              <button
                                                onClick={e => { e.stopPropagation(); setLogTarget({ pod: pod.name, namespace: nsKey }) }}
                                                className="ml-auto p-0.5 rounded text-surface-700 hover:text-brand-400 hover:bg-brand-400/10 opacity-0 group-hover:opacity-100 transition-all flex-shrink-0"
                                                title="View logs">
                                                <ScrollText className="w-3 h-3" />
                                              </button>
                                            </div>
                                          ))}
                                          {nsPods.length > 9 && <button type="button" onClick={() => openNamespacePods(nsKey)} className="text-2xs text-surface-600 mt-1 hover:text-brand-300 hover:underline">+{nsPods.length - 9} more</button>}
                                        </div>
                                    }
                                  </div>
                                  {/* Workloads + Services */}
                                  <div>
                                    <p className="text-2xs font-semibold text-surface-400 uppercase tracking-wider mb-2">Workloads &amp; Services</p>
                                    {nsWorkloads.length === 0 && nsSvcs.length === 0
                                      ? <span className="text-surface-600 text-2xs">none</span>
                                      : <div className="space-y-0.5">
                                          {nsWorkloads.map((w, wi) => (
                                            <div key={wi} className="flex items-center gap-2">
                                              <span className="text-2xs text-surface-600 w-20 flex-shrink-0">{w.kind.replace('Deployment', 'Deploy').replace('StatefulSet', 'STS').replace('DaemonSet', 'DS')}</span>
                                              <button type="button" onClick={() => openNamespaceWorkloads(nsKey, w.kind, w.name)} className="font-mono text-2xs text-surface-300 text-left truncate hover:text-brand-300 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand-400 rounded" title={`Open ${w.kind} ${nsKey}/${w.name} in Workloads`}>{w.name}</button>
                                              <span className="text-2xs text-surface-500 ml-auto tabular-nums flex-shrink-0">{w.ready}</span>
                                            </div>
                                          ))}
                                          {nsWorkloads.length > 0 && nsSvcs.length > 0 && <div className="border-t border-surface-800 my-1.5" />}
                                          {nsSvcs.slice(0, 6).map((svc: K8sService) => (
                                            <div key={svc.name} className="flex items-center gap-2">
                                              <span className="text-2xs text-surface-600 w-20 flex-shrink-0">Service</span>
                                              <button type="button" onClick={() => openNamespaceServices(nsKey, svc.name)} className="font-mono text-2xs text-surface-300 text-left truncate hover:text-brand-300 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand-400 rounded" title={`Open Service ${nsKey}/${svc.name} in Services`}>{svc.name}</button>
                                              <span className="text-2xs text-surface-500 ml-auto flex-shrink-0">{svc.type}</span>
                                            </div>
                                          ))}
                                          {nsSvcs.length > 6 && <button type="button" onClick={() => openNamespaceServices(nsKey)} className="text-2xs text-surface-600 hover:text-brand-300 hover:underline">+{nsSvcs.length - 6} more</button>}
                                        </div>
                                    }
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                </tbody>
              </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'Policy' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                  <Server className="w-4 h-4 text-brand-400" />
                  <span className="text-sm font-semibold text-white">Limit Ranges</span>
                  <span className="text-2xs text-surface-500 ml-1">({quotasData.limitranges.length})</span>
                  {quotasData.limitranges.length > 0 && (
                    <button onClick={() => exportCSV(quotasData.limitranges.flatMap((lr: LimitRange) => lr.limits.map((i: any) => ({ namespace: lr.namespace, name: lr.name, type: i.type, resource: i.resource, min: i.min[i.resource] ?? '', max: i.max[i.resource] ?? '', defaultReq: i.defaultRequest[i.resource] ?? '', defaultLim: i.default[i.resource] ?? '' }))), 'limitranges.csv')}
                      className="ml-auto p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="Export CSV">
                      <Download className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {quotasData.limitranges.length === 0 && (
                  <div className="px-4 py-6 text-center">
                    <Server className="w-6 h-6 text-surface-600 mx-auto mb-2" />
                    <p className="text-sm text-surface-500">No LimitRanges configured</p>
                    <p className="text-2xs text-surface-600 mt-0.5">Define LimitRanges to set default CPU/memory constraints per namespace</p>
                  </div>
                )}
                {quotasData.limitranges.length > 0 && (
                <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-surface-800 bg-surface-950">
                      {['Name', 'Namespace', 'Type', 'Resource', 'Default Request', 'Default Limit', 'Min', 'Max'].map(h => (
                        <th key={h} className="px-3 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {quotasData.limitranges.flatMap((lr: LimitRange) =>
                      lr.limits.map((l, i) => (
                        <tr key={`${lr.namespace}/${lr.name}/${i}`} className="border-b border-surface-800/50 hover:bg-surface-800/40 transition-colors">
                          <td className="px-3 py-2.5 font-mono text-white">{lr.name}</td>
                          <td className="px-3 py-2.5 font-mono">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-surface-400">{lr.namespace}</span>
                              {i === 0 && (
                                (limitRangeCompliance[lr.namespace] ?? 0) > 0
                                  ? <span className="text-2xs font-semibold text-warning">{limitRangeCompliance[lr.namespace]} BestEffort pods</span>
                                  : <span className="text-2xs text-success">all constrained ✓</span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-surface-400">{l.type}</td>
                          <td className="px-3 py-2.5 text-surface-400">{l.resource}</td>
                          <td className="px-3 py-2.5 text-surface-500 font-mono">{l.defaultRequest[l.resource ?? ''] ?? '-'}</td>
                          <td className="px-3 py-2.5 text-surface-500 font-mono">{l.default[l.resource ?? ''] ?? '-'}</td>
                          <td className="px-3 py-2.5 text-surface-500 font-mono">{l.min[l.resource ?? ''] ?? '-'}</td>
                          <td className="px-3 py-2.5 text-surface-500 font-mono">{l.max[l.resource ?? ''] ?? '-'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                </div>
                )}
              </div>

            {/* Resource Quotas */}
            <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-amber-400" />
                  <span className="text-sm font-semibold text-white">Resource Quotas</span>
                  <span className="text-2xs text-surface-500 ml-1">({quotasData.quotas.length})</span>
                  {quotasData.quotas.length > 0 && (
                    <button onClick={() => exportCSV(quotasData.quotas.map((q: ResourceQuota) => ({ name: q.name, namespace: q.namespace, cpuReqUsed: q.cpuRequestUsed, cpuReqLimit: q.cpuRequestLimit, cpuLimUsed: q.cpuLimitUsed, cpuLimLimit: q.cpuLimitLimit, memReqUsed: q.memRequestUsed, memReqLimit: q.memRequestLimit, memLimUsed: q.memLimitUsed, memLimLimit: q.memLimitLimit, podUsed: q.podUsed, podLimit: q.podLimit })), 'resourcequotas.csv')}
                      className="ml-auto p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="Export CSV">
                      <Download className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {quotasData.quotas.length === 0 && (
                  <div className="px-4 py-6 text-center">
                    <Layers className="w-6 h-6 text-surface-600 mx-auto mb-2" />
                    <p className="text-sm text-surface-500">No ResourceQuotas configured</p>
                    <p className="text-2xs text-surface-600 mt-0.5">Namespaces are uncapped — create ResourceQuota objects to limit CPU, memory, and pod counts per namespace</p>
                  </div>
                )}
                {quotasData.quotas.length > 0 && (
                <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-surface-800 bg-surface-950">
                      {['Name', 'Namespace', 'CPU Request', 'CPU Limit', 'Mem Request', 'Mem Limit', 'Pods'].map(h => (
                        <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {quotasData.quotas.map((q: ResourceQuota) => {
                      const cpuReqPct = q.cpuRequestLimit > 0 ? q.cpuRequestUsed / q.cpuRequestLimit : 0
                      const cpuLimPct = q.cpuLimitLimit   > 0 ? q.cpuLimitUsed   / q.cpuLimitLimit   : 0
                      const memReqPct = q.memRequestLimit > 0 ? q.memRequestUsed / q.memRequestLimit : 0
                      const memLimPct = q.memLimitLimit   > 0 ? q.memLimitUsed   / q.memLimitLimit   : 0
                      const podPct    = q.podLimit        > 0 ? q.podUsed        / q.podLimit        : 0
                      const isHighUtil = [cpuReqPct, cpuLimPct, memReqPct, memLimPct, podPct].some(p => p >= 0.8)
                      const barCol = (pct: number) => pct >= 0.9 ? 'bg-danger' : pct >= 0.75 ? 'bg-warning' : 'bg-success'
                      const pctBar = (pct: number, label: string) => (
                        <div className="space-y-0.5 min-w-[80px]">
                          <div className="w-20 h-1.5 rounded-full bg-surface-700 overflow-hidden">
                            <div className={cn('h-full rounded-full', barCol(pct))} style={{ width: `${Math.min(pct * 100, 100)}%` }} />
                          </div>
                          <div className={cn('font-mono text-2xs', pct >= 0.9 ? 'text-danger font-semibold' : pct >= 0.75 ? 'text-warning' : 'text-surface-400')}>{label}</div>
                        </div>
                      )
                      return (
                        <tr key={`${q.namespace}/${q.name}`} className={cn('border-b border-surface-800/50 hover:bg-surface-800/40', isHighUtil && 'bg-warning/5')}>
                          <td className="px-4 py-2.5 font-mono text-white text-xs">{q.name}</td>
                          <td className="px-4 py-2.5 font-mono text-surface-400 text-xs">{q.namespace}</td>
                          <td className="px-4 py-2.5">{pctBar(cpuReqPct, `${q.cpuRequestUsed.toFixed(1)}/${q.cpuRequestLimit.toFixed(1)}`)}</td>
                          <td className="px-4 py-2.5">{pctBar(cpuLimPct, `${q.cpuLimitUsed.toFixed(1)}/${q.cpuLimitLimit.toFixed(1)}`)}</td>
                          <td className="px-4 py-2.5">{pctBar(memReqPct, `${q.memRequestUsed.toFixed(1)}/${q.memRequestLimit.toFixed(1)} Gi`)}</td>
                          <td className="px-4 py-2.5">{pctBar(memLimPct, `${q.memLimitUsed.toFixed(1)}/${q.memLimitLimit.toFixed(1)} Gi`)}</td>
                          <td className="px-4 py-2.5">{pctBar(podPct, `${q.podUsed}/${q.podLimit}`)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                </div>
                )}
              </div>

            {/* Network Policies */}
            <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                <Shield className="w-4 h-4 text-purple-400" />
                <span className="text-sm font-semibold text-white">Network Policies</span>
                <span className="text-2xs text-surface-500 ml-1">({netpolData.policies.length})</span>
                <select onChange={e => setNetpolNsFilter(e.target.value || null)} defaultValue=""
                  className="ml-auto text-2xs bg-surface-800 border border-surface-700 rounded px-2 py-1 text-white focus:outline-none focus:border-brand-500">
                  <option value="">All namespaces</option>
                  {(Array.from(new Set((netpolData.policies as K8sNetworkPolicy[]).map(np => np.namespace))) as string[]).sort().map(ns => (
                    <option key={ns} value={ns}>{ns}</option>
                  ))}
                </select>
                <div className="relative w-52">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-surface-500 pointer-events-none" />
                  <input value={netpolSearch} onChange={e => setNetpolSearch(e.target.value)} placeholder="Search policies…"
                    className="w-full bg-surface-800 border border-surface-700 rounded-lg pl-8 pr-3 py-1.5 text-2xs text-white placeholder-surface-500 focus:outline-none focus:border-brand-500" />
                </div>
                <button onClick={() => { const filtered = (netpolData.policies as K8sNetworkPolicy[]).filter(np => !netpolNsFilter || np.namespace === netpolNsFilter).filter(np => !netpolSearch || np.name.toLowerCase().includes(netpolSearch.toLowerCase()) || np.namespace.toLowerCase().includes(netpolSearch.toLowerCase())); exportCSV(filtered.map(np => ({ name: np.name, namespace: np.namespace, podSelector: JSON.stringify(np.podSelector ?? {}), policyTypes: (np.policyTypes ?? []).join(';'), ingressRules: np.ingress?.length ?? 0, egressRules: np.egress?.length ?? 0 })), 'networkpolicies.csv') }}
                  className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="Export CSV">
                  <Download className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-surface-800 bg-surface-950">
                    {['Name', 'Namespace', 'Pod Selector', 'Policy Types', 'Ingress Rules', 'Egress Rules', ''].map(h => (
                      <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {netpolData.policies
                    .filter((np: K8sNetworkPolicy) => !netpolNsFilter || np.namespace === netpolNsFilter)
                    .filter((np: K8sNetworkPolicy) => !netpolSearch || np.name.toLowerCase().includes(netpolSearch.toLowerCase()) || np.namespace.toLowerCase().includes(netpolSearch.toLowerCase()))
                    .map((np: K8sNetworkPolicy) => {
                      const npKey = `${np.namespace}/${np.name}`
                      const isExpNp = expandedNetpol === npKey
                      const hasRules = (np.ingress?.length ?? 0) > 0 || (np.egress?.length ?? 0) > 0
                      return (
                        <Fragment key={npKey}>
                          <tr className={cn('border-b border-surface-800/50 hover:bg-surface-800/40', hasRules && 'cursor-pointer')}
                            onClick={() => hasRules && setExpandedNetpol(isExpNp ? null : npKey)}>
                            <td className="px-4 py-2.5 font-mono text-white text-xs">
                              <div className="flex items-center gap-1.5">
                                {hasRules
                                  ? (isExpNp ? <ChevronDown className="w-3 h-3 text-surface-400 flex-shrink-0" /> : <ChevronRight className="w-3 h-3 text-surface-500 flex-shrink-0" />)
                                  : <span className="w-3 inline-block" />}
                                {np.name}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-surface-400 text-xs">{np.namespace}</td>
                            <td className="px-4 py-2.5 font-mono text-2xs text-brand-300">
                              {Object.keys(np.podSelector ?? {}).length === 0
                                ? <span className="text-surface-600 italic">all pods</span>
                                : Object.entries(np.podSelector ?? {}).slice(0, 2).map(([k, v]) => `${k}=${v}`).join(', ')}
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="flex gap-1">
                                {(np.policyTypes ?? []).map((t: string) => (
                                  <span key={t} className={cn('text-2xs px-1.5 py-0.5 rounded-full font-semibold border',
                                    t === 'Ingress' ? 'bg-brand-500/10 text-brand-400 border-brand-500/20' : 'bg-purple-500/10 text-purple-400 border-purple-500/20'
                                  )}>{t}</span>
                                ))}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 tabular-nums text-xs">
                              <span className={cn((np.ingressRules ?? 0) > 0 ? 'text-brand-400 font-semibold' : 'text-surface-600')}>{np.ingressRules ?? 0}</span>
                            </td>
                            <td className="px-4 py-2.5 tabular-nums text-xs">
                              <span className={cn((np.egressRules ?? 0) > 0 ? 'text-purple-400 font-semibold' : 'text-surface-600')}>{np.egressRules ?? 0}</span>
                            </td>
                            <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                              <div className="flex items-center gap-1">
                                <button onClick={() => setDescribeTarget({ kind: 'NetworkPolicy', namespace: np.namespace, name: np.name })}
                                  className="p-1.5 rounded-lg text-surface-600 hover:text-amber-400 hover:bg-amber-400/10 transition-all" title="Describe">
                                  <FileSearch className="w-3.5 h-3.5" />
                                </button>
                                <button onClick={() => setYamlTarget({ kind: 'NetworkPolicy', namespace: np.namespace, name: np.name })}
                                  className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="YAML">
                                  <FileCode2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                          {isExpNp && (
                            <tr className="bg-surface-950/60 border-b border-surface-800/50">
                              <td colSpan={7} className="px-6 py-4">
                                <div className="grid grid-cols-2 gap-4">
                                  {(np.ingress?.length ?? 0) > 0 && (
                                    <div>
                                      <p className="text-2xs font-semibold text-brand-400 uppercase tracking-wider mb-2">Ingress Rules ({np.ingress.length})</p>
                                      <div className="space-y-2">
                                        {np.ingress.map((rule, ri) => (
                                          <div key={ri} className="bg-surface-900 rounded-lg px-3 py-2 text-2xs space-y-1">
                                            <div className="text-surface-500">Rule {ri + 1}</div>
                                            {(rule.from?.length ?? 0) === 0
                                              ? <div className="text-success italic">Allow from all sources</div>
                                              : (rule.from ?? []).map((peer, pi) => (
                                                  <div key={pi} className="font-mono text-surface-300 space-y-0.5">
                                                    {peer.podSelector && <div>pods: <span className="text-brand-300">{Object.entries(peer.podSelector).map(([k,v])=>`${k}=${v}`).join(',') || 'all'}</span></div>}
                                                    {peer.namespaceSelector && <div>ns: <span className="text-purple-300">{Object.entries(peer.namespaceSelector).map(([k,v])=>`${k}=${v}`).join(',') || 'all'}</span></div>}
                                                    {peer.ipBlock && <div>cidr: <span className="text-amber-300">{peer.ipBlock.cidr}</span></div>}
                                                  </div>
                                                ))
                                            }
                                            {(rule.ports?.length ?? 0) > 0 && (
                                              <div className="flex gap-1 mt-1 flex-wrap">
                                                {(rule.ports ?? []).map((p, pi) => (
                                                  <span key={pi} className="bg-surface-800 font-mono px-1.5 py-0.5 rounded text-brand-300">{p.port}/{p.protocol}</span>
                                                ))}
                                              </div>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  {(np.egress?.length ?? 0) > 0 && (
                                    <div>
                                      <p className="text-2xs font-semibold text-purple-400 uppercase tracking-wider mb-2">Egress Rules ({np.egress.length})</p>
                                      <div className="space-y-2">
                                        {np.egress.map((rule, ri) => (
                                          <div key={ri} className="bg-surface-900 rounded-lg px-3 py-2 text-2xs space-y-1">
                                            <div className="text-surface-500">Rule {ri + 1}</div>
                                            {(rule.to?.length ?? 0) === 0
                                              ? <div className="text-success italic">Allow to all destinations</div>
                                              : (rule.to ?? []).map((peer, pi) => (
                                                  <div key={pi} className="font-mono text-surface-300 space-y-0.5">
                                                    {peer.podSelector && <div>pods: <span className="text-brand-300">{Object.entries(peer.podSelector).map(([k,v])=>`${k}=${v}`).join(',') || 'all'}</span></div>}
                                                    {peer.namespaceSelector && <div>ns: <span className="text-purple-300">{Object.entries(peer.namespaceSelector).map(([k,v])=>`${k}=${v}`).join(',') || 'all'}</span></div>}
                                                    {peer.ipBlock && <div>cidr: <span className="text-amber-300">{peer.ipBlock.cidr}</span></div>}
                                                  </div>
                                                ))
                                            }
                                            {(rule.ports?.length ?? 0) > 0 && (
                                              <div className="flex gap-1 mt-1 flex-wrap">
                                                {(rule.ports ?? []).map((p, pi) => (
                                                  <span key={pi} className="bg-surface-800 font-mono px-1.5 py-0.5 rounded text-purple-300">{p.port}/{p.protocol}</span>
                                                ))}
                                              </div>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                  {netpolData.policies.length === 0 && (
                    <tr><td colSpan={7} className="px-4 py-6 text-center text-surface-600 text-sm">No network policies found</td></tr>
                  )}
                </tbody>
              </table>
              </div>
            </div>

            {/* Priority Classes */}
            {pcData.priorityClasses.length > 0 && (
              <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-amber-400" />
                  <span className="text-sm font-semibold text-white">Priority Classes</span>
                  <span className="text-2xs text-surface-500 ml-1">({pcData.priorityClasses.length})</span>
                  <span className="text-2xs text-surface-600 ml-auto">higher value = preempts lower-priority pods</span>
                </div>
                <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-surface-800 bg-surface-950">
                      {['Name', 'Value', 'Preemption', 'Global Default', 'Description', 'Age'].map(h => (
                        <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pcData.priorityClasses.map((pc: K8sPriorityClass) => {
                      const isSystem = pc.value >= 1_000_000_000
                      const createdAgo = Math.round((Date.now() - new Date(pc.createdAt).getTime()) / 86_400_000)
                      return (
                        <tr key={pc.name} className="border-b border-surface-800/50 hover:bg-surface-800/40">
                          <td className="px-4 py-2.5 font-mono text-white text-xs">
                            <div className="flex items-center gap-1.5">
                              {pc.name}
                              {isSystem && <span className="text-2xs font-semibold text-purple-400 bg-purple-400/10 border border-purple-400/20 px-1 py-0.5 rounded">system</span>}
                              {pc.globalDefault && <span className="text-2xs font-semibold text-brand-400 bg-brand-400/10 border border-brand-400/20 px-1 py-0.5 rounded">default</span>}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 tabular-nums font-mono font-semibold text-xs text-amber-400">{pc.value.toLocaleString()}</td>
                          <td className="px-4 py-2.5 text-xs text-surface-400">{pc.preemptionPolicy}</td>
                          <td className="px-4 py-2.5">
                            {pc.globalDefault
                              ? <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                              : <span className="text-surface-600 text-2xs">—</span>}
                          </td>
                          <td className="px-4 py-2.5 text-surface-500 text-xs max-w-[260px] truncate" title={pc.description || undefined}>
                            {pc.description || <span className="text-surface-700 italic">no description</span>}
                          </td>
                          <td className="px-4 py-2.5 text-surface-500 text-xs">
                            {createdAgo === 0 ? 'today' : `${createdAgo}d`}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                </div>
              </div>
            )}

            {/* PodDisruptionBudgets */}
            <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                <Shield className="w-4 h-4 text-success" />
                <span className="text-sm font-semibold text-white">PodDisruptionBudgets</span>
                <span className="text-2xs text-surface-500 ml-1">({workloadsData.pdbs.length})</span>
                <span className="text-2xs text-surface-600 ml-auto">limits voluntary disruptions during node drain / upgrades</span>
              </div>
              {workloadsData.pdbs.length === 0 ? (
                <div className="px-4 py-8 text-center space-y-1">
                  <p className="text-sm text-surface-500">No PodDisruptionBudgets configured</p>
                  <p className="text-2xs text-surface-600">Without PDBs, all pods in a namespace can be evicted simultaneously during node drains or cluster upgrades</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-surface-800 bg-surface-950">
                      {['Name', 'Namespace', 'Min Available', 'Max Unavailable', 'Current / Desired', 'Expected Pods', 'Disruptions OK', ''].map(h => (
                        <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(workloadsData.pdbs as K8sPDB[]).map(pdb => {
                      const healthy  = pdb.currentHealthy >= pdb.desiredHealthy
                      const disruptOk = pdb.disruptionsAllowed > 0
                      return (
                        <tr key={`${pdb.namespace}/${pdb.name}`} className="border-b border-surface-800/50 hover:bg-surface-800/40">
                          <td className="px-4 py-2.5 font-mono text-white text-xs">{pdb.name}</td>
                          <td className="px-4 py-2.5 text-surface-400 text-xs">{pdb.namespace}</td>
                          <td className="px-4 py-2.5">
                            {pdb.minAvailable !== null
                              ? <span className="font-mono text-xs text-brand-400">{pdb.minAvailable}</span>
                              : <span className="text-surface-600 text-2xs">—</span>}
                          </td>
                          <td className="px-4 py-2.5">
                            {pdb.maxUnavailable !== null
                              ? <span className="font-mono text-xs text-purple-400">{pdb.maxUnavailable}</span>
                              : <span className="text-surface-600 text-2xs">—</span>}
                          </td>
                          <td className="px-4 py-2.5">
                            <span className={cn('font-mono text-xs font-semibold', healthy ? 'text-success' : 'text-warning')}>
                              {pdb.currentHealthy}/{pdb.desiredHealthy}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-surface-400 text-xs tabular-nums">{pdb.expectedPods}</td>
                          <td className="px-4 py-2.5">
                            <span className={cn('text-xs font-semibold px-2 py-0.5 rounded-full border tabular-nums',
                              disruptOk ? 'bg-success/10 text-success border-success/20' : 'bg-danger/10 text-danger border-danger/20'
                            )}>{pdb.disruptionsAllowed}</span>
                          </td>
                          <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                            <div className="flex items-center gap-1">
                              <button onClick={() => setDescribeTarget({ kind: 'PodDisruptionBudget', namespace: pdb.namespace, name: pdb.name })}
                                className="p-1.5 rounded-lg text-surface-600 hover:text-amber-400 hover:bg-amber-400/10 transition-all" title="Describe">
                                <FileSearch className="w-3.5 h-3.5" />
                              </button>
                              <button onClick={() => setYamlTarget({ kind: 'PodDisruptionBudget', namespace: pdb.namespace, name: pdb.name })}
                                className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="YAML">
                                <FileCode2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              )}
            </div>
          </div>
        )}

        {/* ── Container Security Scorecard (Policy tab addition) ── */}
        {tab === 'Policy' && (
          <div className="space-y-4 mt-4">
            <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                <Shield className="w-4 h-4 text-danger" />
                <span className="text-sm font-semibold text-white">Container Security Audit</span>
                <span className="text-2xs text-surface-500 ml-1">non-system pods</span>
                {containerSecData.findings.length > 0 && (
                  <span className="ml-2 text-2xs px-2 py-0.5 rounded-full bg-danger/10 text-danger border border-danger/20 font-semibold">
                    {containerSecData.findings.length} issues
                  </span>
                )}
                {containerSecData.findings.length > 0 && (
                  <select value={secCtxNsFilter ?? ''} onChange={e => setSecCtxNsFilter(e.target.value || null)}
                    className="ml-auto text-2xs bg-surface-800 border border-surface-700 rounded px-2 py-1 text-white focus:outline-none focus:border-brand-500">
                    <option value="">All namespaces</option>
                    {(Array.from(new Set(containerSecData.findings.map((f: { namespace: string }) => f.namespace))) as string[]).sort().map((ns: string) => (
                      <option key={ns} value={ns}>{ns}</option>
                    ))}
                  </select>
                )}
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-7 gap-0 divide-x divide-surface-800 border-b border-surface-800">
                {([
                  { label: 'Privileged',     value: containerSecData.summary.privilegedCount,      danger: true  },
                  { label: 'May Run Root',   value: containerSecData.summary.runAsRootCount,        danger: true  },
                  { label: 'Allow Priv Esc', value: containerSecData.summary.allowPrivEscCount,     danger: true  },
                  { label: 'Host Network',   value: containerSecData.summary.hostNetworkCount,      danger: true  },
                  { label: 'HostPath Vol',   value: containerSecData.summary.hostPathCount,         danger: false },
                  { label: 'No Seccomp',     value: containerSecData.summary.noSeccompCount,        danger: false },
                  { label: 'Writable RootFS',value: containerSecData.summary.noReadOnlyRootFsCount, danger: false },
                ] as { label: string; value: number; danger: boolean }[]).map(s => (
                  <div key={s.label} className="px-3 py-3 text-center">
                    <div className={cn('text-xl font-bold tabular-nums', s.danger && s.value > 0 ? 'text-danger' : s.value > 0 ? 'text-warning' : 'text-success')}>{s.value}</div>
                    <div className="text-2xs text-surface-500 mt-0.5 leading-tight">{s.label}</div>
                  </div>
                ))}
              </div>
              {containerSecData.findings.length > 0 && (
                <div className="overflow-y-auto max-h-[280px]">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 z-10">
                      <tr className="border-b border-surface-800 bg-surface-950">
                        {['Namespace', 'Pod', 'Container', 'Risks'].map(h => (
                          <th key={h} className="px-3 py-2 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {containerSecData.findings
                        .filter(f => !secCtxNsFilter || f.namespace === secCtxNsFilter)
                        .slice(0, 60)
                        .map((f, i) => {
                          const hasCrit = f.risks.some(r => ['privileged', 'hostNetwork', 'mayRunAsRoot'].includes(r))
                          return (
                            <tr key={i} className={cn('border-b border-surface-800/40 hover:bg-surface-800/30', hasCrit && 'bg-danger/5')}>
                              <td className="px-3 py-2 font-mono text-white">{f.namespace}</td>
                              <td className="px-3 py-2 font-mono text-surface-400 max-w-[180px] truncate" title={f.pod}>{f.pod}</td>
                              <td className="px-3 py-2 font-mono text-brand-300">{f.container}</td>
                              <td className="px-3 py-2">
                                <div className="flex flex-wrap gap-1">
                                  {f.risks.map(r => {
                                    const critRisks = new Set(['privileged', 'hostNetwork', 'mayRunAsRoot'])
                                    return (
                                      <span key={r} className={cn('text-2xs px-1.5 py-0.5 rounded font-semibold',
                                        critRisks.has(r) ? 'bg-danger/10 text-danger border border-danger/20' :
                                        'bg-warning/10 text-warning border border-warning/20'
                                      )}>{r}</span>
                                    )
                                  })}
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                    </tbody>
                  </table>
                </div>
              )}
              {containerSecData.findings.length === 0 && (
                <div className="px-4 py-6 text-center text-success text-sm font-semibold">
                  ✓ No container security issues detected in user namespaces
                </div>
              )}
            </div>
            {/* CRD Browser */}
            {crdsData.crds.length > 0 && (
              <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2 flex-wrap">
                  <Layers className="w-4 h-4 text-purple-400" />
                  <span className="text-sm font-semibold text-white">Custom Resource Definitions</span>
                  <span className="text-2xs text-surface-500 ml-1">({crdsData.crds.length})</span>
                  <div className="ml-auto flex flex-wrap gap-1">
                    <button onClick={() => setCrdGroupFilter(null)}
                      className={cn('text-2xs px-2 py-0.5 rounded border font-medium transition-all',
                        !crdGroupFilter ? 'bg-brand-500/20 text-brand-400 border-brand-500/30' : 'bg-surface-800 text-surface-500 border-surface-700 hover:border-surface-600'
                      )}>All</button>
                    {Array.from(new Set<string>(crdsData.crds.map((c: any) => c.group as string))).sort().slice(0, 8).map(g => (
                      <button key={g} onClick={() => setCrdGroupFilter(crdGroupFilter === g ? null : g as string)}
                        className={cn('text-2xs px-2 py-0.5 rounded border font-medium transition-all max-w-[160px] truncate',
                          crdGroupFilter === g ? 'bg-purple-500/20 text-purple-400 border-purple-500/30' : 'bg-surface-800 text-surface-500 border-surface-700 hover:border-surface-600'
                        )}>{g}</button>
                    ))}
                  </div>
                </div>
                <div className="overflow-y-auto max-h-[280px]">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 z-10">
                      <tr className="border-b border-surface-800 bg-surface-950">
                        {['Kind', 'Group', 'Scope', 'Versions', 'Status'].map(h => (
                          <th key={h} className="px-3 py-2 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {crdsData.crds
                        .filter(c => !crdGroupFilter || c.group === crdGroupFilter)
                        .map(crd => (
                          <tr key={crd.name} className="border-b border-surface-800/40 hover:bg-surface-800/30">
                            <td className="px-3 py-2 font-mono text-white">{crd.kind}</td>
                            <td className="px-3 py-2 font-mono text-surface-400 text-2xs truncate max-w-[200px]">{crd.group}</td>
                            <td className="px-3 py-2">
                              <span className={cn('text-2xs px-1.5 py-0.5 rounded border font-medium',
                                crd.scope === 'Cluster' ? 'bg-purple-500/10 text-purple-400 border-purple-500/20' : 'bg-brand-500/10 text-brand-400 border-brand-500/20'
                              )}>{crd.scope}</span>
                            </td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap gap-1">
                                {crd.versions.map(v => (
                                  <span key={v.name} className={cn('text-2xs px-1 py-0.5 rounded font-mono',
                                    v.storage ? 'bg-brand-500/10 text-brand-400' : 'bg-surface-700 text-surface-500',
                                    v.deprecated && 'line-through opacity-50'
                                  )} title={v.storage ? 'storage version' : undefined}>{v.name}</span>
                                ))}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              {crd.established
                                ? <span className="text-2xs text-success font-semibold">Established</span>
                                : <span className="text-2xs text-warning font-semibold animate-pulse">Installing…</span>}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {/* Admission Webhooks */}
            {(webhooksData.validating.length + webhooksData.mutating.length) > 0 && (
              <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-400" />
                  <span className="text-sm font-semibold text-white">Admission Webhooks</span>
                  <span className="text-2xs bg-amber-400/10 text-amber-400 border border-amber-400/20 px-1.5 py-0.5 rounded-full font-semibold ml-1">{webhooksData.validating.length} validating</span>
                  <span className="text-2xs bg-purple-400/10 text-purple-400 border border-purple-400/20 px-1.5 py-0.5 rounded-full font-semibold">{webhooksData.mutating.length} mutating</span>
                </div>
                <div className="overflow-y-auto max-h-[260px] divide-y divide-surface-800/40">
                  {[...webhooksData.validating, ...webhooksData.mutating].map((cfg: any) => {
                    const isWHExpanded = expandedWebhook === cfg.name
                    return (
                      <div key={cfg.name}>
                        <button
                          onClick={() => setExpandedWebhook(isWHExpanded ? null : cfg.name)}
                          className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-surface-800/30 text-left transition-colors"
                        >
                          <ChevronRight className={cn('w-3 h-3 text-surface-500 transition-transform', isWHExpanded && 'rotate-90')} />
                          <span className="text-xs font-mono text-white flex-1 truncate">{cfg.name}</span>
                          <span className={cn('text-2xs px-1.5 py-0.5 rounded border font-medium',
                            cfg.kind === 'Validating' ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' : 'bg-purple-500/10 text-purple-400 border-purple-500/20'
                          )}>{cfg.kind}</span>
                          <span className="text-2xs text-surface-500">{cfg.webhookCount} webhook{cfg.webhookCount !== 1 ? 's' : ''}</span>
                        </button>
                        {isWHExpanded && (
                          <div className="px-8 pb-3 space-y-2">
                            {cfg.webhooks.map((wh: any) => (
                              <div key={wh.name} className="bg-surface-800/50 rounded-xl px-3 py-2 text-2xs space-y-1">
                                <div className="font-mono text-surface-300 font-semibold">{wh.name}</div>
                                <div className="flex flex-wrap gap-2 text-surface-500">
                                  <span>service: <span className="text-brand-300">{wh.service}</span></span>
                                  <span className={cn('font-semibold', wh.failurePolicy === 'Fail' ? 'text-danger' : 'text-success')}>
                                    failurePolicy: {wh.failurePolicy}
                                  </span>
                                  <span>sideEffects: {wh.sideEffects}</span>
                                </div>
                                {(wh.operations.length > 0 || wh.resources.length > 0) && (
                                  <div className="flex flex-wrap gap-1">
                                    {wh.operations.map((op: string) => (
                                      <span key={op} className="bg-surface-700 text-surface-300 px-1.5 py-0.5 rounded font-mono">{op}</span>
                                    ))}
                                    {wh.resources.slice(0, 6).map((res: string) => (
                                      <span key={res} className="bg-brand-500/10 text-brand-400 px-1.5 py-0.5 rounded font-mono">{res}</span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── ConfigMap Browser ── */}
        {tab === 'Policy' && configmapsData.configmaps.length > 0 && (
          <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-3">
              <FolderOpen className="w-4 h-4 text-brand-400" />
              <span className="text-sm font-semibold text-white">ConfigMap Browser</span>
              <span className="text-2xs text-surface-500 ml-1">{configmapsData.configmaps.length} total</span>
              {(() => {
                const over512 = configmapsData.configmaps.filter((cm: any) => cm.sizeBytes > 524288).length
                const over900 = configmapsData.configmaps.filter((cm: any) => cm.sizeBytes > 921600).length
                return over512 > 0 ? (
                  <span className={cn('text-2xs px-2 py-0.5 rounded-full border font-semibold',
                    over900 > 0 ? 'bg-danger/10 text-danger border-danger/20' : 'bg-warning/10 text-warning border-warning/20'
                  )}>
                    {over900 > 0 ? `${over900} near 1 MB limit` : `${over512} oversized`}
                  </span>
                ) : null
              })()}
              <div className="ml-auto flex items-center gap-2">
                {Array.from(new Set<string>(configmapsData.configmaps.map((cm: any) => cm.namespace as string))).sort().map(ns => (
                  <button key={ns} onClick={() => setCmNsFilter(cmNsFilter === ns ? null : ns as string)}
                    className={cn('text-2xs px-2 py-0.5 rounded border', cmNsFilter === ns ? 'bg-brand-500/20 text-brand-300 border-brand-500/30' : 'bg-surface-800 text-surface-500 border-surface-700')}>
                    {ns}
                  </button>
                ))}
                <div className="relative">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-surface-500 pointer-events-none" />
                  <input value={cmSearch} onChange={e => setCmSearch(e.target.value)} placeholder="Search…"
                    className="pl-6 pr-2 py-1 rounded-lg bg-surface-800 border border-surface-700 text-xs text-white placeholder-surface-500 focus:outline-none focus:border-brand-500 w-36" />
                </div>
              </div>
            </div>
            <div className="divide-y divide-surface-800/40 max-h-[480px] overflow-y-auto">
              {configmapsData.configmaps
                .filter(cm => (!cmNsFilter || cm.namespace === cmNsFilter) && (!cmSearch || cm.name.toLowerCase().includes(cmSearch.toLowerCase()) || cm.keys.some(k => k.toLowerCase().includes(cmSearch.toLowerCase()))))
                .slice(0, 60)
                .map(cm => {
                  const key = `${cm.namespace}/${cm.name}`
                  const isOpen = cmExpanded === key
                  return (
                    <div key={key}>
                      <div className="px-4 py-2.5 flex items-center gap-3 hover:bg-surface-800/40 cursor-pointer" onClick={() => setCmExpanded(isOpen ? null : key)}>
                        {isOpen ? <ChevronDown className="w-3 h-3 text-brand-400 flex-shrink-0" /> : <ChevronRight className="w-3 h-3 text-surface-500 flex-shrink-0" />}
                        <span className="font-mono text-xs text-white">{cm.name}</span>
                        <span className="text-2xs text-surface-500">{cm.namespace}</span>
                        <span className={cn('text-2xs ml-auto', cm.sizeBytes > 921600 ? 'text-danger font-semibold' : cm.sizeBytes > 524288 ? 'text-warning font-semibold' : 'text-surface-600')}>{cm.keyCount} key{cm.keyCount !== 1 ? 's' : ''} · {Math.round(cm.sizeBytes / 1024 * 10) / 10} KB</span>
                        {cm.sizeBytes > 921600 && <span className="text-2xs px-1.5 py-0.5 rounded bg-danger/10 text-danger border border-danger/20">near limit</span>}
                        {cm.sizeBytes > 524288 && cm.sizeBytes <= 921600 && <span className="text-2xs px-1.5 py-0.5 rounded bg-warning/10 text-warning border border-warning/20">large</span>}
                        {cm.immutable && <span className="text-2xs px-1.5 py-0.5 rounded bg-surface-700 text-surface-400 border border-surface-600">immutable</span>}
                      </div>
                      {isOpen && (
                        <div className="px-6 pb-3 space-y-1.5">
                          {cm.keys.slice(0, 30).map(k => (
                            <div key={k} className="bg-surface-800/60 rounded-lg px-3 py-2">
                              <div className="text-2xs font-mono font-semibold text-brand-400 mb-0.5">{k}</div>
                              <pre className="text-2xs text-surface-300 whitespace-pre-wrap break-all max-h-24 overflow-y-auto font-mono leading-relaxed">{cm.data[k] ?? ''}</pre>
                            </div>
                          ))}
                          {cm.keyCount > 30 && <p className="text-2xs text-surface-500 italic">+{cm.keyCount - 30} more keys</p>}
                        </div>
                      )}
                    </div>
                  )
                })}
            </div>
          </div>
        )}

        {/* ── API Deprecation Scanner ── */}
        {tab === 'Policy' && (
          <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-3">
              <AlertTriangle className="w-4 h-4 text-warning" />
              <span className="text-sm font-semibold text-white">API Deprecation Scanner</span>
              {deprecationsData.serverVersion && <span className="text-2xs text-surface-500 font-mono">server {deprecationsData.serverVersion}</span>}
              {deprecationsData.findings.length > 0
                ? <span className="text-2xs px-2 py-0.5 rounded-full bg-danger/10 text-danger border border-danger/30 font-semibold animate-pulse">{deprecationsData.findings.length} deprecated resource{deprecationsData.findings.length !== 1 ? 's' : ''} found</span>
                : <span className="text-2xs px-2 py-0.5 rounded-full bg-success/10 text-success border border-success/20 font-semibold">Clean</span>}
            </div>
            {deprecationsData.findings.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-surface-500">
                No resources using deprecated or removed API versions detected.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-surface-950 border-b border-surface-800">
                      {['Severity', 'Kind', 'Name', 'Namespace', 'Using', 'Removed In', 'Replace With'].map(h => (
                        <th key={h} className="px-3 py-2 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {deprecationsData.findings.map((f, i) => (
                      <tr key={i} className="border-b border-surface-800/50 hover:bg-surface-800/40">
                        <td className="px-3 py-2">
                          <span className={cn('text-2xs px-2 py-0.5 rounded-full font-semibold border', f.severity === 'removed' ? 'bg-danger/10 text-danger border-danger/30' : 'bg-warning/10 text-warning border-warning/30')}>
                            {f.severity}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-surface-300">{f.kind}</td>
                        <td className="px-3 py-2 font-mono text-white">{f.name}</td>
                        <td className="px-3 py-2 text-surface-400">{f.namespace || '—'}</td>
                        <td className="px-3 py-2 font-mono text-danger text-2xs">{f.apiVersion}</td>
                        <td className="px-3 py-2 text-surface-300">v{f.removedIn}</td>
                        <td className="px-3 py-2 font-mono text-success text-2xs">{f.replacedBy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* -- RBAC TAB -- */}
        {tab === 'RBAC' && (
          <div className="space-y-4">

            {/* R5: RBAC Audit export bar */}
            <div className="flex items-center gap-2 justify-end">
              <button onClick={() => exportCSV(
                [...securityData.roleBindings, ...securityData.clusterRoleBindings].flatMap((rb: K8sRoleBinding) =>
                  (rb.subjects ?? []).map((s: any) => ({
                    binding: rb.name,
                    binding_namespace: rb.namespace ?? '',
                    scope: rb.isCluster ? 'Cluster' : 'Namespace',
                    role_ref: `${rb.roleRef.kind}/${rb.roleRef.name}`,
                    subject_kind: s.kind,
                    subject_name: s.name,
                    subject_namespace: s.namespace ?? '',
                    created_at: rb.createdAt,
                  }))
                ), 'rbac-audit.csv')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-800 border border-surface-700 text-xs text-surface-300 hover:text-white hover:border-brand-500/50 transition-all">
                <Download className="w-3.5 h-3.5" />
                Export RBAC Audit
              </button>
            </div>

            {/* ── RBAC Risk Scorecard ──────────────────────────────────── */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {([
                { label: 'Cluster-Admin',  value: rbacInsights.clusterAdminBindings.length, sub: rbacInsights.clusterAdminBindings.length === 0 ? 'none — good'    : `${rbacInsights.clusterAdminBindings.length} binding${rbacInsights.clusterAdminBindings.length > 1 ? 's' : ''}`, isRisk: true  },
                { label: 'Wildcard Roles',  value: rbacInsights.wildcardRoles.length,         sub: rbacInsights.wildcardRoles.length   === 0 ? 'none detected'  : 'verb or resource *',       isRisk: true  },
                { label: 'Secret Access',   value: rbacInsights.secretRoles.length,            sub: rbacInsights.secretRoles.length     === 0 ? 'none detected'  : 'roles read secrets',       isRisk: true  },
                { label: 'Priv Escalation', value: rbacInsights.escalationRoles.length,        sub: rbacInsights.escalationRoles.length === 0 ? 'none detected'  : 'impersonate/escalate/bind', isRisk: true  },
                { label: 'Unused SAs',      value: rbacInsights.unusedSAs.length,              sub: rbacInsights.unusedSAs.length       === 0 ? 'all referenced' : 'no bindings found',         isRisk: false },
                { label: 'Orphaned Roles',  value: rbacInsights.orphanedRoles.length,          sub: rbacInsights.orphanedRoles.length   === 0 ? 'all bound'      : 'no bindings found',         isRisk: false },
              ] as { label: string; value: number; sub: string; isRisk: boolean }[]).map(s => {
                const isBad  = s.isRisk && s.value > 0
                const valCls = isBad ? 'text-danger' : s.value === 0 ? 'text-success' : 'text-warning'
                return (
                  <div key={s.label} className={cn('rounded-xl border px-4 py-3', isBad ? 'border-danger/30 bg-danger/5' : 'bg-surface-900 border-surface-800')}>
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="text-2xs text-surface-500 font-semibold uppercase tracking-wider">{s.label}</div>
                      {s.isRisk && (
                        <span className={cn('text-2xs px-1.5 py-0.5 rounded-full border font-semibold',
                          isBad ? 'bg-danger/10 text-danger border-danger/20' : 'bg-success/10 text-success border-success/20'
                        )}>{isBad ? 'RISK' : 'OK'}</span>
                      )}
                    </div>
                    <div className="flex items-baseline gap-1 mb-1">
                      <span className={cn('text-2xl font-bold tabular-nums', valCls)}>{s.value}</span>
                      {!s.isRisk && <span className="text-sm text-surface-600"> items</span>}
                    </div>
                    <div className="text-2xs text-surface-500">{s.sub}</div>
                  </div>
                )
              })}
            </div>

            {/* ── RBAC Findings ────────────────────────────────────────── */}
            {(rbacInsights.clusterAdminBindings.length + rbacInsights.wildcardRoles.length + rbacInsights.secretRoles.length + rbacInsights.escalationRoles.length) > 0 && (
              <div className="rounded-2xl bg-surface-900 border border-danger/25 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-danger" />
                  <span className="text-sm font-semibold text-white">RBAC Risk Findings</span>
                  <span className="ml-0.5 text-2xs bg-danger/10 text-danger border border-danger/20 px-1.5 py-0.5 rounded-full font-semibold">
                    {rbacInsights.clusterAdminBindings.length + rbacInsights.wildcardRoles.length + rbacInsights.secretRoles.length + rbacInsights.escalationRoles.length}
                  </span>
                </div>
                <div className="divide-y divide-surface-800/40">
                  {rbacInsights.clusterAdminBindings.length > 0 && (
                    <div className="px-4 py-3">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="w-2 h-2 rounded-full bg-danger flex-shrink-0" />
                        <span className="text-xs font-semibold text-white">{rbacInsights.clusterAdminBindings.length} cluster-admin binding{rbacInsights.clusterAdminBindings.length > 1 ? 's' : ''}</span>
                        <span className="text-2xs text-surface-500">&mdash; full cluster read/write access</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 ml-4">
                        {rbacInsights.clusterAdminBindings.flatMap(rb => rb.subjects.map((s, i) => (
                          <span key={`${rb.name}/${i}`} className={cn('font-mono text-2xs px-1.5 py-0.5 rounded border flex items-center gap-1',
                            s.kind === 'ServiceAccount' ? 'bg-danger/20 border-danger/40 text-danger' : 'bg-danger/10 border-danger/20 text-danger/80'
                          )}>
                            {s.kind === 'ServiceAccount' ? '⚙ SA:' : s.kind === 'User' ? '👤' : '👥'} {s.name}{s.namespace ? `@${s.namespace}` : ''}
                            {s.kind === 'ServiceAccount' && <span className="ml-1 text-2xs bg-danger/30 border border-danger/40 px-1 py-0.5 rounded font-bold">HIGH RISK</span>}
                          </span>
                        )))}
                      </div>
                    </div>
                  )}
                  {rbacInsights.wildcardRoles.length > 0 && (
                    <div className="px-4 py-3">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="w-2 h-2 rounded-full bg-warning flex-shrink-0" />
                        <span className="text-xs font-semibold text-white">{rbacInsights.wildcardRoles.length} role{rbacInsights.wildcardRoles.length > 1 ? 's' : ''} with wildcard verb or resource (*)</span>
                        <span className="text-2xs text-surface-500">&mdash; overly broad permissions</span>
                      </div>
                      <div className="flex flex-wrap gap-1 ml-4">
                        {rbacInsights.wildcardRoles.map(r => (
                          <span key={r.name} className="font-mono text-2xs bg-warning/10 border border-warning/20 text-warning px-1.5 py-0.5 rounded">{r.name}</span>
                        ))}
                      </div>
                    </div>
                  )}
                  {rbacInsights.secretRoles.length > 0 && (
                    <div className="px-4 py-3">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="w-2 h-2 rounded-full bg-amber-400 flex-shrink-0" />
                        <span className="text-xs font-semibold text-white">{rbacInsights.secretRoles.length} role{rbacInsights.secretRoles.length > 1 ? 's' : ''} with secrets read access</span>
                        <span className="text-2xs text-surface-500">&mdash; can read sensitive credentials</span>
                      </div>
                      <div className="flex flex-wrap gap-1 ml-4">
                        {rbacInsights.secretRoles.map(r => (
                          <span key={r.name} className="font-mono text-2xs bg-amber-400/10 border border-amber-400/20 text-amber-400 px-1.5 py-0.5 rounded">{r.name}</span>
                        ))}
                      </div>
                    </div>
                  )}
                  {rbacInsights.escalationRoles.length > 0 && (
                    <div className="px-4 py-3">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="w-2 h-2 rounded-full bg-purple-400 flex-shrink-0" />
                        <span className="text-xs font-semibold text-white">{rbacInsights.escalationRoles.length} role{rbacInsights.escalationRoles.length > 1 ? 's' : ''} with privilege escalation verbs</span>
                        <span className="text-2xs text-surface-500">&mdash; impersonate / escalate / bind</span>
                      </div>
                      <div className="flex flex-wrap gap-1 ml-4">
                        {rbacInsights.escalationRoles.map(r => (
                          <span key={r.name} className="font-mono text-2xs bg-purple-400/10 border border-purple-400/20 text-purple-400 px-1.5 py-0.5 rounded">{r.name}</span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* R2: Orphaned Roles panel */}
            {rbacInsights.orphanedRoles.length > 0 && (
              <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-surface-500" />
                  <span className="text-sm font-semibold text-white">Orphaned Roles</span>
                  <span className="text-2xs text-surface-500 ml-1">no matching RoleBinding found — safe to remove</span>
                  <span className="ml-auto text-2xs bg-surface-700 text-surface-400 border border-surface-600 px-2 py-0.5 rounded-full">{rbacInsights.orphanedRoles.length}</span>
                  <button onClick={() => exportCSV(rbacInsights.orphanedRoles.map((r: K8sRole) => ({ name: r.name, namespace: r.namespace ?? '', type: r.isCluster ? 'ClusterRole' : 'Role', rules: r.rules.length, created_at: r.createdAt })), 'orphaned-roles.csv')}
                    className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="Export CSV">
                    <Download className="w-4 h-4" />
                  </button>
                </div>
                <div className="divide-y divide-surface-800/40 max-h-64 overflow-y-auto">
                  {rbacInsights.orphanedRoles.map((r: K8sRole) => {
                    const ageDays = Math.round((Date.now() - new Date(r.createdAt).getTime()) / 86_400_000)
                    const ageStr  = ageDays < 1 ? 'today' : ageDays < 30 ? `${ageDays}d` : ageDays < 365 ? `${Math.round(ageDays / 30)}mo` : `${Math.round(ageDays / 365)}y`
                    const isStale = ageDays > 90
                    return (
                      <div key={`${r.namespace ?? '_'}/${r.name}`} className="px-4 py-2.5 flex items-center gap-3 hover:bg-surface-800/40">
                        <span className={cn('text-2xs px-1.5 py-0.5 rounded-full font-semibold border',
                          r.isCluster ? 'bg-purple-500/10 text-purple-400 border-purple-500/20' : 'bg-brand-500/10 text-brand-400 border-brand-500/20'
                        )}>{r.isCluster ? 'ClusterRole' : 'Role'}</span>
                        <span className="font-mono text-xs text-white flex-1 min-w-0 truncate">{r.name}</span>
                        {r.namespace && <span className="text-2xs text-surface-500">{r.namespace}</span>}
                        <span className="text-2xs text-surface-600">{(r.rules ?? []).length} rule{(r.rules ?? []).length !== 1 ? 's' : ''}</span>
                        <span className={cn('text-2xs tabular-nums font-mono ml-1', isStale ? 'text-warning' : 'text-surface-500')} title={r.createdAt}>
                          {ageStr}{isStale && ' ⚠'}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* ── Who Can Do X ─────────────────────────────────────────── */}
            <div className="rounded-2xl bg-surface-900 border border-surface-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                <Search className="w-4 h-4 text-brand-400" />
                <span className="text-sm font-semibold text-white">Who Can Do X?</span>
                <span className="text-2xs text-surface-500 font-normal ml-1">traverse bindings → roles → rules</span>
              </div>
              <div className="px-4 py-3 flex flex-wrap items-end gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-2xs text-surface-500 font-semibold uppercase tracking-wider">Verb</label>
                  <input value={whoCanVerb} onChange={e => setWhoCanVerb(e.target.value)}
                    placeholder="get, list, delete, *…"
                    className="bg-surface-800 border border-surface-700 rounded-lg px-3 py-1.5 text-xs text-white placeholder-surface-600 focus:outline-none focus:border-brand-500 w-44" />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-2xs text-surface-500 font-semibold uppercase tracking-wider">Resource</label>
                  <input value={whoCanResource} onChange={e => setWhoCanResource(e.target.value)}
                    placeholder="pods, secrets, deployments…"
                    className="bg-surface-800 border border-surface-700 rounded-lg px-3 py-1.5 text-xs text-white placeholder-surface-600 focus:outline-none focus:border-brand-500 w-52" />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-2xs text-surface-500 font-semibold uppercase tracking-wider">Namespace <span className="text-surface-600 normal-case">(optional)</span></label>
                  <input value={whoCanNs} onChange={e => setWhoCanNs(e.target.value)}
                    placeholder="all namespaces"
                    className="bg-surface-800 border border-surface-700 rounded-lg px-3 py-1.5 text-xs text-white placeholder-surface-600 focus:outline-none focus:border-brand-500 w-44" />
                </div>
                {(whoCanVerb || whoCanResource || whoCanNs) && (
                  <button onClick={() => { setWhoCanVerb(''); setWhoCanResource(''); setWhoCanNs('') }}
                    className="text-2xs text-surface-500 hover:text-white px-2 py-1.5 rounded-lg hover:bg-surface-700 transition-all mb-0.5">
                    Clear
                  </button>
                )}
              </div>
              {(whoCanVerb.trim() || whoCanResource.trim()) && (
                <div className="border-t border-surface-800 px-4 py-3">
                  {whoCanResults.length === 0 ? (
                    <div className="text-xs text-surface-500 italic">No subjects found with that permission.</div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {whoCanResults.map((res, i) => (
                        <div key={i} className="flex flex-col gap-0.5 bg-surface-800 border border-surface-700 rounded-lg px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs">{res.kind === 'ServiceAccount' ? '⚙' : res.kind === 'User' ? '👤' : '👥'}</span>
                            <span className="font-mono text-xs font-semibold text-white">{res.subject}</span>
                            {res.bindingNs && <span className="text-2xs text-surface-500">@{res.bindingNs}</span>}
                          </div>
                          <div className="text-2xs text-surface-600 font-mono truncate max-w-[260px]" title={res.via}>{res.via}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-2 text-2xs text-surface-600">{whoCanResults.length} subject{whoCanResults.length !== 1 ? 's' : ''} matched</div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {securityData.components.length === 0 ? (
                <div className="col-span-3 rounded-xl border border-surface-800 bg-surface-900 px-4 py-6 text-center text-surface-500 text-sm">
                  Component status unavailable (requires direct API access)
                </div>
              ) : securityData.components.map((c: K8sComponentStatus) => (
                <div key={c.name} className={`rounded-xl border px-4 py-3 flex items-center gap-3 ${c.healthy ? 'border-success/20 bg-success/5' : 'border-danger/30 bg-danger/5'}`}>
                  <Shield className={`w-6 h-6 flex-shrink-0 ${c.healthy ? 'text-success' : 'text-danger'}`} />
                  <div className="min-w-0">
                    <div className={`text-sm font-semibold ${c.healthy ? 'text-success' : 'text-danger'}`}>{c.name}</div>
                    <div className="text-2xs text-surface-500 truncate">{c.healthy ? 'Healthy' : (c.error || 'Unhealthy')}</div>
                  </div>
                </div>
              ))}
            </div>
            <div className="rounded-xl border border-surface-800 bg-surface-900 overflow-hidden">
              <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                <Shield className="w-4 h-4 text-brand-400" />
                <span className="text-sm font-semibold text-white">Secrets by Namespace</span>
                <span className="text-2xs text-surface-500 font-normal ml-1">
                  ({securityData.secrets.reduce((a: number, s: K8sSecretCount) => a + s.count, 0)} total &mdash; names only, values never exposed)
                </span>
              </div>
              <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-surface-800 bg-surface-950">
                    {['Namespace', 'Count', 'Types'].map(h => (
                      <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {securityData.secrets.map((s: K8sSecretCount) => {
                    const isSystem = ['kube-system', 'kube-public', 'kube-node-lease'].includes(s.namespace)
                    const items = s.items ?? []
                    const isExpanded = expandedSecretNs === s.namespace
                    const byType = items.reduce((acc, item) => {
                      const short = SECRET_TYPE_SHORT[item.type] ?? item.type.split('/').pop() ?? item.type
                      acc[short] = (acc[short] ?? 0) + 1
                      return acc
                    }, {} as Record<string, number>)
                    return (
                      <Fragment key={s.namespace}>
                        <tr
                          className={cn('border-b border-surface-800/50 hover:bg-surface-800/40', items.length > 0 && 'cursor-pointer')}
                          onClick={() => items.length > 0 && setExpandedSecretNs(isExpanded ? null : s.namespace)}
                        >
                          <td className="px-4 py-2.5 font-mono text-white text-xs">
                            <div className="flex items-center gap-1.5">
                              {items.length > 0
                                ? (isExpanded
                                    ? <ChevronDown className="w-3 h-3 text-surface-500 flex-shrink-0" />
                                    : <ChevronRight className="w-3 h-3 text-surface-500 flex-shrink-0" />)
                                : <span className="w-3" />}
                              {s.namespace}
                              {isSystem && <span className="ml-1 text-2xs px-1.5 py-0.5 rounded border bg-surface-700/50 text-surface-500 border-surface-700">sys</span>}
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 rounded-full bg-surface-800 w-24">
                                <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min((s.count / (Math.max(...securityData.secrets.map((x: K8sSecretCount) => x.count), 1))) * 100, 100)}%` }} />
                              </div>
                              <span className="text-surface-300 text-xs tabular-nums font-semibold">{s.count}</span>
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-wrap gap-1">
                              {Object.entries(byType).map(([typeName, cnt]) => (
                                <span key={typeName} className={cn(
                                  'text-2xs px-1.5 py-0.5 rounded-full border tabular-nums',
                                  typeName === 'Opaque'   ? 'bg-amber-500/10 text-amber-300 border-amber-500/20' :
                                  typeName === 'TLS'      ? 'bg-teal-500/10 text-teal-300 border-teal-500/20' :
                                  typeName === 'Registry' ? 'bg-brand-500/10 text-brand-300 border-brand-500/20' :
                                  'bg-surface-700/50 text-surface-400 border-surface-600'
                                )}>{cnt} {typeName}</span>
                              ))}
                            </div>
                          </td>
                        </tr>
                        {isExpanded && items.length > 0 && (
                          <tr className="border-b border-surface-800">
                            <td colSpan={3} className="bg-surface-950 px-4 py-3">
                              <div className="grid grid-cols-3 gap-1.5 max-h-56 overflow-y-auto pr-1">
                                {[...items].sort((a, b) => a.name.localeCompare(b.name)).map(item => {
                                  const short = SECRET_TYPE_SHORT[item.type] ?? item.type.split('/').pop() ?? item.type
                                  const ageDays = Math.round((Date.now() - new Date(item.createdAt).getTime()) / 86_400_000)
                                  const ageStr = ageDays === 0 ? 'today' : ageDays < 30 ? `${ageDays}d` : `${Math.round(ageDays / 30)}mo`
                                  return (
                                    <div key={item.name} className="flex items-center gap-2 bg-surface-900 border border-surface-800 rounded-lg px-2.5 py-1.5 min-w-0">
                                      <span className="font-mono text-2xs text-white truncate flex-1 min-w-0" title={item.name}>{item.name}</span>
                                      <span className={cn('text-2xs flex-shrink-0',
                                        short === 'Opaque'   ? 'text-amber-400' :
                                        short === 'TLS'      ? 'text-teal-400' :
                                        short === 'Registry' ? 'text-brand-400' :
                                        'text-surface-500'
                                      )}>{short}</span>
                                      <span className="text-2xs text-surface-600 flex-shrink-0">{ageStr}</span>
                                    </div>
                                  )
                                })}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
              </div>
            </div>
            <div className="rounded-xl border border-surface-800 bg-surface-900 overflow-hidden">
              <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                <Shield className="w-4 h-4 text-purple-400" />
                <span className="text-sm font-semibold text-white">Service Accounts</span>
                <span className="text-2xs text-surface-500 font-normal ml-1">({securityData.serviceAccounts.length})</span>
                <div className="ml-auto relative w-44">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-surface-500 pointer-events-none" />
                  <input value={saSearch} onChange={e => setSaSearch(e.target.value)} placeholder="Search SAs…"
                    className="w-full bg-surface-800 border border-surface-700 rounded-lg pl-8 pr-3 py-1.5 text-2xs text-white placeholder-surface-500 focus:outline-none focus:border-brand-500" />
                </div>
                <button onClick={() => exportCSV(securityData.serviceAccounts.map((sa: K8sServiceAccount) => ({ name: sa.name, namespace: sa.namespace, boundRoles: rbacInsights.saBoundCount[`${sa.namespace}/${sa.name}`] ?? 0, secrets: sa.secrets, createdAt: sa.createdAt })), 'serviceaccounts.csv')}
                  className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="Export CSV">
                  <Download className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-x-auto overflow-y-auto max-h-[360px]">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10">
                    <tr className="border-b border-surface-800 bg-surface-950">
                      {['Name', 'Namespace', 'Bound Roles', 'Secrets', 'Created', ''].map(h => (
                        <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {securityData.serviceAccounts
                      .filter((sa: K8sServiceAccount) => !saSearch || sa.name.toLowerCase().includes(saSearch.toLowerCase()) || sa.namespace.toLowerCase().includes(saSearch.toLowerCase()))
                      .map((sa: K8sServiceAccount) => {
                      const ago = Math.round((Date.now() - new Date(sa.createdAt).getTime()) / 60000)
                      const ageStr = ago < 60 ? `${ago}m ago` : ago < 1440 ? `${Math.round(ago/60)}h ago` : `${Math.round(ago/1440)}d ago`
                      const isDefault = sa.name === 'default'
                      const saKey = `${sa.namespace}/${sa.name}`
                      const boundCount = rbacInsights.saBoundCount[saKey] ?? 0
                      const bindings   = rbacInsights.saBindings[saKey] ?? []
                      const isExpanded = expandedSA === saKey
                      return (
                        <Fragment key={saKey}>
                          <tr
                            className={cn('border-b border-surface-800/50 hover:bg-surface-800/40 cursor-pointer', isExpanded && 'bg-surface-800/20')}
                            onClick={() => setExpandedSA(isExpanded ? null : saKey)}
                          >
                            <td className="px-4 py-2.5 font-mono text-xs text-white">
                              <div className="flex items-center gap-1.5">
                                {isExpanded
                                  ? <ChevronDown className="w-3 h-3 text-surface-400 flex-shrink-0" />
                                  : <ChevronRight className="w-3 h-3 text-surface-500 flex-shrink-0" />}
                                {sa.name}
                                {isDefault && <span className="text-2xs px-1.5 py-0.5 rounded border bg-surface-700/50 text-surface-500 border-surface-700">default</span>}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-surface-400 text-xs">{sa.namespace}</td>
                            <td className="px-4 py-2.5">
                              {boundCount > 0
                                ? <span className="text-xs font-semibold text-brand-400 tabular-nums">{boundCount}</span>
                                : <span className="text-surface-600 text-2xs">—</span>}
                            </td>
                            <td className="px-4 py-2.5 text-surface-400 text-xs tabular-nums">{sa.secrets}</td>
                            <td className="px-4 py-2.5 text-surface-600 text-xs">{ageStr}</td>
                            <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                              <div className="flex items-center gap-1">
                                <button onClick={() => setDescribeTarget({ kind: 'ServiceAccount', namespace: sa.namespace, name: sa.name })}
                                  className="p-1.5 rounded-lg text-surface-600 hover:text-amber-400 hover:bg-amber-400/10 transition-all" title="Describe">
                                  <FileSearch className="w-3.5 h-3.5" />
                                </button>
                                <button onClick={() => setYamlTarget({ kind: 'ServiceAccount', namespace: sa.namespace, name: sa.name })}
                                  className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="YAML">
                                  <FileCode2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr className="border-b border-surface-800">
                              <td colSpan={6} className="bg-surface-950 px-6 py-3">
                                {bindings.length === 0 ? (
                                  <span className="text-2xs text-surface-600 italic">No bindings found — this SA has no RBAC permissions</span>
                                ) : (
                                  <div className="flex flex-col gap-1.5">
                                    {bindings.map((b, i) => (
                                      <div key={i} className="flex items-center gap-2 text-2xs">
                                        <span className="font-mono text-surface-400">{b.bindingName}</span>
                                        <span className="text-surface-600">→</span>
                                        <span className="font-mono font-semibold text-white">{b.roleName}</span>
                                        <span className={cn('px-1.5 py-0.5 rounded-full border font-semibold',
                                          b.roleKind === 'ClusterRole'
                                            ? 'bg-purple-500/10 text-purple-400 border-purple-500/20'
                                            : 'bg-brand-500/10 text-brand-400 border-brand-500/20'
                                        )}>{b.roleKind}</span>
                                        {b.bindingNs
                                          ? <span className="text-surface-600">in {b.bindingNs}</span>
                                          : <span className="text-surface-600 italic">cluster-wide</span>}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                    {securityData.serviceAccounts.length === 0 && (
                      <tr><td colSpan={6} className="px-4 py-8 text-center text-surface-600 text-sm">No service accounts found</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Roles */}
            {(securityData.roles.length > 0 || securityData.clusterRoles.length > 0) ? (
              <div className="rounded-xl border border-surface-800 bg-surface-900 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-400" />
                  <span className="text-sm font-semibold text-white">Roles</span>
                  <span className="text-2xs text-surface-500 ml-1">({securityData.roles.length} namespace · {securityData.clusterRoles.length} cluster)</span>
                  <select onChange={e => setRoleNsFilter(e.target.value || null)} defaultValue=""
                    className="ml-auto text-2xs bg-surface-800 border border-surface-700 rounded px-2 py-1 text-white focus:outline-none focus:border-brand-500">
                    <option value="">All namespaces</option>
                    {(Array.from(new Set(securityData.roles.map((r: K8sRole) => r.namespace).filter(Boolean))) as string[]).sort().map(ns => (
                      <option key={ns} value={ns}>{ns}</option>
                    ))}
                  </select>
                  <div className="relative w-44">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-surface-500 pointer-events-none" />
                    <input value={roleSearch} onChange={e => setRoleSearch(e.target.value)} placeholder="Search roles…"
                      className="w-full bg-surface-800 border border-surface-700 rounded-lg pl-8 pr-3 py-1.5 text-2xs text-white placeholder-surface-500 focus:outline-none focus:border-brand-500" />
                  </div>
                  <button onClick={() => exportCSV([...securityData.roles.map((r: K8sRole) => ({ ...r, scope: 'Namespace' })), ...securityData.clusterRoles.map((r: K8sRole) => ({ ...r, scope: 'Cluster' }))].map((r: K8sRole & { scope: string }) => ({ name: r.name, namespace: r.namespace ?? '', scope: r.scope, rules: (r.rules ?? []).length })), 'roles.csv')}
                    className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="Export CSV">
                    <Download className="w-4 h-4" />
                  </button>
                </div>
                <div className="overflow-x-auto overflow-y-auto max-h-[480px]">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 z-10">
                      <tr className="border-b border-surface-800 bg-surface-950">
                        {['Name', 'Namespace', 'Scope', 'Risk', 'Rules', ''].map(h => (
                          <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {[...securityData.roles.map((r: K8sRole) => ({ ...r, scope: 'Namespace' })),
                        ...securityData.clusterRoles.map((r: K8sRole) => ({ ...r, scope: 'Cluster' }))
                      ].filter((r: K8sRole & { scope: string }) =>
                        (!roleNsFilter || r.namespace === roleNsFilter) &&
                        (!roleSearch || r.name.toLowerCase().includes(roleSearch.toLowerCase()) || (r.namespace ?? '').toLowerCase().includes(roleSearch.toLowerCase()))
                      ).map((r: K8sRole & { scope: string }) => {
                        const roleKey = `${r.namespace ?? '_'}/${r.name}`
                        const isExpanded = expandedRole === roleKey
                        const rules = r.rules ?? []
                        const isWildcard   = rules.some((rule: K8sRoleRule) => rule.verbs.includes('*') || rule.resources.includes('*'))
                        const isSecret     = rules.some((rule: K8sRoleRule) =>
                          (rule.resources.includes('secrets') || rule.resources.includes('*')) &&
                          rule.verbs.some((v: string) => ['get', 'list', 'watch', '*'].includes(v))
                        )
                        const PRIV_ESC = new Set(['impersonate', 'escalate', 'bind'])
                        const isEscalation = rules.some((rule: K8sRoleRule) => rule.verbs.some((v: string) => PRIV_ESC.has(v)))
                        const riskLabel = isWildcard ? 'wildcard' : isEscalation ? 'escalate' : isSecret ? 'secret' : null
                        const riskCls   = isWildcard ? 'bg-warning/10 text-warning border-warning/20' : isEscalation ? 'bg-purple-400/10 text-purple-400 border-purple-400/20' : 'bg-amber-400/10 text-amber-400 border-amber-400/20'
                        return (
                          <Fragment key={roleKey}>
                            <tr className={cn('border-b border-surface-800/50 hover:bg-surface-800/40 cursor-pointer', isExpanded && 'bg-surface-800/20')}
                              onClick={() => setExpandedRole(isExpanded ? null : roleKey)}>
                              <td className="px-4 py-2.5 font-mono text-white text-xs">
                                <div className="flex items-center gap-1.5">
                                  {isExpanded ? <ChevronDown className="w-3 h-3 text-surface-400 flex-shrink-0" /> : <ChevronRight className="w-3 h-3 text-surface-500 flex-shrink-0" />}
                                  {r.name}
                                </div>
                              </td>
                              <td className="px-4 py-2.5 text-surface-400 text-xs">{r.namespace ?? <span className="text-surface-600">—</span>}</td>
                              <td className="px-4 py-2.5">
                                <span className={cn('text-2xs px-1.5 py-0.5 rounded-full font-semibold border',
                                  r.scope === 'Cluster' ? 'bg-purple-500/10 text-purple-400 border-purple-500/20' : 'bg-brand-500/10 text-brand-400 border-brand-500/20'
                                )}>{r.scope}</span>
                              </td>
                              <td className="px-4 py-2.5">
                                {riskLabel
                                  ? <span className={cn('text-2xs px-1.5 py-0.5 rounded font-semibold border', riskCls)}>{riskLabel}</span>
                                  : <span className="text-surface-600 text-2xs">—</span>}
                              </td>
                              <td className="px-4 py-2.5 text-surface-400 text-xs tabular-nums">{(r.rules ?? []).length}</td>
                              <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                                <div className="flex items-center gap-1">
                                  <button onClick={() => setDescribeTarget({ kind: r.isCluster ? 'ClusterRole' : 'Role', namespace: r.namespace ?? '', name: r.name })}
                                    className="p-1.5 rounded-lg text-surface-600 hover:text-amber-400 hover:bg-amber-400/10 transition-all" title="Describe">
                                    <FileSearch className="w-3.5 h-3.5" />
                                  </button>
                                  <button onClick={() => setYamlTarget({ kind: r.isCluster ? 'ClusterRole' : 'Role', namespace: r.namespace ?? '', name: r.name })}
                                    className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="YAML">
                                    <FileCode2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr className="bg-surface-950/60 border-b border-surface-800/50">
                                <td colSpan={6} className="px-6 py-3">
                                  <div className="space-y-1.5">
                                    {(r.rules ?? []).map((rule: K8sRoleRule, ri: number) => (
                                      <div key={ri} className="grid grid-cols-3 gap-4 bg-surface-900 rounded-lg px-3 py-2 text-2xs">
                                        <div>
                                          <span className="text-surface-600 mr-1.5">apiGroups</span>
                                          <span className="font-mono text-surface-400">{(rule.apiGroups ?? []).join(', ') || <span className="text-surface-600 italic">core</span>}</span>
                                        </div>
                                        <div>
                                          <span className="text-surface-600 mr-1.5">resources</span>
                                          <span className="font-mono text-brand-300">{(rule.resources ?? []).join(', ') || '—'}</span>
                                        </div>
                                        <div>
                                          <span className="text-surface-600 mr-1.5">verbs</span>
                                          <span className={cn('font-mono', (rule.verbs ?? []).includes('*') ? 'text-danger' : 'text-surface-300')}>
                                            {(rule.verbs ?? []).join(', ') || '—'}
                                          </span>
                                        </div>
                                      </div>
                                    ))}
                                    {(r.rules ?? []).length === 0 && <div className="text-2xs text-surface-600 italic">No rules defined</div>}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-surface-800 bg-surface-900 px-4 py-8 text-center">
                <p className="text-sm text-surface-500">No Roles or ClusterRoles found</p>
              </div>
            )}

            {/* RoleBindings */}
            {(securityData.roleBindings.length > 0 || securityData.clusterRoleBindings.length > 0) ? (
              <div className="rounded-xl border border-surface-800 bg-surface-900 overflow-hidden">
                <div className="px-4 py-3 border-b border-surface-800 flex items-center gap-2">
                  <GitBranch className="w-4 h-4 text-brand-400" />
                  <span className="text-sm font-semibold text-white">Role Bindings</span>
                  <span className="text-2xs text-surface-500 ml-1">({securityData.roleBindings.length} namespace · {securityData.clusterRoleBindings.length} cluster)</span>
                  <div className="ml-auto relative w-48">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-surface-500 pointer-events-none" />
                    <input value={bindingSearch} onChange={e => setBindingSearch(e.target.value)} placeholder="Search bindings…"
                      className="w-full bg-surface-800 border border-surface-700 rounded-lg pl-8 pr-3 py-1.5 text-2xs text-white placeholder-surface-500 focus:outline-none focus:border-brand-500" />
                  </div>
                  <button onClick={() => exportCSV([...securityData.roleBindings, ...securityData.clusterRoleBindings].map((rb: K8sRoleBinding) => ({ name: rb.name, namespace: rb.namespace ?? '', roleRef: `${rb.roleRef.kind}/${rb.roleRef.name}`, subjects: (rb.subjects ?? []).map((s: any) => `${s.kind}/${s.name}`).join(';') })), 'rolebindings.csv')}
                    className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="Export CSV">
                    <Download className="w-4 h-4" />
                  </button>
                </div>
                <div className="overflow-x-auto overflow-y-auto max-h-[360px]">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 z-10">
                      <tr className="border-b border-surface-800 bg-surface-950">
                        {['Binding', 'Namespace', 'Role Ref', 'Subjects', ''].map(h => (
                          <th key={h} className="px-4 py-2.5 text-left text-2xs font-semibold text-surface-500 uppercase tracking-wider">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {[...securityData.roleBindings, ...securityData.clusterRoleBindings]
                        .filter((rb: K8sRoleBinding) => !bindingSearch ||
                          rb.name.toLowerCase().includes(bindingSearch.toLowerCase()) ||
                          rb.roleRef.name.toLowerCase().includes(bindingSearch.toLowerCase()) ||
                          rb.subjects.some((s: any) => s.name.toLowerCase().includes(bindingSearch.toLowerCase()))
                        )
                        .map((rb: K8sRoleBinding) => {
                          const isAdmin = rb.roleRef.name === 'cluster-admin'
                          const rbKey = `${rb.namespace ?? '_'}/${rb.name}`
                          const isExpBind = expandedBinding === rbKey
                          return (
                            <Fragment key={rbKey}>
                              <tr className={cn('border-b border-surface-800/50 hover:bg-surface-800/40 cursor-pointer', isAdmin && 'bg-danger/5', isExpBind && 'bg-surface-800/20')}
                                onClick={() => setExpandedBinding(isExpBind ? null : rbKey)}>
                                <td className="px-4 py-2.5 font-mono text-white text-xs">
                                  <div className="flex items-center gap-1.5">
                                    {isExpBind ? <ChevronDown className="w-3 h-3 text-surface-400 flex-shrink-0" /> : <ChevronRight className="w-3 h-3 text-surface-500 flex-shrink-0" />}
                                    {rb.name}
                                  </div>
                                </td>
                                <td className="px-4 py-2.5 text-surface-400 text-xs">{rb.namespace ?? <span className="text-surface-600 italic">cluster-wide</span>}</td>
                                <td className="px-4 py-2.5">
                                  <span className={cn('font-mono text-2xs px-1.5 py-0.5 rounded', isAdmin ? 'bg-danger/10 text-danger' : 'bg-amber-500/10 text-amber-300')}>
                                    {rb.roleRef?.kind}/{rb.roleRef?.name}
                                  </span>
                                </td>
                                <td className="px-4 py-2.5">
                                  <div className="flex flex-wrap gap-1">
                                    {(rb.subjects ?? []).slice(0, 4).map((s: any, i: number) => (
                                      <span key={i} className="text-2xs px-1.5 py-0.5 rounded bg-surface-800 text-surface-300 font-mono">
                                        {s.kind === 'ServiceAccount' ? '⚙' : s.kind === 'User' ? '👤' : '👥'} {s.name}
                                      </span>
                                    ))}
                                    {(rb.subjects ?? []).length > 4 && (
                                      <span className="text-2xs text-surface-500 cursor-pointer hover:text-white">+{(rb.subjects ?? []).length - 4} more</span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                                  <div className="flex items-center gap-1">
                                    <button onClick={() => setDescribeTarget({ kind: rb.isCluster ? 'ClusterRoleBinding' : 'RoleBinding', namespace: rb.namespace ?? '', name: rb.name })}
                                      className="p-1.5 rounded-lg text-surface-600 hover:text-amber-400 hover:bg-amber-400/10 transition-all" title="Describe">
                                      <FileSearch className="w-3.5 h-3.5" />
                                    </button>
                                    <button onClick={() => setYamlTarget({ kind: rb.isCluster ? 'ClusterRoleBinding' : 'RoleBinding', namespace: rb.namespace ?? '', name: rb.name })}
                                      className="p-1.5 rounded-lg text-surface-600 hover:text-brand-400 hover:bg-brand-400/10 transition-all" title="YAML">
                                      <FileCode2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                              {isExpBind && (rb.subjects ?? []).length > 0 && (
                                <tr className="border-b border-surface-800">
                                  <td colSpan={5} className="bg-surface-950 px-6 py-3">
                                    <div className="flex flex-wrap gap-2">
                                      {(rb.subjects ?? []).map((s: any, i: number) => (
                                        <div key={i} className="flex items-center gap-1.5 bg-surface-900 border border-surface-800 rounded-lg px-2.5 py-1.5">
                                          <span className="text-xs">{s.kind === 'ServiceAccount' ? '⚙' : s.kind === 'User' ? '👤' : '👥'}</span>
                                          <span className="font-mono text-2xs text-white">{s.name}</span>
                                          {s.namespace && <span className="text-2xs text-surface-500">@{s.namespace}</span>}
                                          <span className="text-2xs text-surface-600 border border-surface-700 rounded px-1">{s.kind}</span>
                                        </div>
                                      ))}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          )
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-surface-800 bg-surface-900 px-4 py-8 text-center">
                <p className="text-sm text-surface-500">No RoleBindings or ClusterRoleBindings found</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
    {/* Container Detail Drawer */}
    {selectedContainer && (
      <>
        <div className="fixed inset-0 bg-black/40 z-40" onClick={() => setSelectedContainer(null)} />
        <ContainerDrawer
          container={selectedContainer.container}
          pod={selectedContainer.pod}
          namespace={selectedContainer.namespace}
          onClose={() => setSelectedContainer(null)}
          onLog={() => { setLogTarget({ pod: selectedContainer.pod, namespace: selectedContainer.namespace, container: selectedContainer.container.name }); setSelectedContainer(null) }}
          onExec={() => { setExecTarget({ pod: selectedContainer.pod, namespace: selectedContainer.namespace, container: selectedContainer.container.name }); setSelectedContainer(null) }}
        />
      </>
    )}
    {/* Exec Terminal */}
    {execTarget && (
      <>
        <div className="fixed inset-0 bg-black/40 z-40" onClick={() => setExecTarget(null)} />
        <ExecTerminal pod={execTarget.pod} namespace={execTarget.namespace} container={execTarget.container} onClose={() => setExecTarget(null)} />
      </>
    )}
    {/* Log Viewer */}
    {logTarget && (
      <>
        <div className="fixed inset-0 bg-black/40 z-40" onClick={() => setLogTarget(null)} />
        <LogViewer pod={logTarget.pod} namespace={logTarget.namespace} container={logTarget.container} onClose={() => setLogTarget(null)} />
      </>
    )}
    {/* Describe Viewer */}
    {describeTarget && (
      <>
        <div className="fixed inset-0 bg-black/40 z-40" onClick={() => setDescribeTarget(null)} />
        <DescribeViewer kind={describeTarget.kind} namespace={describeTarget.namespace} name={describeTarget.name} onClose={() => setDescribeTarget(null)} />
      </>
    )}
    {/* YAML Viewer */}
    {yamlTarget && (
      <>
        <div className="fixed inset-0 bg-black/40 z-40" onClick={() => setYamlTarget(null)} />
        <YamlViewer kind={yamlTarget.kind} namespace={yamlTarget.namespace} name={yamlTarget.name} onClose={() => setYamlTarget(null)} />
      </>
    )}
    {/* Scale Modal */}
    {scaleTarget && (
      <ScaleModal deployment={scaleTarget} onClose={() => setScaleTarget(null)} onDone={() => setTimeout(refreshWorkloads, 1500)} />
    )}
    {/* Scale StatefulSet Modal */}
    {scaleStsTarget && (
      <ScaleSTSModal sts={scaleStsTarget} onClose={() => setScaleStsTarget(null)} onDone={() => { setScaleStsTarget(null); setTimeout(refreshWorkloads, 2000) }} />
    )}
    {/* CrashLoop Quick Fix Modal */}
    {crashFix && (
      <CrashFixModal
        pod={crashFix.pod}
        namespace={crashFix.namespace}
        onClose={() => setCrashFix(null)}
        onLog={() => setLogTarget({ pod: crashFix.pod, namespace: crashFix.namespace })}
      />
    )}
    {/* Delete Pod Confirm */}
    {deletePod && (
      <div className="fixed inset-0 z-50 flex items-center justify-center">
        <div className="absolute inset-0 bg-black/60" onClick={() => setDeletePod(null)} />
        <div className="relative bg-surface-900 border border-surface-700 rounded-2xl p-6 w-80 shadow-2xl space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2"><Trash2 className="w-4 h-4 text-danger" />Delete Pod</h3>
          <p className="text-xs text-surface-400">
            Delete <span className="font-mono text-white">{deletePod.name}</span> from namespace <span className="font-mono text-white">{deletePod.namespace}</span>?
            <br /><span className="text-danger">This will terminate the pod immediately.</span>
          </p>
          <div className="flex gap-2 pt-1">
            <button onClick={() => setDeletePod(null)} className="flex-1 px-3 py-2 rounded-xl text-xs text-surface-400 bg-surface-800 hover:bg-surface-700">Cancel</button>
            <button onClick={handleDeletePod} disabled={deletingPod} className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-white bg-danger hover:bg-red-700 disabled:opacity-40">
              {deletingPod ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </div>
      </div>
    )}
    {cliCluster && (
      <ClusterCliModal
        cluster={cliCluster}
        context={kubeContexts[cliCluster.id] ?? ''}
        onContextChange={value => saveKubeContext(cliCluster.id, value)}
        onClose={() => setCliCluster(null)}
      />
    )}
    {/* Register / Connect Cluster Modal */}
    {showConnectModal && (
      <div className="fixed inset-0 z-50 flex items-center justify-center">
        <div className="absolute inset-0 bg-black/60" onClick={() => setShowConnectModal(false)} />
        <div className="relative bg-surface-900 border border-surface-700 rounded-2xl p-6 w-[480px] shadow-2xl space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Globe className="w-4 h-4 text-brand-400" /> Register Cluster
            </h3>
            <button onClick={() => setShowConnectModal(false)} className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-surface-700 text-surface-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
          {connectSuccess ? (
            <div className="flex flex-col items-center gap-3 py-6">
              <CheckCircle2 className="w-10 h-10 text-success" />
              <p className="text-sm font-semibold text-white">Cluster Registered</p>
              <p className="text-xs text-surface-500 text-center max-w-xs">
                VynK8s will connect to the kubectl proxy and begin collecting metrics within 30 seconds.
              </p>
              <button onClick={() => setShowConnectModal(false)} className="mt-2 px-5 py-2 text-xs font-semibold text-white bg-brand-500 hover:bg-brand-600 rounded-xl">
                Done
              </button>
            </div>
          ) : (
            <>
              <p className="text-xs text-surface-500">
                Run a kubectl proxy on the target cluster, then register the URL here. VynK8s will poll it for metrics.
              </p>
              <div className="bg-surface-800 rounded-xl px-3 py-2 font-mono text-xs text-success select-all">
                kubectl proxy --port=8001 --address=0.0.0.0 --accept-hosts=&apos;.*&apos; &amp;
              </div>
              <div className="space-y-3">
                <div>
                  <label className="text-2xs text-surface-500 mb-1 block">Cluster Name <span className="text-danger">*</span></label>
                  <input
                    value={connectForm.name}
                    onChange={e => setConnectForm(f => ({ ...f, name: e.target.value }))}
                    placeholder="eks-prod-us-east"
                    className="w-full bg-surface-800 border border-surface-700 rounded-xl px-3 py-2 text-xs text-white placeholder-surface-600 outline-none focus:border-brand-500 transition-colors"
                  />
                </div>
                <div>
                  <label className="text-2xs text-surface-500 mb-1 block">kubectl Proxy URL <span className="text-danger">*</span></label>
                  <input
                    value={connectForm.url}
                    onChange={e => setConnectForm(f => ({ ...f, url: e.target.value }))}
                    placeholder="http://10.0.0.1:8001"
                    className={cn('w-full bg-surface-800 border rounded-xl px-3 py-2 text-xs font-mono text-white placeholder-surface-600 outline-none focus:border-brand-500 transition-colors',
                      connectForm.url && !/^https?:\/\/.+/.test(connectForm.url) ? 'border-danger/60' : 'border-surface-700'
                    )}
                  />
                  {connectForm.url && !/^https?:\/\/.+/.test(connectForm.url) && (
                    <p className="text-2xs text-danger mt-1">Must start with http:// or https://</p>
                  )}
                </div>
                <div>
                  <label className="text-2xs text-surface-500 mb-1 block">Prometheus URL <span className="text-surface-600">(optional)</span></label>
                  <input
                    value={connectForm.promUrl}
                    onChange={e => setConnectForm(f => ({ ...f, promUrl: e.target.value }))}
                    placeholder="http://10.0.0.1:9090"
                    className="w-full bg-surface-800 border border-surface-700 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder-surface-600 outline-none focus:border-brand-500 transition-colors"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-2xs text-surface-500 mb-1 block">Cloud Provider</label>
                    <select
                      value={connectForm.provider}
                      onChange={e => setConnectForm(f => ({ ...f, provider: e.target.value }))}
                      className="w-full bg-surface-800 border border-surface-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-brand-500 transition-colors"
                    >
                      <option value="aws">AWS (EKS)</option>
                      <option value="azure">Azure (AKS)</option>
                      <option value="gcp">GCP (GKE)</option>
                      <option value="on-prem">On-Prem / k3s</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-2xs text-surface-500 mb-1 block">Region</label>
                    <input
                      value={connectForm.region}
                      onChange={e => setConnectForm(f => ({ ...f, region: e.target.value }))}
                      placeholder="us-east-1"
                      className="w-full bg-surface-800 border border-surface-700 rounded-xl px-3 py-2 text-xs text-white placeholder-surface-600 outline-none focus:border-brand-500 transition-colors"
                    />
                  </div>
                </div>
              </div>
              {connectError && (
                <p className="text-xs text-danger bg-danger/10 border border-danger/20 rounded-xl px-3 py-2">{connectError}</p>
              )}
              <div className="flex gap-2 pt-1">
                <button onClick={() => setShowConnectModal(false)} className="flex-1 px-3 py-2 rounded-xl text-xs text-surface-400 bg-surface-800 hover:bg-surface-700">
                  Cancel
                </button>
                <button
                  disabled={!connectForm.name || !connectForm.url || !/^https?:\/\/.+/.test(connectForm.url) || connectLoading}
                  onClick={handleRegisterCluster}
                  className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-white bg-brand-500 hover:bg-brand-600 disabled:opacity-40 transition-colors flex items-center justify-center gap-1.5"
                >
                  {connectLoading ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Probing…</> : 'Register & Connect'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    )}
    </>
  )
}

export default function KubernetesPage() {
  return (
    <Suspense fallback={null}>
      <KubernetesInner />
    </Suspense>
  )
}
