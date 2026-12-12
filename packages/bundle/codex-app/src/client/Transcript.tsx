/** Native public conversation items with DSH Markdown, command output and file diffs. */
import { useMemo } from 'react'
import { MarkdownText, UserMessageBubble } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Thread, ThreadItem, Turn, UserInput } from './protocol.generated.ts'
import type { Translate } from './locale.ts'
import type { History } from './history.ts'
import { AgentRow } from './Subagents.tsx'
import css from './style.module.css'

function Input({ input }: { input: UserInput }) {
  switch (input.type) {
    case 'text': return <span>{input.text}</span>
    case 'image': return 'url' in input && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(input.url)
      ? <img className={css.image} src={input.url} alt=""/> : <code>{'fileId' in input ? input.fileId : input.type}</code>
    case 'skill':
    case 'mention': return <code>{input.name}</code>
    case 'localAudio':
    case 'localImage': return <code>{input.path}</code>
    default: return <code>{input.type}</code>
  }
}
interface AgentNavigation { childrenById: readonly Thread[]; open: (threadId: string) => void }
function Item({ item, live, t, childrenById, open }: { item: ThreadItem; live: boolean; t: Translate } & AgentNavigation) {
  const labels = useMemo(() => ({ code: { copyLabel: t('copy'), copiedLabel: t('copied') }, footnotes: t('footnotes') }), [t])
  switch (item.type) {
    case 'userMessage': return <UserMessageBubble className={css.userMessage}>{item.content.map((input, i) => <Input key={i} input={input} />)}</UserMessageBubble>
    case 'agentMessage':
    case 'plan': return <div className={css.message}><MarkdownText text={item.text} streaming={live} labels={labels} /></div>
    case 'reasoning': return item.summary.length > 0 && <details className={css.activity}><summary>{t('thoughts')}</summary>
      <MarkdownText text={item.summary.join('\n\n')} labels={labels} /></details>
    case 'commandExecution': return <details className={css.activity}><summary><span>{t('commands')}</span><code>{item.command}</code></summary>
      <small>{item.cwd} · {item.status}{item.exitCode !== null && ' · ' + String(item.exitCode)}</small>
      <pre>{item.aggregatedOutput}</pre></details>
    case 'fileChange': return <details className={css.activity}><summary>{t('changes')} · {item.changes.map(f => f.path).join(', ')}</summary>
      {item.changes.map((f, i) => <div key={i}><strong>{f.path}</strong><pre>{f.diff}</pre></div>)}</details>
    case 'mcpToolCall':
    case 'dynamicToolCall': return <details className={css.activity}><summary>{item.tool} · {item.status}</summary>
      <pre>{JSON.stringify(item.arguments, null, 2)}</pre>
      <pre>{JSON.stringify(item.type === 'mcpToolCall' ? item.error ?? item.result : item.contentItems, null, 2)}</pre></details>
    case 'webSearch': return <details className={css.activity}><summary>{item.query || item.type}</summary><pre>{JSON.stringify(item.action, null, 2)}</pre></details>
    case 'functionCallOutput': return <details className={css.activity}><summary>{item.name}</summary><pre>{typeof item.output === 'string' ? item.output : JSON.stringify(item.output, null, 2)}</pre></details>
    case 'enteredReviewMode':
    case 'exitedReviewMode': return <MarkdownText text={item.review} labels={labels} />
    case 'imageView': return <p className={css.activity}>{item.path}</p>
    case 'collabAgentToolCall': return <details className={css.activity}><summary>{item.tool} · {item.status}</summary>
      {item.prompt && <pre>{item.prompt}</pre>}
      <div role="tree" aria-label={t('subagents')}>{[...new Set([...item.receiverThreadIds, ...Object.keys(item.agentsStates)])].map(id =>
        <AgentRow key={id} threadId={id} thread={childrenById.find(child => child.id === id)}
          status={item.agentsStates[id]?.status} open={open} t={t} />)}</div></details>
    case 'subAgentActivity': return <div role="tree" aria-label={t('subagents')}><AgentRow threadId={item.agentThreadId}
      thread={childrenById.find(child => child.id === item.agentThreadId)}
      path={item.agentPath} status={item.kind} open={open} t={t} /></div>
    case 'imageGeneration': return <details className={css.activity}><summary>{item.type} · {item.status}</summary><pre>{item.savedPath || item.revisedPrompt}</pre></details>
    default: return <p className={css.activity}>{item.type}</p>
  }
}
export function TranscriptTurn({ turn, history, t, childrenById, open }: { turn: Turn; history: History; t: Translate } & AgentNavigation) {
  const plan = history.plans[turn.id]
  if (!turn.items.length && turn.status === 'completed' && !plan && !history.diffs[turn.id]) return null
  return <article className={css.turn}>
    {turn.items.map(item => <Item key={item.id} item={item} live={turn.status === 'inProgress'} childrenById={childrenById} open={open} t={t} />)}
    {plan && <details className={css.activity}><summary>{t('plan')}</summary><p>{plan.explanation}</p>
      <ol>{plan.plan.map((step, i) => <li key={i}>{step.status} · {step.step}</li>)}</ol></details>}
    {history.diffs[turn.id] && <details className={css.activity}><summary>{t('diff')}</summary><pre>{history.diffs[turn.id]}</pre></details>}
    {(turn.status === 'failed' || turn.status === 'interrupted') && <p role="status">{t(turn.status)}{turn.error && ' · ' + turn.error.message}</p>}
  </article>
}
