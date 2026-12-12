import { useCallback, useEffect, useState } from 'react'
import { SearchField, IconFolderOpenOutlineRegular, IconNewChatOutlineRegular, IconPanelLeftOutlineRegular, IconPlusOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { PanelProps } from './index.ts'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { groupKey, type Group } from './navigation.ts'
import type { Project } from './protocol.generated.ts'
import css from './style.module.css'

export function Leading({ t, toggleSidebar }: Pick<PanelProps, 't' | 'toggleSidebar'>) {
  return <button className={css.icon} title={t('sidebar')} aria-label={t('sidebar')} onClick={toggleSidebar}><IconPanelLeftOutlineRegular /></button>
}

function ThreadGroup(props: PanelProps & { group: Group; label: string; initial?: boolean; project?: Project; choose(): void }) {
  const { group, label, project, workspace, t } = props
  const [open, setOpen] = useState(props.initial ?? false)
  const key = groupKey(group)
  const page = props.useNavigation(s => s.pages[key])
  const ready = props.useCodex(s => s.connection === 'ready')
  const current = props.useCodex(s => s.currentId)
  const prompts = props.useCodex(s => s.prompts)
  useEffect(() => {
    if (!open || !ready) return
    workspace.run(() => workspace.navigation.expand(group))
    return () => workspace.navigation.collapse(group)
  }, [open, key, ready, workspace])
  return <section className={css.group}>
    <div className={css.groupHeading}>
      <button className={css.groupName} aria-expanded={open} onClick={() => setOpen(!open)}>
        {project && <IconFolderOpenOutlineRegular />}<span>{label}</span>
      </button>
      {project && <button className={css.icon} aria-label={t('newChat') + ' · ' + label} title={t('newChat')}
        onClick={() => { workspace.draft(project); setOpen(true); props.choose() }}><IconPlusOutlineRegular /></button>}
    </div>
    {open && <div className={css.rows}>
      {page?.rows.map((thread) => {
        const title = thread.name || thread.preview || t('untitled')
        return <div className={css.threadRow} key={thread.id}>
          {group.kind === 'archive'
            ? <><span title={title}>{title}</span><button onClick={() => workspace.run(() => workspace.archive(thread.id, false))}>{t('restore')}</button></>
            : <button title={title} aria-current={current === thread.id ? 'page' : undefined}
              onClick={() => { workspace.run(() => workspace.openThread(thread.id)); props.choose() }}>
              <span>{title}</span>{prompts.some(p => p.params.threadId === thread.id) && <b aria-label={t('pending')}>●</b>}
            </button>}
        </div>
      })}
      {page?.error && <button className={css.subtle} title={page.error} onClick={() => workspace.run(() => workspace.navigation.load(group))}>{t('retry')}</button>}
      {page?.busy && <span className={css.subtle}>{t('loading')}</span>}
      {page && !page.busy && !page.error && !page.rows.length && <span className={css.subtle}>{t('empty')}</span>}
      {page?.next && <button className={css.subtle} disabled={page.busy} onClick={() => workspace.run(() => workspace.navigation.load(group, true))}>{t('more')}</button>}
    </div>}
  </section>
}

export function Sidebar(props: PanelProps & Pick<PropsRuntime<'sidebar'>, 'collapsed' | 'drawer'>) {
  const { t, workspace, collapsed, drawer, toggleSidebar } = props
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [root, setRoot] = useState('')
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const projects = props.useNavigation(s => s.layout.projects)
  const sections = props.useNavigation(s => s.sections)
  const needsLogin = props.useCodex(s => s.needsLogin)
  const login = props.useCodex(s => s.login)
  const account = props.useCodex(s => s.account)
  const ready = props.useCodex(s => s.connection === 'ready')
  const prompts = props.useCodex(s => s.prompts)
  const current = props.useCodex(s => s.currentId)
  const choose = useCallback(() => { if (drawer && !collapsed) toggleSidebar() }, [drawer, collapsed, toggleSidebar])
  const newChat = () => { workspace.draft(null); choose() }
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 250)
    return () => clearTimeout(timer)
  }, [query])
  const clearSearch = useCallback(() => setQuery(''), [])
  if (collapsed && !drawer) return <nav className={css.rail}><Leading {...props} /><button className={css.icon} title={t('newChat')} aria-label={t('newChat')}
    onClick={newChat}><IconNewChatOutlineRegular /></button></nav>
  return <nav className={css.sidebar} aria-label={t('chats')}>
    <div className={css.brand}><strong>{t('brand')}</strong><Leading {...props} /></div>
    <button className={css.newChat} onClick={newChat}><IconNewChatOutlineRegular />{t('newChat')}</button>
    <SearchField role="searchbox" className={css.search} aria-label={t('search')} placeholder={t('search')} value={query}
      onChange={setQuery} onClear={clearSearch} clearLabel={query ? t('clearSearch') : undefined} />
    <div className={css.tree}>
      {prompts.filter(p => p.params.threadId !== current).map(p => <button className={css.pending} key={p.id}
        onClick={() => { workspace.run(() => workspace.openThread(p.params.threadId)); choose() }}>{t('pending')} · {p.params.threadId.slice(0, 8)}</button>)}
      {search ? <ThreadGroup {...props} key={search} group={{ kind: 'search', term: search }} label={t('searchResults')} initial choose={choose} /> : <>
        {sections.map(section => <ThreadGroup {...props} key={section.id} group={{ kind: 'section', id: section.id }}
          label={section.name} choose={choose} />)}
        <div className={css.groupHeading}><span className={css.caption}>{t('projects')}</span><button className={css.icon}
          aria-label={t('newProject')} title={t('newProject')} disabled={!ready}
          onClick={() => { setAdding(!adding); setKey(randomUUID()); setName(''); setRoot('') }}><IconPlusOutlineRegular /></button></div>
        {adding && <form className={css.form} onSubmit={(e) => {
          e.preventDefault()
          if (saving) return
          setSaving(true)
          workspace.run(async () => {
            try {
              const project = await workspace.navigation.createProject(name.trim(), root.trim(), key)
              setAdding(false); workspace.draft(project); choose()
            } finally { setSaving(false) }
          })
        }}>
          <label>{t('projectName')}<input autoFocus required value={name} onChange={e => setName(e.target.value)} /></label>
          <label>{t('folder')}<input required value={root} onChange={e => setRoot(e.target.value)} placeholder={t('rootHint')} /></label>
          <div><button type="submit" disabled={saving || !name.trim() || !root.trim()}>{t('create')}</button>
            <button type="button" onClick={() => setAdding(false)}>{t('cancel')}</button></div>
        </form>}
        {projects.map((project, index) => <ThreadGroup {...props} key={project.id} group={{ kind: 'project', id: project.id }}
          label={project.name} project={project} initial={index === 0} choose={choose} />)}
        <ThreadGroup {...props} group={{ kind: 'chats' }} label={t('chats')} initial choose={choose} />
        <ThreadGroup {...props} group={{ kind: 'archive' }} label={t('archived')} choose={choose} />
      </>}
    </div>
    {login ? <div className={css.form}><span>{t('deviceCode')}</span><strong>{login.userCode}</strong>
      {/^https:\/\//i.test(login.verificationUrl) && <a href={login.verificationUrl} target="_blank" rel="noreferrer">{t('verify')}</a>}
      <button onClick={() => workspace.run(() => workspace.cancelLogin())}>{t('cancel')}</button></div>
      : needsLogin && <button onClick={() => workspace.run(() => workspace.login())}>{t('signIn')}</button>}
    {account && <div className={css.account} title={t('account')}>{account.type === 'chatgpt' ? account.email || t('chatgpt') : account.type}</div>}
  </nav>
}
