import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Project, QueuedSubmission } from './protocol.generated.ts'
import type { PanelProps } from './index.ts'
import { QueuePanel, QueuePanelRow, Button, ReadOnlyComposer } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Composer } from './Composer.tsx'
import { PromptCard } from './Prompts.tsx'
import { Subagents } from './Subagents.tsx'
import { transcriptTurns } from './history.ts'
import { TranscriptTurn } from './Transcript.tsx'
import css from './style.module.css'

function Actions(props: PanelProps & { project: Project | null | undefined }) {
  const { workspace, t } = props
  const thread = props.useCodex(s => s.thread)
  const { project } = props
  const layout = props.useNavigation(s => s.layout)
  const projects = layout.projects
  const folder = thread && layout.forFolder(thread.cwd)
  const sections = props.useNavigation(s => s.sections)
  const [rename, setRename] = useState<'chat' | 'project' | null>(null)
  const [value, setValue] = useState('')
  if (!thread && !project) return null
  const preceding = project ? projects[projects.findIndex(p => p.id === project.id) - 1] : undefined
  return <details className={css.actions}><summary aria-label={t('menu')} title={t('menu')}>···</summary>
    <div className={css.menu}>
      {thread && <>
        <button onClick={() => { setRename('chat'); setValue(thread.name || thread.preview) }}>{t('rename')}</button>
        <button onClick={() => workspace.run(() => workspace.fork(thread.id))}>{t('fork')}</button>
        <button onClick={() => workspace.run(() => workspace.review(thread.id))}>{t('reviewWork')}</button>
        <button onClick={() => workspace.run(() => workspace.compact(thread.id))}>{t('compact')}</button>
        <label>{t('project')}<select value={thread.projectId ?? ''} onChange={e => workspace.run(() => workspace.move(thread.id, e.target.value))}>
          <option value="">{folder ? t('byFolder') + ' · ' + folder.name : t('noProject')}</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        {!!sections.length && <label>{t('section')}<select value={thread.section?.id ?? ''} onChange={e => workspace.run(() => workspace.section(thread.id, e.target.value || null))}>
          <option value="">{t('noSection')}</option>{sections.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        <button onClick={() => workspace.run(() => workspace.archive(thread.id, true))}>{t('archive')}</button>
      </>}
      {project && <>
        <button onClick={() => { setRename('project'); setValue(project.name) }}>{t('renameProject')}</button>
        {preceding && <button onClick={() => workspace.run(() => workspace.navigation.moveProject(project.id, preceding.id))}>{t('moveUp')}</button>}
      </>}
      {rename && <form className={css.form} onSubmit={(e) => {
        e.preventDefault()
        workspace.run(async () => {
          if (rename === 'chat' && thread) await workspace.rename(thread.id, value.trim())
          if (rename === 'project' && project) await workspace.navigation.renameProject(project.id, value.trim())
          setRename(null)
        })
      }}><label>{t(rename === 'chat' ? 'chatName' : 'projectName')}<input autoFocus required value={value} onChange={e => setValue(e.target.value)} /></label>
        <button type="submit" disabled={!value.trim()}>{t('save')}</button></form>}
    </div>
  </details>
}

function QueuedMessage({ row, single, active, workspace, t }: Pick<PanelProps, 'workspace' | 't'> & {
  row: QueuedSubmission
  single: boolean
  active: boolean
}) {
  const [busy, setBusy] = useState(false)
  const change = useCallback((action: 'start' | 'delete') => {
    setBusy(true)
    workspace.run(async () => {
      try { await workspace.queued(action, row.id) }
      finally { setBusy(false) }
    })
  }, [workspace, row.id])
  const start = useCallback(() => change('start'), [change])
  const remove = useCallback(() => change('delete'), [change])
  return <QueuePanelRow single={single}>
    <span className={css.queueText}>{row.input.map(input => input.type === 'text' ? input.text : input.type).join(' ')}</span>
    <Button variant="ghost" disabled={active || busy} onClick={start}>{t('startQueued')}</Button>
    <Button variant="ghost" disabled={busy} onClick={remove}>{t('remove')}</Button>
  </QueuePanelRow>
}

export function Conversation(props: PanelProps) {
  const { workspace, t } = props
  const s = props.useCodex(state => state)
  const layout = props.useNavigation(n => n.layout)
  const project = s.thread ? layout.projectFor(s.thread) : layout.projects.find(p => p.id === s.draftProject?.id) ?? s.draftProject
  const title = s.thread?.name || s.thread?.preview || (s.currentId ? t('untitled') : t('newChat'))
  const turns = useMemo(() => transcriptTurns(s.history.turns), [s.history.turns])
  const scroll = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const beforeOlder = useRef<number | null>(null)
  useEffect(() => {
    follow.current = true
    beforeOlder.current = null
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [s.currentId])
  useEffect(() => {
    const el = scroll.current
    if (!el) return
    if (beforeOlder.current !== null && !s.loading) {
      el.scrollTop += el.scrollHeight - beforeOlder.current
      beforeOlder.current = null
    } else if (follow.current) el.scrollTop = el.scrollHeight
  }, [s.history, s.loading])
  useEffect(() => { document.title = title + ' · Codex' }, [title])
  const [queueOpen, setQueueOpen] = useState(false)
  const toggleQueue = useCallback(() => setQueueOpen(value => !value), [])
  const open = useCallback((id: string) => workspace.run(() => workspace.openThread(id)), [workspace])
  const active = s.history.turns.some(turn => turn.status === 'inProgress')
  const requests = s.prompts.filter(p => p.params.threadId === s.currentId)
  const question = requests.find(p => p.method === 'item/tool/requestUserInput')
  return <main className={css.chat}>
    <header className={css.header}><div><strong>{title}</strong>{project && <span>{project.name}</span>}</div>
      <Subagents {...props} /><Actions key={s.currentId ?? project?.id ?? ''} {...props} project={project} /></header>
    {s.connection !== 'ready' && <div role="status" className={css.notice}>{t(s.connection === 'offline' ? 'offline' : 'connecting')}</div>}
    {s.readOnly && <div className={css.notice}>{t('readOnly')}</div>}
    {s.error && <div role="alert" className={css.notice}><span>{s.error}</span><button onClick={() => workspace.clearError()}>{t('dismiss')}</button></div>}
    <div className={css.scroll} ref={scroll} onScroll={() => {
      const el = scroll.current
      if (el) follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64
    }}>
      <div className={css.transcript}>
        {s.cursor && <button className={css.subtle} disabled={s.loading} onClick={() => {
          beforeOlder.current = scroll.current?.scrollHeight ?? null
          workspace.run(() => workspace.older())
        }}>{t('older')}</button>}
        {s.loading && !s.history.turns.length && <p>{t('loading')}</p>}
        {!s.currentId && <div className={css.welcome}><h1>{project?.name || t('ask')}</h1>
          {project && <label className={css.rootPicker}>{t('folder')} <select value={s.cwd ?? ''} onChange={e => workspace.setRoot(e.target.value)}>
            {project.roots.map(root => <option key={root.path}>{root.path}</option>)}</select></label>}</div>}
        {turns.map(turn => <TranscriptTurn key={turn.id} turn={turn} history={s.history} childrenById={s.children}
          open={open} t={t} />)}
      </div>
    </div>
    <div className={css.dock}><div className={css.requests}>
      {requests.filter(p => p.method !== 'item/tool/requestUserInput').map(p =>
        <PromptCard key={typeof p.id + String(p.id)} prompt={p} t={t} workspace={workspace} />)}
    </div>
    <QueuePanel count={s.queue.length} expanded={queueOpen} onToggle={toggleQueue} label={t('queued') + ' · ' + s.queue.length}>
      {s.queue.map(row => <QueuedMessage key={row.id} row={row} single={s.queue.length === 1}
        active={active} workspace={workspace} t={t} />)}
    </QueuePanel>
    {question && <PromptCard key={typeof question.id + String(question.id)} prompt={question} t={t} workspace={workspace} />}
    {s.thread?.canAcceptDirectInput === false && !question && <ReadOnlyComposer title={t('readOnly')} description={t('childInput')} />}
    <div hidden={!!question || s.thread?.canAcceptDirectInput === false}><Composer {...props} /></div>
    {s.usage && <small className={css.usage}>{t('tokens')} · {s.usage.last.totalTokens.toLocaleString()}
      {s.usage.modelContextWindow ? ' / ' + s.usage.modelContextWindow.toLocaleString() : ''}</small>}</div>
  </main>
}
