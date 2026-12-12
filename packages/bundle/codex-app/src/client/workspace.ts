/** Codex owns persisted state. This store keeps the selected thread and its live subscription. */
import { applyEvent, emptyHistory, prependPage, putTurn, type History } from './history.ts'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import type { ComposerDelivery } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Navigation } from './navigation.ts'
import type {
  Account, QueuedSubmission, BaseCollaborationMode, BaseModeKind, BaseReasoningEffort, CollaborationModeMask,
  LoginAccountResponse, Model, Notification, PermissionProfileSummary, Project, Prompt,
  PromptResult, SkillMetadata, ThreadTokenUsage, Thread, ThreadForkResponse, ThreadResumeResponse, ThreadStartResponse, UserInput,
} from './protocol.generated.ts'
import { CodexConnection } from './rpc.ts'
import { allPages, Store } from './store.ts'

interface Settings {
  model: string | null
  effort: BaseReasoningEffort | null
  serviceTier: string | null
  permissions: string | null
  collaborationMode: BaseCollaborationMode | null
}
interface State {
  connection: 'connecting' | 'ready' | 'offline'
  error: string | null
  needsLogin: boolean
  login: Extract<LoginAccountResponse, { type: 'chatgptDeviceCode' }> | null
  account: Account | null
  modes: CollaborationModeMask[]
  skills: SkillMetadata[]
  usage: ThreadTokenUsage | null
  models: Model[]
  profiles: PermissionProfileSummary[]
  readOnly: boolean
  currentId: string | null
  queue: QueuedSubmission[]
  children: Thread[]
  thread: Thread | null
  project: Project | null
  cwd: string | null
  settings: Settings
  history: History
  cursor: string | null
  loading: boolean
  sending: boolean
  prompts: Prompt[]
}
const defaults = (): Settings => ({ model: null, effort: null, serviceTier: null, permissions: null, collaborationMode: null })
function routingId(): string | null {
  return new URLSearchParams(location.hash.slice(1)).get('thread')
}
function urlFor(id: string | null): URL {
  const url = new URL(location.href)
  url.hash = id ? new URLSearchParams({ thread: id }).toString() : ''
  return url
}

/** Coordinates one tab’s connection, selected thread and outstanding server requests. */
export class Workspace extends Store<State> {
  /** The sidebar shares the active connection with the conversation. */
  readonly navigation = new Navigation(() => this.rpc())
  private connection: CodexConnection | undefined
  private retry?: ReturnType<typeof setTimeout>
  private refreshTimer: ReturnType<typeof setTimeout> | undefined
  private refreshProjects = false
  private choicesRequest = 0
  private childRequest = 0
  private queueRequest = 0
  private reconnectDelay = 500
  private disposed = false
  private selection = 0
  private unsubscribed = new Set<string>()
  private readonly onNavigate = (): void => {
    const id = routingId()
    if (id) this.run(() => this.openThread(id, false))
    else this.draft(null, false)
  }

  constructor(private readonly makeSocket: () => WebSocket) {
    super({ connection: 'connecting', error: null, account: null, needsLogin: false, login: null, modes: [], skills: [], usage: null, models: [], profiles: [],
      readOnly: false, currentId: null, queue: [], children: [], thread: null,
      project: null, cwd: null, settings: defaults(), history: emptyHistory(),
      cursor: null, loading: false, sending: false, prompts: [] })
  }

  /** Listen for browser navigation and connect to the daemon. */
  start(): void {
    window.addEventListener('popstate', this.onNavigate)
    this.connect()
  }
  /** Remove browser listeners and stop reconnecting when the profile unloads. */
  dispose(): void {
    this.disposed = true
    clearTimeout(this.retry)
    clearTimeout(this.refreshTimer)
    window.removeEventListener('popstate', this.onNavigate)
    this.connection?.close()
  }
  /**
   * Surface rejected UI operations in the active conversation.
   * @param action - Asynchronous operation initiated by the user or a notification.
   */
  run(action: () => Promise<unknown>): void { void action().catch(error => this.report(error)) }
  /**
   * Publish a dismissible error while the workspace is mounted.
   * @param error - Rejected operation or server message.
   */
  report(error: unknown): void { if (!this.disposed) this.set({ error: error instanceof Error ? error.message : String(error) }) }
  /** Dismiss the last reported error. */
  clearError(): void { this.set({ error: null }) }
  private rpc(): CodexConnection {
    if (!this.connection) throw new Error('Codex is disconnected')
    return this.connection
  }

