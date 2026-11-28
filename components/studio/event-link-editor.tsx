'use client';
import { useState, useRef } from 'react';
import { api } from '@/lib/client';
import { customEventSlug } from '@/lib/event-links';
import type { EventRegistration } from '@/lib/event-operations';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { EventConfirmation } from './event-confirmation';
export function EventLinkEditor({
  registration,
  onSaved,
  onClose,
}: {
  registration: EventRegistration;
  onSaved: (value: EventRegistration) => void;
  onClose: () => void;
}) {
  const [slug, setSlug] = useState(registration.publicSlug ?? ''),
    [review, setReview] = useState<string | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const normalized = slug.trim().toLowerCase();
  async function save(exact: string) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await api<EventRegistration>(
        '/api/events/' + registration.eventId + '/link',
        {
          method: 'PUT',
          body: JSON.stringify({
            revision: registration.revision,
            slug: exact,
          }),
        },
      );
      onSaved(result);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open && !busy) onClose();
        }}
      >
        <DialogContent className="event-management-dialog">
          <DialogHeader>
            <DialogTitle>Event link</DialogTitle>
            <DialogDescription>
              Choose a short, shareable address. Previous links keep working.
            </DialogDescription>
          </DialogHeader>
          <form
            className="event-management-form"
            onSubmit={(event) => {
              event.preventDefault();
              setError('');
              const parsed = customEventSlug.safeParse(slug);
              if (normalized && !parsed.success) {
                setError(parsed.error.issues[0].message);
                return;
              }
              setReview(normalized);
            }}
          >
            <div className="event-management-field">
              <Label htmlFor="custom-event-link">Custom address</Label>
              <Input
                id="custom-event-link"
                value={slug}
                maxLength={64}
                placeholder="your-event-name"
                autoComplete="off"
                disabled={busy}
                onChange={(event) => setSlug(event.target.value)}
              />
              <p className="event-management-note event-link-preview">
                /e/{normalized || registration.slug}
              </p>
            </div>
            <p className="event-management-note">
              Leave this blank to use the original event link. Changing the
              address does not publish an unpublished page.
            </p>
            {error && (
              <p role="alert" className="event-management-error">
                {error}
              </p>
            )}
            <div className="event-management-actions">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  busy || normalized === (registration.publicSlug ?? '')
                }
              >
                {busy ? 'Saving link…' : 'Review link'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      {review !== null && (
        <EventConfirmation
          open
          title="Change event link?"
          action="Change link"
          destructive={false}
          description={
            '/e/' +
            (review || registration.slug) +
            '. Previous invitations and private ticket links will keep working.'
          }
          onClose={() => setReview(null)}
          onConfirm={() => void save(review)}
        />
      )}
    </>
  );
}
