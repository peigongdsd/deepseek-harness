import { useEffect, useRef, useState } from 'react'
import type { PanelProps } from './index.ts'
import { Composer } from './Composer.tsx'
import { PromptCard } from './Prompts.tsx'
import { TranscriptTurn } from './Transcript.tsx'
import css from './style.module.css'

function Actions(props: PanelProps) {
  const { workspace, t } = props
  const thread = props.useCodex(s => s.thread)
  const selectedProject = props.useCodex(s => s.project)
  const projects = props.useNavigation(s => s.projects)
  const project = projects.find(row => row.id === selectedProject?.id) ?? selectedProject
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
          <option value="">{t('noProject')}</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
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

export function Conversation(props: PanelProps) {
  const { workspace, t } = props
  const s = props.useCodex(state => state)
  const projects = props.useNavigation(n => n.projects)
  const project = projects.find(p => p.id === s.project?.id) ?? s.project
  const title = s.thread?.name || s.thread?.preview || (s.currentId ? t('untitled') : t('newChat'))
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
  return <main className={css.chat}>
    <header className={css.header}><div><strong>{title}</strong>{project && <span>{project.name}</span>}</div>
      <Actions key={s.currentId ?? project?.id ?? ''} {...props} /></header>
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
        {s.history.turns.map(turn => <TranscriptTurn key={turn.id} turn={turn} history={s.history} t={t}/>)}
      </div>
    </div>
    <div className={css.dock}><div className={css.requests}>
      {s.prompts.filter(p => p.params.threadId === s.currentId).map(p =>
        <PromptCard key={typeof p.id + String(p.id)} prompt={p} t={t} workspace={workspace} />)}
    </div><Composer {...props} />
    {s.usage && <small className={css.usage}>{t('tokens')} · {s.usage.last.totalTokens.toLocaleString()}
      {s.usage.modelContextWindow ? ' / ' + s.usage.modelContextWindow.toLocaleString() : ''}</small>}</div>
  </main>
}
