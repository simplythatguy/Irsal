'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { canvasesFor } from '@/lib/canvases';
import {
  canvasFingerprint,
  socialPosterBlob,
  uploadSocialMedia,
} from '@/lib/social-client';
import { shareReviewFrame } from '@/lib/share-media';
import { reviewDestinations, sharePostType } from '@/lib/share-review';
import type { Campaign, Destination } from '@/lib/document';
import type { SocialAccount, SocialMedia } from '@/lib/social-contract';
import { useReadCache } from '@/components/studio/read-cache';

function reviewMediaJobs(campaign: Campaign, accounts: SocialAccount[]) {
  return reviewDestinations(campaign, accounts)
    .filter((d) => sharePostType(d) !== 'thumbnail')
    .flatMap((d) => {
      const account = accounts.find((a) => a.id === d.accountId)!;
      const selected = (d.canvasIds ?? [])
        .map((id) => canvasesFor(campaign).find((c) => c.id === id))
        .filter((c) => !!c?.document.layers.length);
      if (!selected.length || !selected[0]) return [];
      const frame = shareReviewFrame(selected[0], account, sharePostType(d));
      return selected.map((canvas) => ({
        canvas: canvas!,
        frame,
        destinationId: d.id,
        accountId: d.accountId,
        presentation:
          d.placement === 'story' ? ('story' as const) : ('feed' as const),
      }));
    });
}

export function useShareReviewMedia(
  campaign: Campaign,
  accounts: SocialAccount[],
  onChange: (fn: (c: Campaign) => Campaign) => void,
) {
  const cache = useReadCache();
  const jobsData = JSON.stringify(reviewMediaJobs(campaign, accounts));
  const jobs = useMemo(
    () => JSON.parse(jobsData) as ReturnType<typeof reviewMediaJobs>,
    [jobsData],
  );
  const key = campaign.id + ':' + jobsData;
  const current = useRef({ campaign, onChange, accounts, key });
  useEffect(() => {
    current.current = { campaign, onChange, accounts, key };
  }, [campaign, onChange, accounts, key]);
  const [state, setState] = useState<{
    key: string;
    attempt: number;
    media: Record<string, SocialMedia[]>;
    error: string;
  }>({ key: '', attempt: 0, media: {}, error: '' });
  const [attempt, setAttempt] = useState(0);
  const active = useRef<{
    key: string;
    attempt: number;
    pending: boolean;
  } | null>(null);
  useEffect(() => {
    let live = true;
    const run = { key, attempt, pending: true };
    active.current = run;
    const isCurrent = () =>
      live && active.current === run && current.current.key === key;
    void (async () => {
      const media: Record<string, SocialMedia[]> = {};
      const prepared: SocialMedia[] = [];
      let next = 0;
      await Promise.all(
        Array.from({ length: Math.min(2, jobs.length) }, async () => {
          while (next < jobs.length && run.pending && isCurrent()) {
            const index = next++,
              job = jobs[index],
              fingerprint = await canvasFingerprint(job.canvas);
            if (!run.pending || !isCurrent()) return;
            const mediaKey = `share:media:${campaign.id}:${job.canvas.id}:${fingerprint}:${job.presentation}:${job.frame.width}x${job.frame.height}`;
            const saved =
              current.current.campaign.id === campaign.id
                ? current.current.campaign.shareDraft?.uploads.find(
                    (m) =>
                      m.canvasId === job.canvas.id &&
                      m.sourceFingerprint === fingerprint &&
                      m.presentation === job.presentation &&
                      m.width === job.frame.width &&
                      m.height === job.frame.height,
                  )
                : undefined;
            const asset =
              saved ??
              (await cache.read(mediaKey, async () =>
                uploadSocialMedia(
                  await socialPosterBlob(job.canvas, job.frame),
                  `${job.canvas.name || 'Poster'}.jpg`,
                  {
                    canvasId: job.canvas.id,
                    sourceFingerprint: fingerprint,
                    presentation: job.presentation,
                  },
                ),
              ));
            if (!run.pending || !isCurrent()) return;
            prepared[index] = asset;
            current.current.onChange((c) => {
              if (
                !isCurrent() ||
                c.id !== campaign.id ||
                JSON.stringify(reviewMediaJobs(c, current.current.accounts)) !==
                  jobsData
              )
                return c;
              const draft = c.shareDraft;
              if (!draft || draft.uploads.some((m) => m.id === asset.id))
                return c;
              return {
                ...c,
                shareDraft: {
                  ...draft,
                  uploads: [
                    ...draft.uploads.filter(
                      (m) =>
                        m.canvasId !== asset.canvasId ||
                        m.presentation !== asset.presentation ||
                        m.width !== asset.width ||
                        m.height !== asset.height,
                    ),
                    asset,
                  ].slice(-25),
                },
              };
            });
          }
        }),
      );
      jobs.forEach((job, index) => {
        if (prepared[index])
          (media[job.destinationId] ??= []).push(prepared[index]);
      });
      if (isCurrent()) {
        run.pending = false;
        setState({ key, attempt, media, error: '' });
      }
    })().catch((error: Error) => {
      if (isCurrent()) {
        run.pending = false;
        setState((previous) => ({
          key,
          attempt,
          media: previous.key === key ? previous.media : {},
          error: error.message,
        }));
      }
    });
    return () => {
      live = false;
      if (active.current === run) active.current = null;
    };
  }, [key, campaign.id, jobs, jobsData, cache, attempt]);
  const settled = state.key === key && state.attempt === attempt;
  const preparing = jobs.length > 0 && !settled;
  return {
    forDestination: (d: Destination) =>
      state.key === key ? (state.media[d.id] ?? []) : [],
    preparing,
    error: settled ? state.error : '',
    retry: () => {
      const run = active.current;
      if (
        preparing ||
        !state.error ||
        !run ||
        run.pending ||
        run.key !== key ||
        run.attempt !== attempt
      )
        return;
      active.current = { key, attempt: attempt + 1, pending: true };
      setAttempt(attempt + 1);
    },
  };
}
