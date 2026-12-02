import { isIP } from 'node:net'

function normalizeIp(value) {
  if (typeof value !== 'string') return undefined
  const ip = value.trim().toLowerCase()
  if (!isIP(ip)) return undefined
  return ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip
}

// Unset means a local reverse proxy (nginx on loopback) supplies X-Real-IP, as in VynDC/VynDB.
const DEFAULT_TRUSTED_PROXIES = '127.0.0.1,::1'

export function parseTrustedProxies(value) {
  if (!value?.trim()) value = DEFAULT_TRUSTED_PROXIES
  return value.split(',').filter(ip => ip.trim()).map(ip => {
    const normalized = normalizeIp(ip)
    if (!normalized) throw new Error('VYNK8S_TRUSTED_PROXIES must contain comma-separated IP addresses')
    return normalized
  })
}

export function setClientIp(request, trustedProxies = []) {
  const peer = normalizeIp(request.socket.remoteAddress)
  const forwarded = trustedProxies.includes(peer) ? normalizeIp(request.headers['x-real-ip']) : undefined
  const ip = forwarded ?? peer
  if (ip) request.headers['x-real-ip'] = ip
  else delete request.headers['x-real-ip']
}
