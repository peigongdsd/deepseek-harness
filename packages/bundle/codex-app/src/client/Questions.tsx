import { useCallback, useState } from 'react'
import { parseRecommendedLabel, QuestionPanel } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Prompt, ToolRequestUserInputResponse } from './protocol.generated.ts'
import type { Translate } from './locale.ts'

type Request = Extract<Prompt, { method: 'item/tool/requestUserInput' }>
interface Answer { selected: string[]; custom: string }

/** Adapt Codex's per-question answer map to DSH's composer takeover. */
export function CodexQuestions({ request, onAnswer, t }: {
  request: Request
  onAnswer: (answers: ToolRequestUserInputResponse['answers']) => void
  t: Translate
}) {
  const { questions } = request.params
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Answer[]>(() => questions.map((q) => {
    const first = q.options?.[0]?.label
    return { selected: first && parseRecommendedLabel(first).recommended ? [first] : [], custom: '' }
  }))
  const question = questions[index]
  const draft = answers[index]
  const update = useCallback((answer: Answer) => {
    setAnswers(current => current.map((item, i) => i === index ? answer : item))
  }, [index])
  const submit = useCallback(() => {
    const missing = answers.findIndex(a => !a.selected.length && !a.custom.trim())
    if (missing >= 0) { setIndex(missing); return }
    const response: ToolRequestUserInputResponse['answers'] = Object.create(null)
    for (const [i, q] of questions.entries()) {
      const a = answers[i]
      if (!a) return
      response[q.id] = { answers: a.selected.length ? a.selected : [a.custom] }
    }
    onAnswer(response)
  }, [answers, onAnswer, questions])
  const choose = useCallback((label: string) => {
    update({ selected: [label], custom: '' })
    if (index + 1 < questions.length) setIndex(index + 1)
  }, [index, questions.length, update])
  const custom = useCallback((value: string) => update({ selected: [], custom: value }), [update])
  const next = useCallback(() => {
    if (index + 1 < questions.length) setIndex(index + 1)
    else submit()
  }, [index, questions.length, submit])
  if (!question || !draft) return null
  return <QuestionPanel requestKey={String(request.id)} index={index} count={questions.length} t={t}
    question={{ header: question.header, question: question.question, options: question.options ?? [] }}
    secret={question.isSecret} allowCustom={question.isOther} draft={draft}
    answered={draft.selected.length > 0 || !!draft.custom.trim()} canSubmit onPage={setIndex}
    onChoose={choose} onCustom={custom} onNext={next} onSubmit={submit} />
}
