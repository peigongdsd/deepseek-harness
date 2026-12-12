/** Page a sidebar group across independently ordered Codex thread lists. */
import type { Thread, ThreadListParams } from './protocol.generated.ts'
import type { CodexConnection } from './rpc.ts'

const pageSize = 20

/** Each server cursor belongs to one filter. A null cursor ends that stream after its buffer drains. */
interface Stream {
  params: ThreadListParams
  cursor?: string | null
  seen: Set<string>
  buffer: Thread[]
}

/** Visible rows and the remaining streams for the next page of one sidebar group. */
export interface ThreadPage {
  rows: Thread[]
  next: Stream[] | null
}

/**
 * Merge the heads of sorted lists, retaining the unused part of each page for "Show more".
 * Single-source groups keep the server's order, including custom section positions.
 * @param rpc - Active app-server connection.
 * @param filters - Independent thread lists for this group.
 * @param previous - Existing rows and cursors when appending to the group.
 * @param include - Decide which rows belong in the group before merging.
 * @param current - Stop fetching if the group has closed or a newer request has started.
 * @returns The accumulated rows and any remaining buffered results or cursors.
 */
export async function readPage(
  rpc: CodexConnection, filters: ThreadListParams[], previous: ThreadPage | undefined,
  include: (thread: Thread) => boolean, current: () => boolean,
): Promise<ThreadPage> {
  const streams: Stream[] = previous?.next?.map(stream => ({ ...stream, seen: new Set(stream.seen), buffer: [...stream.buffer] }))
    ?? filters.map(params => ({ params, seen: new Set<string>(), buffer: [] }))
  const rows = new Map(previous?.rows.map(row => [row.id, row]))
  const target = rows.size + pageSize
  while (rows.size < target && current()) {
    const empty = streams.filter(stream => !stream.buffer.length && stream.cursor !== null)
    if (empty.length) {
      await Promise.all(empty.map(async (stream) => {
        const page = await rpc.call('thread/list', {
          limit: pageSize, sortKey: 'updated_at', modelProviders: [], ...stream.params, cursor: stream.cursor ?? null,
        })
        if (page.nextCursor !== null) {
          if (stream.seen.has(page.nextCursor)) throw new Error('Codex returned a repeated page cursor')
          stream.seen.add(page.nextCursor)
        }
        stream.cursor = page.nextCursor
        stream.buffer = page.data.filter(include)
      }))
      continue
    }
    let newest: { stream: Stream; thread: Thread } | undefined
    for (const stream of streams) {
      const thread = stream.buffer[0]
      if (thread && (!newest || thread.updatedAt > newest.thread.updatedAt)) newest = { stream, thread }
    }
    if (!newest) break
    newest.stream.buffer.shift()
    rows.set(newest.thread.id, newest.thread)
  }
  const more = streams.some(stream => stream.buffer.length || stream.cursor !== null)
  return { rows: [...rows.values()], next: more ? streams : null }
}
