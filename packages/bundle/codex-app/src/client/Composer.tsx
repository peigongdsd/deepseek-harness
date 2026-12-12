import { useCallback, useRef, useState } from 'react'
import { IconPaperclipOutlineRegular, ComposerAction, PlanModeChip, resolveSubmitMode } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ModelPicker, type ModelChoice } from './ModelPicker.tsx'
import type { PanelProps } from './index.ts'
import type { BaseModeKind, UserInput } from './protocol.generated.ts'
import css from './style.module.css'

interface Attachment { name: string; url: string }
type Skill = Extract<UserInput, { type: 'skill' }>
interface Draft { text: string; images: Attachment[]; skills: Skill[] }
const empty: Draft = { text: '', images: [], skills: [] }

async function readImage(file: File): Promise<Attachment> {
  if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type)) throw new Error('Unsupported image format: ' + file.name)
  const reader = new FileReader()
  const loaded = new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
  })
  reader.readAsDataURL(file)
  return { name: file.name, url: await loaded }
}

export function Composer({ workspace, useCodex, t }: PanelProps) {
  const s = useCodex(state => state)
  const key = s.currentId ?? 'draft:' + (s.draftProject?.id ?? '')
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [changing, setChanging] = useState(false)
  const [attaching, setAttaching] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const draft = drafts[key] ?? empty
  const write = (patch: Partial<Draft>) => setDrafts(prev => ({ ...prev, [key]: { ...(prev[key] ?? empty), ...patch } }))
  const selected = s.models.find(m => m.model === s.settings.model) ?? (!s.settings.model ? s.models.find(m => m.isDefault) : undefined)
  const active = s.history.turns.some(turn => turn.status === 'inProgress')
  const blocked = s.connection !== 'ready' || s.loading || s.sending || s.readOnly || changing || attaching
    || !!(s.currentId && !s.thread) || s.thread?.canAcceptDirectInput === false
  const hasInput = !!draft.text.trim() || draft.images.length > 0 || draft.skills.length > 0
  const planActive = s.settings.collaborationMode?.mode === 'plan'
  const settings = useCallback((fn: () => Promise<unknown>) => {
    setChanging(true)
    workspace.run(async () => { try { await fn() } finally { setChanging(false) } })
  }, [workspace])
  const [busyEnter, setBusyEnter] = useState<'queue' | 'steer'>('queue')
  const changeModel = useCallback((update: ModelChoice) => settings(() => workspace.changeSettings(update)), [settings, workspace])
  const exitPlan = useCallback(async () => { await workspace.changeMode('default'); return null }, [workspace])
  const stop = useCallback(() => workspace.run(() => workspace.interrupt()), [workspace])
  const submit = useCallback((accelerated = false) => {
    if (blocked || (!draft.text.trim() && !draft.images.length && !draft.skills.length)) return
    const plan = /^\/plan(?:\s+([\s\S]*))?$/i.exec(draft.text.trim())
    const text = plan ? (plan[1]?.trim() ?? '') : draft.text
    if (plan && (active || !s.modes.some(m => m.mode === 'plan'))) {
      workspace.report(new Error(t('planUnavailable')))
      return
    }
    if (plan && text === 'off' && (draft.images.length || draft.skills.length)) {
      workspace.report(new Error(t('planOffAttachments')))
      return
    }
    const input: UserInput[] = text.trim() && !(plan && text === 'off')
      ? [{ type: 'text', text, text_elements: [] }] : []
    input.push(...draft.skills)
    for (const image of draft.images) input.push({ type: 'image', url: image.url })
    settings(async () => {
      if (plan) {
        const stillHere = await workspace.changeMode(text === 'off' ? 'default' : 'plan')
        if (!stillHere) return
      }
      let sentKey = key
      if (input.length) await workspace.send(input, resolveSubmitMode(busyEnter, active, accelerated ? 'accelerated' : 'enter', true), (threadId) => {
        sentKey = threadId
        setDrafts((prev) => {
          const { [key]: original, ...remaining } = prev
          return original ? { ...remaining, [threadId]: original } : prev
        })
      })
      setDrafts((prev) => {
        if (prev[sentKey] !== draft) return prev
        const { [sentKey]: _sent, ...next } = prev
        return next
      })
    })
  }, [active, blocked, busyEnter, draft, key, s.modes, settings, t, workspace])
  const send = useCallback(() => submit(), [submit])
  return <form className={css.composer} onSubmit={(e) => { e.preventDefault(); submit() }}>
    {draft.skills.length > 0 && <div className={css.attachments}>{draft.skills.map(skill => <button key={skill.path} type="button"
      title={t('remove') + ' · ' + skill.name} onClick={() => write({ skills: draft.skills.filter(row => row.path !== skill.path) })}>
      {'$' + skill.name} ×</button>)}</div>}
    {draft.images.length > 0 && <div className={css.attachments}>{draft.images.map((img, i) =>
      <button key={i} type="button" title={t('remove') + ' · ' + img.name}
        onClick={() => write({ images: draft.images.filter((_, n) => n !== i) })}><img src={img.url} alt={img.name} /> ×</button>)}</div>}
    <textarea rows={2} value={draft.text} placeholder={t('message')} aria-label={t('message')}
      onChange={e => write({ text: e.target.value })}
      onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(e.ctrlKey || e.metaKey) } }} />
    <div className={css.toolbar}>
      <input ref={picker} type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          setAttaching(true)
          workspace.run(async () => {
            try {
              const added = await Promise.all(files.map(readImage))
              setDrafts(prev => ({ ...prev, [key]: { ...(prev[key] ?? empty), images: [...(prev[key]?.images ?? []), ...added] } }))
            } finally { setAttaching(false) }
          })
        }} />
      {selected?.inputModalities.includes('image') && <button type="button" className={css.icon} aria-label={t('attach')} title={t('attach')}
        disabled={blocked} onClick={() => picker.current?.click()}><IconPaperclipOutlineRegular /></button>}
      <div className={css.pickers}>
        <ModelPicker models={s.models} selected={selected} model={s.settings.model} effort={s.settings.effort}
          disabled={blocked || active} t={t} onChange={changeModel} />
        {planActive && <PlanModeChip active locked={blocked || active} label={t('plan')} ariaLabel={t('exitPlan')}
          title={t('exitPlan')} exitFailed={t('exitPlanFailed')} exitPlanMode={exitPlan} />}
        {!planActive && s.modes.length > 0 && <select title={t('mode')} aria-label={t('mode')} disabled={blocked || active}
          value={s.settings.collaborationMode?.mode ?? 'default'}
          onChange={e => settings(() => workspace.changeMode(e.target.value as BaseModeKind))}>
          {s.modes.filter(m => m.mode).map(m => <option key={m.name} value={m.mode ?? ''}>{m.name}</option>)}</select>}
        <details className={css.options} onToggle={(e) => { if (e.currentTarget.open) workspace.run(() => workspace.loadSkills()) }}>
          <summary aria-label={t('options')} title={t('options')}>···</summary>
          <div className={css.menu}><label>{t('busyEnter')}<select value={busyEnter} onChange={e => setBusyEnter(e.target.value === 'steer' ? 'steer' : 'queue')}>
            <option value="queue">{t('queue')}</option><option value="steer">{t('steer')}</option>
          </select></label><label>{t('skill')}<select aria-label={t('skill')} value="" disabled={blocked} onChange={(e) => {
            const skill = s.skills.find(row => row.path === e.target.value)
            if (skill && !draft.skills.some(row => row.path === skill.path)) {
              write({ skills: [...draft.skills, { type: 'skill', name: skill.name, path: skill.path }] })
            }
          }}>
            <option value="">{t('selectSkill')}</option>
            {s.skills.map(skill => <option key={skill.path} value={skill.path}>{skill.name}</option>)}</select></label>
          {!!selected?.serviceTiers.length && <select title={t('tier')} aria-label={t('tier')} disabled={blocked || active}
            value={s.settings.serviceTier ?? ''}
            onChange={e => settings(() => workspace.changeSettings({ serviceTier: e.target.value || null }))}>
            <option value="">{t('default')}</option>{selected.serviceTiers.map(tier => <option key={tier.id} value={tier.id}>{tier.name}</option>)}</select>}
          {!!s.profiles.length && <select title={t('permissions')} aria-label={t('permissions')} disabled={blocked || active}
            value={s.settings.permissions ?? ''}
            onChange={e => settings(() => workspace.changeSettings({ permissions: e.target.value }))}>
            {!s.settings.permissions && <option value="">{t('permissions')}</option>}
            {s.settings.permissions && !s.profiles.some(p => p.id === s.settings.permissions) && <option>{s.settings.permissions}</option>}
            {s.profiles.map(p =>
              <option key={p.id} value={p.id} disabled={!p.allowed} title={p.description ?? p.id}>{p.id}</option>)}</select>}
          </div>
        </details>
      </div>
      <div className={css.sendButtons}>
        {active && (!hasInput || s.sending) && <ComposerAction label={t('stop')} action="stop"
          disabled={s.connection !== 'ready'} onClick={stop} />}
        {(!active || hasInput) && <ComposerAction label={t(active ? busyEnter : 'send')}
          action={s.sending ? 'sending' : 'send'} disabled={blocked || !hasInput} onClick={send} />}
      </div>
    </div>
  </form>
}
