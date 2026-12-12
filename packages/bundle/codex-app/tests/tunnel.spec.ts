import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { WebSocket, WebSocketServer } from 'ws'
import { expect, it } from 'vitest'
import { tunnel } from '../src/tunnel.ts'

it('pairs authenticated clients with independent Unix WebSockets and closes them on revocation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-codex-tunnel-'))
  const socketPath = join(dir, 'app.sock')
  const daemon = createServer()
  const upstream = new WebSocketServer({ server: daemon })
  const cookies: unknown[] = []
  upstream.on('connection', (client, request) => {
    cookies.push(request.headers.cookie)
    client.on('message', data => client.send(data.toString()))
  })
  const server = createServer()
  const lifetime = new AbortController()
  server.on('upgrade', (req, socket, head) => tunnel(req, socket, head, socketPath, lifetime.signal))
  const clients: WebSocket[] = []
  try {
    await new Promise<void>(resolve => daemon.listen(socketPath, resolve))
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const url = 'ws://127.0.0.1:' + (server.address() as AddressInfo).port
    for (let i = 0; i < 2; i++) {
      const client = new WebSocket(url, { headers: { Cookie: 'example=browser-only' } })
      clients.push(client)
      await once(client, 'open')
    }
    const replies = clients.map(client => once(client, 'message'))
    clients[0]!.send('first'); clients[1]!.send('second')
    expect((await Promise.all(replies)).map(([data]) => data.toString())).toEqual(['first', 'second'])
    expect(cookies).toEqual([undefined, undefined])
    const closed = clients.map(client => once(client, 'close'))
    lifetime.abort()
    await Promise.all(closed)
  } finally {
    lifetime.abort()
    for (const client of clients) client.terminate()
    for (const client of upstream.clients) client.terminate()
    await new Promise<void>(resolve => upstream.close(() => resolve()))
    await Promise.all([server, daemon].map(s => new Promise<void>(resolve => s.close(() => resolve()))))
    await rm(dir, { recursive: true, force: true })
  }
})
