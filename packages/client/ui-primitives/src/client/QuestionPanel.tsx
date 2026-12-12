/** DSH's paged question surface. Transport and draft persistence belong to its caller. */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type FocusEventHandler, type KeyboardEvent, type RefObject } from 'react'
import clsx from 'clsx'
import { Button } from './Button.tsx'
import { Tooltip } from './Tooltip.tsx'
import { MarkdownText } from './markdown/MarkdownText.tsx'
import { IconCheckOutlineRegular, IconChevronDownOutlineRegular, IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, IconChevronUpOutlineRegular, IconCloseOutlineRegular, IconEditOutlineRegular } from './icons/index.tsx'
import css from './QuestionPanel.module.css'

export type QuestionPanelKey =
  | 'custom.placeholder' | 'nav.maximize' | 'nav.minimize' | 'text.collapse'
  | 'text.expand' | 'option.recommended' | 'review.skipped' | 'nav.prev'
  | 'nav.next' | 'action.skip' | 'submitting' | 'submit'
  | 'action.next' | 'wait.takeTime' | 'copy' | 'copied'
  | 'codeBlock.title' | 'codeBlock.wrap' | 'codeBlock.unwrap' | 'markdown.footnotes'

export interface QuestionPanelProps {
  requestKey: string
  question: {
    question: string
    header?: string
    detail?: string
    multiSelect?: boolean
    options?: readonly { label: string; description?: string }[]
  }
  index: number
  count: number
  draft: { selected: readonly string[]; custom: string; skipped?: boolean }
  answered: boolean
  canSubmit: boolean
  t: (key: QuestionPanelKey) => string
  onChoose: (label: string) => void
  onCustom: (value: string) => void
  onPage: (index: number) => void
  onNext: () => void
  onSubmit: () => void
  onSkip?: () => void
  dismiss?: { label: string; action: () => void }
  takeTime?: (() => void) | undefined
  status?: string | undefined
  error?: string | null
  busy?: 'answer' | 'cancel' | null
  review?: boolean
  secret?: boolean
  allowCustom?: boolean
  autoFocus?: boolean
  bodyRef?: RefObject<HTMLDivElement | null>
  onFocusCapture?: FocusEventHandler<HTMLDivElement>
  onBlurCapture?: FocusEventHandler<HTMLDivElement>
}

/** Long copy the user expanded on one question: the question itself or an option description by index. */
interface ExpandedCopy {
  /** Index of the question the expansions belong to. */
  readonly index: number
  /** Expanded copy of that question: `'question'` or an option index. */
  readonly copies: ReadonlySet<'question' | number>
}

const NOTHING_EXPANDED: ExpandedCopy['copies'] = new Set()

/**
 * Split the conventional recommendation suffix from an option label.
 * @param label - Original option label.
 * @returns Label without the suffix, which is also the submitted answer value, plus recommendation state.
 */
export function parseRecommendedLabel(label: string): { label: string; recommended: boolean } {
  const suffix = /\s*(?:\((?:recommended|推荐)\)|（(?:recommended|推荐)）)\s*$/i
  return suffix.test(label)
    ? { label: label.replace(suffix, ''), recommended: true }
    : { label, recommended: false }
}

/** Return whether a text-field key event belongs to an active IME composition. */
function isComposing(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>): boolean {
  // keyCode 229 is the legacy IME-composition signal engines emit without isComposing.
  return event.nativeEvent.isComposing || Reflect.get(event.nativeEvent, 'keyCode') === 229
}

/** The free-text answer field shared by both question variants. */
interface AnswerFieldProps {
  /** Visual variant: the custom row's inline column or the optionless question's framed block. */
  secret?: boolean | undefined
  label?: string | undefined
  variant: 'inline' | 'block'
  /** Current draft text. */
  value: string
  /** Empty-field prompt. */
  placeholder: string
  /** Whether a submission in flight has frozen the field. */
  disabled: boolean
  /** Whether this field takes focus on mount. */
  autoFocus?: boolean
  /** Called when the field takes focus. */
  onFocus?: () => void
  /** Called with each edit of the draft. */
  onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void
  /** Called with each key press, before the browser's own handling. */
  onKeyDown: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void
}

/**
 * The custom answer field of one question, bound to the index its focus marker records.
 * @param props - the question index, the answered-question marker, and the field's own inputs.
 * @returns The mirrored field of that question.
 */
function CustomAnswerField({ index, answered, ...field }: Omit<AnswerFieldProps, 'onFocus'> & {
  readonly index: number
  readonly answered: RefObject<Set<number>>
}) {
  const markAnswered = useCallback((): void => { answered.current.add(index) }, [answered, index])
  return <AnswerField {...field} onFocus={markAnswered} />
}

