'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import type { ImageAttachment } from '@/lib/image-attachments';
import type {
  StudioVoiceAgent,
  StudioVoiceConnection,
} from '@/lib/studio-agent-voice';
import { emptyStudioVoiceSnapshot } from '@/lib/studio-voice-snapshot';

export type UseStudioVoiceOptions = {
  eventId: string | null;
  getSession: () => number;
  isEligible: () => boolean;
  agent: StudioVoiceAgent;
  onClose?: () => void;
};
// Native fetch requires its global receiver; a detached call throws Illegal
// invocation in strict browsers. Keep referencing the ambient fetch binding so
// tests can inject their transport, but always invoke it with an explicit
// receiver.
const scopedFetch: typeof fetch = (input, init) =>
  Reflect.apply(fetch, globalThis, [input, init]) as Promise<Response>;

type VoiceRuntime = typeof import('@/lib/studio-agent-voice');
let voiceRuntime: VoiceRuntime | undefined;
let voiceRuntimeLoad: Promise<VoiceRuntime> | undefined;
// The connection stack stays out of Studio startup; it loads once voice is
// available, so the microphone action normally starts without waiting for code.
function loadVoiceRuntime() {
  return (voiceRuntimeLoad ??= import('@/lib/studio-agent-voice').then(
    (runtime) => (voiceRuntime = runtime),
    (error: unknown) => {
      voiceRuntimeLoad = undefined;
      throw error;
    },
  ));
}
export function useStudioVoice(options: UseStudioVoiceOptions) {
  const sessionId = options.getSession();
  const eligible = options.isEligible();
  const [snapshot, setSnapshot] = useState(emptyStudioVoiceSnapshot);
  const [availability, setAvailability] = useState<{
    available: boolean | null;
    reason: string | null;
    assistantAvailable: boolean | null;
    assistantUnavailableReason: string | null;
    provider: 'grok' | 'live' | null;
  }>({
    available: null,
    reason: null,
    assistantAvailable: null,
    assistantUnavailableReason: null,
    provider: null,
  });
  const connection = useRef<StudioVoiceConnection | null>(null);
  const level = useRef(0);
  const levelListeners = useRef(new Set<() => void>());
  const getLevel = useCallback(() => level.current, []);
  const subscribeLevel = useCallback((listener: () => void) => {
    levelListeners.current.add(listener);
    return () => { levelListeners.current.delete(listener); };
  }, []);
  const onLevel = useCallback((value: number) => {
    if (level.current === value) return;
    level.current = value;
    for (const listener of levelListeners.current) listener();
  }, []);
  const latest = useRef({ ...options, sessionId });
  useEffect(() => {
    latest.current = { ...options, sessionId };
    const current = connection.current;
    if (!current) return;
    // Check lifetime before rebinding the dispatcher: separate blank Events
    // share `draft`, but never the native useCampaign session identity. Archive
    // can revoke voice without changing either identity.
    if (
      options.eventId &&
      (current.matchesEvent(options.eventId) ||
        current.adoptSavedEvent(options.eventId))
    ) {
      current.updateAgent(options.agent);
      return;
    }
    current.close();
    connection.current = null;
  }, [options, sessionId, eligible]);
  useEffect(() => {
    const controller = new AbortController();
    void scopedFetch('/api/voice/session', { signal: controller.signal })
      .then(async (response) => {
        const body = z.object({ available: z.boolean().optional(), reason: z.string().optional(), error: z.string().optional(), assistantAvailable: z.boolean().optional(), assistantUnavailableReason: z.string().optional(), provider: z.enum(['grok', 'live']).optional(), model: z.string().optional(), voice: z.string().optional() }).parse(await response.json());
        const supported =
          !!navigator.mediaDevices?.getUserMedia &&
          typeof RTCPeerConnection !== 'undefined';
        if (supported && response.ok && body.available === true)
          void loadVoiceRuntime().catch(() => {});
        if (!controller.signal.aborted)
          setAvailability({
            assistantAvailable: response.ok && body.assistantAvailable === true,
            assistantUnavailableReason:
              body.assistantUnavailableReason ?? body.error ?? null,
            available: supported && response.ok && body.available === true,
            reason: !supported
              ? 'Voice needs a secure browser with microphone and WebRTC support.'
              : (body.reason ??
                body.error ??
                (response.ok
                  ? null
                  : 'Voice availability could not be checked.')),
            provider: body.provider ?? null,
          });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setAvailability({
            assistantAvailable: false,
            assistantUnavailableReason:
              'Assistant availability could not be checked. Reload to try again.',
            available: false,
            reason: 'Voice could not connect to Irsal. Reload to check again.',
            provider: null,
          });
      });
    return () => controller.abort();
  }, []);
  useEffect(
    () => () => {
      connection.current?.close();
      connection.current = null;
    },
    [],
  );
  const close = useCallback(() => {
    connection.current?.close();
    connection.current = null;
    latest.current.onClose?.();
  }, []);
  const start = useCallback(async () => {
    const runtime = voiceRuntime ?? (await loadVoiceRuntime().catch(() => null));
    if (!runtime) {
      setSnapshot({
        ...emptyStudioVoiceSnapshot(),
        status: 'error',
        error: 'Voice could not load. Check your connection and try again.',
      });
      return;
    }
    const { StudioVoiceConnection } = runtime;
    const current = latest.current;
    const provider = availability.provider;
    const sameSession = current.getSession() === current.sessionId;
    if (!sameSession || !current.isEligible()) {
      connection.current?.close();
      connection.current = null;
      return;
    }
    if (!availability.available || !current.eventId) return;
    if (!connection.current)
      connection.current = new StudioVoiceConnection(
        current.eventId,
        current.agent,
        setSnapshot,
        {
          getSession: current.getSession,
          isEligible: current.isEligible,
          request: (input, init) => scopedFetch(input, init),
          getUserMedia: () =>
            navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
            }),
          peer: () => new RTCPeerConnection(),
          audio: () => new Audio(),
          socket: (url, protocols) => new WebSocket(url, protocols),
          getProvider: () => provider,
          audioContext: () => new AudioContext(),
          frame: (callback) => requestAnimationFrame(callback),
          cancelFrame: (id) => cancelAnimationFrame(id),
          onLevel,
        },
      );
    await connection.current.start();
  }, [availability.available, availability.provider, onLevel]);
  const toggleMute = useCallback(() => connection.current?.toggleMute(), []);
  const interrupt = useCallback(() => connection.current?.interrupt(), []);
  const updateContext = useCallback(() => connection.current?.updateContext(), []);
  const sendImages = useCallback(async (attachments: ImageAttachment[]) => connection.current?.sendImages(attachments) ?? false, []);
  return {
    ...snapshot,
    getLevel,
    subscribeLevel,
    available:
      availability.available === null
        ? null
        : availability.available && eligible,
    unavailableReason: eligible
      ? availability.reason
      : 'Restore this archived event to use voice.',
    assistantAvailable: availability.assistantAvailable,
    assistantUnavailableReason: availability.assistantUnavailableReason,
    start,
    close,
    toggleMute,
    interrupt,
    updateContext,
    sendImages,
  };
}
