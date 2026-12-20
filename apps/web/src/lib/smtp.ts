/**
 * Minimal SMTP client (no third-party dependency): implicit TLS on 465, STARTTLS when offered,
 * AUTH PLAIN/LOGIN, UTF-8 plain-text body. Credentials are never sent over an unencrypted link.
 */
import net from 'node:net'
import tls from 'node:tls'
import { randomUUID } from 'node:crypto'

export interface SmtpOptions {
  host:       string
  port:       number
  user?:      string
  pass?:      string
  /** "alerts@x.com" or "VynK8s <alerts@x.com>" */
  from:       string
  timeoutMs?: number
}

const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64')

/** Envelope address from "Name <addr>" or "addr". */
export function envelopeAddress(from: string): string {
  return (from.match(/<([^>]+)>\s*$/)?.[1] ?? from).trim()
}

/** RFC 2047 encoded-words for non-ASCII header text, split so each word stays under 75 chars. */
function encodeHeader(value: string): string {
  const clean = value.replace(/[\r\n]+/g, ' ')
  if (/^[\x20-\x7e]*$/.test(clean)) return clean
  const words: string[] = []
  let chunk = ''
  for (const ch of Array.from(clean)) {
    if (Buffer.byteLength(chunk + ch) > 45) { words.push(chunk); chunk = '' }
    chunk += ch
  }
  if (chunk) words.push(chunk)
  return words.map(w => `=?UTF-8?B?${b64(w)}?=`).join('\r\n ')
}

export function buildMessage(from: string, to: string[], subject: string, text: string, date = new Date()): string {
  // Base64 lines never start with ".", so no SMTP dot-stuffing is needed.
  const body = b64(text.replace(/\r?\n/g, '\r\n')).replace(/.{76}/g, '$&\r\n')
  return [
    `From: ${from.replace(/[\r\n]+/g, ' ')}`,
    `To: ${to.join(', ')}`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${date.toUTCString()}`,
    `Message-ID: <${randomUUID()}@vynk8s>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    body,
  ].join('\r\n')
}

type Reply = { code: number; lines: string[] }

class SmtpConnection {
  private sock!: net.Socket
  private buf = ''
  private lines: string[] = []
  private replies: Reply[] = []
  private waiter: { resolve: (r: Reply) => void; reject: (e: Error) => void } | null = null
  private error: Error | null = null

  attach(sock: net.Socket) {
    this.sock = sock
    this.buf = ''
    sock.on('data', (d: Buffer) => this.onData(d.toString('utf8')))
    sock.on('error', e => this.fail(e))
    sock.on('close', () => this.fail(new Error('SMTP connection closed')))
  }

  private onData(data: string) {
    this.buf += data
    let i: number
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, '')
      this.buf = this.buf.slice(i + 1)
      this.lines.push(line.slice(4))
      if (line[3] !== '-') {
        const reply = { code: Number(line.slice(0, 3)), lines: this.lines }
        this.lines = []
        if (this.waiter) { const w = this.waiter; this.waiter = null; w.resolve(reply) } else this.replies.push(reply)
      }
    }
  }

  fail(e: Error) {
    if (this.error) return
    this.error = e
    if (this.waiter) { const w = this.waiter; this.waiter = null; w.reject(e) }
  }

  private read(): Promise<Reply> {
    if (this.replies.length) return Promise.resolve(this.replies.shift()!)
    if (this.error) return Promise.reject(this.error)
    return new Promise((resolve, reject) => { this.waiter = { resolve, reject } })
  }

  /** Sends `command` (unless null) and requires one of `codes`. `label` keeps secrets out of errors. */
  async expect(command: string | null, codes: number[], label = command?.split(' ')[0] ?? 'greeting'): Promise<string[]> {
    if (command !== null) this.sock.write(`${command}\r\n`)
    const reply = await this.read()
    if (!codes.includes(reply.code)) throw new Error(`SMTP ${label} failed: ${reply.code} ${reply.lines.join(' ').slice(0, 200)}`)
    return reply.lines
  }

  async startTls(servername: string) {
    const plain = this.sock
    plain.removeAllListeners('data'); plain.removeAllListeners('error'); plain.removeAllListeners('close')
    const secure = tls.connect({ socket: plain, servername })
    await new Promise<void>((resolve, reject) => { secure.once('secureConnect', resolve); secure.once('error', reject) })
    this.attach(secure)
  }

  close() {
    this.error ??= new Error('closed')
    this.sock?.destroy()
  }
}

export async function sendSmtpMail(o: SmtpOptions, to: string[], subject: string, text: string): Promise<void> {
  const sender = envelopeAddress(o.from)
  if (!to.length || ![sender, ...to].every(a => ADDRESS.test(a))) throw new Error('Invalid email address')

  const implicitTls = o.port === 465
  const conn = new SmtpConnection()
  conn.attach(implicitTls ? tls.connect({ host: o.host, port: o.port, servername: o.host }) : net.connect({ host: o.host, port: o.port }))
  const timer = setTimeout(() => conn.fail(new Error('SMTP timed out')), o.timeoutMs ?? 15_000)
  try {
    await conn.expect(null, [220])
    let caps = await conn.expect('EHLO vynk8s', [250])
    let secure = implicitTls
    if (!secure && caps.some(l => /^STARTTLS\b/i.test(l))) {
      await conn.expect('STARTTLS', [220])
      await conn.startTls(o.host)
      secure = true
      caps = await conn.expect('EHLO vynk8s', [250])
    }
    if (o.user) {
      if (!secure) throw new Error('SMTP server offers no TLS; refusing to send credentials in clear text')
      const mechs = (caps.find(l => /^AUTH\b/i.test(l)) ?? '').toUpperCase().split(/[\s=]+/).slice(1)
      if (mechs.includes('LOGIN') && !mechs.includes('PLAIN')) {
        await conn.expect('AUTH LOGIN', [334])
        await conn.expect(b64(o.user), [334], 'AUTH LOGIN user')
        await conn.expect(b64(o.pass ?? ''), [235], 'AUTH LOGIN password')
      } else {
        await conn.expect(`AUTH PLAIN ${b64(`\0${o.user}\0${o.pass ?? ''}`)}`, [235], 'AUTH PLAIN')
      }
    }
    await conn.expect(`MAIL FROM:<${sender}>`, [250])
    for (const rcpt of to) await conn.expect(`RCPT TO:<${rcpt}>`, [250, 251])
    await conn.expect('DATA', [354])
    await conn.expect(`${buildMessage(o.from, to, subject, text)}\r\n.`, [250], 'message')
    await conn.expect('QUIT', [221]).catch(() => {})
  } finally {
    clearTimeout(timer)
    conn.close()
  }
}