/**
 * Auto-growing free-text answer: a textarea, so a long answer soft-wraps and
 * Shift+Enter breaks a line, over a hidden mirror that owns the height.
 *
 * The mirror renders the draft plus a trailing newline in normal flow and so
 * sizes the grid row (counting rows by '\n' cannot see soft wraps); the
 * textarea shares that one cell and stretches to it, and `rows={1}` keeps the
 * control's own intrinsic height out of the row sizing so the mirror alone
 * decides. Past the mirror's cap the textarea scrolls itself — it is the only
 * scrollport in the stack, there being no second glyph layer to keep aligned.
 * Mirror and textarea MUST share font, line-height, padding and wrapping rules
 * or the two heights diverge.
 *
 * @param props - visual variant, draft text, and the field's event handlers.
 * @returns The mirrored auto-growing field.
 */
function AnswerField(props: AnswerFieldProps) {
  if (props.secret) return (
    <div className={clsx(css.field, props.variant === 'inline' ? css.customInline : css.customBlock)}>
      <input type="password" autoComplete="off" className={css.fieldInput} aria-label={props.label}
        value={props.value} disabled={props.disabled} placeholder={props.placeholder} autoFocus={props.autoFocus}
        onFocus={props.onFocus} onChange={props.onChange} onKeyDown={props.onKeyDown} />
    </div>
  )
  return (
    <div className={clsx(css.field, props.variant === 'inline' ? css.customInline : css.customBlock)}>
      <div aria-hidden className={css.fieldMirror}>{`${props.value}\n`}</div>
      <textarea
        autoFocus={props.autoFocus}
        className={css.fieldInput}
        value={props.value}
        disabled={props.disabled}
        rows={1}
        placeholder={props.placeholder}
        onFocus={props.onFocus}
        onChange={props.onChange}
        onKeyDown={props.onKeyDown}
      />
    </div>
  )
}

/** The custom answer row of a question with options: its selection marker beside the free-text field. */
function InlineAnswerRow({ secret, label, custom, selectedCount, multiSelect, locked, onChange, onKeyDown, t }: {
  readonly secret?: boolean | undefined
  readonly label: string
  readonly custom: string
  readonly selectedCount: number
  readonly multiSelect: boolean
  readonly locked: boolean
  readonly onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void
  readonly onKeyDown: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void
  readonly t: QuestionPanelProps['t']
}) {
  return (
    <div
      className={clsx(
        css.customRow,
        custom !== '' && css.customRowActive,
        !multiSelect && selectedCount > 0 && css.customRowYielded,
      )}
    >
      {multiSelect
        ? (
          <span
            className={clsx(css.checkbox, custom !== '' && css.checkboxChecked)}
            aria-hidden="true"
          >
            {custom !== '' && <IconCheckOutlineRegular size={12} />}
          </span>
        )
        : (
          <span className={css.number} aria-hidden="true">
            <IconEditOutlineRegular size={12} />
          </span>
        )}
      <AnswerField
        secret={secret} label={label} variant="inline"
        value={custom}
        disabled={locked}
        placeholder={t('custom.placeholder')}
        onChange={onChange}
        onKeyDown={onKeyDown}
      />
    </div>
  )
}