  private connect(): void {
    if (this.disposed) return
    this.set({ connection: 'connecting' })
    const rpc = new CodexConnection(this.makeSocket(), {
      notification: event => this.notify(event),
      prompt: prompt => this.set({ prompts: [...this.getSnapshot().prompts.filter(p => p.id !== prompt.id), prompt] }),
      disconnected: (error) => {
        if (rpc !== this.connection || this.disposed) return
        this.connection = undefined
        ++this.selection
        this.set({ connection: 'offline', loading: false, sending: false, prompts: [], error: error.message })
        this.retry = setTimeout(() => this.connect(), this.reconnectDelay)
        this.reconnectDelay = Math.min(15_000, this.reconnectDelay * 2)
      },
    })
    this.connection = rpc
    this.unsubscribed.clear()
    this.run(async () => {
      try { await rpc.open() }
      catch (error) { rpc.close(); throw error }
      if (rpc !== this.connection || this.disposed) return
      this.reconnectDelay = 500
      this.set({ connection: 'ready', error: null })
      this.run(() => this.readAccount())
      this.run(async () => {
        const modes = await rpc.call('collaborationMode/list', {})
        if (rpc === this.connection) this.set({ modes: modes.data })
      })
      await this.navigation.catalog()
      await this.navigation.refresh()
      if (rpc !== this.connection) return
      const id = routingId()
      if (id) await this.openThread(id, false)
      else await this.choices(this.selection, this.getSnapshot().cwd)
    })
  }

  private async readAccount(): Promise<void> {
    const rpc = this.rpc()
    const result = await rpc.call('account/read', { refreshToken: false })
    if (rpc === this.connection) this.set({ account: result.account, needsLogin: result.requiresOpenaiAuth && !result.account })
  }
  /** Start a device-code login with the attached server. */
  async login(): Promise<void> {
    const rpc = this.rpc()
    const result = await rpc.call('account/login/start', { type: 'chatgptDeviceCode' })
    if (rpc === this.connection && result.type === 'chatgptDeviceCode') this.set({ login: result })
  }
  /** Cancel the pending login without signing out an existing account. */
  async cancelLogin(): Promise<void> {
    const login = this.getSnapshot().login
    if (!login) return
    await this.rpc().call('account/login/cancel', { loginId: login.loginId })
    this.set({ login: null })
  }

  private async choices(selection: number, cwd: string | null, provider?: string): Promise<void> {
    const rpc = this.rpc()
    const request = ++this.choicesRequest
    const current = () => selection === this.selection && request === this.choicesRequest && rpc === this.connection
    const config = provider ? null : (await rpc.call('config/read', { cwd, includeLayers: false })).config
    const catalogProvider = provider ?? config?.model_provider
    const models = await allPages(cursor => rpc.call('model/list', { cursor, limit: 100,
      ...(catalogProvider ? { modelProvider: catalogProvider } : {}) }))
    if (!current()) return
    const settings = this.getSnapshot().settings
    this.set({ models, settings: config ? { ...settings, model: settings.model ?? config.model,
      effort: settings.effort ?? config.model_reasoning_effort, serviceTier: settings.serviceTier ?? config.service_tier } : settings })
    const profiles = await allPages(cursor => rpc.call('permissionProfile/list', { cursor, cwd }))
    if (current()) this.set({ profiles })
  }

  private leave(): void {
    const { thread, history, prompts } = this.getSnapshot()
    if (!thread || thread.status.type === 'active' || history.turns.some(t => t.status === 'inProgress')
      || prompts.some(p => p.params.threadId === thread.id)) return
    this.unsubscribe(thread.id)
  }
  private unsubscribe(id: string): void {
    if (this.unsubscribed.has(id) || !this.connection) return
    this.unsubscribed.add(id)
    this.run(() => this.rpc().call('thread/unsubscribe', { threadId: id }))
  }

