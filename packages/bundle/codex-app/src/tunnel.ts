/** One authenticated browser WebSocket mapped to one app-server connection. */
import { request, type IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'

/**
 * Forward an RFC 6455 upgrade to Codex over a Unix socket. Both peers retain
 * their own framing and flow control. Browser cookies stay on the DSH side.
 * @param incoming - Upgrade request already admitted by the DSH web host.
 * @param browser - Browser-side connection.
 * @param head - Browser frame bytes received with the upgrade headers.
 * @param socketPath - Operator-configured app-server socket.
 * @param signal - Aborts on logout or plugin disposal.
 */
export function tunnel(incoming: IncomingMessage, browser: Duplex, head: Buffer, socketPath: string, signal: AbortSignal): void {
  const key = incoming.headers['sec-websocket-key']
  if (signal.aborted || typeof key !== 'string' || incoming.headers.upgrade?.toLowerCase() !== 'websocket'
    || incoming.headers['sec-websocket-version'] !== '13') {
    browser.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
    return
  }

  const handshake = request({
    socketPath, path: '/', method: 'GET', agent: false,
    headers: { Host: 'localhost', Upgrade: 'websocket', Connection: 'Upgrade',
      'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13' },
  })
  let upstream: Duplex | undefined
  const close = (): void => {
    signal.removeEventListener('abort', close)
    handshake.destroy()
    upstream?.destroy()
    browser.destroy()
  }
  const unavailable = (): void => {
    if (!browser.destroyed && !browser.writableEnded) browser.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n')
  }

  browser.once('close', close)
  browser.once('error', close)
  signal.addEventListener('abort', close, { once: true })
  handshake.setTimeout(10_000, () => handshake.destroy(new Error('Codex upgrade timed out')))
  handshake.once('error', unavailable)
  handshake.once('response', (response) => { response.destroy(); unavailable() })
  handshake.once('upgrade', (response, socket, upstreamHead) => {
    upstream = socket
    const accept = response.headers['sec-websocket-accept']
    if (browser.destroyed || signal.aborted || typeof accept !== 'string') { close(); return }
    socket.setTimeout(0)
    socket.once('error', close)
    socket.once('close', close)
    browser.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n')
    if (upstreamHead.length) browser.write(upstreamHead)
    if (head.length) socket.write(head)
    socket.pipe(browser)
    browser.pipe(socket)
  })
  handshake.end()
}
