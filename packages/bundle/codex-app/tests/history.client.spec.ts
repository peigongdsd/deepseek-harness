import { expect, it } from 'vitest'
import { applyEvent, emptyHistory, prependPage, putTurn, transcriptTurns } from '../src/client/history.ts'
import type { ThreadItem, Turn } from '../src/client/protocol.generated.ts'

const turn: Turn = { id: 'turn', clientTurnId: null, rootTurnId: null, items: [], itemsView: 'full', status: 'inProgress',
  error: null, startedAt: 1, completedAt: null, durationMs: null }
const item: ThreadItem = { type: 'agentMessage', id: 'message', text: '', moderation: null,
  phase: null, memoryCitation: null, delivery: null, questions: null }
it('reconciles streamed text with the complete item and a terminal turn that omits its items', () => {
  let state = putTurn(emptyHistory(), turn)
  const ids = { turnId: turn.id, threadId: 'thread', itemId: item.id }
  state = applyEvent(state, { method: 'item/started', params: { ...ids, item, startedAtMs: 1000 } })
  state = applyEvent(state, { method: 'item/agentMessage/delta', params: { ...ids, delta: 'Hello' } })
  expect(state.turns[0]?.items[0]).toMatchObject({ text: 'Hello' })
  state = applyEvent(state, { method: 'item/completed', params: { ...ids, item: { ...item, text: 'Hello!' }, completedAtMs: 1010 } })
  state = putTurn(state, { ...turn, status: 'completed' })
  expect(state.turns).toMatchObject([{ status: 'completed', items: [{ id: item.id, text: 'Hello!' }] }])
})
it('merges overlapping backwards pages in chronological order', () => {
  const latest = putTurn(emptyHistory(), turn)
  expect(prependPage(latest, [turn, { ...turn, id: 'older' }]).turns.map(t => t.id)).toEqual(['older', 'turn'])
})
it('hydrates an active turn while preserving streamed text and a missing earlier item', () => {
  const live = putTurn(emptyHistory(), { ...turn, items: [{ ...item, text: 'streaming' }] })
  const before: ThreadItem = { type: 'userMessage', id: 'user', clientId: null, content: [{ type: 'text', text: 'hello', text_elements: [] }] }
  const stored = { ...turn, items: [before, { ...item, text: 'stream' }] }
  expect(prependPage(live, [stored]).turns[0]?.items).toEqual([before, { ...item, text: 'streaming' }])
  expect(prependPage(live, [{ ...stored, status: 'completed' }]).turns[0]).toMatchObject({ status: 'completed', items: stored.items })
})

it('shows a repeated child completion once without dropping the notification turn or distinct activities', () => {
  const completed: ThreadItem = { type: 'subAgentActivity', kind: 'completed', id: 'done', agentThreadId: 'child',
    agentPath: '/root/example', model: null, reasoningEffort: null }
  const turns = [{ ...turn, items: [completed] }, { ...turn, id: 'next', items: [completed, { ...completed, id: 'again' }] }]
  expect(transcriptTurns(turns).map(t => [t.id, ...t.items.map(i => i.id)])).toEqual([['turn', 'done'], ['next', 'again']])
  expect(turns[1]?.items).toHaveLength(2)
})
