'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import type { WorkspaceIndex } from '@/lib/workspace';
import type { Campaign, CampaignGroup } from '@/lib/document';
import { useReadCache } from '@/components/studio/read-cache';
import { designCacheKey } from '@/lib/design-cache';
import { invalidateEventConversation } from '@/lib/event-conversation-client';

export function useWorkspace(designId: string, revision: number) {
  const cache = useReadCache();
  const knownDesigns = useRef(new Map<string, number>());
  const lastRead = useRef({ at: 0, version: -1 });
  const [index, setIndex] = useState<WorkspaceIndex>({
    campaigns: [],
    designs: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const generation = useRef(0);
  const reading = useRef(false);
  const refresh = useCallback(() => {
    // A refresh after a write must not join a snapshot requested before it.
    cache.invalidate('/api/workspace');
    setVersion((v) => v + 1);
  }, [cache]);
  useEffect(
    () =>
      // Any write may invalidate the index; a superseded read is not an error.
      cache.observe('/api/workspace', (change) => {
        if (change !== 'invalidated' || reading.current) return;
        generation.current++;
        setVersion((v) => v + 1);
      }),
    [cache],
  );
  useEffect(() => {
    let nextEnd: number | undefined;
    for (const row of index.designs) {
      if (
        row.archived ||
        row.lifecycle?.settlement !== 'auto' ||
        !row.lifecycle.endsAt
      )
        continue;
      const at = Date.parse(row.lifecycle.endsAt);
      if (
        Number.isFinite(at) &&
        at > Date.now() &&
        (nextEnd === undefined || at < nextEnd)
      )
        nextEnd = at;
    }
    if (nextEnd === undefined) return;
    // A read refresh computes settlement without rewriting history or revisions.
    const timer = window.setTimeout(
      refresh,
      Math.min(2147483647, Math.max(1, nextEnd - Date.now() + 20)),
    );
    return () => window.clearTimeout(timer);
  }, [index.designs, refresh]);
  useEffect(() => {
    const revalidate = () => {
      if (!document.hidden && Date.now() - lastRead.current.at >= 30000)
        refresh();
    };
    window.addEventListener('online', revalidate);
    window.addEventListener('focus', revalidate);
    document.addEventListener('visibilitychange', revalidate);
    return () => {
      window.removeEventListener('online', revalidate);
      window.removeEventListener('focus', revalidate);
      document.removeEventListener('visibilitychange', revalidate);
    };
  }, [refresh]);
  const rememberCampaign = useCallback((group: CampaignGroup) => {
    setIndex((current) => ({
      ...current,
      campaigns: [
        group,
        ...current.campaigns.filter((item) => item.id !== group.id),
      ],
    }));
  }, []);
  const renameCampaign = useCallback(
    async (group: CampaignGroup, name: string) => {
      const saved = await api<CampaignGroup>(
        '/api/campaign-groups/' + encodeURIComponent(group.id),
        {
          method: 'PUT',
          body: JSON.stringify({ ...group, name }),
        },
      );
      rememberCampaign(saved);
      return saved;
    },
    [rememberCampaign],
  );
  useEffect(() => {
    // Opening an indexed revision does not change the workspace. Revalidate
    // after writes, explicit refreshes, reconnects, or 30 seconds of staleness.
    if (
      lastRead.current.version === version &&
      Date.now() - lastRead.current.at < 30000 &&
      (knownDesigns.current.get(designId) ?? 0) >= revision
    )
      return;
    if (
      lastRead.current.at > 0 &&
      (knownDesigns.current.get(designId) ?? 0) < revision
    ) {
      // This read already supersedes the stale snapshot.
      reading.current = true;
      cache.invalidate('/api/workspace');
      reading.current = false;
    }
    let live = true;
    const read = generation.current;
    const controller = new AbortController();
    void cache
      .read(
        '/api/workspace',
        (sharedSignal) =>
          api<WorkspaceIndex>('/api/workspace', { signal: sharedSignal }),
        true,
        controller.signal,
      )
      .then((value) => {
        if (live && read === generation.current) {
          const ids = new Map(
            value.designs.map((row) => [row.id, row.revision]),
          );
          for (const id of knownDesigns.current.keys())
            if (!ids.has(id)) {
              cache.invalidate(designCacheKey(id));
              invalidateEventConversation(cache, id);
            }
          // Known newer revisions must not reopen an old prefetched design.
          for (const row of value.designs) {
            const key = designCacheKey(row.id);
            const cached = cache.peek<Campaign>(key);
            const previousRevision = knownDesigns.current.get(row.id);
            if (
              cached
                ? cached.revision < row.revision
                : previousRevision !== undefined &&
                  previousRevision < row.revision
            )
              cache.invalidate(key);
          }
          knownDesigns.current = ids;
          lastRead.current = { at: Date.now(), version };
          setIndex(value);
          setError('');
          setLoading(false);
        }
      })
      .catch((e) => {
        if (live && read === generation.current) setError(e.message);
      })
      .finally(() => {
        if (live && read === generation.current) setLoading(false);
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [designId, revision, version, cache]);
  return {
    index,
    loading,
    error,
    refresh,
    rememberCampaign,
    renameCampaign,
  };
}
