'use client';

import { Check, CircleHelp, TriangleAlert } from 'lucide-react';
import { useCachedRead } from '@/hooks/use-cached-read';
import type { EventReadiness, ReadinessCheck } from '@/lib/event-readiness';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { EventReadState } from './event-product-ui';
import styles from './event-readiness.module.css';
import { ClimbingCount, ProgressTrack } from './climbing-count';

export function EventReadinessDialog({ eventId, open, onOpenChange, onDetails, onView, onCommunications }: {
  eventId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDetails: () => void;
  onView: (view: 'form' | 'tickets') => void;
  onCommunications: () => void;
}) {
  const read = useCachedRead<EventReadiness>('/api/events/' + eventId + '/readiness', open);
  function review(destination: ReadinessCheck['destination']) {
    if (destination === 'details') { onOpenChange(false); onDetails(); }
    else if (destination === 'form' || destination === 'tickets') { onOpenChange(false); onView(destination); }
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="event-product-dialog event-reviewed-dialog">
      <DialogHeader>
        <DialogTitle>Event readiness</DialogTitle>
        <DialogDescription>Saved checks and remaining verification. This does not submit registrations, payments or messages.</DialogDescription>
      </DialogHeader>
      <EventReadState busy={read.busy} error={read.error} hasData={!!read.data} retry={() => void read.load(true)} />
      {read.data && <>
        <div className={styles.summary + ' v2m-readiness-summary'}>
          <p>
            <ClimbingCount
              id={'readiness:' + eventId}
              value={read.data.checks.filter((item) => item.status === 'ready').length}
              phrase={`${read.data.checks.filter((item) => item.status === 'ready').length} of ${read.data.checks.length} ready`}
            />{' '}
            of {read.data.checks.length} ready
          </p>
          <ProgressTrack
            value={read.data.checks.filter((item) => item.status === 'ready').length}
            max={read.data.checks.length}
          />
        </div>
        <ul className={styles.checks}>
          {read.data.checks.map((item) => {
            const Icon = item.status === 'ready' ? Check : item.status === 'attention' ? TriangleAlert : CircleHelp;
            return <li key={item.id} data-status={item.status}>
              <Icon size={17} aria-hidden="true" />
              <div><strong>{item.label}</strong><span className={styles.status}>{item.status === 'ready' ? 'Saved' : item.status === 'attention' ? 'Needs attention' : 'Not verified'}</span><p>{item.detail}</p>
                {item.destination === 'plan' ? <Button variant="ghost" size="sm" nativeButton={false} render={<a href={'#plan/' + eventId + '?view=checklist'} aria-label="Review checklist" onClick={() => onOpenChange(false)} />}>Review checklist</Button>
                  : item.destination === 'communications' ? <Button variant="ghost" size="sm" onClick={onCommunications}>Review email</Button>
                  : item.destination ? <Button variant="ghost" size="sm" onClick={() => review(item.destination)}>Review {item.destination === 'details' ? 'details' : item.destination === 'form' ? 'page' : 'tickets'}</Button> : null}
              </div>
            </li>;
          })}
        </ul>
        <div className="event-inline-actions">
          <Button variant="outline" onClick={() => void read.load(true)}>Refresh checks</Button>
          {read.data.publicSlug && <Button nativeButton={false} render={<a href={'/e/' + encodeURIComponent(read.data.publicSlug)} target="_blank" rel="noreferrer" aria-label="Open guest page" />}>Open guest page</Button>}
        </div>
      </>}
    </DialogContent>
  </Dialog>;
}
