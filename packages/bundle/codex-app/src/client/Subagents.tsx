import { useCallback } from 'react'
import { SubagentRow, type StateDotState } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PanelProps } from './index.ts'
import type { CollabAgentStatus, SubAgentActivityKind, Thread } from './protocol.generated.ts'
import type { Translate } from './locale.ts'
import css from './style.module.css'

export function agentName(thread: Thread | undefined, fallback: string): string {
  return thread?.agentNickname || thread?.name || thread?.agentRole || fallback
}

export function activityState(status: CollabAgentStatus | SubAgentActivityKind | Thread['status']['type'] | undefined): StateDotState {
  switch (status) {
    case 'started': case 'interacted': case 'running': case 'pendingInit': case 'active': return 'ongoing'
    case 'completed': return 'done'
    case 'errored': case 'systemError': case 'notFound': return 'error'
    case 'interrupted': return 'warning'
    default: return 'idle'
  }
}

export function AgentRow({ thread, threadId, path, status, open, t }: {
  thread?: Thread | undefined
  threadId: string
  path?: string
  status?: CollabAgentStatus | SubAgentActivityKind | undefined
  open: (threadId: string) => void
  t: Translate
}) {
  const navigate = useCallback(() => open(threadId), [open, threadId])
  const label = agentName(thread, path || t('agent') + ' · ' + threadId.slice(0, 8))
  const description = [thread?.agentRole === label ? null : thread?.agentRole, status ?? thread?.status.type].filter(Boolean).join(' · ')
  return <SubagentRow label={label} description={description || undefined} ariaLabel={label} level={1}
    state={activityState(status ?? thread?.status.type)} onClick={navigate} />
}

/** Use the same agent row as DSH's catalog, bound to native parent and child thread IDs. */
export function Subagents({ useCodex, workspace, t }: PanelProps) {
  const children = useCodex(s => s.children)
  const parent = useCodex(s => s.thread?.parentThreadId)
  const open = useCallback((id: string) => workspace.run(() => workspace.openThread(id)), [workspace])
  if (!parent && !children.length) return null
  return <div className={css.agents}>
    {parent && <button type="button" onClick={() => open(parent)}>{t('parentChat')}</button>}
    {!!children.length && <details><summary>{t('subagents')} · {children.length}</summary>
      <div className={css.agentMenu} role="tree" aria-label={t('subagents')}>
        {children.map(thread => <AgentRow key={thread.id} thread={thread} threadId={thread.id} open={open} t={t} />)}
      </div></details>}
  </div>
}