  /**
   * Prepare a local draft. A server thread is created on the first message.
   * @param project - Selected project or null for a standalone chat.
   * @param navigate - Add a browser history entry unless restoring navigation.
   */
  draft(project: Project | null, navigate = true): void {
    this.leave()
    const revision = ++this.selection
    if (navigate && routingId()) window.history.pushState(null, '', urlFor(null))
    const cwd = project?.roots[0]?.path ?? null
    this.set({ readOnly: false, usage: null, skills: [], currentId: null, queue: [], children: [], thread: null, project, cwd,
      settings: defaults(), history: emptyHistory(),
      cursor: null, loading: false, error: null, sending: false })
    if (this.connection && this.getSnapshot().connection === 'ready') this.run(() => this.choices(revision, cwd))
  }
  /**
   * Update project defaults for a different workspace root.
   * @param cwd - Selected project directory.
   */
  setRoot(cwd: string): void {
    this.set({ cwd, skills: [] })
    this.run(() => this.choices(this.selection, cwd))
  }

  /**
   * Subscribe to a thread and hydrate recent turns, falling back to read-only history when resume fails.
   * @param id - Native thread ID.
   * @param navigate - Push a new browser history entry for direct navigation.
   */
  async openThread(id: string, navigate = true): Promise<void> {
    const rpc = this.rpc()
    if (this.getSnapshot().currentId !== id) this.leave()
    const revision = ++this.selection
    this.unsubscribed.delete(id)
    if (navigate && routingId() !== id) window.history.pushState(null, '', urlFor(id))
    this.set({ currentId: id, readOnly: false, usage: null, skills: [],
      thread: null, queue: [], children: [], history: emptyHistory(), cursor: null, project: null,
      loading: true, sending: false, cwd: null, error: null, settings: defaults() })
    try {
      let result: ThreadResumeResponse
      const paging = { limit: 20, sortDirection: 'desc', itemsView: 'full' } as const
      try {
        result = await rpc.call('thread/resume', { threadId: id, excludeTurns: true, initialTurnsPage: paging })
      } catch (reason) {
        if (revision !== this.selection) return
        const { thread } = await rpc.call('thread/read', { threadId: id })
        const page = thread.historyMode === 'legacy' ? null : await rpc.call('thread/turns/list', { threadId: id, ...paging })
        const data = page?.data ?? [...(await rpc.call('thread/read', { threadId: id, includeTurns: true })).thread.turns].reverse()
        if (revision !== this.selection) return
        const project = this.navigation.getSnapshot().projects.find(row => row.id === thread.projectId) ?? null
        this.set({ thread, project, cwd: thread.cwd, history: prependPage(this.getSnapshot().history, data),
          cursor: page?.nextCursor ?? null, readOnly: true })
        this.run(() => this.readChildren(id))
        if (thread.canAcceptDirectInput !== false) this.report(reason)
        return
      }
      if (revision !== this.selection) {
        if (this.getSnapshot().currentId !== id && result.thread.status.type !== 'active') this.unsubscribe(id)
        return
      }
      this.adopt(result)
      const legacy = result.thread.historyMode === 'legacy'
      const page = result.initialTurnsPage ?? (legacy ? null : await rpc.call('thread/turns/list', { threadId: id, ...paging }))
      const data = page?.data ?? [...(result.thread.turns.length ? result.thread
        : (await rpc.call('thread/read', { threadId: id, includeTurns: true })).thread).turns].reverse()
      if (revision !== this.selection) return
      this.set({ history: prependPage(this.getSnapshot().history, data),
        cursor: page?.nextCursor ?? null, loading: false })
      await this.choices(revision, result.cwd, result.modelProvider)
    } finally {
      if (revision === this.selection) this.set({ loading: false })
    }
  }

