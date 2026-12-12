/** Occupy the normal DSH navigation and conversation seats for the Codex profile. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { Workspace } from './workspace.ts'
import { Sidebar, Leading } from './Sidebar.tsx'
import { Conversation } from './Conversation.tsx'
import { en, zh } from './locale.ts'

export const inject = ['slots', 'layout', 'locale']
interface Injected {
  workspace: Workspace
  toggleSidebar: () => void
  hooks: { codex: Workspace; navigation: Workspace['navigation'] }
}
/** The common workspace, store hooks and locale injected into both DSH slots. */
export type PanelProps = InjectFace<Injected> & PropsLocale<'codex'>

/** Mount one native client per browser and dispose it with its plugin scope. */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register('codex', { en, zh }), 'codex-app: translations')
  const workspace = new Workspace(() => {
    const url = new URL('api/codex', document.baseURI)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    return new WebSocket(url)
  })
  const injectPanel = (): Injected => ({ workspace, toggleSidebar: () => ctx.layout.toggleSidebar(),
    hooks: { codex: workspace, navigation: workspace.navigation } })
  ctx.slots.inject('sidebar', () => ctx.slots.register({
    name: 'sidebar', priority: -100, locale: 'codex', inject: injectPanel,
  }, Sidebar))
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main', key: 'conversation', priority: -100, locale: 'codex', inject: injectPanel,
  }, Conversation))
  ctx.slots.inject('shell.leading', () => ctx.slots.register({
    name: 'shell.leading', priority: -100, locale: 'codex', inject: injectPanel,
  }, Leading))
  ctx.effect(() => { workspace.start(); return () => workspace.dispose() }, 'codex-app: browser connection')
}
