import type { MouseEventHandler } from 'react'
import { Tooltip } from './Tooltip.tsx'
import { IconTriangleRightFillRegular } from './icons/index.tsx'
import css from './ComposerAction.module.css'

/** Primary DSH composer action, including the pending and interrupt states. */
export function ComposerAction({ action, label, disabled, onClick, onMouseDown, shortcutKeys, busy = action === 'sending' }: {
  action: 'send' | 'sending' | 'stop' | 'retry'
  label: string
  disabled: boolean
  onClick?: (() => void) | undefined
  onMouseDown?: MouseEventHandler<HTMLButtonElement>
  shortcutKeys?: readonly string[] | undefined
  busy?: boolean
}) {
  return <Tooltip label={label} shortcutKeys={shortcutKeys} side="top" delayMs={500} disabled={disabled} portal>
    <button type="button" className={css.primary} aria-label={label} aria-busy={busy}
      data-sending={busy ? '' : undefined} disabled={disabled} onMouseDown={onMouseDown} onClick={onClick}>
      {action === 'stop' ? (
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
          <rect x="3" y="3" width="10" height="10" rx="3" fill="currentColor" />
        </svg>
      ) : action === 'sending' ? (
        <svg className={css.sendingSpinner} viewBox="0 0 16 16" width="16" height="16" aria-hidden>
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="2" />
          <path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      ) : action === 'retry' ? (
        <IconTriangleRightFillRegular size={16} className={css.continueIcon} />
      ) : (
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
          <path d="M8.3125 0.980183C8.66767 1.0531 8.97902 1.20418 9.2627 1.43233C9.48724 1.61297 9.73029 1.85793 9.97949 2.10714L14.707 6.83468L13.293 8.24874L9 3.95577V15.0417H7V3.95577L2.70703 8.24874L1.29297 6.83468L6.02051 2.10714C6.26971 1.85793 6.51277 1.61297 6.7373 1.43233C6.97662 1.23986 7.28445 1.04402 7.6875 0.980183C7.8973 0.947006 8.1031 0.95516 8.3125 0.980183Z" fill="currentColor" />
        </svg>
      )}
    </button>
  </Tooltip>
}
