import net from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { sendSmtpMail, buildMessage, envelopeAddress } from '../smtp'

let server: net.Server | null = null
afterEach(() => { server?.close(); server = null })

/** Plain-text SMTP server that records commands; advertises AUTH but no STARTTLS. */
function fakeSmtp(): Promise<{ port: number; commands: string[]; data: string[] }> {
  const commands: string[] = []
  const data: string[] = []
  server = net.createServer(sock => {
    let inData = false
    let buf = ''
    sock.write('220 fake ESMTP\r\n')
    sock.on('data', d => {
      buf += d.toString()
      let i: number
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2)
        if (inData) {
          if (line === '.') { inData = false; sock.write('250 queued\r\n') } else data.push(line)
          continue
        }
        commands.push(line)
        if (line.startsWith('EHLO')) sock.write('250-fake\r\n250 AUTH PLAIN LOGIN\r\n')
        else if (line === 'DATA') { inData = true; sock.write('354 go\r\n') }
        else if (line === 'QUIT') { sock.write('221 bye\r\n'); sock.end() }
        else sock.write('250 ok\r\n')
      }
    })
  })
  return new Promise(resolve => server!.listen(0, '127.0.0.1', () =>
    resolve({ port: (server!.address() as net.AddressInfo).port, commands, data })))
}

describe('smtp', () => {
  it('delivers a UTF-8 message with the envelope taken from "Name <addr>"', async () => {
    const srv = await fakeSmtp()
    await sendSmtpMail({ host: '127.0.0.1', port: srv.port, from: 'VynK8s <alerts@x.io>' }, ['a@x.io', 'b@x.io'], '🔴 Crash', 'line1\nline2')
    expect(srv.commands).toEqual(['EHLO vynk8s', 'MAIL FROM:<alerts@x.io>', 'RCPT TO:<a@x.io>', 'RCPT TO:<b@x.io>', 'DATA', 'QUIT'])
    const body = srv.data.slice(srv.data.indexOf('') + 1).join('')
    expect(Buffer.from(body, 'base64').toString()).toBe('line1\r\nline2')
    expect(srv.data.find(l => l.startsWith('Subject:'))).toMatch(/=\?UTF-8\?B\?/)
  })

  it('refuses to send credentials without TLS', async () => {
    const srv = await fakeSmtp()
    await expect(sendSmtpMail({ host: '127.0.0.1', port: srv.port, from: 'a@x.io', user: 'u', pass: 'secret' }, ['b@x.io'], 's', 't'))
      .rejects.toThrow(/clear text/)
    expect(srv.commands.some(c => c.startsWith('AUTH'))).toBe(false)
  })

  it('rejects header-injection addresses', async () => {
    await expect(sendSmtpMail({ host: '127.0.0.1', port: 1, from: 'a@x.io' }, ['b@x.io\r\nBcc: c@x.io'], 's', 't')).rejects.toThrow(/Invalid/)
    expect(envelopeAddress('A <a@x.io>')).toBe('a@x.io')
    expect(buildMessage('a@x.io', ['b@x.io'], 'x\r\nBcc: evil@x.io', 't')).not.toMatch(/\r\nBcc:/)
  })
})
