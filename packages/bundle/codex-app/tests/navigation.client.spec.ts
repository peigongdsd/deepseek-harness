import { expect, it } from 'vitest'
import { groupKey, Navigation, type Group } from '../src/client/navigation.ts'
import { ProjectLayout } from '../src/client/projects.ts'
import type { Project, ThreadListParams } from '../src/client/protocol.generated.ts'
import { connect } from './test-connection.client.ts'

function project(id: string, name: string, paths: string[], recencyAt: number | null = null): Project {
  return { id, name, roots: paths.map(path => ({ path })), createdAt: 1, updatedAt: 2, metadata: {}, recencyAt }
}

const shared = project('shared', 'Studio', ['/art', '/music'], 1)
const single = project('single', 'Art', ['/art'], 2)
const copy = project('copy', 'Art', ['/art'])
const art: Group = { kind: 'project', id: single.id }
const chats: Group = { kind: 'chats' }

it('folds only empty duplicates and honors explicit membership before matching exact working directories', () => {
  const second = project('second', 'Art', ['/art'], 3)
  const different = project('other', 'Painting', ['/art'])
  const layout = new ProjectLayout([shared, copy, single, second, different])
  expect(layout.projects).toEqual([shared, single, second, different])
  expect(layout.membership('single')).toEqual({ ids: ['copy', 'single'], folders: ['/art'] })
  expect(layout.membership('shared')).toEqual({ ids: ['shared'], folders: ['/music'] })
  expect(layout.projectFor({ cwd: '/art', projectId: 'shared' })).toBe(shared)
  expect(layout.projectFor({ cwd: '/worktree', projectId: 'second' })).toBe(second)
  expect(layout.projectFor({ cwd: '/art', projectId: null })).toBe(single)
  expect(layout.projectFor({ cwd: '/art/nested', projectId: null })).toBeUndefined()
  expect(layout.projectFor({ cwd: '/art', projectId: 'missing' })).toBeUndefined()
})

async function sidebar(read: (filter: ThreadListParams) => object) {
  const { rpc, socket } = await connect()
  socket.respond = ({ method, params }) => {
    if (method === 'project/list') return { data: [shared, single, copy], nextCursor: null }
    if (method === 'threadSection/list') return { data: [], nextCursor: null }
    if (method !== 'thread/list') throw new Error('Unexpected write or unrelated request')
    return read(params as ThreadListParams)
  }
  const nav = new Navigation(() => rpc)
  await nav.catalog()
  return { nav, page: (group: Group) => nav.getSnapshot().pages[groupKey(group)] }
}

it('merges independent cursors in update order, keeping unread rows and deduplicating overlaps', async () => {
  const requests: ThreadListParams[] = []
  const row = (updatedAt: number) => ({ id: String(updatedAt), updatedAt })
  const { nav, page } = await sidebar((params) => {
    requests.push(params)
    if (params.projectId === 'copy') return { data: [row(40)], nextCursor: null }
    if (params.projectId === 'single') return params.cursor === 'assigned'
      ? { data: [row(2)], nextCursor: null }
      : { data: [row(40), row(4)], nextCursor: 'assigned' }
    return params.cursor === 'older'
      ? { data: [row(3), row(1)], nextCursor: null }
      : { data: Array.from({ length: 20 }, (_, index) => row(24 - index)), nextCursor: 'older' }
  })
  await nav.expand(art)
  expect(requests.map(p => p.projectId)).toEqual(['single', 'copy', null])
  expect(requests[2]).toMatchObject({ projectId: null, cwd: ['/art'], sectionId: null, modelProviders: [] })
  expect(page(art)?.rows).toHaveLength(20)
  expect(page(art)?.rows.at(-1)?.updatedAt).toBe(6)
  await nav.load(art, true)
  expect(requests.slice(3).map(p => p.cursor)).toEqual(['older', 'assigned'])
  expect(page(art)?.rows.map(t => t.updatedAt)).toEqual([40, ...Array.from({ length: 24 }, (_, i) => 24 - i)])
  expect(page(art)?.next).toBeNull()
})

it('keeps unmatched chats past a full page of folder matches and leaves section order alone', async () => {
  const section: Group = { kind: 'section', id: 'pinned' }
  const { nav, page } = await sidebar((params) => {
    if (params.sectionId === 'pinned' && params.sortKey === 'section_position') {
      return { data: [{ id: 'first', updatedAt: 1 }, { id: 'next', updatedAt: 2 }], nextCursor: null }
    }
    if (params.projectId !== null || params.sectionId !== null) throw new Error('Expected unassigned, unsectioned chats')
    return params.cursor === 'next'
      ? { data: [{ id: 'standalone', cwd: '/elsewhere', projectId: null }], nextCursor: null }
      : { data: [{ id: 'by-folder', cwd: '/art', projectId: null }], nextCursor: 'next' }
  })
  await nav.expand(chats)
  await nav.expand(section)
  expect(page(chats)?.rows.map(t => t.id)).toEqual(['standalone'])
  expect(page(section)?.rows.map(t => t.id)).toEqual(['first', 'next'])
})

it('stops scanning if the server cycles between pages of folder matches', async () => {
  let calls = 0
  const { nav, page } = await sidebar((params) => {
    if (++calls > 3) throw new Error('Unexpected extra page')
    return { data: [{ id: 'assigned-by-folder', cwd: '/art', projectId: null }], nextCursor: params.cursor === 'a' ? 'b' : 'a' }
  })
  await nav.expand(chats)
  expect(page(chats)?.error).toContain('repeated page cursor')
  expect(calls).toBe(3)
})
