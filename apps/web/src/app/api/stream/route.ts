/**
 * SSE endpoint for real-time metric streaming.
 * Queries Prometheus on each tick when PROMETHEUS_URL is set.
 * Metrics that Prometheus cannot supply are sent as null (never simulated).
 *
 * Connect via:  const es = new EventSource('/api/stream')
 *
 * Event format:
 *   data: {"type":"metrics","payload":{...}}
 *   data: {"type":"ping"}
 */

import { NextRequest, NextResponse } from 'next/server'
import { resolveK8sUrl, resolvePromUrl } from '@/lib/cluster'

const INTERVAL_MS    = 10_000          // poll every 10s (was 5s) — reduces fetch queue
const MAX_DURATION_MS = 5 * 60 * 1_000 // auto-close after 5 min (was 10 min)

async function promInstant(query: string): Promise<number | null> {
  try {
    const PROM = await resolvePromUrl()
    if (!PROM) return null
    const r = await fetch(`${PROM}/api/v1/query?query=${encodeURIComponent(query)}`, {
      signal: AbortSignal.timeout(2000),
    })
    const json = await r.json()
    const val = json.data?.result?.[0]?.value?.[1]
    const num = val !== undefined ? parseFloat(val) : NaN
    return Number.isFinite(num) ? num : null
  } catch { return null }
}

async function getLiveMetrics() {
  const K8S = await resolveK8sUrl().catch(() => null)
  const [cpu, mem, activePods] = await Promise.all([
    promInstant('sum(rate(node_cpu_seconds_total{mode!="idle"}[2m])) / sum(rate(node_cpu_seconds_total[2m])) * 100'),
    promInstant('(1 - sum(node_memory_MemAvailable_bytes) / sum(node_memory_MemTotal_bytes)) * 100'),
    K8S
      ? fetch(`${K8S}/api/v1/pods`, { signal: AbortSignal.timeout(2000) })
          .then(r => r.json())
          .then(d => (d.items ?? []).filter((p: any) => p.status?.phase === 'Running').length)
          .catch(() => null)
      : promInstant('count(kube_pod_status_phase{phase="Running"})'),
  ])

  // Request rate: sum of HTTP request rate across all services (needs instrumentation)
  const reqRate = await promInstant('sum(rate(http_requests_total[2m]))')
  // Error rate: % of 5xx responses
  const errRate = await promInstant(
    'sum(rate(http_requests_total{status=~"5.."}[2m])) / sum(rate(http_requests_total[2m])) * 100',
  )
  // p99 latency in ms
  const p99 = await promInstant(
    'histogram_quantile(0.99, sum by(le)(rate(http_request_duration_seconds_bucket[2m]))) * 1000',
  )

  return { cpu, mem, reqRate, errRate, p99, activePods }
}

function clampOrNull(v: number | null, min: number, max: number): number | null {
  return v === null ? null : Math.max(min, Math.min(max, v))
}

async function readMetricsPayload() {
  const live = await getLiveMetrics()
  return {
    cpuUsage:    clampOrNull(live.cpu, 0, 100),
    memoryUsage: clampOrNull(live.mem, 0, 100),
    requestRate: live.reqRate === null ? null : Math.round(clampOrNull(live.reqRate, 0, 50000)!),
    errorRate:   clampOrNull(live.errRate, 0, 100),
    p99Latency:  live.p99 === null ? null : Math.round(clampOrNull(live.p99, 0, 30000)!),
    activePods:  live.activePods as number | null,
  }
}

export async function GET() {
  const encoder = new TextEncoder()
  let cleanup = () => {}

  const stream = new ReadableStream({
    start(controller) {
      const send = (payload: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`))
        } catch {
          // client disconnected
        }
      }

      // --- Metrics heartbeat ---
      const sendMetrics = async () => {
        try {
          send({ type: 'metrics', ts: Date.now(), payload: await readMetricsPayload() })
        } catch (err) {
          console.error('[stream] metrics read failed:', err instanceof Error ? err.message : err)
        }
      }

      const metricsTimer = setInterval(sendMetrics, INTERVAL_MS)

      // --- Ping to keep connection alive ---
      const pingTimer = setInterval(() => {
        send({ type: 'ping', ts: Date.now() })
      }, 30_000)

      cleanup = () => {
        clearInterval(metricsTimer)
        clearInterval(pingTimer)
        clearTimeout(closeTimer)
      }

      // --- Auto-close after MAX_DURATION_MS ---
      const closeTimer = setTimeout(() => {
        cleanup()
        try {
          controller.close()
        } catch {
          // already closed
        }
      }, MAX_DURATION_MS)

      void sendMetrics()
    },
    cancel() {
      cleanup()
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // disable nginx buffering
    },
  })
}
