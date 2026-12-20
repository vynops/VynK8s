import { headers } from 'next/headers'
import { join } from 'path'
import { readFileSync, existsSync } from 'fs'

/**
 * Read the default cluster from clusters.json (isDefault: true).
 * Falls back to env vars if clusters.json is missing or no default is set.
 */
function readDefaultCluster(): Record<string, string> {
  try {
    const file = join(process.cwd(), 'data', 'clusters.json')
    if (!existsSync(file)) return {}
    const clusters: Array<Record<string, string>> = JSON.parse(readFileSync(file, 'utf8'))
    return clusters.find(c => c.isDefault === true as any) ?? clusters[0] ?? {}
  } catch { return {} }
}

const trimSlash = (url: string) => url.replace(/\/$/, '')

/**
 * A header may only select a URL an operator already registered (clusters.json or env),
 * so a client cannot point server-side credentials or mutations at an arbitrary host.
 */
export function isRegisteredUrl(url: string, clusterField: string, envVar: string): boolean {
  const wanted = trimSlash(url)
  const envValue = process.env[envVar]
  if (envValue && trimSlash(envValue) === wanted) return true
  try {
    const file = join(process.cwd(), 'data', 'clusters.json')
    if (!existsSync(file)) return false
    const clusters: Array<Record<string, unknown>> = JSON.parse(readFileSync(file, 'utf8'))
    return clusters.some(c => typeof c[clusterField] === 'string' && trimSlash(c[clusterField] as string) === wanted)
  } catch { return false }
}

function acceptOverride(override: string | null, clusterField: string, envVar: string): string | null {
  if (!override?.startsWith('http')) return null
  if (isRegisteredUrl(override, clusterField, envVar)) return trimSlash(override)
  console.warn(`[cluster] ignoring unregistered ${clusterField} header; using default cluster`)
  return null
}

/**
 * Per-request K8s API URL resolver.
 *
 * Client code sends the `X-K8s-Url` header to route requests to a specific
 * registered cluster. Falls back to the default cluster in clusters.json,
 * then to K8S_API_URL env var.
 */
export function getK8sUrl(hdrs: Headers): string {
  const override = acceptOverride(hdrs.get('x-k8s-url'), 'k8sUrl', 'K8S_API_URL')
  if (override) return override
  const def = readDefaultCluster()
  return trimSlash(def.k8sUrl ?? process.env.K8S_API_URL ?? '')
}

/**
 * All async per-request URL resolvers.
 * Each reads a specific header forwarded by the client, falls back to the
 * default cluster in clusters.json, then to the matching env var.
 */
async function resolveHeader(header: string, clusterField: string, envVar: string, fallback = ''): Promise<string> {
  try {
    const h = await headers()
    const override = h.get(header)
    if (override === 'none') return ''           // cluster selected but this service not configured
    const accepted = acceptOverride(override, clusterField, envVar)
    if (accepted) return accepted
  } catch { /* not in a request context */ }
  const def = readDefaultCluster()
  const fromDefault = def[clusterField] as string | undefined
  if (fromDefault) return fromDefault.replace(/\/$/, '')
  return (process.env[envVar] ?? fallback).replace(/\/$/, '')
}

export const resolveK8sUrl          = () => resolveHeader('x-k8s-url',          'k8sUrl',          'K8S_API_URL')
export const resolvePromUrl         = () => resolveHeader('x-prom-url',         'promUrl',         'PROMETHEUS_URL')
export const resolveAlertmanagerUrl = () => resolveHeader('x-alertmanager-url', 'alertmanagerUrl', 'ALERTMANAGER_URL')
export const resolveLokiUrl         = () => resolveHeader('x-loki-url',         'lokiUrl',         'LOKI_URL')
export const resolveJaegerUrl       = () => resolveHeader('x-jaeger-url',       'jaegerUrl',       'JAEGER_QUERY_URL', 'http://localhost:16686')
export const resolveGrafanaUrl      = () => resolveHeader('x-grafana-url',      'grafanaUrl',      'GRAFANA_URL')

export interface ClusterTarget { url: string; name: string; environment: string }

/** Registered cluster targets (Settings → Clusters) with their Environment field. */
export function listClusterTargets(): ClusterTarget[] {
  try {
    const file = join(process.cwd(), 'data', 'clusters.json')
    if (!existsSync(file)) return []
    const clusters: Array<{ k8sUrl?: string; name?: string; environment?: string }> = JSON.parse(readFileSync(file, 'utf8'))
    return clusters.map(c => ({ url: trimSlash(c.k8sUrl ?? ''), name: c.name ?? c.k8sUrl ?? 'unnamed', environment: c.environment || 'unknown' }))
  } catch { return [] }
}

/** Registered cluster behind a K8s API URL. Unregistered clusters report environment "unknown" (treated as production). */
export function clusterTargetFor(k8sUrl: string): ClusterTarget {
  const url = trimSlash(k8sUrl ?? '')
  const match = url ? listClusterTargets().find(c => c.url === url) : undefined
  return match ? { ...match, url } : { url, name: url || 'unknown', environment: 'unknown' }
}

/** The cluster this request targets (selected cluster header, else the default cluster). */
export async function resolveClusterTarget(): Promise<ClusterTarget> {
  return clusterTargetFor(await resolveK8sUrl())
}

/**
 * Look up cluster metadata (name, provider, region) from clusters.json
 * by matching the resolved K8s URL. Returns null if not found.
 */
export async function resolveClusterMeta(): Promise<{ name: string; provider: string; region: string } | null> {
  try {
    const { readFileSync, existsSync } = await import('fs')
    const { join } = await import('path')
    const file = join(process.cwd(), 'data', 'clusters.json')
    if (!existsSync(file)) return null
    const clusters: Array<{ k8sUrl?: string; name?: string; provider?: string; region?: string }> =
      JSON.parse(readFileSync(file, 'utf8'))
    const k8sUrl = await resolveK8sUrl()
    const match = clusters.find(c => c.k8sUrl && c.k8sUrl.replace(/\/$/, '') === k8sUrl)
    if (!match) return null
    return { name: match.name ?? '—', provider: match.provider ?? '—', region: match.region ?? '' }
  } catch { return null }
}

/**
 * Configurable fetch timeout for K8s API requests.
 * Increase K8S_TIMEOUT_MS in .env.local for slow VPN connections.
 * Default: 15000ms (15s). Recommended for VPN: 20000–30000ms.
 */
export const K8S_TIMEOUT_MS = parseInt(process.env.K8S_TIMEOUT_MS ?? '8000', 10)

