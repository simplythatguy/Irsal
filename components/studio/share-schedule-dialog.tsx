'use client';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { DateField } from './date-field';
import { ChoiceSelect } from './choice-select';
import { scheduleFromWallTime, zonedWallTime } from '@/lib/share-review';
import { scheduleIssues } from '@/lib/social-contract';
import { browserTimeZone } from '@/lib/social-state';

export function ShareScheduleDialog({
  open,
  onOpenChange,
  busy,
  pending,
  reviewKey,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  busy: boolean;
  pending: boolean;
  reviewKey: string;
  onConfirm: (at: string, zone: string) => Promise<string | undefined>;
}) {
  const zoneId = useId();
  const attempt = useRef<symbol | null>(null);
  const [feedback, setFeedback] = useState({ open, reviewKey, error: '' });
  if (feedback.open !== open || feedback.reviewKey !== reviewKey)
    setFeedback({ open, reviewKey, error: '' });
  useLayoutEffect(
    () => () => {
      attempt.current = null;
    },
    [open, reviewKey],
  );
  const clearError = () => setFeedback({ open, reviewKey, error: '' });
  const changeOpen = (value: boolean) => {
    if (busy) return;
    attempt.current = null;
    clearError();
    onOpenChange(value);
  };
  const [zone, setZone] = useState(browserTimeZone);
  const [wallTime, setWallTime] = useState(() =>
    zonedWallTime(
      new Date(Date.now() + 3600_000).toISOString(),
      browserTimeZone(),
    ),
  );
  const at = useMemo(
    () => scheduleFromWallTime(wallTime, zone),
    [wallTime, zone],
  );
  const issues = at
    ? scheduleIssues([{ id: 'schedule', label: 'Scheduled post', at }])
    : ['Choose a valid, unambiguous date and time in this time zone.'];
  const zones = useMemo(
    () => [
      ...new Set([
        browserTimeZone(),
        'UTC',
        ...Intl.supportedValuesOf('timeZone'),
      ]),
    ],
    [],
  );
  async function confirm() {
    if (!open || busy || pending || !at || issues.length || attempt.current)
      return;
    const identity = Symbol();
    attempt.current = identity;
    clearError();
    try {
      const error = await onConfirm(at, zone);
      if (attempt.current === identity)
        setFeedback({ open, reviewKey, error: error ?? '' });
    } catch (error) {
      if (attempt.current === identity)
        setFeedback({
          open,
          reviewKey,
          error: error instanceof Error ? error.message : 'Please try again.',
        });
    } finally {
      if (attempt.current === identity) attempt.current = null;
    }
  }
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="share-schedule-dialog">
        <DialogHeader>
          <DialogTitle>Schedule this post</DialogTitle>
          <DialogDescription>{zone.replaceAll('_', ' ')}</DialogDescription>
        </DialogHeader>
        <DateField
          label="Publish at"
          value={wallTime}
          onValueChange={(value) => {
            clearError();
            setWallTime(value);
          }}
          mode="datetime"
          disabled={busy || pending}
          invalid={!at}
        />
        <label htmlFor={zoneId} className="share-field">
          Time zone
          <ChoiceSelect
            id={zoneId}
            value={zone}
            onValueChange={(value) => {
              clearError();
              setZone(value);
            }}
            disabled={busy || pending}
            aria-label="Time zone"
            items={zones.map((value) => ({
              value,
              label: value.replaceAll('_', ' '),
            }))}
          />
        </label>
        {issues.length > 0 && (
          <p role="alert" className="share-error">
            {issues[0]}
          </p>
        )}
        {feedback.error && (
          <p role="alert" className="share-error">
            {feedback.error}
          </p>
        )}
        {pending && !busy && (
          <output className="share-muted">
            Your last request is saved. Cancel to check its receipt before
            scheduling another post.
          </output>
        )}
        <div className="share-dialog-actions">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => changeOpen(false)}
          >
            Cancel
          </Button>
          <Button
            disabled={busy || pending || !at || !!issues.length}
            onClick={() => void confirm()}
          >
            {busy ? 'Scheduling…' : 'Schedule post'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
