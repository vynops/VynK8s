import { describe, expect, it } from 'vitest'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { parseTrustedProxies, setClientIp } from '../client-ip.mjs'

describe('custom server client IP capture', () => {
  it.each([
    { proxies: '', forwarded: '203.0.113.8', expected: '203.0.113.8' },
    { proxies: '10.0.0.1', forwarded: '203.0.113.8', expected: '127.0.0.1' },
    { proxies: '::ffff:127.0.0.1', forwarded: '203.0.113.8', expected: '203.0.113.8' },
    { proxies: '127.0.0.1', forwarded: 'not-an-ip', expected: '127.0.0.1' },
    { proxies: '', forwarded: '', expected: '127.0.0.1' },
    { proxies: '127.0.0.1', forwarded: '2001:db8::8', expected: '2001:db8::8' },
  ])('captures $expected with trusted proxies "$proxies" and header "$forwarded"', async ({ proxies, forwarded, expected }) => {
    const server = createServer((req, res) => {
      setClientIp(req, parseTrustedProxies(proxies))
      res.end(req.headers['x-real-ip'])
    })
    server.listen(0, '127.0.0.1')
    try {
      await once(server, 'listening')
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('Expected TCP server address')
      const response = await fetch(`http://127.0.0.1:${address.port}`, {
        headers: forwarded ? { 'x-real-ip': forwarded } : {},
      })
      expect(await response.text()).toBe(expected)
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve())
        server.closeAllConnections()
      })
    }
  })

  it('rejects invalid trusted proxy configuration', () => {
    expect(() => parseTrustedProxies('localhost')).toThrow('VYNK8S_TRUSTED_PROXIES')
  })
})
