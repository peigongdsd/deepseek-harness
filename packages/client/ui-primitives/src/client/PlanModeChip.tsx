import { useEffect, useRef, useState } from 'react'
import { IconCloseCircleFillRegular, IconPlanOutlineRegular } from './icons/index.tsx'
import css from './PlanModeChip.module.css'

/** Active planning mode, with an asynchronous exit action provided by the conversation owner. */
export function PlanModeChip({ active, locked, exitPlanMode, label, ariaLabel, title, exitFailed }: {
  active: boolean
  locked: boolean
  exitPlanMode: () => Promise<string | null>
  label: string
  ariaLabel: string
  title: string
  exitFailed: string
}) {
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const aliveRef = useRef(true)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  if (!active) return null

  const off = (): void => {
    // No leaving/locked guard: both disable the button, so no click arrives.
    setLeaving(true)
    setError(null)
    void exitPlanMode().then((failure) => {
      if (!aliveRef.current) return
      setLeaving(false)
      setError(failure)
    }, (reason: unknown) => {
      if (!aliveRef.current) return
      setLeaving(false)
      setError(reason instanceof Error ? reason.message : String(reason))
    })
  }

  return (
    <span className={css.wrap}>
      <button
        type="button"
        className={css.chip}
        aria-label={ariaLabel}
        title={title}
        disabled={locked || leaving}
        onClick={off}
      >
        <span className={css.glyph} aria-hidden>
          <IconPlanOutlineRegular className={css.restGlyph} size={14} />
          <IconCloseCircleFillRegular className={css.hoverGlyph} size={14} />
        </span>
        {label}
      </button>
      {error !== null && <span className={css.error} role="status" title={error}>{exitFailed}</span>}
    </span>
  )
}
