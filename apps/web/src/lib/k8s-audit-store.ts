import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

/** One Kubernetes API write (or secret read / exec) with the identity that made it. */
export type AuditChange = {
  id: string
  ts: string
  verb: string
  user: string
  groups: string[]
  sourceIPs: string[]
  userAgent: string
  client: string
  resource: string
  subresource?: string
  namespace?: string
  name?: string
  code?: number
}

export type AuditQuery = {
  namespaces?: string[]
  resources?: string[]
  name?: string
  verbs?: string[]
  user?: string
  since?: number
  until?: number
  limit?: number
}

const MAX_EVENTS = 5000
const RETENTION_MS = 14 * 86_400_000
const MAX_BATCH = 2000
const WRITE_VERBS = new Set(['create', 'update', 'patch', 'delete', 'deletecollection'])
const SHELL_SUBRESOURCES = new Set(['exec', 'attach', 'portforward', 'ephemeralcontainers'])
const NOISE_RESOURCES = new Set(['events', 'leases', 'endpoints', 'endpointslices'])
const NOISE_USERS = /^system:(serviceaccount:kube-system:([a-z-]+-controller|generic-garbage-collector|horizontal-pod-autoscaler|resourcequota-controller|disruption-controller)|node:|kube-controller-manager|kube-scheduler|apiserver)/

type Store = { events: AuditChange[]; lastReceivedAt?: string }

const cache = globalThis as typeof globalThis & { vynk8sAuditStores?: Map<string, Store> }

function storeFile(): string {
  return join(process.cwd(), 'data', 'k8s-audit-events.json')
}

function load(): Store {
  const file = storeFile()
  const stores = (cache.vynk8sAuditStores ??= new Map())
  const known = stores.get(file)
  if (known) return known
  let store: Store = { events: [] }
  try {
    if (existsSync(file)) store = JSON.parse(readFileSync(file, 'utf8')) as Store
  } catch { /* a corrupt file starts a fresh trail rather than blocking ingestion */ }
  if (!Array.isArray(store.events)) store = { events: [] }
  stores.set(file, store)
  return store
}

function persist(store: Store): void {
  const file = storeFile()
  mkdirSync(dirname(file), { recursive: true })
  const temporary = file + '.tmp'
  writeFileSync(temporary, JSON.stringify(store), 'utf8')
  renameSync(temporary, file)
}

const clip = (value: unknown, max = 256): string => String(value ?? '').slice(0, max)

export function clientName(userAgent: string): string {
  const match = /^([A-Za-z0-9._-]+)/.exec(userAgent)
  return match ? match[1] : 'unknown'
}

/** Returns null for events that are not part of the change trail (reads, controller churn, unfinished requests). */
export function normalizeAuditEvent(raw: any): AuditChange | null {
  if (!raw || typeof raw !== 'object') return null
  if (raw.stage && raw.stage !== 'ResponseComplete') return null
  const verb = clip(raw.verb, 32).toLowerCase()
  const ref = raw.objectRef ?? {}
  const resource = clip(ref.resource, 64)
  const subresource = ref.subresource ? clip(ref.subresource, 64) : undefined
  const user = clip(raw.user?.username, 256)
  if (!verb || !resource || !user || NOISE_RESOURCES.has(resource) || NOISE_USERS.test(user)) return null
  const interactive = subresource !== undefined && SHELL_SUBRESOURCES.has(subresource)
  const secretRead = resource === 'secrets' && (verb === 'get' || verb === 'list') && !user.startsWith('system:')
  if (!WRITE_VERBS.has(verb) && !interactive && !secretRead) return null
  const ts = Date.parse(raw.requestReceivedTimestamp ?? raw.stageTimestamp ?? '')
  if (!Number.isFinite(ts)) return null
  const userAgent = clip(raw.userAgent, 200)
  return {
    id: clip(raw.auditID || `${ts}-${verb}-${resource}-${ref.name ?? ''}`, 80),
    ts: new Date(ts).toISOString(),
    verb,
    user,
    groups: Array.isArray(raw.user?.groups) ? raw.user.groups.slice(0, 10).map((g: unknown) => clip(g, 128)) : [],
    sourceIPs: Array.isArray(raw.sourceIPs) ? raw.sourceIPs.slice(0, 5).map((ip: unknown) => clip(ip, 64)) : [],
    userAgent,
    client: clientName(userAgent),
    resource,
    subresource,
    namespace: ref.namespace ? clip(ref.namespace, 128) : undefined,
    name: ref.name ? clip(ref.name, 256) : undefined,
    code: typeof raw.responseStatus?.code === 'number' ? raw.responseStatus.code : undefined,
  }
}

/** Accepts an audit EventList (apiserver webhook batch), a single Event, or an array of events. */
export function ingestAuditEvents(payload: unknown): { received: number; stored: number } {
  const items: unknown[] = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as any)?.items) ? (payload as any).items : payload ? [payload] : []
  const batch = items.slice(0, MAX_BATCH)
  const store = load()
  const known = new Set(store.events.map(event => event.id))
  let stored = 0
  for (const raw of batch) {
    const change = normalizeAuditEvent(raw)
    if (!change || known.has(change.id)) continue
    known.add(change.id)
    store.events.push(change)
    stored++
  }
  store.lastReceivedAt = new Date().toISOString()
  const cutoff = Date.now() - RETENTION_MS
  store.events = store.events.filter(event => Date.parse(event.ts) >= cutoff).slice(-MAX_EVENTS)
  persist(store)
  return { received: batch.length, stored }
}

export function queryAuditEvents(query: AuditQuery = {}): AuditChange[] {
  const { namespaces, resources, name, verbs, user, since, until, limit = 50 } = query
  return load().events
    .filter(event => {
      const at = Date.parse(event.ts)
      return (!namespaces?.length || (event.namespace !== undefined && namespaces.includes(event.namespace)))
        && (!resources?.length || resources.includes(event.resource))
        && (!name || event.name === name)
        && (!verbs?.length || verbs.includes(event.verb))
        && (!user || event.user === user)
        && (since === undefined || at >= since)
        && (until === undefined || at <= until)
    })
    .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))
    .slice(0, Math.min(Math.max(limit, 1), 500))
}

/** `enabled` means the API server has delivered at least one batch; it is false when audit logging is off. */
export function auditStatus(): { enabled: boolean; lastReceivedAt?: string; stored: number } {
  const store = load()
  return { enabled: Boolean(store.lastReceivedAt), lastReceivedAt: store.lastReceivedAt, stored: store.events.length }
}

export function describeActor(change: Pick<AuditChange, 'user' | 'client' | 'sourceIPs'>): string {
  const from = change.sourceIPs[0] ? ` from ${change.sourceIPs[0]}` : ''
  return `${change.user} via ${change.client}${from}`
}
