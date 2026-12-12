/** Keyless browser smoke for the built Codex profile and the installed app-server. */
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from 'playwright'
import { expect, it } from 'vitest'
import { fixtureProvider, listen } from '../../../packages/bundle/codex-app/tests/responses-fixture.ts'

const repo = fileURLToPath(new URL('../../../', import.meta.url))
const codex = process.env.DSH_TEST_CODEX_BIN

function authenticatedUrl(host: ChildProcess): Promise<string> {
  const output = host.stdout
  if (!output) throw new Error('The test needs DSH startup output')
  return new Promise((resolve, reject) => {
    const lines = createInterface({ input: output })
    const timer = setTimeout(() => finish(new Error('DSH did not publish its Web URL')), 30_000)
    function finish(result: string | Error) {
      clearTimeout(timer)
      lines.close()
      host.off('exit', exited)
      host.off('error', finish)
      if (typeof result === 'string') resolve(result)
      else reject(result)
    }
    function exited(code: number | null) { finish(new Error('DSH exited during startup with status ' + String(code))) }
    host.once('exit', exited)
    host.once('error', finish)
    lines.on('line', (line) => {
      const url = /^dsh web: (http:\/\/127\.0\.0\.1:\d+\/\?token=\S+)$/u.exec(line)?.[1]
      if (url) finish(url)
    })
  })
}

async function stop(child?: ChildProcess): Promise<void> {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return
  const exit = once(child, 'exit')
  const timer = setTimeout(() => child.kill('SIGKILL'), 3_000)
  child.kill()
  try { await exit } finally { clearTimeout(timer) }
}

function proxyStatus(socketPath: string, path: '/' | '/api/codex', origin?: string): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    const req = request({
      socketPath, path,
      headers: {
        Host: 'example.test:9443',
        ...(path === '/' ? {} : {
          Origin: origin, Connection: 'Upgrade', Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
        }),
      },
    })
    req.once('upgrade', (response, socket) => {
      socket.destroy()
      resolve(response.statusCode)
    })
    req.once('response', (response) => {
      response.resume()
      resolve(response.statusCode)
    })
    req.once('error', reject)
    req.end()
  })
}

it.skipIf(!codex)('accepts same-origin upgrades without a login token on the private proxy socket', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'dsh-proxy-'))
  const backend = join(temp, 'app.sock')
  const frontend = join(temp, 'web.sock')
  const origin = 'https://example.test:9443'
  const server = spawn(codex ?? 'codex', ['app-server', '--listen', 'unix://' + backend], {
    cwd: temp, env: { ...process.env, CODEX_HOME: temp }, stdio: 'ignore',
  })
  let host: ChildProcess | undefined
  try {
    await expect.poll(() => access(backend).then(() => true, () => false), { timeout: 15_000 }).toBe(true)
    host = spawn(process.env.DSH_TEST_NODE_BIN ?? process.execPath, [
      join(repo, 'apps/cli/lib/bin.js'), 'codex', '--no-open', '--public-url', origin + '/', '--trusted-host', 'example.test:9443',
    ], {
      cwd: repo, stdio: 'ignore',
      env: { ...process.env, DSH_HOME: join(temp, 'dsh'), CODEX_UNIX_SOCKET: backend, DSH_CODEX_TRUSTED_SOCKET: frontend },
    })
    await expect.poll(async () => (await stat(frontend)).mode & 0o777, { timeout: 15_000 }).toBe(0o660)
    // Remote pairing normally owns / and would otherwise return its own login page.
    expect(await proxyStatus(frontend, '/')).toBe(200)
    expect(await proxyStatus(frontend, '/api/codex', 'https://other.test')).toBe(403)
    expect(await proxyStatus(frontend, '/api/codex', origin)).toBe(101)
  } finally {
    await stop(host)
    await stop(server)
    await rm(temp, { recursive: true, force: true })
  }
}, 45_000)

