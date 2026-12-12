/** Deterministic Responses endpoint for end-to-end tests of an isolated, real Codex app-server. */
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

export async function listen(server: Server): Promise<number> {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return (server.address() as AddressInfo).port
}

interface InputItem { role?: string; type?: string; content?: unknown; call_id?: string; output?: unknown }

export function fixtureProvider(models: string[]): Server {
  return createServer(async (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"models":[]}'); return
    }
    const chunks: Buffer[] = []
    for await (const part of req) chunks.push(part)
    const body = JSON.parse(Buffer.concat(chunks).toString()) as { model: string; input: InputItem[] }
    models.push(body.model)
    const latest = JSON.stringify(body.input.findLast(i => i.role === 'user')?.content ?? '')
    const result = body.input.findLast(i => i.type === 'function_call_output')
    const ask = latest.includes('Show the decision form') && result?.call_id !== 'call_choice'
    const spawn = latest.includes('Start a test subagent') && result?.call_id !== 'call_spawn'
    const id = randomUUID()
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const event = (type: string, fields: object) => res.write('data: ' + JSON.stringify({ type, ...fields }) + '\n\n')
    const response = { id: 'resp_' + id, object: 'response', status: 'in_progress', output: [] }
    event('response.created', { response })
    let item
    if (ask || spawn) {
      const tool = { id: 'fc_' + id, type: 'function_call', status: 'in_progress',
        ...(spawn ? { namespace: 'collaboration' } : {}), name: ask ? 'request_user_input' : 'spawn_agent', call_id: ask ? 'call_choice' : 'call_spawn', arguments: '' }
      const args = JSON.stringify(ask ? { questions: [{ id: 'language', header: 'Language', question: 'Which language should we use?',
        options: [{ label: 'TypeScript (Recommended)', description: 'Typed example' }, { label: 'JavaScript', description: 'Plain example' }] }] }
        : { message: 'Reply with the words Child ready.', task_name: 'example', fork_turns: 'none' })
      event('response.output_item.added', { output_index: 0, item: tool })
      event('response.function_call_arguments.delta', { item_id: tool.id, output_index: 0, delta: args })
      event('response.function_call_arguments.done', { item_id: tool.id, output_index: 0, arguments: args })
      item = { ...tool, status: 'completed', arguments: args }
    } else {
      const message = { type: 'message', id: 'msg_' + id, role: 'assistant', status: 'in_progress', content: [] }
      event('response.output_item.added', { item: message, output_index: 0 })
      event('response.content_part.added', { item_id: message.id, output_index: 0, content_index: 0,
        part: { type: 'output_text', text: '', annotations: [] } })
      // Keep the stream open until Codex cancels it, including a new model request after steering.
      if (latest.includes('Hold this turn') || latest.includes('A steering message')) return
      const text = result?.call_id === 'call_choice' ? 'Answer received: ' + JSON.stringify(result.output)
        : latest.includes('Child ready') ? 'Child ready.' : 'Native reply.'
      event('response.output_text.delta', { item_id: message.id, output_index: 0, content_index: 0, delta: text })
      item = { ...message, status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }
    }
    event('response.output_item.done', { item, output_index: 0 })
    event('response.completed', { response: { ...response, status: 'completed', output: [item],
      usage: { input_tokens: 5, output_tokens: 2, total_tokens: 7 } } })
    res.end()
  })
}
