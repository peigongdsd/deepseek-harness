/** Render the bounded JSON Schema vocabulary accepted by MCP form elicitation. */
import type { JsonValue, McpElicitationPrimitiveSchema, McpElicitationSchema } from './protocol.generated.ts'
import type { Translate } from './locale.ts'

function Field({ name, schema, required, t }: { name: string; schema: McpElicitationPrimitiveSchema; required: boolean; t: Translate }) {
  const props = { name, required }
  if (schema.type === 'boolean') return <select {...props} defaultValue={String(schema.default ?? '')}>
    <option value="" /><option value="true">{t('yes')}</option><option value="false">{t('no')}</option></select>
  if (schema.type === 'array') {
    const choices = 'anyOf' in schema.items ? schema.items.anyOf : schema.items.enum.map(value => ({ const: value, title: value }))
    return <select {...props} multiple defaultValue={schema.default ?? []}>
      {choices.map(o => <option key={o.const} value={o.const}>{o.title}</option>)}</select>
  }
  if ('oneOf' in schema || 'enum' in schema) {
    const choices = 'oneOf' in schema ? schema.oneOf : schema.enum.map((value, i) =>
      ({ const: value, title: ('enumNames' in schema && schema.enumNames?.[i]) || value }))
    return <select {...props} defaultValue={schema.default ?? ''}><option value="" />
      {choices.map(o => <option key={o.const} value={o.const}>{o.title}</option>)}</select>
  }
  if (schema.type === 'string') {
    const type = schema.format === 'uri' ? 'url' : schema.format === 'date-time' ? 'datetime-local' : schema.format ?? 'text'
    return <input {...props} type={type} minLength={schema.minLength} maxLength={schema.maxLength} defaultValue={schema.default} />
  }
  return <input {...props} type="number" step={schema.type === 'integer' ? 1 : 'any'}
    min={schema.minimum} max={schema.maximum} defaultValue={schema.default} />
}

export function ElicitationFields({ schema, t }: { schema: McpElicitationSchema; t: Translate }) {
  return <>{Object.entries(schema.properties).map(([name, field]) => field && <label key={name}>
    {field.title ?? name}{field.description && <small>{field.description}</small>}
    <Field name={name} schema={field} required={schema.required?.includes(name) ?? false} t={t} />
  </label>)}</>
}

export function elicitationValues(schema: McpElicitationSchema, form: FormData): JsonValue {
  const entries: [string, JsonValue][] = []
  for (const [name, field] of Object.entries(schema.properties)) {
    if (!field) continue
    const values = form.getAll(name).map(String)
    if (!values.length || (field.type !== 'array' && values[0] === '')) continue
    const value = values[0] ?? ''
    if (field.type === 'array') {
      if (values.length < Number(field.minItems ?? 0) || values.length > Number(field.maxItems ?? Infinity)) {
        throw new Error((field.title ?? name) + ': check the number of selections.')
      }
      entries.push([name, values])
    } else if (field.type === 'boolean') entries.push([name, value === 'true'])
    else if (field.type === 'number' || field.type === 'integer') entries.push([name, Number(value)])
    else if ('format' in field && field.format === 'date-time') entries.push([name, new Date(value).toISOString()])
    else entries.push([name, value])
  }
  return Object.fromEntries(entries)
}
