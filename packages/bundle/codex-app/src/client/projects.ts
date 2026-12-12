/** Map native project records and older, unassigned chats to sidebar groups. */
import type { Project, Thread } from './protocol.generated.ts'

/** A folder match affects presentation only. Codex owns the thread's project ID. */
export class ProjectLayout {
  /** Visible project headings in the order returned by Codex. */
  readonly projects: Project[]
  private readonly byId = new Map<string, Project>()
  private readonly byFolder = new Map<string, Project>()
  private readonly members = new Map<string, string[]>()

  constructor(catalog: Project[]) {
    // Imported catalogs can contain empty copies alongside the original project.
    // Keep independently populated projects and preserve the server's display order.
    const signature = (p: Project) => JSON.stringify([p.name, p.roots.map(root => root.path)])
    const primary = new Map<string, Project>()
    for (const project of catalog) {
      this.byId.set(project.id, project)
      const key = signature(project)
      const previous = primary.get(key)
      if (!previous || (previous.recencyAt === null && project.recencyAt !== null)) primary.set(key, project)
    }
    for (const project of catalog) {
      const group = project.roots.length && project.recencyAt === null ? primary.get(signature(project)) ?? project : project
      const ids = this.members.get(group.id) ?? []
      ids.push(project.id)
      this.members.set(group.id, ids)
    }
    this.projects = catalog.filter(project => this.members.has(project.id))
    for (const project of this.projects) {
      for (const { path } of project.roots) {
        const previous = this.byFolder.get(path)
        if (!previous || project.roots.length < previous.roots.length) this.byFolder.set(path, project)
      }
    }
  }

  /**
   * Resolve an exact root, preferring fewer roots and then server order.
   * @param path - Working directory reported by Codex.
   * @returns The matching project, if any.
   */
  forFolder(path: string): Project | undefined { return this.byFolder.get(path) }

  /**
   * Honor explicit membership even outside a project's roots.
   * @param thread - Native project assignment and working directory.
   * @returns The assigned project or the folder match for an unassigned chat.
   */
  projectFor(thread: Pick<Thread, 'projectId' | 'cwd'>): Project | undefined {
    return thread.projectId === null ? this.forFolder(thread.cwd) : this.byId.get(thread.projectId)
  }

  /**
   * Include folded IDs so newly assigned chats remain visible until the catalog refreshes.
   * @param id - ID of a visible project.
   * @returns Native project filters and the roots this heading owns for unassigned chats.
   */
  membership(id: string): { ids: string[]; folders: string[] } {
    const folders = this.byId.get(id)?.roots.map(root => root.path).filter(path => this.byFolder.get(path)?.id === id) ?? []
    return { ids: this.members.get(id) ?? [id], folders }
  }
}
