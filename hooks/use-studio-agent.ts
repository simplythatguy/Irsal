'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  StudioAgentSession,
  emptyStudioAgentSnapshot,
  type StudioAgentOptions,
  type StudioAgentSendOptions,
} from '@/lib/studio-agent-client';
import type { StudioMediaReviewEvidence } from '@/lib/studio-native-review';
import type { StudioToolResult } from '@/lib/studio-tools';
import { readStudioAgentRuns } from '@/lib/studio-agent-run-client';

export function useStudioAgent(options: StudioAgentOptions) {
  const [snapshot, setSnapshot] = useState(() =>
    emptyStudioAgentSnapshot(options.eventId),
  );
  const session = useRef<StudioAgentSession | null>(null);
  const historyScope = useRef<string | null>(null);
  const historyController = useRef<AbortController | null>(null);
  const [history, setHistory] = useState<{
    eventId: string | null;
    error: string | null;
    nextCursor: string | null;
  }>({ eventId: options.eventId, error: null, nextCursor: null });
  const loadRuns = useCallback(async (before?: string) => {
    const current = session.current;
    const eventId = historyScope.current;
    if (!current || !eventId || eventId === 'draft' || eventId === 'example')
      return;
    historyController.current?.abort();
    const controller = new AbortController();
    historyController.current = controller;
    try {
      const page = await readStudioAgentRuns(
        eventId,
        controller.signal,
        before,
      );
      if (
        controller.signal.aborted ||
        session.current !== current ||
        historyScope.current !== eventId
      )
        return;
      current.hydrate(page.entries);
      setHistory({ eventId, error: null, nextCursor: page.nextCursor });
    } catch (error) {
      if (
        !controller.signal.aborted &&
        session.current === current &&
        historyScope.current === eventId
      )
        setHistory((state) => ({
          eventId,
          nextCursor: state.eventId === eventId ? state.nextCursor : null,
          error:
            error instanceof Error
              ? error.message
              : 'Assistant history could not be loaded.',
        }));
    }
  }, []);
  // Update adapters after commit; never bind an in-flight turn to a newly selected Event.
  useEffect(() => {
    const boundOptions = {
      ...options,
      stopRun: async (eventId: string, runId: string, agentId?: string) => {
        // Explicit receiver: a detached fetch throws Illegal invocation in strict browsers.
        const response = await globalThis.fetch('/api/studio-agent/runs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            eventId,
            runId,
            ...(agentId ? { agentId } : {}),
          }),
        });
        if (!response.ok)
          throw new Error('The stopped run could not be recorded.');
      },
    };
    if (
      session.current?.matchesEvent(options.eventId) ||
      session.current?.adoptSavedEvent(options.eventId)
    ) {
      session.current.update(boundOptions);
      return;
    }
    session.current?.dispose();
    const next = new StudioAgentSession(boundOptions, setSnapshot);
    session.current = next;
    next.publish();
    // Event identity, not tab selection, controls lifetime.
  }, [options]);
  useEffect(() => {
    historyScope.current = options.eventId;
    void loadRuns();
    return () => historyController.current?.abort();
  }, [options.eventId, loadRuns]);
  useEffect(
    () => () => {
      session.current?.dispose();
      session.current = null;
    },
    [],
  );
  const send = useCallback(
    (text: string, sendOptions?: StudioAgentSendOptions) =>
      session.current?.send(text, sendOptions) ?? Promise.resolve(null),
    [],
  );
  const stop = useCallback(() => session.current?.stop(), []);
  const stopChild = useCallback(
    (id: string) => session.current?.stopChild(id),
    [],
  );
  const confirm = useCallback(
    (operationId: string, evidence?: StudioMediaReviewEvidence) =>
      session.current?.confirm(operationId, evidence),
    [],
  );
  const decline = useCallback(
    (operationId: string) => session.current?.decline(operationId),
    [],
  );
  const settle = useCallback(
    (operationId: string, result: StudioToolResult) =>
      session.current?.settle(operationId, result),
    [],
  );
  return {
    ...(snapshot.activity.eventId === options.eventId
      ? snapshot
      : emptyStudioAgentSnapshot(options.eventId)),
    send,
    stop,
    stopChild,
    runHistoryError: history.eventId === options.eventId ? history.error : null,
    runHistoryNextCursor:
      history.eventId === options.eventId ? history.nextCursor : null,
    loadRuns,
    confirm,
    decline,
    settle,
  };
}
