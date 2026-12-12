import type { KeyboardEventHandler, ReactNode } from 'react'
import { StateDot, type StateDotState } from './StateDot.tsx'
import css from './SubagentRow.module.css'

/** A navigable row in a thread's subagent tree. */
export function SubagentRow({ label, description, state, ariaLabel, level, disabled, expanded, current,
  onClick, onKeyDown, tokens, duration, disclosure, trailing }: {
  label: string
  description?: string | undefined
  state: StateDotState
  ariaLabel: string
  level: number
  disabled?: boolean
  expanded?: boolean | undefined
  current?: boolean
  onClick: () => void
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>
  tokens?: string | undefined
  duration?: string | undefined
  disclosure?: ReactNode
  trailing?: ReactNode
}) {
  return <div role="treeitem" tabIndex={disabled ? -1 : 0} aria-disabled={disabled || undefined}
    aria-level={level} aria-current={current || undefined} aria-label={ariaLabel} aria-expanded={expanded}
    className={css.row} onClick={onClick} onKeyDown={onKeyDown ?? ((e) => {
      if (!disabled && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick() }
    })}>
    {disclosure}
    <div className={css.clickarea}>
      <span className={css.rowActivitySlot}><StateDot state={state} /></span>
      <span className={css.content}>
        <span className={current ? css.label + ' ' + css.currentLabel : css.label}>{label}</span>
        {description !== undefined && <span className={css.secondaryLabel}>{description}</span>}
      </span>
      {(tokens !== undefined || duration !== undefined) && <span className={css.metrics}>
        {tokens !== undefined && <span className={css.metricToken}>{tokens}</span>}
        {duration !== undefined && <span className={css.metricDuration}>{duration}</span>}
      </span>}
      {trailing}
    </div>
  </div>
}
