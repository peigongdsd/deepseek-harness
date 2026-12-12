/** Turn/item reconciliation shared by paginated history and live notifications. */
import type { Notification, ThreadItem, Turn, TurnPlanUpdatedNotification } from './protocol.generated.ts'

export interface History {
  turns: Turn[]
  diffs: Record<string, string>
  plans: Record<string, TurnPlanUpdatedNotification>
}
export const emptyHistory = (): History => ({ turns: [], diffs: {}, plans: {} })

function changeTurn(history: History, id: string, update: (turn: Turn) => Turn): History {
  const at = history.turns.findIndex(turn => turn.id === id)
  const original = history.turns[at]
  if (!original) return history
  const turns = history.turns.slice()
  turns[at] = update(original)
  return { ...history, turns }
}

function changeItem(history: History, turnId: string, itemId: string, change: (item: ThreadItem) => ThreadItem): History {
  return changeTurn(history, turnId, turn => ({ ...turn, items: turn.items.map(item => item.id === itemId ? change(item) : item) }))
}

/** A terminal turn notification can omit items already streamed on the connection. */
export function putTurn(history: History, turn: Turn): History {
  const prior = history.turns.find(t => t.id === turn.id)
  if (!prior) return { ...history, turns: [...history.turns, turn] }
  const items = new Map(prior.items.map(item => [item.id, item]))
  for (const item of turn.items) items.set(item.id, item)
  return changeTurn(history, turn.id, () => ({ ...prior, ...turn, items: [...items.values()] }))
}

export function applyEvent(history: History, event: Notification): History {
  switch (event.method) {
    case 'turn/started':
    case 'turn/completed':
      return putTurn(history, event.params.turn)
    case 'item/started':
    case 'item/completed': {
      const { turnId, item } = event.params
      return changeTurn(history, turnId, (turn) => {
        const items = new Map(turn.items.map(entry => [entry.id, entry]))
        items.set(item.id, item)
        return { ...turn, items: [...items.values()] }
      })
    }
    case 'item/agentMessage/delta':
    case 'item/plan/delta': {
      const { turnId, itemId, delta } = event.params
      return changeItem(history, turnId, itemId, item => item.type === 'agentMessage' || item.type === 'plan'
        ? { ...item, text: item.text + delta } : item)
    }
    case 'item/commandExecution/outputDelta': {
      const { turnId, itemId, delta } = event.params
      return changeItem(history, turnId, itemId, item => item.type === 'commandExecution'
        ? { ...item, aggregatedOutput: (item.aggregatedOutput ?? '') + delta } : item)
    }
    case 'item/reasoning/summaryTextDelta': {
      const { turnId, itemId, delta, summaryIndex } = event.params
      return changeItem(history, turnId, itemId, (item) => {
        if (item.type !== 'reasoning') return item
        const summary = item.summary.slice()
        summary[summaryIndex] = (summary[summaryIndex] ?? '') + delta
        return { ...item, summary }
      })
    }
    case 'item/fileChange/patchUpdated': {
      const { turnId, itemId, changes } = event.params
      return changeItem(history, turnId, itemId, item => item.type === 'fileChange' ? { ...item, changes } : item)
    }
    case 'turn/diff/updated':
      return { ...history, diffs: { ...history.diffs, [event.params.turnId]: event.params.diff } }
    case 'turn/plan/updated':
      return { ...history, plans: { ...history.plans, [event.params.turnId]: event.params } }
    default: return history
  }
}

/** A live partial item may arrive while the initial page is in flight. */
function reconcileItem(stored: ThreadItem, live: ThreadItem): ThreadItem {
  if ((stored.type === 'agentMessage' && live.type === 'agentMessage') || (stored.type === 'plan' && live.type === 'plan')) {
    return live.text.length >= stored.text.length ? live : stored
  }
  if (stored.type === 'commandExecution' && live.type === 'commandExecution') {
    if (stored.status !== 'inProgress') return stored
    return { ...live, aggregatedOutput: (live.aggregatedOutput?.length ?? 0) >= (stored.aggregatedOutput?.length ?? 0)
      ? live.aggregatedOutput : stored.aggregatedOutput }
  }
  return live
}

/** Pages arrive newest first. Merge overlapping snapshots without erasing live work or earlier items. */
export function prependPage(history: History, page: Turn[]): History {
  const turns = new Map([...page].reverse().map(turn => [turn.id, turn]))
  for (const live of history.turns) {
    const stored = turns.get(live.id)
    if (!stored) { turns.set(live.id, live); continue }
    const items = new Map(stored.items.map(item => [item.id, item]))
    for (const item of live.items) {
      const previous = items.get(item.id)
      if (!previous) items.set(item.id, item)
      else if (stored.status === 'inProgress') items.set(item.id, reconcileItem(previous, item))
    }
    turns.set(live.id, { ...(stored.status === 'inProgress' ? live : stored), items: [...items.values()] })
  }
  return { ...history, turns: [...turns.values()] }
}
