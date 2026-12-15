import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

/** A Falco rule hit delivered by Falcosidekick's webhook output. */
export type FalcoEvent = {
  ts: string
  rule: string
  priority: string
  output: string
  namespace: string
  pod: string
  container: string
  image: string
  host: string
}

export type FalcoGroup = FalcoEvent & { count: number; firstSeen: string }

const MAX_EVENTS = 2000
const RETENTION_MS = 7 * 86_400_000
const PRIORITY_RANK: Record<string, number> = { emergency: 7, alert: 6, critical: 5, error: 4, warning: 3, notice: 2, informational: 1, info: 1, debug: 0 }

type Store = { events: FalcoEvent[] }
const cache = globalThis as typeof globalThis & { vynk8sFalcoStores?: Map<string, Store> }

const storeFile = () => join(process.cwd(), 'data', 'falco-events.json')

function load(): Store {
  const file = storeFile()
  const stores = (cache.vynk8sFalcoStores ??= new Map())
  const known = stores.get(file)
  if (known) return known
  let store: Store = { events: [] }
  try {
    if (existsSync(file)) store = JSON.parse(readFileSync(file, 'utf8')) as Store
  } catch { /* start a fresh buffer */ }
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

const clip = (value: unknown, max = 300) => String(value ?? '').slice(0, max)

export function normalizeFalcoEvent(raw: any): FalcoEvent | null {
  if (!raw || typeof raw !== 'object' || !raw.rule || !raw.priority) return null
  const fields = raw.output_fields ?? {}
  const ts = Date.parse(raw.time ?? '')
  return {
    ts: new Date(Number.isFinite(ts) ? ts : Date.now()).toISOString(),
    rule: clip(raw.rule, 200),
    priority: clip(raw.priority, 20).toLowerCase(),
    output: clip(raw.output, 600),
    namespace: clip(fields['k8s.ns.name'], 128),
    pod: clip(fields['k8s.pod.name'], 256),
    container: clip(fields['container.name'], 128),
    image: clip(fields['container.image.repository'], 200),
    host: clip(raw.hostname, 128),
  }
}

/** `ignored` events are valid but carry no pod context and are below critical, so they are not stored. */
export function ingestFalcoEvent(payload: unknown): 'stored' | 'ignored' | 'invalid' {
  const event = normalizeFalcoEvent(payload)
  if (!event) return 'invalid'
  if (!worthKeeping(event)) return 'ignored'
  const store = load()
  store.events.push(event)
  const cutoff = Date.now() - RETENTION_MS
  store.events = store.events.filter(item => Date.parse(item.ts) >= cutoff).slice(-MAX_EVENTS)
  persist(store)
  return 'stored'
}

export function minFalcoPriority(): string {
  const configured = (process.env.FALCO_MIN_PRIORITY ?? 'warning').toLowerCase()
  return configured in PRIORITY_RANK ? configured : 'warning'
}

/** Events at or above the configured priority inside the window, collapsed by rule + workload. */
export function recentFalcoGroups(windowMs: number, now = Date.now()): FalcoGroup[] {
  const floor = PRIORITY_RANK[minFalcoPriority()]
  const groups = new Map<string, FalcoGroup>()
  for (const event of load().events) {
    const at = Date.parse(event.ts)
    if (now - at > windowMs || (PRIORITY_RANK[event.priority] ?? 0) < floor) continue
    const key = `${event.rule}|${event.namespace}|${event.pod}`
    const group = groups.get(key)
    if (!group) groups.set(key, { ...event, count: 1, firstSeen: event.ts })
    else {
      group.count++
      if (at > Date.parse(group.ts)) Object.assign(group, event, { count: group.count, firstSeen: group.firstSeen })
      if (at < Date.parse(group.firstSeen)) group.firstSeen = event.ts
    }
  }
  return [...groups.values()].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))
}

export function falcoStatus(): { received: boolean; lastEventAt?: string; stored: number } {
  const events = load().events
  return { received: events.length > 0, lastEventAt: events.at(-1)?.ts, stored: events.length }
}

export const falcoSeverity = (priority: string): 'critical' | 'high' | 'medium' => {
  const rank = PRIORITY_RANK[priority] ?? 0
  return rank >= 5 ? 'critical' : rank === 4 ? 'high' : 'medium'
}

/**
 * Falco also reports host-level processes (e.g. database health checks in non-Kubernetes containers) on every node.
 * Without a pod to attribute them to, only critical-or-worse events are worth an incident.
 */
export function worthKeeping(event: FalcoEvent): boolean {
  return Boolean(event.namespace && event.pod) || (PRIORITY_RANK[event.priority] ?? 0) >= PRIORITY_RANK.critical
}