  private adopt(r: ThreadStartResponse | ThreadForkResponse | ThreadResumeResponse): void {
    const project = this.navigation.getSnapshot().projects.find(p => p.id === r.thread.projectId) ?? null
    this.set({ thread: r.thread, currentId: r.thread.id, project, cwd: r.cwd,
      settings: { model: r.model, effort: r.reasoningEffort, serviceTier: r.serviceTier,
        permissions: r.activePermissionProfile?.id ?? null, collaborationMode: 'collaborationMode' in r ? r.collaborationMode : null } })
    this.run(() => this.readChildren(r.thread.id))
    this.run(() => this.readQueue(r.thread.id))
  }
  /** Discover even children whose spawning turn is outside the loaded history page. */
  private async readChildren(parentThreadId: string): Promise<void> {
    const rpc = this.rpc()
    const version = ++this.childRequest
    const children = await allPages(cursor => rpc.call('thread/list', { parentThreadId, cursor, limit: 50, modelProviders: [],
      sourceKinds: ['subAgent', 'subAgentThreadSpawn', 'subAgentReview', 'subAgentCompact', 'subAgentOther'] }))
    if (version === this.childRequest && this.connection === rpc && this.getSnapshot().currentId === parentThreadId) {
      this.set({ children })
    }
  }
  private async readQueue(threadId: string): Promise<void> {
    const rpc = this.rpc()
    const version = ++this.queueRequest
    const queue = await allPages(cursor => rpc.call('thread/queue/list', { threadId, cursor }))
    if (this.connection === rpc && this.getSnapshot().currentId === threadId && version === this.queueRequest) this.set({ queue })
  }
  /**
   * Act on a submission still held by the server.
   * @param action - Start or remove the queued message.
   * @param queuedSubmissionId - ID from the current thread queue.
   */
  async queued(action: 'start' | 'delete', queuedSubmissionId: string): Promise<void> {
    const threadId = this.getSnapshot().currentId
    if (!threadId) return
    const method = action === 'start' ? 'thread/queue/start' : 'thread/queue/delete'
    await this.rpc().call(method, { threadId, queuedSubmissionId })
    if (this.getSnapshot().currentId === threadId) await this.readQueue(threadId)
  }
  /** Prepend another page if the selected thread still has older turns. */
  async older(): Promise<void> {
    const { currentId, cursor, loading } = this.getSnapshot()
    if (!currentId || !cursor || loading) return
    const revision = this.selection
    this.set({ loading: true })
    try {
      const page = await this.rpc().call('thread/turns/list', { threadId: currentId, cursor,
        limit: 20, sortDirection: 'desc', itemsView: 'full' })
      if (revision === this.selection) this.set({ history: prependPage(this.getSnapshot().history, page.data), cursor: page.nextCursor })
    } finally { if (revision === this.selection) this.set({ loading: false }) }
  }

  /** Discover enabled skills for the currently selected working directory. */
  async loadSkills(): Promise<void> {
    const revision = this.selection
    const { cwd } = this.getSnapshot()
    const { data } = await this.rpc().call('skills/list', { cwds: cwd ? [cwd] : [] })
    if (revision === this.selection && cwd === this.getSnapshot().cwd) {
      this.set({ skills: data.flatMap(entry => entry.skills).filter(skill => skill.enabled) })
    }
  }
  /**
   * Apply a collaboration preset using the selected model and effort.
   * @param mode - Server-supported mode.
   * @returns Whether the original conversation is still selected after the change.
   */
  async changeMode(mode: BaseModeKind): Promise<boolean> {
    const selection = this.selection
    const { models, modes, settings } = this.getSnapshot()
    const preset = modes.find(m => m.mode === mode)
    const model = settings.model ?? preset?.model ?? models.find(m => m.isDefault)?.model
    if (!model || !preset) throw new Error('A Codex model is required for this mode.')
    await this.changeSettings({ collaborationMode: { mode, settings: { model,
      reasoning_effort: settings.effort ?? preset.reasoning_effort, developer_instructions: null } } })
    return selection === this.selection
  }
  /**
   * Keep model and effort consistent with any active collaboration mode.
   * @param update - Fields selected in the composer.
   */
  async changeSettings(update: Partial<Settings>): Promise<void> {
    const state = this.getSnapshot()
    const mode = state.settings.collaborationMode
    if (mode && ('model' in update || 'effort' in update)) {
      update = { ...update, collaborationMode: { ...mode, settings: { ...mode.settings,
        model: update.model ?? mode.settings.model, reasoning_effort: 'effort' in update ? update.effort ?? null : mode.settings.reasoning_effort } } }
    }
    if (!state.thread) { this.set({ settings: { ...state.settings, ...update } }); return }
    const revision = this.selection
    await this.rpc().call('thread/settings/update', { threadId: state.thread.id, ...update })
    if (revision === this.selection && state.settings === this.getSnapshot().settings) {
      this.set({ settings: { ...state.settings, ...update } })
    }
  }

