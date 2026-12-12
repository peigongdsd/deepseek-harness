import type { ComponentPropsWithRef, ReactNode } from 'react'
import clsx from 'clsx'
import { StateDot } from './StateDot.tsx'
import { IconChevronDownOutlineRegular, IconDataOutlineRegular } from './icons/index.tsx'
import css from './ModelPickerTrigger.module.css'

/** Compact model and reasoning-effort trigger used by the DSH composer. */
export function ModelPickerTrigger({ model, effort, open, busy = false, ...button }: {
  model: ReactNode
  effort?: string | undefined
  open: boolean
  busy?: boolean
} & Omit<ComponentPropsWithRef<'button'>, 'children'>) {
  return <button {...button} type="button" className={css.trigger} aria-haspopup="menu" aria-expanded={open} aria-busy={busy}>
    <IconDataOutlineRegular className={css.triggerIcon} size={16} />
    <span className={css.triggerLabel}>{model}</span>
    {effort !== undefined && <span className={css.triggerEffort}>{effort}</span>}
    {busy ? <StateDot state="ongoing" /> : <IconChevronDownOutlineRegular className={clsx(css.chevron, open && css.chevronOpen)} />}
  </button>
}
