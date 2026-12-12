import css from './ReadOnlyComposer.module.css'

/** Conversation footer for a thread whose owner does not accept direct input. */
export function ReadOnlyComposer({ title, description }: { title: string; description: string }) {
  return <div className={css.frame} role="status"><strong>{title}</strong><span>{description}</span></div>
}
