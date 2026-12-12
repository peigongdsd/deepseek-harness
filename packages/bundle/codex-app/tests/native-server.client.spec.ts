/** Exercise the browser transport against an installed Codex and a loopback Responses provider. */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { fixtureProvider, listen } from './responses-fixture.ts'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { expect, it } from 'vitest'
import { CodexConnection } from '../src/client/rpc.ts'
import type { Notification } from '../src/client/protocol.generated.ts'
import { tunnel } from '../src/tunnel.ts'

const binary = process.env.DSH_TEST_CODEX_BIN

it.skipIf(!binary)('streams, changes model, and restores the project and turn on a fresh connection', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-codex-test-'))
  const socket = join(root, 'codex.sock')
  const home = join(root, 'home')
  const cwd = join(root, 'work')
  const models: string[] = []
  const provider = fixtureProvider(models)
  const bridge = createServer()
  const lifetime = new AbortController()
  const clients: CodexConnection[] = []
  let processHandle: ReturnType<typeof spawn> | undefined
  try {
    await Promise.all([mkdir(home), mkdir(cwd)])
    const port = await listen(provider)
    await writeFile(join(home, 'config.toml'), [
      'model_provider = "fixture"', 'model = "first-model"', 'approval_policy = "never"', 'sandbox_mode = "read-only"',
      '[model_providers.fixture]', 'name = "Test provider"', 'wire_api = "responses"', 'supports_websockets = false',
      'base_url = "http://127.0.0.1:' + port + '/v1"', '[analytics]', 'enabled = false',
    ].join('\n'))
    processHandle = spawn(binary ?? 'codex', ['app-server', '--listen', 'unix://' + socket], {
      cwd, env: { ...process.env, CODEX_HOME: home, NO_PROXY: 'localhost,127.0.0.1' }, stdio: 'ignore',
    })
    await once(processHandle, 'spawn')
    await expect.poll(async () => access(socket).then(() => true, () => false), { timeout: 15_000 }).toBe(true)
    bridge.on('upgrade', (req, stream, head) => tunnel(req, stream, head, socket, lifetime.signal))
    const address = 'ws://127.0.0.1:' + await listen(bridge) + '/api/codex'
    const events: Notification[] = []
    async function connect(): Promise<CodexConnection> {
      const rpc = new CodexConnection(new WebSocket(address), {
        notification: event => events.push(event), prompt() {}, disconnected() {},
      })
      clients.push(rpc)
      await rpc.open()
      return rpc
    }
    const first = await connect()
    const catalog = await first.call('model/list', { modelProvider: 'fixture' })
    expect(Array.isArray(catalog.data)).toBe(true)
    const { project } = await first.call('project/create', { name: 'Native project', roots: [{ path: cwd }], idempotencyKey: 'fixture' })
    const { thread } = await first.call('thread/start', { projectId: project.id, cwd })
    expect(thread.projectId).toBe(project.id)
    await first.call('thread/settings/update', { threadId: thread.id, model: 'second-model' })
    const { turn } = await first.call('turn/start', { threadId: thread.id, input: [{ type: 'text', text: 'Hello', text_elements: [] }] })
    await expect.poll(() => events.some(e => e.method === 'turn/completed' && e.params.turn.id === turn.id), { timeout: 15_000 }).toBe(true)
    expect(events).toContainEqual(expect.objectContaining({ method: 'item/agentMessage/delta' }))
    expect(models).toContain('second-model')
    first.close()
    const second = await connect()
    expect((await second.call('thread/list', { projectId: project.id, modelProviders: [] })).data.map(t => t.id)).toContain(thread.id)
    const resumed = await second.call('thread/resume', { threadId: thread.id, excludeTurns: true,
      initialTurnsPage: { limit: 1, sortDirection: 'desc', itemsView: 'full' } })
    expect(resumed.initialTurnsPage?.data[0]).toMatchObject({ id: turn.id, status: 'completed',
      items: [{ type: 'userMessage' }, { type: 'agentMessage', text: 'Native reply.' }] })
  } finally {
    clients.forEach(client => client.close())
    lifetime.abort()
    bridge.close()
    provider.closeAllConnections()
    provider.close()
    if (processHandle?.pid && processHandle.exitCode === null && processHandle.signalCode === null) {
      const exit = once(processHandle, 'exit')
      processHandle.kill()
      await Promise.race([exit, delay(2_000)])
      if (processHandle.exitCode === null && processHandle.signalCode === null) { processHandle.kill('SIGKILL'); await exit }
    }
    await rm(root, { recursive: true, force: true })
  }
}, 45_000)
