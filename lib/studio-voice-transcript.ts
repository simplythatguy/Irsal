import { z } from 'zod';
import type { DesignMessage } from './document.ts';

const transcriptFields = {
  event_id: z.string().min(1).max(512),
  delta: z.string().max(10000),
  start_ms: z.number().nonnegative(),
  end_ms: z.number().nonnegative(),
};
export const studioLiveEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('session.started') }),
  z.object({ type: z.literal('session.closed') }),
  z.object({ type: z.literal('session.input_transcript.delta'), ...transcriptFields }),
  z.object({ type: z.literal('session.output_transcript.delta'), ...transcriptFields }),
  z.object({
    type: z.literal('session.delegation.created'),
    offset_ms: z.number().nonnegative(),
    delegation: z.object({ id: z.string().min(1).max(256), target: z.literal('client') }),
  }),
  z.object({ type: z.literal('session.input_audio.muted'), client_event_id: z.string().optional() }),
  z.object({ type: z.literal('session.input_audio.unmuted'), client_event_id: z.string().optional() }),
  z.object({ type: z.literal('error'), error: z.object({ message: z.string().optional(), code: z.string().nullable().optional(), client_event_id: z.string().optional() }) }),
]);
export type StudioLiveEvent = z.infer<typeof studioLiveEventSchema>;
type TranscriptEvent = Extract<StudioLiveEvent, { delta: string }>;
export type VoiceTranscriptBlock = {
  message: DesignMessage;
  start: number;
  end: number;
  receivedAt: number;
  sealed: boolean;
  fragments: { start: number; end: number; text: string; order: number }[];
};

export class StudioVoiceTranscript {
  readonly blocks: VoiceTranscriptBlock[] = [];
  private events = new Set<string>();
  private order = 0;

  add(event: TranscriptEvent, now: number, retain = true, separate = false) {
    if (event.end_ms < event.start_ms || this.events.has(event.event_id)) return null;
    if (this.events.size >= 4096 || this.blocks.length >= 200)
      throw new Error('This voice session is full. Start voice again to continue.');
    this.events.add(event.event_id);
    if (!retain) return null;
    const role = event.type === 'session.input_transcript.delta' ? 'user' : 'assistant';
    let block = separate ? undefined : this.blocks.findLast(value => !value.sealed && value.message.role === role && event.start_ms <= value.end + 1200 && event.end_ms >= value.start - 1200);
    if (!block) {
      block = {
        message: { id: crypto.randomUUID(), role, text: '', source: 'voice', createdAt: new Date(now).toISOString() },
        start: event.start_ms,
        end: event.end_ms,
        receivedAt: now,
        sealed: false,
        fragments: [],
      };
      this.blocks.push(block);
    }
    if (block.fragments.some(fragment => fragment.start === event.start_ms && fragment.end === event.end_ms && fragment.text === event.delta)) return null;
    block.fragments.push({ start: event.start_ms, end: event.end_ms, text: event.delta, order: this.order++ });
    block.fragments.sort((a, b) => a.start - b.start || a.end - b.end || a.order - b.order);
    block.message.text = block.fragments.map(fragment => fragment.text).join('');
    block.start = Math.min(block.start, event.start_ms);
    block.end = Math.max(block.end, event.end_ms);
    block.receivedAt = now;
    if (block.message.text.length > 10000) {
      block.sealed = true;
      throw new Error('That spoken turn was too long. Please say it in shorter parts.');
    }
    return block;
  }

  /** Replace an unsealed turn with a provider's complete re-transcription. */
  revise(block: VoiceTranscriptBlock, text: string, offset: number, now: number) {
    if (block.sealed || text.length > 10000) return null;
    // The revision covers the whole turn, so a delegation issued during the
    // earlier partial item captures the complete re-transcribed request.
    block.fragments = [{ start: block.start, end: block.start, text, order: this.order++ }];
    block.message.text = text;
    block.end = Math.max(block.end, offset);
    block.receivedAt = now;
    return block;
  }

  source(offset: number) {
    return this.blocks.findLast(block => block.message.role === 'user' && block.start <= offset + 250 && block.end >= offset - 2500 && block.message.text.trim());
  }

  capture(block: VoiceTranscriptBlock, offset: number) {
    const fragments = block.fragments.filter(fragment => fragment.end <= offset + 250);
    if (!fragments.length) return null;
    const text = fragments.map(fragment => fragment.text).join('');
    if (text === block.message.text) return block;
    const captured: VoiceTranscriptBlock = {
      ...block,
      message: { ...block.message, id: block.sealed ? crypto.randomUUID() : block.message.id, text },
      end: Math.max(...fragments.map(fragment => fragment.end)),
      fragments,
      sealed: true,
    };
    if (block.sealed) this.blocks.push(captured);
    else {
      const tail = block.fragments.filter(fragment => fragment.end > offset + 250);
      const index = this.blocks.indexOf(block);
      this.blocks.splice(index, 1, captured);
      if (tail.length) this.blocks.push({
        ...block,
        message: { ...block.message, id: crypto.randomUUID(), text: tail.map(fragment => fragment.text).join('') },
        start: Math.min(...tail.map(fragment => fragment.start)),
        fragments: tail,
      });
    }
    return captured;
  }

  latest() {
    return {
      user: this.blocks.findLast(block => block.message.role === 'user')?.message.text ?? '',
      assistant: this.blocks.findLast(block => block.message.role === 'assistant')?.message.text ?? '',
    };
  }
}

const speechWords = (text: string) => text.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}\s']/gu, ' ').split(/\s+/).filter(Boolean);
/**
 * Realtime VAD can split one hesitant sentence into several committed items,
 * and xAI re-transcribes the earlier audio inside the later item. A later
 * transcript that starts with the earlier words (allowing ASR punctuation and
 * small wording drift) replaces it instead of repeating it.
 */
export function studioVoiceExtends(previous: string, next: string) {
  const before = speechWords(previous).slice(0, 400), after = speechWords(next).slice(0, before.length + 4);
  if (!before.length || after.length < before.length) return false;
  // Longest common subsequence of the earlier words and the later prefix.
  let row = Array.from({ length: after.length + 1 }, () => 0);
  for (const word of before) {
    const next = [0];
    for (let index = 0; index < after.length; index++)
      next.push(word === after[index] ? row[index] + 1 : Math.max(row[index + 1], next[index]));
    row = next;
  }
  return row[after.length] / before.length >= 0.8;
}

export function studioVoiceContextChunks(content: string) {
  const chunks: string[] = [];
  let chunk = '';
  let bytes = 0;
  const encoder = new TextEncoder();
  if (encoder.encode(content).length > 16000) throw new Error('Voice context exceeds its conversation limit. Continue in Chat.');
  // UTF-8 bytes bound tokens even for non-English text and arbitrary reference data.
  for (const character of content) {
    const size = utf8Size(character);
    if (bytes + size > 450) {
      chunks.push(chunk);
      chunk = '';
      bytes = 0;
    }
    chunk += character;
    bytes += size;
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}

function utf8Size(character: string) {
  const code = character.codePointAt(0)!;
  return code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
}

/** Truncate only between Unicode code points, within the Live byte budget. */
export function studioVoiceText(content: string, maxBytes: number) {
  let bytes = 0;
  let end = 0;
  for (const character of content) {
    bytes += utf8Size(character);
    if (bytes > maxBytes) return content.slice(0, end);
    end += character.length;
  }
  return content;
}
