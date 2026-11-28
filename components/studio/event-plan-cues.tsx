'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { agendaStart, agendaTimeLabel } from '@/lib/event-planning';
import { eventCue, previewAgendaDelay } from '@/lib/event-plan-enhancements';
import type { EventAgendaItem } from '@/lib/event-operations';
import { useReadCache } from './read-cache';
import styles from './event-plan-tools.module.css';

type Props = {
  eventId: string;
  agenda: EventAgendaItem[];
  disabled: boolean;
  onSave: (agenda: EventAgendaItem[]) => Promise<boolean>;
};
export function EventPlanCues({ eventId, agenda, disabled, onSave }: Props) {
  const cache = useReadCache();
  const key = 'event-live-cue:' + eventId;
  const [active, setActive] = useState(
    () => cache.peekState<boolean>(key + ':active') ?? false,
  );
  const [preferred, setPreferred] = useState(
    () => cache.peekState<string>(key) ?? null,
  );
  const [review, setReview] = useState<{
    source: EventAgendaItem[];
    currentId: string;
  } | null>(null);
  const { current, next, remaining } = eventCue(agenda, preferred);
  function select(id: string) {
    setPreferred(id);
    cache.rememberState(key, id);
  }
  return (
    <div className={styles.tools + ' event-product-form'}>
      <div className={styles.header}>
        <h3>Live cues</h3>
        <Button
          variant="outline"
          disabled={!agenda.length}
          onClick={() => {
            setActive(!active);
            cache.rememberState(key + ':active', !active);
          }}
        >
          {active ? 'Exit cue mode' : 'Enter cue mode'}
        </Button>
      </div>
      {active && (
        <>
          {current ? (
            <>
              <label className={styles.field}>
                Current cue
                <select
                  value={current.id}
                  onChange={(event) => select(event.target.value)}
                >
                  {remaining.map((item) => (
                    <option key={item.id} value={item.id}>
                      {agendaTimeLabel(agendaStart(item))} · {item.title}
                    </option>
                  ))}
                </select>
              </label>
              <div className={styles.cues} aria-live="polite">
                <div className={styles.cue}>
                  <span className={styles.label}>Current</span>
                  <h4>{current.title}</h4>
                  <p>
                    {agendaTimeLabel(agendaStart(current))} to{' '}
                    {agendaTimeLabel(agendaStart(current) + current.duration)}
                  </p>
                  {current.owner && <p>Handling note: {current.owner}</p>}
                  {current.notes && <p>{current.notes}</p>}
                </div>
                <div className={styles.cue}>
                  <span className={styles.label}>Next</span>
                  <h4>{next?.title ?? 'Last cue'}</h4>
                  {next && (
                    <p>
                      {agendaTimeLabel(agendaStart(next))} · {next.duration} min
                    </p>
                  )}
                  {next?.owner && <p>Handling note: {next.owner}</p>}
                </div>
              </div>
              <div className="event-inline-actions">
                <Button
                  disabled={disabled}
                  onClick={() =>
                    void onSave(
                      agenda.map((item) =>
                        item.id === current.id ? { ...item, done: true } : item,
                      ),
                    )
                  }
                >
                  Complete current cue
                </Button>
                <Button
                  variant="outline"
                  disabled={disabled}
                  onClick={() =>
                    setReview({
                      source: structuredClone(agenda),
                      currentId: current.id,
                    })
                  }
                >
                  Review delay
                </Button>
              </div>
            </>
          ) : (
            <p className={styles.hint}>All cues are complete</p>
          )}
        </>
      )}
      {review && (
        <DelayReview
          source={review.source}
          currentId={review.currentId}
          agenda={agenda}
          disabled={disabled}
          onClose={() => setReview(null)}
          onSave={onSave}
        />
      )}
    </div>
  );
}
function DelayReview({
  source,
  currentId,
  agenda,
  disabled,
  onClose,
  onSave,
}: Omit<Props, 'eventId'> & {
  source: EventAgendaItem[];
  currentId: string;
  onClose: () => void;
}) {
  const [minutes, setMinutes] = useState('10');
  const preview = previewAgendaDelay(source, currentId, Number(minutes));
  const stale = JSON.stringify(source) !== JSON.stringify(agenda);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !disabled) onClose();
      }}
    >
      <DialogContent className="event-product-dialog event-reviewed-dialog">
        <DialogHeader>
          <DialogTitle>Review running-order delay</DialogTitle>
          <DialogDescription>
            Shift this cue and later unfinished items. Completed items,
            durations and earlier parallel sessions stay in place. No messages
            are sent.
          </DialogDescription>
        </DialogHeader>
        <form
          className={styles.form}
          onSubmit={async (event) => {
            event.preventDefault();
            if (
              !stale &&
              preview.kind === 'ready' &&
              (await onSave(preview.agenda))
            )
              onClose();
          }}
        >
          <label className={styles.field} htmlFor="cue-delay-minutes">
            Delay in minutes
            <Input
              id="cue-delay-minutes"
              type="number"
              min={1}
              max={1440}
              step={1}
              required
              value={minutes}
              disabled={disabled}
              onChange={(event) => setMinutes(event.target.value)}
            />
          </label>
          {preview.kind === 'invalid' ? (
            <p role="alert" className="event-product-error">
              {preview.error}
            </p>
          ) : (
            <>
              <p className={styles.hint}>
                {preview.changes.length} unfinished items will move. Review all
                proposed times.
              </p>
              <div className={styles.scroll}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th scope="col">Cue</th>
                      <th scope="col">Current start</th>
                      <th scope="col">Proposed start</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.changes.map(({ before, after }) => (
                      <tr key={before.id}>
                        <th scope="row">{before.title}</th>
                        <td>{agendaTimeLabel(agendaStart(before))}</td>
                        <td>
                          {agendaTimeLabel(agendaStart(after))}
                          {preview.overlaps.has(after.id) && (
                            <p>Overlaps another item</p>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={styles.hint}>
                Last affected cue ends{' '}
                {agendaTimeLabel(
                  Math.max(
                    ...preview.changes.map(
                      ({ after }) => agendaStart(after) + after.duration,
                    ),
                  ),
                )}
                . Parallel sessions are allowed.
              </p>
            </>
          )}
          {stale && (
            <p role="alert" className="event-product-error">
              The running order changed. Close this review and review the latest
              schedule. A failed save can be retried from the retained plan.
            </p>
          )}
          <div className={styles.actions}>
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={disabled || stale || preview.kind !== 'ready'}
            >
              Apply delay
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
