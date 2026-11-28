'use client';
import { useState, useRef, useCallback, useEffect } from 'react';
import { blankCampaign, type Campaign } from '@/lib/document';
import { api } from '@/lib/client';
import { canvasesFor, syncCanvases } from '@/lib/canvases';
import { syncLinkedCanvasText } from '@/lib/canvas-workspace';
import { reconcileEventContent } from '@/lib/event-content';
import { canPersistDesign } from '@/lib/workspace';
import { designCacheKey } from '@/lib/design-cache';
import { useReadCache } from '@/components/studio/read-cache';
export function useCampaign() {
  const cache = useReadCache();
  const [campaign, setCampaign] = useState(blankCampaign),
    [isNewDesign, setIsNewDesign] = useState(true),
    [tick, setTick] = useState(0),
    [status, setStatus] = useState('New design'),
    [dirty, setDirty] = useState(false),
    [available, setAvailable] = useState({ undo: false, redo: false });
  const current = useRef(campaign),
    history = useRef<Campaign[]>([]),
    future = useRef<Campaign[]>([]),
    dirtyRef = useRef(false),
    pending = useRef<Promise<Campaign> | null>(null),
    lastChange = useRef(0),
    changeVersion = useRef(0),
    session = useRef(0);
  const set = useCallback((c: Campaign) => {
    current.current = c;
    setCampaign(c);
  }, []);
  const syncHistory = useCallback(
    () =>
      setAvailable({
        undo: history.current.length > 0,
        redo: future.current.length > 0,
      }),
    [],
  );
  const change = useCallback(
    (
      update: Campaign | ((c: Campaign) => Campaign),
      checkpoint: boolean | 'force' = true,
    ) => {
      const value =
        typeof update === 'function' ? update(current.current) : update;
      if (value === current.current) return;
      // Navigation, draft typing and history restoration must not infer new
      // event facts from poster changes.
      const next = syncCanvases(
        checkpoint
          ? syncLinkedCanvasText(
              current.current,
              reconcileEventContent(current.current, value),
            )
          : value,
      );
      if (
        checkpoint &&
        (checkpoint === 'force' || Date.now() - lastChange.current > 600)
      ) {
        history.current = [
          ...history.current.slice(-59),
          structuredClone(current.current),
        ];
      }
      if (checkpoint) future.current = [];
      lastChange.current = Date.now();
      changeVersion.current++;
      set(next);
      const persistable = canPersistDesign(next);
      dirtyRef.current = persistable;
      setDirty(persistable);
      setStatus(persistable ? 'Unsaved changes' : 'New design');
      setTick((x) => x + 1);
      syncHistory();
    },
    [set, syncHistory],
  );
  const persist = useCallback(async (): Promise<Campaign> => {
    if (!dirtyRef.current || !canPersistDesign(current.current))
      return current.current;
    setStatus('Saving…');
    const snapshot = current.current,
      v = changeVersion.current,
      s = session.current;
    try {
      const result = await api<Campaign>(
        snapshot.revision === 0
          ? '/api/designs'
          : '/api/designs/' + snapshot.id,
        {
          method: snapshot.revision === 0 ? 'POST' : 'PUT',
          body: JSON.stringify(snapshot),
        },
      );
      cache.remember(designCacheKey(result.id), result);
      if (session.current !== s) return result;
      const next = {
        ...current.current,
        id: result.id,
        revision: result.revision,
        updatedAt: result.updatedAt,
      };
      set(next);
      dirtyRef.current = changeVersion.current !== v;
      setDirty(dirtyRef.current);
      setStatus(dirtyRef.current ? 'Unsaved changes' : 'All changes saved');
      if (dirtyRef.current) setTick((x) => x + 1);
      return next;
    } catch (e) {
      if (session.current === s)
        setStatus(e instanceof Error ? e.message : 'Could not save');
      throw e;
    }
  }, [set, cache]);
  const save = useCallback(async (): Promise<Campaign> => {
    while (pending.current) await pending.current;
    const job = persist();
    pending.current = job;
    try {
      return await job;
    } finally {
      if (pending.current === job) pending.current = null;
    }
  }, [persist]);
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => {
      void save().catch(() => {});
    }, 1200);
    return () => clearTimeout(timer);
  }, [tick, dirty, save]);
  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', unload);
    return () => window.removeEventListener('beforeunload', unload);
  }, []);
  const load = useCallback(
    (c: Campaign) => {
      if (c.revision > 0) cache.remember(designCacheKey(c.id), c);
      history.current = [];
      future.current = [];
      dirtyRef.current = false;
      session.current++;
      changeVersion.current++;
      lastChange.current = 0;
      setDirty(false);
      set(c);
      setIsNewDesign(c.revision === 0);
      setStatus(c.revision === 0 ? 'New design' : 'All changes saved');
      syncHistory();
    },
    [set, syncHistory, cache],
  );
  const revealDraft = useCallback(() => setIsNewDesign(false), []);
  const restoreHistory = useCallback(
    (snapshot: Campaign) => {
      const latest = current.current;
      const ids = new Set(canvasesFor(snapshot).map((canvas) => canvas.id));
      change(
        {
          ...snapshot,
          id: latest.id,
          revision: latest.revision,
          updatedAt: latest.updatedAt,
          composerDraft: latest.composerDraft,
          attachments: latest.attachments,
          imageComments: latest.imageComments,
          messages: latest.messages?.map((message) =>
            message.canvasIds
              ? {
                  ...message,
                  canvasIds: message.canvasIds.filter((id) => ids.has(id)),
                }
              : message,
          ),
        },
        false,
      );
      lastChange.current = 0;
    },
    [change],
  );
  const undo = useCallback(() => {
    const previous = history.current.pop();
    if (!previous) return;
    future.current.push(structuredClone(current.current));
    restoreHistory(previous);
  }, [restoreHistory]);
  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    history.current.push(structuredClone(current.current));
    restoreHistory(next);
  }, [restoreHistory]);
  return {
    campaign,
    // Typed drafts stay hidden until Send or the first navigation away.
    isNewDesign,
    revealDraft,
    getCurrent: () => current.current,
    getSession: () => session.current,
    change,
    load,
    save,
    undo,
    redo,
    canUndo: available.undo,
    canRedo: available.redo,
    status,
    dirty,
  };
}
