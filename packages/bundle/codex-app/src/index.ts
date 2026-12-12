/** Authenticated Web transport for the native Codex app-server profile. */
import { isAbsolute } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { tunnel } from './tunnel.ts'

export const name = 'codex-app'
export const inject = ['webServer']
/** Transport settings for the owner-only Codex endpoint. */
export interface Config {
  /** Absolute path to the Unix WebSocket of the existing Codex app-server. */
  socketPath: string
}
export const Config: z<Config> = z.object({ socketPath: z.string().required() })

/**
 * Register the owner-only upgrade until this profile unloads.
 * @param ctx - Web host scope.
 * @param config - Local socket selected by the operator.
 */
export function apply(ctx: Context, config: Config): void {
  if (!config.socketPath || !isAbsolute(config.socketPath)) throw new Error('Set CODEX_UNIX_SOCKET to the absolute app-server socket path.')
  ctx.effect(() => {
    const lifetime = new AbortController()
    const unregister = ctx.webServer.registerUpgrade({
      path: '/api/codex', auth: 'required',
      handler(req, socket, head, peer) {
        if (peer?.principal.kind !== 'owner') {
          socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
          return
        }
        tunnel(req, socket, head, config.socketPath, AbortSignal.any([peer.signal, lifetime.signal]))
      },
    })
    return () => { unregister(); lifetime.abort() }
  }, 'codex-app: authenticated browser connections')
}
