/** One bidirectional Codex JSON-RPC connection, including its request ID space. */
import type { BaseRequestId, Methods, Notification, Prompt } from './protocol.generated.ts'

import { notificationMethods, promptMethods } from './protocol.generated.ts'

interface Events {
  notification(event: Notification): void
  prompt(request: Prompt): void
  disconnected(reason: Error): void
}

/** Server rejection with the original numeric code and optional structured data. */
export class RpcError extends Error {
  constructor(message: string, readonly code: number, readonly data: unknown) { super(message) }
}

/** A single initialized app-server connection with independent request IDs in each direction. */
export class CodexConnection {
  private serial = 0
  private readonly pending = new Map<BaseRequestId, {
    resolve(value: unknown): void
    reject(error: Error): void
  }>()
  private ended = false
  constructor(private readonly socket: WebSocket, private readonly events: Events) {}

  /** Perform exactly one initialize/initialized exchange on this WebSocket. */
  async open(): Promise<void> {
    const opened = Promise.withResolvers<void>()
    this.socket.onopen = () => opened.resolve()
    this.socket.onmessage = (event) => {
      try { this.receive(JSON.parse(String(event.data))) }
      catch (error) { this.finish(new Error('Invalid Codex message', { cause: error })); this.socket.close() }
    }
    this.socket.onerror = () => { opened.reject(new Error('Could not connect to Codex app-server')) }
    this.socket.onclose = () => {
      const error = new Error('Codex disconnected. Check the thread before retrying an action.')
      opened.reject(error)
      this.finish(error)
    }
    const timer = setTimeout(() => opened.reject(new Error('Codex connection timed out')), 15_000)
    try {
      await opened.promise
      await this.call('initialize', {
        clientInfo: { name: 'dsh_codex', title: 'DeepSeek Harness', version: '0.1.0' },
        capabilities: { experimentalApi: true, requestAttestation: false },
      })
      this.send({ method: 'initialized' })
    } finally { clearTimeout(timer) }
  }

  /**
   * Correlate a typed request with one reply. Timed-out mutations are never replayed.
   * @param method - Native RPC name.
   * @param params - Method-specific arguments.
   * @returns The matching server result.
   */
  call<M extends keyof Methods>(method: M, params: Methods[M]['params']): Promise<Methods[M]['result']> {
    const id = ++this.serial
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(method + ' timed out. Check the thread before retrying.'))
      }, 60_000)
      this.pending.set(id, {
        resolve: (value) => { clearTimeout(timeout); resolve(value as Methods[M]['result']) },
        reject: (error) => { clearTimeout(timeout); reject(error) },
      })
      try { this.send({ id, method, params }) }
      catch (error) { this.pending.delete(id); clearTimeout(timeout); reject(error) }
    })
  }

  /**
   * Reply to an interactive server request.
   * @param id - Server-issued ID.
   * @param result - Decision or user response.
   */
  answer(id: BaseRequestId, result: unknown): void { this.send({ id, result }) }

  /** Reject outstanding calls and close the WebSocket. */
  close(): void {
    this.finish(new Error('Closed Codex connection'))
    this.socket.close()
  }

  private send(message: unknown): void {
    if (this.ended || this.socket.readyState !== 1) throw new Error('Codex is disconnected')
    this.socket.send(JSON.stringify(message))
  }

  private receive(message: Record<string, unknown>): void {
    if (this.ended) return
    const { id, method } = message
    const hasId = typeof id === 'number' || typeof id === 'string'
    if (typeof method === 'string') {
      if (!hasId) {
        if (notificationMethods.has(method)) this.events.notification(message as unknown as Notification)
      }
      else if (promptMethods.has(method)) this.events.prompt(message as unknown as Prompt)
      else this.send({ id, error: { code: -32601, message: 'Unsupported client method: ' + method } })
      return
    }
    if (!hasId) throw new Error('Missing response ID')
    const request = this.pending.get(id)
    if (!request) return
    this.pending.delete(id)
    if ('result' in message) request.resolve(message.result)
    else {
      const e = message.error as { message?: string; code?: number; data?: unknown } | null
      request.reject(new RpcError(e?.message ?? 'Invalid Codex response', e?.code ?? -32603, e?.data))
    }
  }

  private finish(error: Error): void {
    if (this.ended) return
    this.ended = true
    for (const request of this.pending.values()) request.reject(error)
    this.pending.clear()
    this.events.disconnected(error)
  }
}
