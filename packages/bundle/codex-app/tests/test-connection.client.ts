import { afterEach, expect } from 'vitest'
import { CodexConnection } from '../src/client/rpc.ts'

class Socket {
  readyState = 1
  onopen?: () => void
  onmessage?: (e: { data: string }) => void
  onclose?: () => void
  sent: Record<string, unknown>[] = []
  respond?: (request: Record<string, unknown>) => unknown
  send(text: string) {
    const request = JSON.parse(text) as Record<string, unknown>
    this.sent.push(request)
    if (this.respond) this.receive({ id: request.id, result: this.respond(request) })
  }
  close() { this.readyState = 3; this.onclose?.() }
  receive(message: object) { this.onmessage?.({ data: JSON.stringify(message) }) }
}
const opened: CodexConnection[] = []
afterEach(() => { for (const rpc of opened.splice(0)) rpc.close() })

export async function connect() {
  const socket = new Socket()
  const rpc = new CodexConnection(socket as unknown as WebSocket, {
    notification() {}, disconnected() {}, prompt(request) { rpc.answer(request.id, { decision: 'decline' }) },
  })
  opened.push(rpc)
  const ready = rpc.open()
  socket.onopen!()
  await Promise.resolve()
  expect(socket.sent[0]).toMatchObject({ method: 'initialize', params: { capabilities: { experimentalApi: true } } })
  socket.receive({ id: socket.sent[0]!.id, result: {} })
  await ready
  expect(socket.sent[1]).toEqual({ method: 'initialized' })
  return { rpc, socket }
}
