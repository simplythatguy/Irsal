export type SessionImageSnapshot = Readonly<{
  status: 'idle' | 'loading' | 'ready' | 'error';
  url?: string;
  retrying?: boolean;
}>;

const emptyImage: SessionImageSnapshot = { status: 'idle' };

type Entry = {
  users: number;
  bytes: number;
  snapshot: SessionImageSnapshot;
  decodingUrl?: string;
  pending?: Promise<void>;
  controller: AbortController;
};

export const isPrivateImage = (source?: string) =>
  !!source && /^\/api\/assets\/[a-f0-9-]{36}$/.test(source);

/** Decoded source bytes stay in one authenticated Studio, never browser storage. */
export class SessionImages {
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private bytes = 0;
  private limit: number;
  private byteLimit: number;
  constructor(limit = 24, byteLimit = 64 * 1024 * 1024) {
    this.limit = limit;
    this.byteLimit = byteLimit;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  peek(source: string) {
    return this.snapshot(source).url;
  }

  snapshot(source: string): SessionImageSnapshot {
    return this.entries.get(source)?.snapshot ?? emptyImage;
  }

  retain(source: string) {
    if (!isPrivateImage(source)) return () => {};
    const entry = this.entry(source);
    entry.users++;
    void this.load(source, entry);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      entry.users--;
      this.trim();
    };
  }

  prefetch(source: string) {
    if (!isPrivateImage(source)) return Promise.resolve();
    const entry = this.entry(source);
    const pending = this.load(source, entry);
    this.trim();
    return pending;
  }

  /** Retry only an existing, displayed read. Stale/released callers cannot warm a new scope. */
  retry(source: string) {
    const entry = this.entries.get(source);
    if (!entry?.users) return Promise.resolve();
    return this.load(source, entry, true);
  }

  clear() {
    for (const [source, entry] of this.entries) this.drop(source, entry);
    this.emit();
  }

  private entry(source: string) {
    let entry = this.entries.get(source);
    if (!entry)
      entry = {
        users: 0,
        bytes: 0,
        snapshot: emptyImage,
        controller: new AbortController(),
      };
    this.entries.delete(source);
    this.entries.set(source, entry);
    return entry;
  }

  private load(source: string, entry: Entry, retry = false): Promise<void> {
    // Known pixels remain usable; failed speculative/retained reads wait for an
    // explicit retry instead of submitting again when another preview mounts.
    if (entry.snapshot.url || (!retry && entry.snapshot.status === 'error'))
      return Promise.resolve();
    if (entry.pending) return entry.pending;
    const controller = new AbortController();
    entry.controller = controller;
    entry.snapshot = { status: 'loading', retrying: retry };
    const timer = setTimeout(() => controller.abort(), 120000);
    entry.pending = Promise.resolve()
      .then(() => {
        if (controller.signal.aborted || this.entries.get(source) !== entry)
          throw new Error('Image read released.');
        return fetch(source, {
          method: 'GET',
          priority: entry.users ? 'high' : 'low',
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        });
      })
      .then(async (response) => {
        if (!response.ok) throw new Error('Image unavailable.');
        const blob = await response.blob();
        if (this.entries.get(source) !== entry) return;
        if (controller.signal.aborted) throw new Error('Image read aborted.');
        const url = URL.createObjectURL(blob);
        entry.decodingUrl = url;
        try {
          // Publish a complete, decoded frame. In particular, sharing previews
          // must not expose a JPEG's top-to-bottom progressive network paint.
          if (typeof Image !== 'undefined') {
            const image = new Image();
            const abort = () => {
              image.src = '';
            };
            controller.signal.addEventListener('abort', abort, {
              once: true,
            });
            try {
              image.src = url;
              await image.decode();
            } finally {
              controller.signal.removeEventListener('abort', abort);
            }
          }
          if (this.entries.get(source) !== entry) {
            this.revokeDecoding(entry);
            return;
          }
          if (controller.signal.aborted) throw new Error('Image read aborted.');
        } catch (error) {
          this.revokeDecoding(entry);
          throw error;
        }
        entry.decodingUrl = undefined;
        entry.snapshot = { status: 'ready', url };
        entry.bytes = blob.size;
        this.bytes += blob.size;
      })
      .catch(() => {
        if (this.entries.get(source) === entry)
          entry.snapshot = { status: 'error' };
      })
      .finally(() => {
        clearTimeout(timer);
        entry.pending = undefined;
        if (this.entries.get(source) === entry) {
          this.trim();
          this.emit();
        }
      });
    this.emit();
    return entry.pending;
  }

  private trim() {
    for (const [source, entry] of this.entries) {
      if (this.entries.size <= this.limit && this.bytes <= this.byteLimit)
        break;
      // Never revoke a source still displayed by a poster or gallery tile.
      if (entry.users === 0) this.drop(source, entry);
    }
  }

  private drop(source: string, entry: Entry) {
    entry.controller.abort();
    this.revokeDecoding(entry);
    if (entry.snapshot.url) URL.revokeObjectURL(entry.snapshot.url);
    this.bytes -= entry.bytes;
    this.entries.delete(source);
  }

  private revokeDecoding(entry: Entry) {
    if (!entry.decodingUrl) return;
    URL.revokeObjectURL(entry.decodingUrl);
    entry.decodingUrl = undefined;
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}
