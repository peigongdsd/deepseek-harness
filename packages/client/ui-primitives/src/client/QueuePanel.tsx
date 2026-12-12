import { useId, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import { IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, IconQueueOutlineRegular } from './icons/index.tsx'
import clsx from 'clsx'
import css from './QueuePanel.module.css'

/** Shared collapsible queue dock. Its owner decides which submissions and actions are available. */
export function QueuePanel({ count: rowCount, expanded, onToggle, interactionActive = false, label, status, children }: {
  count: number
  expanded: boolean
  onToggle: () => void
  interactionActive?: boolean
  label: string
  status?: string | undefined
  children: ReactNode
}) {
  const listId = useId()
  if (!rowCount) return null
  const listVisible = rowCount === 1 || expanded
  return (
    <div className={css.dock} data-queue-dock="">
      <div className={css.panel}>
        {rowCount > 1 && (
          <button
            type="button"
            className={css.header}
            aria-controls={listId}
            aria-expanded={expanded}
            disabled={interactionActive}
            onClick={onToggle}
          >
            <span className={css.lead} aria-hidden><IconQueueOutlineRegular /></span>
            <span className={css.count}>{label}</span>
            {!listVisible && status && (
              <span className={css.status} role="status">{status}</span>
            )}
            <span className={css.chevron} aria-hidden>
              {expanded ? <IconChevronDownOutlineRegular /> : <IconChevronUpOutlineRegular />}
            </span>
          </button>
        )}
        <ul id={listId} className={css.list} hidden={!listVisible}>
          {listVisible && children}
        </ul>
      </div>
    </div>
  )
}

/** An individual queued submission, with the original DSH queue glyph when it is the only row. */
export function QueuePanelRow({ single, children, className, ...li }: ComponentPropsWithoutRef<'li'> & { single: boolean }) {
  return <li {...li} className={clsx(css.row, className)}>
    {single && <span className={css.lead} aria-hidden><IconQueueOutlineRegular /></span>}
    {children}
  </li>
}