  /**
   * Create a thread if necessary, then submit against the captured conversation.
   * @param input - Ordered text, image and skill items.
   * @param delivery - How to handle a turn already in progress.
   * @param onThreadCreated - Move draft ownership to this server ID before sending.
   */
  async send(input: UserInput[], delivery: ComposerDelivery, onThreadCreated?: (id: string) => void): Promise<void> {
    const s = this.getSnapshot()
    if (s.readOnly || s.thread?.canAcceptDirectInput === false) throw new Error('This thread is open for reading only.')
    if (s.sending || s.loading || (s.currentId && !s.thread)) throw new Error('Wait for the current thread to finish loading.')
    const rpc = this.rpc()
    const revision = this.selection
    this.set({ sending: true, error: null })
    try {
      let id = s.currentId
      if (!id) {
        const started = await rpc.call('thread/start', { projectId: s.project?.id ?? null,
          cwd: s.cwd, ...(s.project?.roots.length ? { runtimeWorkspaceRoots: s.project.roots.map(root => root.path) } : {}),
          model: s.settings.model, serviceTier: s.settings.serviceTier, permissions: s.settings.permissions })
        id = started.thread.id
        onThreadCreated?.(id)
        if (revision === this.selection) {
          this.adopt(started)
          if (s.settings.collaborationMode) this.set({ settings: {
            ...this.getSnapshot().settings, collaborationMode: s.settings.collaborationMode,
          } })
          window.history.replaceState(null, '', urlFor(id))
        }
      }
      const active = s.history.turns.findLast(t => t.status === 'inProgress')
      if (active && delivery === 'queue') {
        await rpc.call('thread/queue/add', { threadId: id, input, clientUserMessageId: randomUUID() })
        if (this.getSnapshot().currentId === id) this.run(() => this.readQueue(id))
      } else if (active) await rpc.call('turn/steer', { threadId: id, expectedTurnId: active.id, input })
      else {
        const { turn } = await rpc.call('turn/start', { threadId: id, input,
          ...(s.settings.collaborationMode ? { collaborationMode: s.settings.collaborationMode } : {}),
          ...(s.settings.effort ? { effort: s.settings.effort } : {}) })
        if (revision === this.selection && !this.getSnapshot().history.turns.some(t => t.id === turn.id)) {
          this.set({ history: putTurn(this.getSnapshot().history, turn) })
        }
      }
      this.scheduleRefresh(false)
    } finally { if (revision === this.selection) this.set({ sending: false }) }
  }

  /** Stop the turn currently in progress on the selected thread. */
  async interrupt(): Promise<void> {
    const { currentId, history } = this.getSnapshot()
    const turn = history.turns.findLast(t => t.status === 'inProgress')
    if (currentId && turn) await this.rpc().call('turn/interrupt', { threadId: currentId, turnId: turn.id })
  }
  /**
   * Open a new branch of the conversation.
   * @param id - Source thread ID.
   */
  async fork(id: string): Promise<void> {
    const r = await this.rpc().call('thread/fork', { threadId: id, excludeTurns: true })
    await this.openThread(r.thread.id)
  }
  /**
   * Set the thread title.
   * @param id - Native thread ID.
   * @param name - New display name.
   */
  async rename(id: string, name: string): Promise<void> {
    await this.rpc().call('thread/name/set', { threadId: id, name })
    await this.navigation.refresh()
  }
  /**
   * Update archive membership.
   * @param id - Native thread ID.
   * @param archived - True to archive, false to restore.
   */
  async archive(id: string, archived: boolean): Promise<void> {
    await this.rpc().call(archived ? 'thread/archive' : 'thread/unarchive', { threadId: id })
    if (archived && this.getSnapshot().currentId === id) this.draft(null)
    await this.navigation.refresh()
  }
  /**
   * Change project membership without recreating the conversation.
   * @param id - Native thread ID.
   * @param projectId - Destination project.
   */
  async move(id: string, projectId: string): Promise<void> {
    await this.rpc().call('thread/metadata/update', { threadId: id, projectId })
    await this.navigation.refresh()
  }
  /**
   * Update sidebar section membership.
   * @param id - Native thread ID.
   * @param sectionId - Destination section, or null to remove membership.
   */
  async section(id: string, sectionId: string | null): Promise<void> {
    await this.rpc().call('thread/section/move', { threadId: id, sectionId })
    await this.navigation.refresh()
  }
  /**
   * Request an inline review of uncommitted changes.
   * @param id - Native thread ID.
   */
  async review(id: string): Promise<void> {
    await this.rpc().call('review/start', { threadId: id, target: { type: 'uncommittedChanges' }, delivery: 'inline' })
  }
  /**
   * Ask Codex to compact a conversation.
   * @param id - Native thread ID.
   */
  async compact(id: string): Promise<void> { await this.rpc().call('thread/compact/start', { threadId: id }) }

