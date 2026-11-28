import { SessionImages } from './session-images.ts';

type PendingRead = {
  promise: Promise<unknown>;
  controller: AbortController;
  consumers: Set<symbol>;
};

type Entry = {
  value?: unknown;
  pending?: PendingRead;
  invalidated?: boolean;
};

/** Bounded, in-memory reads owned by one mounted, authenticated studio. */
export class ReadCache {
  readonly images = new SessionImages();
  private entries = new Map<string, Entry>();
  private pendingEntries = new Map<string, Entry>();
  // User work is session state, not an evictable server response. In particular,
  // losing an ambiguous send's request ID must never permit a fresh resend.
  private sessionState = new Map<string, unknown>();
  private stateObservers = new Map<string, Set<() => void>>();
  private sessionVersion = 0;
  private observers = new Map<
    string,
    Set<(change: 'saved' | 'invalidated' | 'cleared') => void>
  >();
  private limit: number;
  constructor(limit = 40) {
    this.limit = Math.max(1, limit);
  }

  peekState<T>(key: string): T | undefined {
    return this.sessionState.get(key) as T | undefined;
  }

  rememberState<T>(key: string, value: T) {
    const previous = this.sessionState.get(key);
    if (value === null || value === undefined) this.sessionState.delete(key);
    else this.sessionState.set(key, value);
    if (!Object.is(previous, this.sessionState.get(key)))
      this.stateObservers.get(key)?.forEach((changed) => changed());
    return value;
  }

  observeState(key: string, changed: () => void) {
    let observers = this.stateObservers.get(key);
    if (!observers) this.stateObservers.set(key, (observers = new Set()));
    observers.add(changed);
    return () => {
      observers.delete(changed);
      if (!observers.size) this.stateObservers.delete(key);
    };
  }

  peek<T>(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (entry) this.touch(key, entry);
    return entry?.value as T | undefined;
  }

  remember<T>(key: string, value: T) {
    this.invalidate(key, false);
    this.touch(key, { value });
    this.notify(key, 'saved');
    return value;
  }

  observe(
    key: string,
    changed: (change: 'saved' | 'invalidated' | 'cleared') => void,
  ) {
    let observers = this.observers.get(key);
    if (!observers) this.observers.set(key, (observers = new Set()));
    observers.add(changed);
    return () => {
      observers.delete(changed);
      if (!observers.size) this.observers.delete(key);
    };
  }

  private notify(key: string, change: 'saved' | 'invalidated' | 'cleared') {
    this.observers.get(key)?.forEach((changed) => changed(change));
  }

  invalidate(key: string, notify = true) {
    const entry = this.pendingEntries.get(key) ?? this.entries.get(key);
    if (entry) {
      entry.invalidated = true;
      entry.pending?.controller.abort();
    }
    this.entries.delete(key);
    this.pendingEntries.delete(key);
    if (notify) this.notify(key, 'invalidated');
  }

  invalidatePrefix(prefix: string, notify = true) {
    for (const key of new Set([
      ...this.entries.keys(),
      ...this.pendingEntries.keys(),
      ...this.observers.keys(),
    ]))
      if (key.startsWith(prefix)) this.invalidate(key, notify);
  }

  clear() {
    this.sessionVersion++;
    this.images.clear();
    this.sessionState.clear();
    for (const observers of this.stateObservers.values())
      observers.forEach((changed) => changed());
    for (const key of new Set([
      ...this.entries.keys(),
      ...this.pendingEntries.keys(),
      ...this.observers.keys(),
    ])) {
      this.invalidate(key, false);
      this.notify(key, 'cleared');
    }
  }

  read<T>(
    key: string,
    fetchValue: (signal: AbortSignal) => Promise<T>,
    refresh = false,
    signal?: AbortSignal,
  ): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    let entry = this.pendingEntries.get(key) ?? this.entries.get(key);
    if (entry?.pending)
      return this.subscribe<T>(key, entry, entry.pending, signal);
    if (!refresh && entry?.value !== undefined)
      return Promise.resolve(this.peek<T>(key)!);
    entry = { value: entry?.value };
    const current = entry;
    const sessionVersion = this.sessionVersion;
    const controller = new AbortController();
    this.pendingEntries.set(key, current);
    this.touch(key, current);
    const finish = () => {
      current.pending = undefined;
      if (this.pendingEntries.get(key) === current)
        this.pendingEntries.delete(key);
    };
    const changed = () => {
      if (sessionVersion === this.sessionVersion) {
        const newer = this.peek<T>(key);
        if (newer !== undefined) return newer;
      }
      throw new Error('This content changed. Try again.');
    };
    const request = new Promise<T>((resolve, reject) => {
      const abort = () => reject(controller.signal.reason);
      controller.signal.addEventListener('abort', abort, { once: true });
      void Promise.resolve()
        .then(() => {
          controller.signal.throwIfAborted();
          return fetchValue(controller.signal);
        })
        .then(resolve, reject)
        .finally(() => controller.signal.removeEventListener('abort', abort));
    });
    const pending: PendingRead = {
      controller,
      consumers: new Set(),
      promise: request.then(
        (value) => {
          finish();
          if (current.invalidated) return changed();
          controller.signal.throwIfAborted();
          // A save, deletion or newer read may have superseded this request.
          if (this.entries.get(key) === current) {
            current.value = value;
          }
          return this.peek<T>(key) ?? value;
        },
        (error: unknown) => {
          finish();
          if (current.invalidated) return changed();
          if (this.entries.get(key) === current && current.value === undefined)
            this.entries.delete(key);
          throw error;
        },
      ),
    };
    current.pending = pending;
    return this.subscribe<T>(key, current, pending, signal);
  }

  private subscribe<T>(
    key: string,
    entry: Entry,
    pending: PendingRead,
    signal?: AbortSignal,
  ): Promise<T> {
    // Unsignalled reads retain intent/prefetch ownership until they settle.
    const consumer = Symbol();
    pending.consumers.add(consumer);
    return new Promise<T>((resolve, reject) => {
      const release = () => {
        signal?.removeEventListener('abort', abort);
        if (!pending.consumers.delete(consumer)) return;
        if (!pending.consumers.size && entry.pending === pending) {
          entry.pending = undefined;
          if (this.pendingEntries.get(key) === entry)
            this.pendingEntries.delete(key);
          if (this.entries.get(key) === entry && entry.value === undefined)
            this.entries.delete(key);
          pending.controller.abort();
        }
      };
      const abort = () => {
        release();
        reject(signal?.reason);
      };
      signal?.addEventListener('abort', abort, { once: true });
      pending.promise.then(
        (value) => {
          release();
          resolve(value as T);
        },
        (error: unknown) => {
          release();
          reject(error);
        },
      );
    });
  }

  private touch(key: string, entry: Entry) {
    this.entries.delete(key);
    this.entries.set(key, entry);
    while (this.entries.size > this.limit)
      this.entries.delete(this.entries.keys().next().value!);
  }
}
