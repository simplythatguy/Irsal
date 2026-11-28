import type { ReadCache } from './read-cache.ts';
import {
  mergeStoredEventMessages,
  type StoredEventMessage,
} from './event-conversation.ts';
import {
  canReadEventConversation,
  eventConversationKey,
  readEventConversationPage,
} from './event-conversation-client.ts';

export type EventConversationState = {
  messages: StoredEventMessage[];
  nextCursor: string | null;
  loaded: boolean;
  loading: 'latest' | 'older' | null;
  error: string;
};

/** One mounted Event + revision scope. The shared ReadCache belongs to the
 * authenticated Studio. Never remember history in unscoped module/session state.
 */
export class EventConversationHistory {
  readonly cache: ReadCache;
  readonly eventId: string;
  readonly revision: number;
  private state: EventConversationState;
  private listeners = new Set<() => void>();
  private version = 0;
  private pending = false;
  private request: AbortController | null = null;
  private failedRead: 'latest' | 'older' | null = null;
  private beforeChange: (() => void) | undefined;
  observeChanges(callback: () => void) {
    this.beforeChange = callback;
    return () => {
      this.beforeChange = undefined;
    };
  }

  constructor(
    cache: ReadCache,
    eventId: string,
    revision: number,
    previous?: EventConversationHistory,
  ) {
    this.cache = cache;
    this.eventId = eventId;
    this.revision = revision;
    const prior =
      previous?.cache === cache && previous.eventId === eventId
        ? previous.snapshot()
        : undefined;
    const cached = cache.peek<
      import('./event-conversation.ts').EventConversationPage
    >(eventConversationKey(eventId, revision));
    this.state = {
      messages: mergeStoredEventMessages(
        prior?.messages ?? [],
        cached?.messages ?? [],
      ),
      nextCursor: cached ? cached.nextCursor : (prior?.nextCursor ?? null),
      loaded: !!cached || !!prior?.loaded,
      loading: null,
      error: '',
    };
  }

  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private update(patch: Partial<EventConversationState>) {
    this.beforeChange?.();
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }
  cancel() {
    this.version++;
    this.pending = false;
    this.request?.abort();
    this.request = null;
  }
  retry(visibleIds: ReadonlySet<string> = new Set()) {
    return this.failedRead === 'older'
      ? this.loadOlder(visibleIds)
      : this.loadLatest(true);
  }

  async loadLatest(refresh = false) {
    if (this.pending || !canReadEventConversation(this.eventId)) return;
    this.pending = true;
    this.failedRead = null;
    const version = ++this.version;
    const controller = new AbortController();
    this.request = controller;
    this.update({ loading: 'latest', error: '' });
    try {
      const page = await readEventConversationPage(
        this.cache,
        this.eventId,
        this.revision,
        null,
        refresh,
        controller.signal,
      );
      if (version !== this.version) return;
      // An arbitrary number of remote turns could have arrived between visits.
      // Restart traversal at the latest page so a gap is never made unreachable;
      // already displayed rows remain, ordered by immutable database position.
      this.update({
        messages: mergeStoredEventMessages(this.state.messages, page.messages),
        nextCursor: page.nextCursor,
        loaded: true,
        loading: null,
      });
    } catch (error) {
      if (version === this.version) {
        this.failedRead = 'latest';
        this.update({ loading: null, error: (error as Error).message });
      }
    } finally {
      if (version === this.version) this.pending = false;
      if (this.request === controller) this.request = null;
    }
  }

  async loadOlder(visibleIds: ReadonlySet<string> = new Set()) {
    if (this.pending || !this.state.nextCursor) return;
    this.pending = true;
    this.failedRead = null;
    const version = ++this.version;
    const controller = new AbortController();
    this.request = controller;
    this.update({ loading: 'older', error: '' });
    try {
      // The local payload can already display 100 turns while a page holds 50.
      // Skip up to two entirely overlapping pages in one user action.
      for (let attempt = 0; attempt < 3 && this.state.nextCursor; attempt++) {
        const page = await readEventConversationPage(
          this.cache,
          this.eventId,
          this.revision,
          this.state.nextCursor,
          false,
          controller.signal,
        );
        if (version !== this.version) return;
        const known = new Set([
          ...this.state.messages.map((message) => message.id),
          ...visibleIds,
        ]);
        this.update({
          messages: mergeStoredEventMessages(
            this.state.messages,
            page.messages,
          ),
          nextCursor: page.nextCursor,
        });
        if (page.messages.some((message) => !known.has(message.id))) break;
      }
      if (version === this.version) this.update({ loading: null });
    } catch (error) {
      if (version === this.version) {
        this.failedRead = 'older';
        this.update({ loading: null, error: (error as Error).message });
      }
    } finally {
      if (version === this.version) this.pending = false;
      if (this.request === controller) this.request = null;
    }
  }
}
