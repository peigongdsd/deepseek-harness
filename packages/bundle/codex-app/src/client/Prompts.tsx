/** Interactive server requests are answered on the connection which delivered them. */
import { useCallback, useState } from 'react'
import { CodexQuestions } from './Questions.tsx'
import type { CommandExecutionApprovalDecision, Prompt, PromptResult, ToolRequestUserInputResponse } from './protocol.generated.ts'
import type { Workspace } from './workspace.ts'
import { ElicitationFields, elicitationValues } from './elicitation.tsx'
import type { Translate } from './locale.ts'
import css from './style.module.css'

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
  const answer = useCallback((result: PromptResult) => {
    try { workspace.answer(prompt, result) }
    catch (cause) { workspace.report(cause) }
  }, [prompt, workspace])
  const answerQuestions = useCallback((answers: ToolRequestUserInputResponse['answers']) => {
    answer({ answers })
  }, [answer])
  switch (prompt.method) {
    case 'item/tool/requestUserInput':
      return <CodexQuestions request={prompt} t={t} onAnswer={answerQuestions} />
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
