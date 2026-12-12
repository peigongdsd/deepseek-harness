import { afterEach, expect, it } from 'vitest'
import { CodexConnection } from '../src/client/rpc.ts'

class Socket {
  readyState = 1
  onopen?: () => void
  onmessage?: (e: { data: string }) => void
  onclose?: () => void
  sent: Record<string, unknown>[] = []
  send(text: string) { this.sent.push(JSON.parse(text)) }
  close() { this.readyState = 3; this.onclose?.() }
  receive(message: object) { this.onmessage?.({ data: JSON.stringify(message) }) }
}
const opened: CodexConnection[] = []
afterEach(() => { for (const rpc of opened.splice(0)) rpc.close() })

async function connect() {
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
it('correlates independent request directions even when both use the same numeric ID', async () => {
  const { rpc, socket } = await connect()
  const pending = rpc.call('model/list', {})
  const id = socket.sent.at(-1)!.id
  socket.receive({ id, method: 'item/fileChange/requestApproval', params: { threadId: 'example' } })
  expect(socket.sent.at(-1)).toEqual({ id, result: { decision: 'decline' } })
  socket.receive({ id, result: { data: [], nextCursor: null } })
  await expect(pending).resolves.toEqual({ data: [], nextCursor: null })
})
it('preserves opaque request IDs, refuses unsupported callbacks, and rejects in-flight calls on close', async () => {
  const { rpc, socket } = await connect()
  socket.receive({ id: 'callback-01', method: 'unavailable/tool', params: {} })
  expect(socket.sent.at(-1)).toMatchObject({ id: 'callback-01', error: { code: -32601 } })
  const pending = rpc.call('turn/interrupt', { threadId: 'example', turnId: 'turn' })
  socket.close()
  await expect(pending).rejects.toThrow('disconnected')
  expect(socket.sent.filter(m => m.method === 'turn/interrupt')).toHaveLength(1)
})
