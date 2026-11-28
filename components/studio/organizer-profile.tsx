'use client';
import { useEffect, useState } from 'react';
import { ArrowUpRight, Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/client';
import {
  organizerProfileSchema,
  type OrganizerRecord,
  type OrganizerProfile,
} from '@/lib/event-discovery';
import { useCachedRead } from '@/hooks/use-cached-read';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EventReadState } from './event-product-ui';
import { EventConfirmation } from './event-confirmation';
import { useReadCache } from './read-cache';

export function OrganizerProfileEditor({
  organizationId,
}: {
  organizationId: string;
}) {
  const url = '/api/organizers/' + organizationId;
  const cache = useReadCache();
  const read = useCachedRead<OrganizerRecord>(url);
  const [draft, setDraft] = useState<OrganizerRecord | null>(
    () => cache.peekState('organizer-draft:' + organizationId) ?? null,
  );
  const [saved, setSaved] = useState<OrganizerRecord | null>(read.data);
  if (read.data && !draft) {
    setDraft(structuredClone(read.data));
    setSaved(read.data);
  }
  if (read.data && !saved) setSaved(read.data);
  if (read.data && saved && read.data.revision > saved.revision) {
    setSaved(read.data);
    if (
      draft &&
      JSON.stringify(draft.profile) === JSON.stringify(saved.profile)
    )
      setDraft(structuredClone(read.data));
  }
  const operationKey = 'organizer-write:' + organizationId;
  const [operation, setOperation] = useState<{
    promise: Promise<OrganizerRecord>;
  } | null>(() => cache.peekState(operationKey) ?? null);
  const busy = !!operation;
  const [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  useEffect(() => {
    if (!operation) return;
    let active = true;
    void operation.promise
      .then((result) => {
        if (active) {
          setDraft(result);
          setSaved(result);
          setNotice(
            result.profile.published
              ? 'Organizer page published.'
              : 'Profile saved privately.',
          );
        }
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      })
      .finally(() => {
        if (active) setOperation(null);
      });
    return () => {
      active = false;
    };
  }, [operation]);
  const [review, setReview] = useState<OrganizerRecord | null>(null),
    [remove, setRemove] = useState<string | null>(null);
  function change(patch: Partial<OrganizerProfile>) {
    if (!draft || busy || cache.peekState(operationKey)) return;
    const next = { ...draft, profile: { ...draft.profile, ...patch } };
    setDraft(next);
    cache.rememberState('organizer-draft:' + organizationId, next);
    setNotice('');
  }
  function save(exact: OrganizerRecord) {
    if (busy || cache.peekState(operationKey)) return;
    cache.rememberState('organizer-draft:' + organizationId, exact);
    setDraft(exact);
    setError('');
    setReview(null);
    const next = {
      promise: Promise.resolve()
        .then(() =>
          api<OrganizerRecord>(url, {
            method: 'PUT',
            body: JSON.stringify({
              revision: exact.revision,
              profile: exact.profile,
            }),
          }),
        )
        .then((result) => {
          if (cache.peekState(operationKey) !== next) return result;
          cache.remember(url, result);
          if (cache.peekState('organizer-draft:' + organizationId) === exact)
            cache.rememberState('organizer-draft:' + organizationId, null);
          return result;
        })
        .finally(() => {
          if (cache.peekState(operationKey) === next)
            cache.rememberState(operationKey, null);
        }),
    };
    cache.rememberState(operationKey, next);
    setOperation(next);
  }
  const profile = draft?.profile;
  return (
    <div className="event-management-form organizer-profile-editor">
      <EventReadState
        busy={read.busy}
        error={read.error}
        hasData={!!draft}
        retry={() => void read.load(true)}
      />
      {profile && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!draft) return;
            const parsed = organizerProfileSchema.safeParse(profile);
            if (!parsed.success) {
              setError(parsed.error.issues[0].message);
              return;
            }
            const exact = {
              ...draft,
              events: read.data?.events ?? draft.events,
              profile: parsed.data,
            };
            if (exact.profile.published || saved?.profile.published)
              setReview(structuredClone(exact));
            else save(exact);
          }}
        >
          <fieldset disabled={busy} className="event-management-form">
            <p className="event-management-note">
              Your public host page and event collections. Only events you
              choose to list publicly appear here.
            </p>
            <div className="event-management-field">
              <Label htmlFor="organizer-public-name">Public name</Label>
              <Input
                id="organizer-public-name"
                required
                maxLength={150}
                value={profile.name}
                onChange={(e) => change({ name: e.target.value })}
              />
            </div>
            <div className="event-management-field">
              <Label htmlFor="organizer-public-bio">
                About your organization
              </Label>
              <Textarea
                id="organizer-public-bio"
                maxLength={3000}
                value={profile.bio}
                onChange={(e) => change({ bio: e.target.value })}
              />
            </div>
            <div className="event-management-field">
              <Label htmlFor="organizer-public-city">City</Label>
              <Input
                id="organizer-public-city"
                maxLength={150}
                value={profile.city}
                onChange={(e) => change({ city: e.target.value })}
              />
            </div>
            <div className="event-management-field">
              <Label htmlFor="organizer-public-website">Website</Label>
              <Input
                id="organizer-public-website"
                type="url"
                placeholder="https://"
                maxLength={2000}
                value={profile.website}
                onChange={(e) => change({ website: e.target.value })}
              />
            </div>
            <label className="event-checkbox-label">
              <input
                type="checkbox"
                checked={profile.published}
                onChange={(e) => change({ published: e.target.checked })}
              />
              Publish organizer page
            </label>
            <div className="event-management-section-heading">
              <h2>Collections</h2>
              <Button
                type="button"
                variant="outline"
                disabled={profile.collections.length >= 10}
                onClick={() =>
                  change({
                    collections: [
                      ...profile.collections,
                      {
                        id: crypto.randomUUID(),
                        name: '',
                        description: '',
                        eventSlugs: [],
                      },
                    ],
                  })
                }
              >
                <Plus size={15} />
                Add collection
              </Button>
            </div>
            {profile.collections.map((collection) => (
              <section
                key={collection.id}
                className="event-management-form organizer-collection-editor"
              >
                <div className="event-management-field">
                  <Label htmlFor={'collection-name-' + collection.id}>
                    Collection name
                  </Label>
                  <Input
                    id={'collection-name-' + collection.id}
                    value={collection.name}
                    required
                    maxLength={150}
                    onChange={(e) =>
                      change({
                        collections: profile.collections.map((c) =>
                          c.id === collection.id
                            ? { ...c, name: e.target.value }
                            : c,
                        ),
                      })
                    }
                  />
                </div>
                <div className="event-management-field">
                  <Label htmlFor={'collection-description-' + collection.id}>
                    Description
                  </Label>
                  <Textarea
                    id={'collection-description-' + collection.id}
                    value={collection.description}
                    maxLength={1000}
                    onChange={(e) =>
                      change({
                        collections: profile.collections.map((c) =>
                          c.id === collection.id
                            ? { ...c, description: e.target.value }
                            : c,
                        ),
                      })
                    }
                  />
                </div>
                <fieldset className="organizer-collection-events">
                  <legend>Listed events</legend>
                  {[
                    ...(read.data?.events ?? draft!.events),
                    ...collection.eventSlugs
                      .filter(
                        (slug) =>
                          !(read.data?.events ?? draft!.events).some(
                            (event) => event.slug === slug,
                          ),
                      )
                      .map((slug) => ({
                        slug,
                        title: 'No longer listed · remove from this collection',
                      })),
                  ].map((event) => (
                    <label key={event.slug} className="event-checkbox-label">
                      <input
                        type="checkbox"
                        checked={collection.eventSlugs.includes(event.slug)}
                        onChange={(e) =>
                          change({
                            collections: profile.collections.map((c) =>
                              c.id === collection.id
                                ? {
                                    ...c,
                                    eventSlugs: e.target.checked
                                      ? [...c.eventSlugs, event.slug]
                                      : c.eventSlugs.filter(
                                          (s) => s !== event.slug,
                                        ),
                                  }
                                : c,
                            ),
                          })
                        }
                      />
                      {event.title}
                    </label>
                  ))}
                  {!read.data?.events.length && (
                    <p className="event-management-note">
                      Set an event to Public directory in Guests → Form & page →
                      Event page, then publish its registration page.
                    </p>
                  )}
                </fieldset>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setRemove(collection.id)}
                >
                  <Trash2 size={15} />
                  Remove collection
                </Button>
              </section>
            ))}
            {error && (
              <div role="alert" className="event-management-error">
                {error}
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setRemove('reload')}
                >
                  Reload saved profile
                </Button>
              </div>
            )}
            {notice && (
              <output className="event-product-notice">{notice}</output>
            )}
            <div className="event-management-actions">
              {saved?.slug && saved.profile.published && (
                <a href={'/o/' + saved.slug} target="_blank" rel="noreferrer">
                  View organizer page <ArrowUpRight size={14} />
                </a>
              )}
              <Button type="submit" disabled={busy}>
                {busy
                  ? 'Saving…'
                  : profile.published || saved?.profile.published
                    ? 'Review changes'
                    : 'Save draft'}
              </Button>
            </div>
          </fieldset>
        </form>
      )}
      <EventConfirmation
        open={!!remove}
        title={
          remove === 'reload'
            ? 'Discard changes and reload the saved profile?'
            : 'Remove this collection?'
        }
        description={
          remove === 'reload'
            ? 'Your unsaved profile changes will be discarded.'
            : 'Events remain available individually. Save your changes to update the organizer page.'
        }
        action={
          remove === 'reload' ? 'Reload saved profile' : 'Remove collection'
        }
        onClose={() => setRemove(null)}
        onConfirm={() => {
          if (remove === 'reload') {
            cache.rememberState('organizer-draft:' + organizationId, null);
            setDraft(null);
            setSaved(null);
            setError('');
            void read.load(true);
            return;
          }
          change({
            collections: profile!.collections.filter((c) => c.id !== remove),
          });
        }}
      />
      <Dialog
        open={!!review}
        onOpenChange={(open) => {
          if (!open) setReview(null);
        }}
      >
        <DialogContent className="event-product-dialog">
          <DialogHeader>
            <DialogTitle>
              {review?.profile.published
                ? 'Publish organizer profile?'
                : 'Hide organizer profile?'}
            </DialogTitle>
            <DialogDescription>
              {review?.profile.published
                ? 'These details and collections will be public.'
                : 'The organizer page will become unavailable. Individually listed events remain public.'}
            </DialogDescription>
          </DialogHeader>
          {review && (
            <div className="organizer-public-review">
              <strong>{review.profile.name}</strong>
              <p>{review.profile.bio}</p>
              <p>{review.profile.city}</p>
              <p>{review.profile.website}</p>
              {review.profile.collections.map((c) => (
                <section key={c.id}>
                  <strong>{c.name}</strong>
                  <p>{c.description}</p>
                  <ul>
                    {c.eventSlugs.map((slug) => (
                      <li key={slug}>
                        {review.events.find((e) => e.slug === slug)?.title ??
                          'No longer listed'}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
          <div className="event-management-actions">
            <Button variant="outline" onClick={() => setReview(null)}>
              Back
            </Button>
            <Button onClick={() => review && save(review)}>
              {review?.profile.published ? 'Publish profile' : 'Hide profile'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
