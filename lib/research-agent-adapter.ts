import { api } from './client.ts';
import {
  humanContactSchema,
  webSearchResultSchema,
  type StudioWebSearchResult,
} from './studio-research.ts';
import { studioToolSchemas, type StudioCommand } from './studio-tools.ts';
import {
  nativeFailure,
  nativeResult,
  nativeScope,
  reviewNative,
  sameNativeValue,
  type NativeOptions,
  type StudioWorkspaceContext,
} from './studio-workspace-native.ts';

export type ResearchAdapterContext = StudioWorkspaceContext & {
  openPhone: (uri: string) => void;
};

class CallUnavailable extends Error {}

function sourceLink(source: StudioWebSearchResult['sources'][number]) {
  const title = source.title
    .replace(/[<>]/g, '')
    .replace(/[\\[\]]/g, '\\$&')
    .replace(/\s+/g, ' ');
  const url = new URL(source.url).href
    .replaceAll('(', '%28')
    .replaceAll(')', '%29');
  return `[${title}](${url})`;
}

function researchResult(result: StudioWebSearchResult) {
  let summary = 'Web research completed.';
  for (const source of result.sources.slice(0, 3)) {
    const next = summary + '\n' + sourceLink(source);
    if (JSON.stringify(next).length <= 2500) summary = next;
  }
  const data = { ...result, text: result.text.slice(0, 4000) };
  const excess =
    JSON.stringify({ status: 'completed', summary, data }).length - 15000;
  if (excess > 0)
    data.text = data.text.slice(0, Math.max(0, data.text.length - excess));
  return nativeResult('completed', summary, data);
}

async function readContact(
  command: StudioCommand,
  options: NativeOptions,
  context: ResearchAdapterContext,
) {
  nativeScope(command, options, context);
  const result = await api<unknown>(
    '/api/voice/handoff?eventId=' + encodeURIComponent(command.eventId),
    { signal: options.signal },
  );
  nativeScope(command, options, context);
  return humanContactSchema.parse(result);
}

export async function executeResearchCommand(
  command: StudioCommand,
  options: NativeOptions,
  context: ResearchAdapterContext,
) {
  try {
    if (command.tool !== 'search_web' && command.tool !== 'call_human')
      return nativeResult(
        'unavailable',
        'This adapter handles public research and configured human calls only.',
      );
    if (command.tool === 'search_web') {
      const { query } = studioToolSchemas.search_web.parse(command.args);
      return await reviewNative(command, options, context, async () => ({
        summary: 'Search public web sources for this event.',
        apply: async () => {
          try {
            nativeScope(command, options, context);
            const result = webSearchResultSchema.parse(
              await api<unknown>('/api/studio-agent/search', {
                method: 'POST',
                signal: options.signal,
                body: JSON.stringify({
                  eventId: command.eventId,
                  revision: command.revision,
                  userMessageId: command.userMessageId,
                  query,
                }),
              }),
            );
            nativeScope(command, options, context);
            return researchResult(result);
          } catch (cause) {
            return nativeFailure(cause, options);
          }
        },
      }));
    }
    studioToolSchemas.call_human.parse(command.args);
    return await reviewNative(command, options, context, async () => {
      const contact = await readContact(command, options, context);
      if (!contact.available) throw new CallUnavailable(contact.reason);
      return {
        summary: `Open the device's calling app for ${JSON.stringify(contact.name)} at ${contact.phone}. This requests a call; connection is not verified.`,
        check: async () => {
          sameNativeValue(
            contact,
            await readContact(command, options, context),
          );
        },
        apply: async () => {
          nativeScope(command, options, context);
          context.openPhone('tel:' + contact.phone);
          return nativeResult(
            'completed',
            `Opening the calling app was requested for ${JSON.stringify(contact.name)} at ${contact.phone}.`,
          );
        },
      };
    });
  } catch (cause) {
    if (cause instanceof CallUnavailable)
      return nativeResult('unavailable', cause.message);
    return nativeFailure(cause, options);
  }
}