it.skipIf(!codex)('uses the shared DSH composer, model picker and subagent tree over a standalone Codex daemon', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'dsh-codex-web-'))
  const home = join(temp, 'codex')
  const socket = join(temp, 'app-server.sock')
  const models: string[] = []
  const provider = fixtureProvider(models)
  let browser: Browser | undefined
  let server: ChildProcess | undefined
  let host: ChildProcess | undefined
  try {
    const port = await listen(provider)
    await mkdir(home)
    await writeFile(join(home, 'config.toml'), [
      'model_provider = "local"', 'model = "fixture-model"', '[model_providers.local]', 'name = "Test provider"',
      'wire_api = "responses"', 'supports_websockets = false', 'base_url = "http://127.0.0.1:' + port + '/v1"', '[features]', 'multi_agent_v2 = true', '[analytics]', 'enabled = false',
    ].join('\n'))
    server = spawn(codex ?? 'codex', ['app-server', '--listen', 'unix://' + socket], {
      cwd: temp, env: { ...process.env, CODEX_HOME: home, NO_PROXY: 'localhost,127.0.0.1' }, stdio: 'ignore',
    })
    await once(server, 'spawn')
    await expect.poll(() => access(socket).then(() => true, () => false), { timeout: 15_000 }).toBe(true)
    host = spawn(process.env.DSH_TEST_NODE_BIN ?? process.execPath, [join(repo, 'apps/cli/lib/bin.js'), 'codex', '--no-open', '--port', '0'], {
      cwd: repo, env: { ...process.env, DSH_HOME: join(temp, 'dsh'), CODEX_UNIX_SOCKET: socket }, stdio: ['ignore', 'pipe', 'ignore'],
    })
    const url = await authenticatedUrl(host)
    const executablePath = process.env.DSH_TEST_CHROMIUM
    browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), headless: true })
    const page = await browser.newPage({ locale: 'en-US' })
    const errors: string[] = []
    page.setDefaultTimeout(12_000)
    page.on('pageerror', error => errors.push(error.message))
    const calls: string[] = []
    page.on('websocket', (socket) => {
      if (!socket.url().endsWith('/api/codex')) return
      socket.on('framesent', ({ payload }) => {
        const frame = JSON.parse(String(payload)) as { method?: string }
        if (frame.method) calls.push(frame.method)
      })
    })
    await page.goto(url)
    await page.getByRole('button', { name: 'Add project', exact: true }).click()
    await page.getByLabel('Project name', { exact: true }).fill('Example project')
    await page.getByLabel('Working directory', { exact: true }).fill(temp)
    await page.getByRole('button', { name: 'Create', exact: true }).click()
    await page.getByRole('heading', { name: 'Example project', exact: true }).waitFor()
    const model = page.getByRole('button', { name: 'Model', exact: true })
    await model.click()
    await page.getByRole('menuitem', { name: 'Model', exact: true }).click()
    const choice = page.locator('[data-submenu-layout] [role="menuitem"]').last()
    await choice.click()
    await model.click()
    await page.getByRole('menuitem', { name: 'Reasoning effort', exact: true }).click()
    await page.getByRole('menuitem', { name: 'high', exact: true }).click()
    const composer = page.getByRole('textbox', { name: 'Message Codex' })
    await composer.fill('/plan Show the decision form')
    await composer.press('Enter')
    await page.getByRole('heading', { name: 'Which language should we use?' }).waitFor()
    expect(await composer.isVisible()).toBe(false)
    await page.setViewportSize({ width: 390, height: 760 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.getByRole('button', { name: 'Submit', exact: true }).click({ trial: true })
    await page.setViewportSize({ width: 1180, height: 760 })
    await page.emulateMedia({ colorScheme: 'light' })
    await page.getByRole('radio', { name: 'TypeScript', exact: true }).click()
    await page.getByRole('button', { name: 'Submit', exact: true }).click()
    await page.getByText(/Answer received:.*TypeScript \(Recommended\)/).first().waitFor()
    await page.reload()
    await page.getByRole('button', { name: 'Exit Plan mode' }).click()
    await page.getByRole('combobox', { name: 'Mode', exact: true }).waitFor()
    expect(await model.textContent()).toContain('high')
    await model.click()
    await page.getByRole('menuitem', { name: 'Reasoning effort', exact: true }).click()
    await page.getByRole('menuitem', { name: 'high', exact: true }).locator('svg').waitFor()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await composer.fill('Start a test subagent')
    await composer.press('Enter')
    await page.getByText(/^Subagents · 1$/).click()
    const parentURL = page.url()
    await page.getByRole('tree', { name: 'Subagents' }).first().getByRole('treeitem').first().click()
    await page.getByRole('button', { name: 'Parent chat' }).waitFor()
    expect(page.url()).not.toBe(parentURL)
    await page.getByRole('button', { name: 'Parent chat' }).click()
    await page.waitForURL(parentURL)
    await composer.fill('Hold this turn')
    await composer.press('Enter')
    await page.getByRole('button', { name: 'Stop turn' }).waitFor()
    await composer.fill('A queued follow-up')
    await composer.press('Enter')
    const queue = page.locator('[data-queue-dock]')
    await queue.getByText('A queued follow-up').waitFor()
    expect(await page.getByRole('treeitem').getByText('completed', { exact: true }).count()).toBeLessThanOrEqual(1)
    await queue.getByRole('button', { name: 'Remove', exact: true }).click()
    await queue.waitFor({ state: 'hidden' })
    await composer.fill('A steering message')
    await composer.press('Control+Enter')
    await expect.poll(() => composer.inputValue()).toBe('')
    await page.getByRole('button', { name: 'Stop turn' }).click()
    await page.getByText('Interrupted', { exact: true }).waitFor()
    // A chat without an explicit assignment should still appear under its exact folder after reconnect.
    const actions = page.getByLabel('Chat actions', { exact: true })
    await actions.click()
    const membership = page.getByRole('combobox', { name: 'Project', exact: true })
    await membership.selectOption({ label: 'By folder · Example project' })
    await expect.poll(() => membership.inputValue()).toBe('')
    await page.reload()
    const projectGroup = page.locator('nav section').filter({ has: page.getByRole('button', { name: 'Example project', exact: true }) })
    await projectGroup.locator('[aria-current="page"]').waitFor()
    expect(await page.locator('nav [aria-current="page"]').count()).toBe(1)
    await actions.click()
    await membership.waitFor()
    expect(await membership.inputValue()).toBe('')
    expect(calls).toEqual(expect.arrayContaining([
      'project/create', 'thread/metadata/update', 'thread/queue/add', 'thread/queue/delete', 'turn/steer', 'turn/interrupt',
    ]))
    expect(models.length).toBeGreaterThan(0)
    expect(await page.getByRole('alert').allTextContents()).toEqual([])
    expect(errors).toEqual([])
  } finally {
    await browser?.close()
    await Promise.all([stop(host), stop(server)])
    provider.closeAllConnections()
    provider.close()
    await rm(temp, { recursive: true, force: true })
  }
}, 120_000)
