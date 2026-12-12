/** Native Codex sidebar catalogs, folder grouping and thread lists. */
import type { Project, ThreadListParams, ThreadSection } from './protocol.generated.ts'
import { ProjectLayout } from './projects.ts'
import { readPage, type ThreadPage } from './thread-pages.ts'
import type { CodexConnection } from './rpc.ts'
import { allPages, Store } from './store.ts'

/** The native filter identifying a sidebar list. */
export type Group = { kind: 'project' | 'section'; id: string } | { kind: 'chats' | 'archive' } | { kind: 'search'; term: string }
/**
 * Identify a list independently of its display label.
 * @param group - Section, project or built-in filter.
 * @returns A stable page key.
 */
export function groupKey(group: Group): string { return JSON.stringify(group) }

interface Page extends ThreadPage { busy: boolean; error?: string }
interface State { layout: ProjectLayout; sections: ThreadSection[]; pages: Record<string, Page> }

function filters(group: Group, layout: ProjectLayout): ThreadListParams[] {
  switch (group.kind) {
    case 'project': {
      const { ids, folders } = layout.membership(group.id)
      const queries: ThreadListParams[] = ids.map(projectId => ({ projectId, sectionId: null, useStateDbOnly: true }))
      if (folders.length) queries.push({ projectId: null, sectionId: null, cwd: folders, useStateDbOnly: true })
      return queries
    }
    case 'section': return [{ sectionId: group.id, sortKey: 'section_position' }]
    // The protocol can include folders but cannot exclude them. Filter indexed pages locally.
    case 'chats': return [{ projectId: null, sectionId: null, useStateDbOnly: true, limit: 100 }]
    case 'archive': return [{ archived: true }]
    case 'search': return [{ searchTerm: group.term }]
  }
}

/** Sidebar catalogs and independently paged thread lists for one browser. */
export class Navigation extends Store<State> {
  private revision = 0
  private readonly visible = new Map<string, Group>()
  constructor(private readonly transport: () => CodexConnection) { super({ layout: new ProjectLayout([]), sections: [], pages: {} }) }

  /** Refresh projects and sections together, ignoring replies from superseded connections. */
  async catalog(): Promise<void> {
    const rpc = this.transport()
    const revision = ++this.revision
    const [projects, sections] = await Promise.all([
      allPages(cursor => rpc.call('project/list', { cursor, limit: 100 })),
      allPages(cursor => rpc.call('threadSection/list', { cursor, limit: 100 })),
    ])
    if (revision !== this.revision || rpc !== this.transport()) return
    this.set({ layout: new ProjectLayout(projects), sections })
    await this.refresh()
  }

  /**
   * Register a group for refresh and fetch its first page if needed.
   * @param group - Newly visible list.
   */
  async expand(group: Group): Promise<void> {
    this.visible.set(groupKey(group), group)
    if (!this.getSnapshot().pages[groupKey(group)]) await this.load(group)
  }
  /**
   * Drop cached rows and invalidate outstanding page reads.
   * @param group - List leaving the sidebar.
   */
  collapse(group: Group): void {
    const key = groupKey(group)
    this.visible.delete(key)
    const { [key]: _closed, ...pages } = this.getSnapshot().pages
    this.set({ pages })
  }
  /** Refresh the lists currently visible to the user. */
  async refresh(): Promise<void> { await Promise.all([...this.visible.values()].map(group => this.load(group))) }

  /**
   * Keep only the latest in-flight response for this list.
   * @param group - List to refresh.
   * @param more - Append the next page when true.
   */
  async load(group: Group, more = false): Promise<void> {
    const key = groupKey(group)
    const rpc = this.transport()
    const { layout, pages } = this.getSnapshot()
    const old = pages[key]
    if (more && (!old?.next || old.busy)) return
    const pending: Page = { rows: old?.rows ?? [], next: more ? old?.next ?? null : null, busy: true }
    const write = (page: Page): void => this.set({ pages: { ...this.getSnapshot().pages, [key]: page } })
    const current = () => this.getSnapshot().pages[key] === pending
    write(pending)
    try {
      const page = await readPage(rpc, filters(group, layout), more ? old : undefined,
        thread => group.kind !== 'chats' || !layout.projectFor(thread), current)
      if (current()) write({ ...page, busy: false })
    } catch (cause) {
      if (current()) write({ ...pending, busy: false, error: String(cause) })
    }
  }

  /**
   * Create a project and refresh the sidebar before selection.
   * @param name - User-visible title.
   * @param root - Absolute working directory.
   * @param key - Idempotency key for this creation attempt.
   * @returns The new server project.
   */
  async createProject(name: string, root: string, key: string): Promise<Project> {
    const { project } = await this.transport().call('project/create', { name, roots: [{ path: root }], idempotencyKey: key })
    await this.catalog()
    return project
  }

  /**
   * Update a project title without changing its roots.
   * @param projectId - Server project ID.
   * @param name - New title.
   */
  async renameProject(projectId: string, name: string): Promise<void> {
    await this.transport().call('project/update', { projectId, name })
    await this.catalog()
  }

  /**
   * Persist the project order.
   * @param projectId - Project to move.
   * @param beforeProjectId - Insert before this project, or append when null.
   */
  async moveProject(projectId: string, beforeProjectId: string | null): Promise<void> {
    await this.transport().call('project/move', { projectId, beforeProjectId })
    await this.catalog()
  }
}
