import { z } from 'zod';

export const studioGrokToolsSchema = z.array(z.object({}).catchall(z.unknown())).max(64);
const toolIdentitySchema = z.object({
  type: z.string(),
  name: z.string().max(128).optional(),
  function: z.object({ name: z.string().max(128) }).optional(),
});
const callSchema = z.object({
  call_id: z.string().min(1).max(256),
  name: z.string().min(1).max(128),
  arguments: z.string().max(24000).optional(),
});
const itemEventSchema = z.object({
  type: z.enum(['response.output_item.added', 'response.output_item.done', 'conversation.item.added', 'conversation.item.created']),
  item: z.discriminatedUnion('type', [
    callSchema.extend({ type: z.literal('function_call') }),
    z.object({ type: z.literal('function_call_output'), call_id: z.string().min(1).max(256), output: z.string().max(24000) }),
  ]),
});
const argumentsEventSchema = callSchema.extend({ type: z.literal('response.function_call_arguments.done') });
const resultSchema = z.object({
  status: z.string().max(64).optional(),
  success: z.boolean().optional(),
  connected: z.boolean().optional(),
  summary: z.string().max(10000).optional(),
  text: z.string().max(10000).optional(),
  sources: z.array(z.object({ title: z.string().max(1000).optional(), url: z.string().max(3000) })).max(30).optional(),
});
type ToolKind = 'search' | 'transfer';
type ObservedCall = { kind: ToolKind; stage: 'arguments' | 'requested' | 'unconfirmed' | 'complete' };
export function studioGrokToolName(tool: unknown) {
  const parsed = toolIdentitySchema.safeParse(tool);
  return parsed.success ? parsed.data.function?.name ?? parsed.data.name ?? parsed.data.type : null;
}
const markdownText = (text: string, limit: number) => text.replace(/\p{Cc}/gu, ' ').trim().slice(0, limit).replace(/[\\`*_{}[\]()<>#!|~]/g, '\\$&');
function parseJson(raw: string) {
  if (raw.length > 24000) return null;
  try { const value: unknown = JSON.parse(raw); return value; } catch { return null; }
}
function sourceLink(source: NonNullable<z.infer<typeof resultSchema>['sources']>[number]) {
  try {
    const url = new URL(source.url);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.href.length > 800 || /\p{Cc}/u.test(source.url)) return null;
    const href = url.href.replace(/[()<>[\]\\`]/g, character => '%' + character.charCodeAt(0).toString(16).toUpperCase());
    return `[${markdownText(source.title || url.hostname, 120)}](${href})`;
  } catch { return null; }
}

/** Observes advertised provider tools. It never executes tools or supplies model context. */
export class StudioGrokActivity {
  private tools = new Map<string, ToolKind>();
  private calls = new Map<string, ObservedCall>();
  configure(tools: z.infer<typeof studioGrokToolsSchema>) {
    this.tools.clear();
    for (const candidate of tools) {
      const parsed = toolIdentitySchema.safeParse(candidate);
      if (!parsed.success) continue;
      const tool = parsed.data;
      const name = tool.function?.name ?? tool.name ?? tool.type;
      if (name === 'web_search') this.tools.set(name, 'search');
      if (tool.type === 'function' && ['transfer_call', 'transfer_to_human'].includes(name)) this.tools.set(name, 'transfer');
    }
  }
  hasTool(name: string) { return this.tools.has(name); }
  observe(event: unknown): string[] {
    const argumentsEvent = argumentsEventSchema.safeParse(event);
    if (argumentsEvent.success) return this.request(argumentsEvent.data);
    const itemEvent = itemEventSchema.safeParse(event);
    if (!itemEvent.success) return [];
    const { item } = itemEvent.data;
    if (item.type === 'function_call') return this.request(item, itemEvent.data.type === 'response.output_item.done');
    const call = this.calls.get(item.call_id);
    if (!call || call.stage === 'complete') return [];
    const prefix = call.stage === 'arguments' ? [call.kind === 'transfer' ? 'Human transfer requested.' : 'Web search requested.'] : [];
    const parsed = resultSchema.safeParse(parseJson(item.output));
    const result = parsed.success ? parsed.data : null;
    if (result?.status === 'result_received') { call.stage = 'complete'; return []; }
    if (['queued', 'in_progress'].includes(result?.status ?? '')) return [];
    const failed = result?.success === false || ['failed', 'error', 'rejected', 'cancelled'].includes(result?.status ?? '');
    const completed = call.kind === 'transfer'
      ? result?.connected === true || result?.status === 'connected'
      : result?.success === true || ['completed', 'success', 'succeeded'].includes(result?.status ?? '');
    if (!failed && !completed && call.stage === 'unconfirmed') return [];
    call.stage = failed || completed ? 'complete' : 'unconfirmed';
    if (call.kind === 'transfer') {
      if (failed) return [...prefix, 'Human transfer failed.'];
      if (completed) return [...prefix, 'Human transfer reported connected.'];
      return [...prefix, 'Human transfer result received. Connection is unconfirmed.'];
    }
    if (failed) return [...prefix, 'Web search failed.'];
    const sources = [...new Set(result?.sources?.map(sourceLink).filter(link => link !== null) ?? [])].slice(0, 6);
    const summary = markdownText(result?.summary ?? result?.text ?? '', 1200);
    const heading = completed ? 'Web search completed.' : 'Web search result received. Completion is unconfirmed.';
    return [...prefix, [heading, summary, sources.length ? 'Sources:\n' + sources.map(link => '- ' + link).join('\n') : ''].filter(Boolean).join('\n\n')];
  }
  private request(call: z.infer<typeof callSchema>, argumentsReady = true) {
    const kind = this.tools.get(call.name);
    if (!kind) return [];
    let observed = this.calls.get(call.call_id);
    if (!observed) {
      if (this.calls.size >= 200) return [];
      observed = { kind, stage: 'arguments' };
      this.calls.set(call.call_id, observed);
    }
    if (!argumentsReady || observed.stage !== 'arguments' || observed.kind !== kind) return [];
    observed.stage = 'requested';
    // Bridged calls run the organizer's spoken request, never the model's
    // query argument, so the argument is not shown as if it ran.
    return [kind === 'transfer' ? 'Human transfer requested.' : 'Web search requested.'];
  }
}
