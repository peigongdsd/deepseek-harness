import { expect, it } from 'vitest'
import { selectClientEntries, type WebBootEntry } from '../src/index.ts'

it('loads a profile’s selected entries, including transitive service and module dependencies, in assembly order', () => {
  const row = (id: string, edges: Partial<WebBootEntry> = {}): WebBootEntry => ({ id, rev: '1', url: id, ...edges })
  const rows = [row('bootstrap'), row('shell', { inject: ['theme'] }), row('other'), row('icons'),
    row('theme', { inject: ['shell'], external: ['icons/client', 'react'] })]
  expect(selectClientEntries(rows, ['bootstrap', 'shell']).map(r => r.id)).toEqual(['bootstrap', 'shell', 'icons', 'theme'])
})
