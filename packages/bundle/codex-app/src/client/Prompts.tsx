/** Interactive server requests are answered on the connection which delivered them. */
import { useState } from 'react'
import type { CommandExecutionApprovalDecision, Prompt, PromptResult, ToolRequestUserInputQuestion } from './protocol.generated.ts'
import type { Workspace } from './workspace.ts'
import { ElicitationFields, elicitationValues } from './elicitation.tsx'
import type { Translate } from './locale.ts'
import css from './style.module.css'

function Question({ question, t }: { question: ToolRequestUserInputQuestion; t: Translate }) {
  const [custom, setCustom] = useState(false)
  return <fieldset><legend>{question.question}</legend>
    {question.options?.map(opt => <label key={opt.label} className={css.choice}>
      <input type="radio" name={question.id} value={opt.label} required onChange={() => setCustom(false)} />
      <span>{opt.label}<small>{opt.description}</small></span></label>)}
    {question.isOther && !!question.options?.length && <label className={css.choice}>
      <input type="radio" name={question.id} value="" onChange={() => setCustom(true)} required />{t('other')}</label>}
    {(custom || !question.options?.length) && <input name={'text:' + question.id} aria-label={question.question}
      type={question.isSecret ? 'password' : 'text'} autoComplete="off" required />}
  </fieldset>
}
function decisionTitle(value: CommandExecutionApprovalDecision, t: Translate): string {
  switch (value) {
    case 'accept': return t('approve')
    case 'acceptForSession': return t('session')
    case 'decline': return t('decline')
    case 'cancel': return t('cancel')
    default: return t('proposal') + ' · ' + JSON.stringify(Object.values(value)[0])
  }
}
export function PromptCard({ prompt, workspace, t }: { prompt: Prompt; workspace: Workspace; t: Translate }) {
  const [error, setError] = useState('')
  function answer(result: PromptResult): void {
    try { workspace.answer(prompt, result) }
    catch (cause) { workspace.report(cause) }
  }
  switch (prompt.method) {
    case 'item/tool/requestUserInput': {
      const { questions } = prompt.params
      return <form className={css.prompt} onSubmit={(event) => {
        event.preventDefault()
        const fields = new FormData(event.currentTarget)
        answer({ answers: Object.fromEntries(questions.map(q =>
          [q.id, { answers: [String(fields.get('text:' + q.id) ?? fields.get(q.id) ?? '')] }])) })
      }}>
        {questions.map(q => <Question key={q.id} question={q} t={t} />)}
        <button type="submit">{t('reply')}</button>
      </form>
    }
    case 'item/commandExecution/requestApproval':
    case 'item/fileChange/requestApproval': {
      const command = prompt.method === 'item/commandExecution/requestApproval' ? prompt.params : null
      const decisions: CommandExecutionApprovalDecision[] = command?.availableDecisions ?? ['accept', 'acceptForSession', 'decline', 'cancel']
      return <section className={css.prompt}><strong>{t(command ? 'approveCommand' : 'approveChanges')}</strong>
        {prompt.params.reason && <p>{prompt.params.reason}</p>}
        {command?.command && <pre>{command.command}</pre>}
        {command?.cwd && <small>{command.cwd}</small>}
        {command?.networkApprovalContext && <p>{t('network')} · {command.networkApprovalContext.protocol} · {command.networkApprovalContext.host}</p>}
        <details><summary>{t('reviewDetails')}</summary><pre>{JSON.stringify(prompt.params, null, 2)}</pre></details>
        <div className={css.controls}>{decisions.map(d =>
          <button key={JSON.stringify(d)} onClick={() => answer({ decision: d })}>{decisionTitle(d, t)}</button>)}</div>
      </section>
    }
    case 'item/permissions/requestApproval': {
      const { network, fileSystem } = prompt.params.permissions
      const grant = { ...(network && { network }), ...(fileSystem && { fileSystem }) }
      return <section className={css.prompt}><strong>{t('approvePermissions')}</strong>
        <p>{prompt.params.reason}</p><small>{prompt.params.cwd}</small><pre>{JSON.stringify(prompt.params.permissions, null, 2)}</pre>
        <div className={css.controls}><button onClick={() => answer({ permissions: grant, scope: 'turn' })}>{t('grant')}</button>
          <button onClick={() => answer({ permissions: {}, scope: 'turn' })}>{t('decline')}</button></div></section>
    }
    case 'mcpServer/elicitation/request': {
      const p = prompt.params
      return <form className={css.prompt} onSubmit={(event) => {
        event.preventDefault()
        try {
          const content = p.mode === 'form' ? elicitationValues(p.requestedSchema, new FormData(event.currentTarget)) : null
          answer({ action: 'accept', content, _meta: null })
        } catch (cause) { setError(String(cause)) }
      }}>
        <strong>{p.serverName}</strong><p>{'message' in p ? p.message : p.description}</p>
        {p.mode === 'url' && /^https?:\/\//i.test(p.url) && <a href={p.url} target="_blank" rel="noreferrer">{t('openLink')}</a>}
        {p.mode === 'form' && <ElicitationFields schema={p.requestedSchema} t={t} />}
        {error && <p role="alert">{error}</p>}
        <div className={css.controls}>
          {p.mode !== 'openai/userVerification' && <button type="submit">{t('reply')}</button>}
          <button type="button" onClick={() => answer({ action: 'decline', content: null, _meta: null })}>{t('decline')}</button></div>
      </form>
    }
  }
}
