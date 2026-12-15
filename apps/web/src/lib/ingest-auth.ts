import { timingSafeEqual } from 'crypto'

// Machine-to-machine push endpoints (Kubernetes audit webhook, Falcosidekick) that cannot hold a login session.
// The audit webhook also accepts the token as the last path segment: kube-apiserver never sends a bearer token over plain HTTP.
const INGEST_PATHS = [/^\/api\/security\/audit-events(\/[^/]+)?$/, /^\/api\/security\/falco$/]

export const isIngestPath = (pathname: string): boolean => INGEST_PATHS.some(re => re.test(pathname))

function credential(headers: Headers, pathname: string): string {
  const bearer = headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? headers.get('x-ingest-token')
  if (bearer) return bearer
  const segment = /^\/api\/security\/audit-events\/([^/]+)$/.exec(pathname)?.[1]
  return segment ? decodeURIComponent(segment) : ''
}

/** Requires SECURITY_INGEST_TOKEN (16+ chars) as a Bearer token, x-ingest-token header, or audit-events path segment; unset means ingestion is off. */
export function hasIngestToken(headers: Headers, pathname = ''): boolean {
  const expected = process.env.SECURITY_INGEST_TOKEN
  if (!expected || expected.length < 16) return false
  const a = Buffer.from(credential(headers, pathname))
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export const MAX_INGEST_BYTES = 4 * 1024 * 1024

export async function readIngestBody(req: Request): Promise<unknown | undefined> {
  const text = await req.text()
  if (text.length > MAX_INGEST_BYTES) return undefined
  try { return JSON.parse(text) } catch { return undefined }
}
