'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { toast } from '@/lib/notifications';
import { EventFields, type Services } from './campaign-panels';
import { blankCampaign, type Campaign } from '@/lib/document';
import { api } from '@/lib/client';
import { useReadCache } from './read-cache';
import { initializeCachedRead } from '@/lib/cached-read-state';
import { ReadPlaceholder } from './read-placeholder';
export type Overlay = '' | 'new' | 'details' | 'history' | 'size';
type Revision = { revision: number; created_at: string; campaign: Campaign };
export function Overlays({
  modal,
  setModal,
  campaign,
  change,
  onLoad,
  services,
  onGenerate,
  onResize,
}: {
  modal: Overlay;
  setModal: (m: Overlay) => void;
  campaign: Campaign;
  change: (f: (c: Campaign) => Campaign) => void;
  onLoad: (c: Campaign) => Promise<void>;
  services: Services;
  onGenerate: (brief: string, isNew: boolean) => Promise<void>;
  onResize: (width: number, height: number) => Promise<void>;
}) {
  const cache = useReadCache();
  const [name, setName] = useState(''),
    [brief, setBrief] = useState(''),
    [busy, setBusy] = useState(false);
  const historyKey = 'revisions:' + campaign.id + ':' + campaign.revision;
  const historyEnabled =
    modal === 'history' && campaign.id !== 'example' && campaign.revision > 0;
  const [history, setHistory] = useState(() =>
    initializeCachedRead<Revision[]>(cache, historyKey, historyEnabled),
  );
  let currentHistory = history;
  if (history.url !== historyKey || history.enabled !== historyEnabled) {
    currentHistory = initializeCachedRead<Revision[]>(
      cache,
      historyKey,
      historyEnabled,
      history,
    );
    setHistory(currentHistory);
  }
  const historyRequest = useRef<AbortController | null>(null);
  const loadHistory = useCallback(
    async (force = false) => {
      historyRequest.current?.abort();
      const controller = new AbortController();
      historyRequest.current = controller;
      setHistory((previous) =>
        previous.url === historyKey
          ? { ...previous, busy: true, error: '' }
          : previous,
      );
      try {
        const data = await cache.read(
          historyKey,
          (sharedSignal) =>
            api<Revision[]>('/api/campaigns/' + campaign.id + '/revisions', {
              signal: sharedSignal,
            }),
          force,
          controller.signal,
        );
        if (!controller.signal.aborted)
          setHistory((previous) =>
            previous.url === historyKey
              ? { ...previous, data, busy: false, error: '' }
              : previous,
          );
      } catch (error) {
        if (!controller.signal.aborted)
          setHistory((previous) =>
            previous.url === historyKey
              ? { ...previous, busy: false, error: (error as Error).message }
              : previous,
          );
      }
    },
    [cache, historyKey, campaign.id],
  );
  const [retainedModal, setRetainedModal] = useState(modal);
  if (modal && modal !== retainedModal) setRetainedModal(modal);
  const contentModal = modal || retainedModal;
  const [customWidth, setCustomWidth] = useState(1080),
    [customHeight, setCustomHeight] = useState(1350);
  async function resizeCanvas() {
    if (busy) return;
    setBusy(true);
    try {
      await onResize(Math.round(customWidth), Math.round(customHeight));
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!historyEnabled) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void loadHistory();
    });
    return () => {
      cancelled = true;
      historyRequest.current?.abort();
    };
  }, [historyEnabled, loadHistory]);
  async function create() {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const draft = blankCampaign(name.trim());
      draft.brief = brief.trim();
      draft.event.description = brief.trim();
      const created = await api<Campaign>('/api/campaigns', {
        method: 'POST',
        body: JSON.stringify(draft),
      });
      await onLoad(created);
      setName('');
      setBrief('');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const titles = {
    new: 'New design',
    details: 'Event details',
    history: 'Design history',
    size: 'Custom size',
  };
  return (
    <>
      <Dialog
        open={modal !== ''}
        onOpenChange={(open) => {
          if (!open && !busy) setModal('');
        }}
      >
        <DialogContent className="studio-dialog">
          <DialogHeader>
            <DialogTitle>
              {contentModal ? titles[contentModal] : ''}
            </DialogTitle>
            <DialogDescription>
              {contentModal === 'history'
                ? 'Restore a saved version as a new edit.'
                : contentModal === 'size'
                  ? 'Choose your canvas dimensions.'
                  : contentModal === 'details'
                    ? 'Update event facts for captions. To change the image, use design chat.'
                    : contentModal === 'new'
                      ? 'Every design gets its own space. Nothing is carried over.'
                      : 'Choose the file you need.'}
            </DialogDescription>
          </DialogHeader>
          {contentModal === 'new' && (
            <>
              <label className="field">
                Event name
                <input
                  value={name}
                  maxLength={150}
                  placeholder="What is the event called?"
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="field">
                Details
                <textarea
                  value={brief}
                  maxLength={2500}
                  placeholder="Date, place, audience, speakers, or anything that matters…"
                  onChange={(e) => setBrief(e.target.value)}
                />
              </label>
              <div className="modal-actions new-campaign-actions">
                <Button
                  variant={services.ai ? 'ghost' : 'default'}
                  disabled={!name.trim() || busy}
                  onClick={() => {
                    void create();
                  }}
                >
                  Start with a blank canvas
                </Button>
                {services.ai && (
                  <Button
                    disabled={
                      !name.trim() ||
                      busy ||
                      (name + '. ' + brief).trim().length < 8
                    }
                    onClick={() => {
                      setModal('');
                      void onGenerate(name + '. ' + brief, true);
                    }}
                  >
                    Design with AI
                  </Button>
                )}
              </div>
            </>
          )}
          {contentModal === 'details' && (
            <EventFields
              campaign={campaign}
              onChange={change}
            />
          )}
          <>
            {contentModal === 'size' && (
              <>
                <div className="field-grid">
                  <label className="field">
                    Width (px)
                    <input
                      type="number"
                      min={200}
                      max={5000}
                      value={customWidth}
                      onChange={(e) => setCustomWidth(Number(e.target.value))}
                    />
                  </label>
                  <label className="field">
                    Height (px)
                    <input
                      type="number"
                      min={200}
                      max={5000}
                      value={customHeight}
                      onChange={(e) => setCustomHeight(Number(e.target.value))}
                    />
                  </label>
                </div>
                <Button
                  disabled={
                    busy ||
                    customWidth < 200 ||
                    customHeight < 200 ||
                    customWidth > 5000 ||
                    customHeight > 5000
                  }
                  onClick={() => {
                    void resizeCanvas();
                  }}
                >
                  {busy
                    ? 'Preparing…'
                    : campaign.document.layers.length
                      ? services.ai
                        ? 'Generate new format'
                        : 'Create new format'
                      : 'Set canvas size'}
                </Button>
              </>
            )}
          </>
          {contentModal === 'history' &&
            (campaign.id === 'example' || campaign.revision === 0 ? (
              <p className="helper-text">
                Save this design to start its revision history.
              </p>
            ) : (
              <div className="revision-list">
                {currentHistory.busy && !currentHistory.data && (
                  <ReadPlaceholder label="Loading history" />
                )}
                {currentHistory.error && (
                  <p className="inbox-error" role="alert">
                    {currentHistory.error}
                  </p>
                )}
                {!currentHistory.error && currentHistory.data?.length === 0 && (
                  <p className="helper-text">No saved versions yet.</p>
                )}
                {(currentHistory.data ?? []).map((r) => (
                  <button
                    key={r.revision}
                    disabled={r.revision === campaign.revision}
                    onClick={() => {
                      change((c) => ({
                        ...r.campaign,
                        id: c.id,
                        campaignId: c.campaignId,
                        revision: c.revision,
                        updatedAt: c.updatedAt,
                      }));
                      setModal('');
                      toast.success('Version restored as a new edit.');
                    }}
                  >
                    <History size={18} />
                    <span>
                      <strong>Revision {r.revision}</strong>
                      <small>{new Date(r.created_at).toLocaleString()}</small>
                    </span>
                    <span>
                      {r.revision === campaign.revision ? 'Current' : 'Restore'}
                    </span>
                  </button>
                ))}
                <div>
                  <Button
                    variant="ghost"
                    disabled={currentHistory.busy}
                    onClick={() => void loadHistory(true)}
                  >
                    {currentHistory.error ? 'Retry history' : 'Refresh history'}
                  </Button>
                </div>
              </div>
            ))}
        </DialogContent>
      </Dialog>
    </>
  );
}