  /**
   * Answer only a request still pending on this connection.
   * @param request - Original server request object.
   * @param result - Decision or elicited input.
   */
  answer(request: Prompt, result: PromptResult): void {
    if (!this.getSnapshot().prompts.includes(request)) throw new Error('This request is no longer pending.')
    this.rpc().answer(request.id, result)
    this.set({ prompts: this.getSnapshot().prompts.filter(p => p !== request) })
  }

  private scheduleRefresh(catalog: boolean): void {
    this.refreshProjects ||= catalog
    if (this.refreshTimer !== undefined) return
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined
      if (!this.connection) return
      if (this.refreshProjects) this.run(() => this.navigation.catalog())
      this.refreshProjects = false
      this.run(() => this.navigation.refresh())
    }, 100)
  }

  private notify(e: Notification): void {
    const s = this.getSnapshot()
    switch (e.method) {
      case 'account/updated':
        this.run(() => this.readAccount()); return
      case 'account/login/completed':
        if (s.login?.loginId === e.params.loginId) this.set({ login: null })
        if (!e.params.success && e.params.error) this.report(e.params.error)
        this.run(() => this.readAccount()); return
      case 'project/changed': this.scheduleRefresh(true); return
      case 'thread/queue/changed':
        if (s.currentId === e.params.threadId) this.run(() => this.readQueue(e.params.threadId))
        return
      case 'thread/started':
        if (s.currentId && e.params.thread.parentThreadId === s.currentId) {
          const parent = s.currentId
          this.run(() => this.readChildren(parent))
        }
        this.scheduleRefresh(false); return
      case 'thread/unarchived': this.scheduleRefresh(false); return
      case 'thread/section/changed': {
        if (s.thread?.id === e.params.threadId) {
          const section = this.navigation.getSnapshot().sections.find(row => row.id === e.params.sectionId) ?? null
          this.set({ thread: { ...s.thread, section } })
        }
        this.scheduleRefresh(true); return
      }
      case 'thread/project/updated':
        if (s.thread?.id === e.params.threadId) this.set({
          thread: { ...s.thread, projectId: e.params.projectId },
          project: this.navigation.getSnapshot().projects.find(p => p.id === e.params.projectId) ?? null,
        })
        this.scheduleRefresh(false); return
      case 'thread/deleted':
      case 'thread/archived':
        if (e.params.threadId === s.currentId) this.draft(null)
        this.scheduleRefresh(false); return
      case 'thread/name/updated':
        if (s.thread?.id === e.params.threadId) this.set({ thread: { ...s.thread, name: e.params.threadName ?? null } })
        this.scheduleRefresh(false); return
      case 'thread/tokenUsage/updated':
        if (s.currentId === e.params.threadId) this.set({ usage: e.params.tokenUsage })
        return
      case 'thread/settings/updated': {
        if (s.currentId !== e.params.threadId) return
        const settings = e.params.threadSettings
        this.set({ settings: { model: settings.model, effort: settings.effort, serviceTier: settings.serviceTier,
          permissions: settings.activePermissionProfile?.id ?? null, collaborationMode: settings.collaborationMode } }); return
      }
      case 'thread/status/changed':
        if (s.children.some(child => child.id === e.params.threadId)) this.set({
          children: s.children.map(child => child.id === e.params.threadId ? { ...child, status: e.params.status } : child),
        })
        if (s.thread?.id === e.params.threadId) this.set({ thread: { ...s.thread, status: e.params.status } })
        return
      case 'serverRequest/resolved':
        this.set({ prompts: s.prompts.filter(p => p.id !== e.params.requestId) }); return
      case 'error':
        if (e.params.threadId === s.currentId && !e.params.willRetry) this.report(e.params.error.message)
        return
      case 'item/completed':
        if (s.currentId === e.params.threadId && (e.params.item.type === 'collabAgentToolCall' || e.params.item.type === 'subAgentActivity')) {
          this.run(() => this.readChildren(e.params.threadId))
        }
        break
      case 'turn/completed':
        this.scheduleRefresh(false)
        if (s.currentId !== e.params.threadId) this.unsubscribe(e.params.threadId)
        break
    }
    if (e.params && 'threadId' in e.params && e.params.threadId === s.currentId) {
      const history = applyEvent(s.history, e)
      if (history !== s.history) this.set({ history })
    }
  }
}
