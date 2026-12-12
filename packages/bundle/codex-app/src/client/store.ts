/** Observable immutable snapshots consumed by the DSH slot renderer. */
export class Store<T extends object> {
  private readonly listeners = new Set<() => void>()
  constructor(private state: T) {}
  /**
   * Return the same reference until a patch is published.
   * @returns The current snapshot.
   */
  getSnapshot = (): T => this.state
  /**
   * Observe published snapshots.
   * @param listener - Called after each update.
   * @returns An unsubscribe function.
   */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  protected set(patch: Partial<T>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }
}

/**
 * Drain a small catalog and reject repeated cursors.
 * @param read - Fetch one page, starting with a null cursor.
 * @returns Rows in server order.
 */
export async function allPages<T>(read: (cursor: string | null) => Promise<{ data: T[]; nextCursor: string | null }>): Promise<T[]> {
  const data: T[] = []
  const seen = new Set<string>()
  let cursor: string | null = null
  do {
    const page = await read(cursor)
    data.push(...page.data)
    cursor = page.nextCursor
    if (cursor && seen.has(cursor)) throw new Error('Codex returned a repeated page cursor')
    if (cursor) seen.add(cursor)
  } while (cursor)
  return data
}
