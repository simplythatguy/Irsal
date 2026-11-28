'use client';
import { useState } from 'react';
import { useCachedRead } from '@/hooks/use-cached-read';
import type { WorkspaceIndex } from '@/lib/workspace';
import type {
  TicketingRecord,
  TicketingSettings,
  RegistrationQuestion,
} from '@/lib/event-ticketing';
import { copyRegistrationQuestions } from '@/lib/registration-form-copy';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { EventReadState } from './event-product-ui';

export function RegistrationFormCopy({
  eventId,
  settings,
  onApply,
  onClose,
}: {
  eventId: string;
  settings: TicketingSettings;
  onApply: (questions: RegistrationQuestion[]) => void;
  onClose: () => void;
}) {
  const workspace = useCachedRead<WorkspaceIndex>('/api/workspace');
  const [source, setSource] = useState(''),
    [mode, setMode] = useState<'append' | 'replace'>('append'),
    [mapping, setMapping] = useState<Record<string, string | null>>({}),
    [error, setError] = useState('');
  const read = useCachedRead<TicketingRecord>(
    '/api/events/' + source + '/ticketing',
    !!source,
  );
  const from = source ? read.data?.settings : null;
  const ticketIds = [
    ...new Set(from?.questions.flatMap((q) => q.ticketIds) ?? []),
  ];
  const targets = Object.fromEntries(
    ticketIds.flatMap((id) => {
      if (Object.hasOwn(mapping, id)) return [[id, mapping[id]]];
      const name = from?.tickets.find((t) => t.id === id)?.name.toLowerCase();
      const matches = settings.tickets.filter(
        (t) => t.name.toLowerCase() === name,
      );
      return matches.length === 1 ? [[id, matches[0].id]] : [];
    }),
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="event-management-dialog">
        <DialogHeader>
          <DialogTitle>Copy registration questions</DialogTitle>
          <DialogDescription>
            Choose an event in your workspace. Questions are added to your draft
            for review.
          </DialogDescription>
        </DialogHeader>
        <form
          className="event-management-form event-product-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!from) return;
            try {
              onApply(copyRegistrationQuestions(from, settings, targets, mode));
            } catch (cause) {
              setError((cause as Error).message);
            }
          }}
        >
          <EventReadState
            busy={workspace.busy}
            error={workspace.error}
            hasData={!!workspace.data}
            retry={() => void workspace.load(true)}
          />
          <div className="event-management-field">
            <Label htmlFor="registration-copy-source">Copy from event</Label>
            <select
              id="registration-copy-source"
              value={source}
              onChange={(event) => {
                setSource(event.target.value);
                setMapping({});
                setError('');
              }}
            >
              <option value="">Choose an event</option>
              {workspace.data?.designs
                .filter((event) => event.id !== eventId)
                .map((event) => (
                  <option key={event.id} value={event.id}>
                    {event.name}
                    {event.archived ? ' (archived)' : ''}
                  </option>
                ))}
            </select>
          </div>
          {source && (
            <EventReadState
              busy={read.busy}
              error={read.error}
              hasData={!!from}
              retry={() => void read.load(true)}
            />
          )}
          {from && (
            <>
              <p className="event-management-note">
                {from.questions.length
                  ? `${from.questions.length} questions`
                  : 'This event has no registration questions.'}
              </p>
              {from.questions.length > 0 && (
                <>
                  <div className="event-management-field">
                    <Label htmlFor="registration-copy-mode">
                      Existing questions
                    </Label>
                    <select
                      id="registration-copy-mode"
                      value={mode}
                      onChange={(event) =>
                        setMode(event.target.value as 'append' | 'replace')
                      }
                    >
                      <option value="append">
                        Keep and add copied questions
                      </option>
                      <option value="replace">
                        Replace with copied questions
                      </option>
                    </select>
                  </div>
                  {ticketIds.length > 0 && (
                    <p className="event-management-note">
                      Match ticket-specific questions to this event. Choose all
                      tickets to ask for every ticket type.
                    </p>
                  )}
                  {ticketIds.map((id) => (
                    <div key={id} className="event-management-field">
                      <Label htmlFor={'copy-ticket-' + id}>
                        {from.tickets.find((t) => t.id === id)?.name ??
                          'Ticket type'}{' '}
                        questions
                      </Label>
                      <select
                        id={'copy-ticket-' + id}
                        value={
                          Object.hasOwn(targets, id)
                            ? (targets[id] ?? 'all')
                            : ''
                        }
                        onChange={(event) =>
                          setMapping((current) => ({
                            ...current,
                            [id]:
                              event.target.value === 'all'
                                ? null
                                : event.target.value,
                          }))
                        }
                      >
                        <option value="">Choose ticket scope</option>
                        <option value="all">All tickets</option>
                        {settings.tickets.map((ticket) => (
                          <option key={ticket.id} value={ticket.id}>
                            {ticket.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                  <ul className="event-copy-question-list">
                    {from.questions.map((q) => (
                      <li key={q.id}>
                        {q.label}
                        {q.required ? ' · Required' : ''}
                        {q.condition ? ' · Conditional' : ''}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
          {error && (
            <p className="event-management-error" role="alert">
              {error}
            </p>
          )}
          <div className="event-management-actions">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                !from?.questions.length ||
                ticketIds.some(
                  (id) => !Object.hasOwn(targets, id) || targets[id] === '',
                )
              }
            >
              Copy to draft
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
