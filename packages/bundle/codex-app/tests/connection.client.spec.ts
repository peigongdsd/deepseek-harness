import { expect, it } from 'vitest'
import { connect } from './test-connection.client.ts'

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