/** Render one question and its navigation, preserving the original wire label on selection. */
export function QuestionPanel({
  requestKey, question, index, count, draft, answered, canSubmit, t, onChoose: choose, onCustom, onPage,
  onNext: continueFlow, onSubmit, onSkip: skipQuestion, dismiss, takeTime, status, error, busy = null,
  review = false, secret = false, allowCustom = true, autoFocus = true, bodyRef,
  onFocusCapture: focusAnswerSurface, onBlurCapture: blurAnswerSurface,
}: QuestionPanelProps) {
  const locked = busy !== null || review
  const descriptionIdPrefix = useId()
  const localRef = useRef<HTMLDivElement>(null)
  const answerSurface = bodyRef ?? localRef
  const focusedQuestions = useRef(new Set<number>())
  const [minimized, setMinimized] = useState(false)
  const markdownLabels = useMemo(() => ({
    code: { copyLabel: t('copy'), copiedLabel: t('copied'), toolbarLabels: { codeLabel: t('codeBlock.title'), wrapLabel: t('codeBlock.wrap'), unwrapLabel: t('codeBlock.unwrap') } },
    footnotes: t('markdown.footnotes'),
  }), [t])
  const hasOptions = (question.options?.length ?? 0) > 0
  // CSS decides which copy is clipped; only the user's expansions are state,
  // and they apply only while their question is the one shown.
  const [expandedCopy, setExpandedCopy] = useState<ExpandedCopy>({ index, copies: NOTHING_EXPANDED })
  const expanded = expandedCopy.index === index ? expandedCopy.copies : NOTHING_EXPANDED

  const questionToggleLabel = t(expanded.has('question') ? 'text.collapse' : 'text.expand')

  const toggleCopy = (copy: 'question' | number): void => {
    const copies = new Set(expanded)
    if (!copies.delete(copy)) copies.add(copy)
    setExpandedCopy({ index, copies })
  }

  useEffect(() => {
    if (answerSurface.current) answerSurface.current.scrollTop = 0
    setExpandedCopy({ index, copies: NOTHING_EXPANDED })
  }, [index, answerSurface])
  const draftCustom = useCallback((event: ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    onCustom(event.target.value)
  }, [onCustom])
  const continueFromCustom = useCallback((event: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || isComposing(event)) return
    event.preventDefault()
    continueFlow()
  }, [continueFlow])
  return (
    <div className={css.frame} data-question-key={requestKey}>
      <section
        className={clsx(css.card, minimized && css.cardMinimized)}
        aria-labelledby={`question-${requestKey}-${String(index)}`}
      >
        <header className={css.header}>
          {(question.header !== undefined || minimized) && (
            <div className={css.headingBlock}>
              {question.header !== undefined && <div className={css.eyebrow}>{question.header}</div>}
              {minimized && (
                <h2 className={css.title} id={`question-${requestKey}-${String(index)}`}>
                  {question.question}
                </h2>
              )}
            </div>
          )}
          <div className={css.headerActions}>
            {status && <span className={css.waitStatus}>{status}</span>}
            {takeTime && <Button variant="outline" className={css.waitButton} onClick={takeTime}>{t('wait.takeTime')}</Button>}
            <button
              type="button" className={css.iconButton}
              aria-label={t(minimized ? 'nav.maximize' : 'nav.minimize')}
              title={t(minimized ? 'nav.maximize' : 'nav.minimize')}
              aria-expanded={!minimized}
              disabled={busy !== null}
              onClick={() => { setMinimized(current => !current) }}
            >
              {minimized ? <IconChevronUpOutlineRegular size={18} /> : <IconChevronDownOutlineRegular size={18} />}
            </button>
            {dismiss && <button
              type="button" className={css.iconButton}
              aria-label={dismiss.label}
              title={dismiss.label}
              disabled={busy !== null} onClick={dismiss.action}
            >
              <IconCloseOutlineRegular size={15} />
            </button>}
          </div>
        </header>

        {!minimized && (
          <>
            <div
              ref={answerSurface}
              className={css.body}
              data-question-scroll
              onFocusCapture={focusAnswerSurface}
              onBlurCapture={blurAnswerSurface}
            >
              <div className={css.questionTitle} data-expanded={expanded.has('question') || undefined}>
                <h2
                  className={clsx(css.title, css.titlePreview)}
                  id={`question-${requestKey}-${String(index)}`}
                >
                  {question.question}
                </h2>
                <Tooltip label={questionToggleLabel} side="top" portal>
                  <button
                    type="button"
                    className={clsx(css.iconButton, css.copyToggle, css.questionToggle)}
                    aria-label={questionToggleLabel}
                    aria-expanded={expanded.has('question')}
                    aria-controls={`question-${requestKey}-${String(index)}`}
                    aria-describedby={`question-${requestKey}-${String(index)}`}
                    onClick={() => { toggleCopy('question') }}
                  >
                    {expanded.has('question') ? <IconChevronUpOutlineRegular /> : <IconChevronDownOutlineRegular />}
                  </button>
                </Tooltip>
              </div>
              {question.detail !== undefined && (
                <div className={css.detail}><MarkdownText text={question.detail} labels={markdownLabels} /></div>
              )}
              <div className={css.options} role={question.multiSelect === true ? 'group' : 'radiogroup'}>
                {(question.options ?? []).map((option, optionIndex) => {
                  const selected = draft.selected.includes(option.label)
                  const display = parseRecommendedLabel(option.label)
                  const hasDescription = option.description !== undefined && option.description.trim() !== ''
                  const descriptionExpanded = expanded.has(optionIndex)
                  const descriptionToggleLabel = t(descriptionExpanded ? 'text.collapse' : 'text.expand')
                  const descriptionId = `${descriptionIdPrefix}-question-${String(index)}-option-${String(optionIndex)}-description`
                  return (
                    <div
                      key={`${option.label}-${String(optionIndex)}`}
                      className={clsx(
                        css.optionRow,
                        !locked && css.optionRowInteractive,
                        selected && question.multiSelect !== true && css.optionSelected,
                      )}
                      data-option-row
                      data-expanded={descriptionExpanded || undefined}
                    >
                      <button
                        type="button"
                        className={css.option}
                        role={question.multiSelect === true ? 'checkbox' : 'radio'}
                        aria-checked={selected}
                        aria-label={display.label}
                        aria-describedby={hasDescription ? descriptionId : undefined}
                        disabled={locked}
                        onClick={() => { choose(option.label) }}
                        onKeyDown={(event) => {
                          if (event.key !== 'Enter') return
                          event.preventDefault()
                          onSubmit()
                        }}
                      >
                        {question.multiSelect === true
                          ? (
                            <span className={clsx(css.checkbox, selected && css.checkboxChecked)} aria-hidden="true">
                              {selected && <IconCheckOutlineRegular size={12} />}
                            </span>
                          )
                          : <span className={css.number}>{optionIndex + 1}</span>}
                        <span className={css.optionCopy}>
                          <span className={css.optionLine} data-option-line>
                            <span className={css.optionLabel}>{display.label}</span>
                            {display.recommended && (
                              <span className={css.badge}>{t('option.recommended')}</span>
                            )}
                          </span>
                          {hasDescription && (
                            <span id={descriptionId} className={css.description} data-option-description>
                              {option.description}
                            </span>
                          )}
                        </span>
                      </button>
                      {hasDescription && (
                        <Tooltip label={descriptionToggleLabel} side="top" portal>
                          <button
                            type="button"
                            className={clsx(css.iconButton, css.copyToggle, css.descriptionToggle)}
                            aria-label={descriptionToggleLabel}
                            aria-expanded={descriptionExpanded}
                            aria-controls={descriptionId}
                            aria-describedby={descriptionId}
                            onClick={() => { toggleCopy(optionIndex) }}
                          >
                            {descriptionExpanded ? <IconChevronUpOutlineRegular /> : <IconChevronDownOutlineRegular />}
                          </button>
                        </Tooltip>
                      )}
                    </div>
                  )
                })}

                {review && draft.skipped && (
                  <p className={css.reviewNote}>{t('review.skipped')}</p>
                )}

                {/* A review card keeps the free-text field only when the
                    recorded answer used it; an empty disabled box with a
                    placeholder would read as somewhere to type. */}
                {(!review || draft.custom !== '') && (!hasOptions || allowCustom) && (hasOptions
                  ? <InlineAnswerRow secret={secret} label={question.question} custom={draft.custom} selectedCount={draft.selected.length}
                    multiSelect={question.multiSelect === true} locked={locked} onChange={draftCustom}
                    onKeyDown={continueFromCustom} t={t} />
                  : (
                    <CustomAnswerField
                      // A missing countdown does not imply an indefinite request:
                      // a timed request can still be awaiting its claim's first frame.
                      autoFocus={autoFocus && canSubmit && !locked && !focusedQuestions.current.has(index)}
                      index={index}
                      answered={focusedQuestions}
                      secret={secret} label={question.question} variant="block"
                      value={draft.custom}
                      disabled={locked}
                      placeholder={t('custom.placeholder')}
                      onChange={draftCustom}
                      onKeyDown={continueFromCustom}
                    />
                  ))}
              </div>
            </div>

            <footer className={css.footer}>
              <div className={css.pager}>
                <button
                  type="button" className={css.iconButton} aria-label={t('nav.prev')}
                  disabled={index === 0 || busy !== null}
                  onClick={() => { onPage(index - 1) }}
                >
                  <IconChevronLeftOutlineRegular />
                </button>
                <span className={css.progress}>{index + 1} / {count}</span>
                <button
                  type="button" className={css.iconButton} aria-label={t('nav.next')}
                  disabled={index === count - 1 || busy !== null}
                  onClick={() => { onPage(index + 1) }}
                >
                  <IconChevronRightOutlineRegular />
                </button>
              </div>
              <div className={css.feedback} role="status">
                {error}
              </div>
              {/* A review card has nothing to send: the pager alone walks the record. */}
              {!review && (
                <div className={css.footerActions}>
                  {skipQuestion && <Button variant="outline" disabled={busy !== null} onClick={skipQuestion}>
                    {t('action.skip')}
                  </Button>}
                  <Button
                    variant="primary"
                    disabled={busy !== null || !answered || (index === count - 1 && !canSubmit)}
                    onClick={continueFlow}
                  >
                    {busy === 'answer'
                      ? t('submitting')
                      : index === count - 1 ? t('submit') : t('action.next')}
                  </Button>
                </div>
              )}
            </footer>
          </>
        )}
      </section>
    </div>
  )
}
