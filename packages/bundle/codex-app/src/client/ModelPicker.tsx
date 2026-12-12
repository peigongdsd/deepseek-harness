import { useCallback, useState } from 'react'
import { Menu, ModelPickerTrigger, type MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { BaseReasoningEffort, Model } from './protocol.generated.ts'
import type { Translate } from './locale.ts'

export interface ModelChoice {
  model?: string
  effort: BaseReasoningEffort
  serviceTier?: string | null
}

/** Codex publishes the allowed effort levels and the default tier for each provider model. */
export function ModelPicker({ models, selected, model, effort, disabled, onChange, t }: {
  models: readonly Model[]
  selected: Model | undefined
  model: string | null
  effort: BaseReasoningEffort | null
  disabled: boolean
  t: Translate
  onChange: (update: ModelChoice) => void
}) {
  const [open, setOpen] = useState(false)
  const levels = selected?.supportedReasoningEfforts ?? []
  const effectiveEffort = effort ?? selected?.defaultReasoningEffort
  const items: MenuEntry[] = [
    { id: 'models', label: t('model'), submenu: models.map(m => ({ id: 'model/' + m.id, label: m.displayName })) },
  ]
  if (levels.length) items.push({ id: 'efforts', label: t('effort'),
    submenu: levels.map(level => ({ id: 'effort/' + level.reasoningEffort, label: level.reasoningEffort })) })
  const toggle = useCallback(() => setOpen(value => !value), [])
  const close = useCallback(() => setOpen(false), [])
  const select = useCallback((id: string) => {
    const chosen = models.find(m => id === 'model/' + m.id)
    const level = selected?.supportedReasoningEfforts.find(e => id === 'effort/' + e.reasoningEffort)
    if (chosen) onChange({ model: chosen.model, effort: chosen.defaultReasoningEffort, serviceTier: chosen.defaultServiceTier ?? null })
    else if (level) onChange({ effort: level.reasoningEffort })
    close()
  }, [models, selected, onChange, close])
  return <Menu open={open && !disabled} portal autoFocus side="top" items={items}
    selectedIds={['model/' + (selected?.id ?? ''), 'effort/' + (effectiveEffort ?? '')]}
    anchor={<ModelPickerTrigger aria-label={t('model')} model={selected?.displayName ?? model ?? t('default')}
      effort={effectiveEffort ?? undefined} open={open && !disabled} disabled={disabled || !models.length}
      onClick={toggle} />}
    onClose={close} onSelect={select} />
}
