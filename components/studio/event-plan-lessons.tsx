'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  EVENT_PHASES,
  EVENT_PHASE_LABELS,
  type EventPlan,
} from '@/lib/event-operations';
import {
  applyLessonChecklist,
  lessonChecklistSchema,
  type LessonChecklist,
  type LessonTask,
} from '@/lib/event-plan-enhancements';
import { downloadEventFile } from './event-product-ui';
import { useReadCache } from './read-cache';
import styles from './event-plan-tools.module.css';

type Row = LessonTask & { selected: boolean };
type Draft = { title: string; text: string; rows: Row[] };
export function EventPlanLessons({
  eventId,
  eventName,
  mode,
  plan,
  disabled,
  onClose,
  onSave,
}: {
  eventId: string;
  eventName: string;
  mode: 'prepare' | 'import';
  plan: EventPlan;
  disabled: boolean;
  onClose: () => void;
  onSave: (plan: EventPlan) => Promise<boolean>;
}) {
  const cache = useReadCache();
  const key = 'event-lesson-checklist:' + eventId + ':' + mode;
  const [draft, setDraft] = useState<Draft>(
    () =>
      cache.peekState<Draft>(key) ?? {
        title: `${eventName.slice(0, 120)} lessons`,
        text: '',
        rows: [],
      },
  );
  const [error, setError] = useState('');
  const [downloaded, setDownloaded] = useState(false);
  const importRequest = useRef(0);
  useEffect(
    () => () => {
      importRequest.current++;
    },
    [],
  );
  const selected = draft.rows
    .filter((row) => row.selected)
    .map(({ title, phase, notes }) => ({ title, phase, notes }));
  const checklist = lessonChecklistSchema.safeParse({
    kind: 'irsal-lesson-checklist',
    version: 1,
    title: draft.title,
    tasks: selected,
  });
  function update(next: Draft) {
    setDraft(next);
    cache.rememberState(key, next);
    setError('');
    setDownloaded(false);
  }
  function patch(index: number, value: Partial<Row>) {
    update({
      ...draft,
      rows: draft.rows.map((row, at) =>
        at === index ? { ...row, ...value } : row,
      ),
    });
  }
  function reviewLines(text: string) {
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (
      !lines.length ||
      lines.length > 40 ||
      lines.some((line) => line.length > 200)
    ) {
      setError(
        'Use 1 to 40 non-empty lines, with no more than 200 characters per lesson.',
      );
      return;
    }
    update({
      ...draft,
      text,
      rows: lines.map((title) => ({
        title,
        phase: 'prepare',
        notes: '',
        selected: false,
      })),
    });
  }
  async function importFile(file: File | undefined) {
    const request = ++importRequest.current;
    if (!file) return;
    update({ ...draft, rows: [] });
    if (file.size > 100000) {
      setError('Choose a lesson checklist smaller than 100 KB.');
      return;
    }
    try {
      const content = await file.text();
      if (request !== importRequest.current) return;
      const value: unknown = JSON.parse(content);
      const parsed = lessonChecklistSchema.safeParse(value);
      if (!parsed.success) {
        setError('This file is not a valid Irsal lesson checklist.');
        return;
      }
      update({
        title: parsed.data.title,
        text: '',
        rows: parsed.data.tasks.map((task) => ({ ...task, selected: false })),
      });
    } catch {
      if (request === importRequest.current)
        setError(
          'The lesson checklist could not be read. Choose a valid JSON file.',
        );
    }
  }
  async function apply(value: LessonChecklist) {
    try {
      const next = applyLessonChecklist(plan, value);
      if (next.tasks.length === plan.tasks.length) {
        setError(
          'These task titles are already in this checklist. Edit them or select different lessons.',
        );
        return;
      }
      if (await onSave(next)) {
        cache.rememberState(key, null);
        onClose();
      } else
        setError(
          'The plan could not be saved. Close this review and use Retry save to keep the retained tasks, or reload the saved plan.',
        );
    } catch {
      setError(
        'The selected lessons would exceed the 200-task limit. Remove tasks or select fewer lessons.',
      );
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !disabled) onClose();
      }}
    >
      <DialogContent className="event-product-dialog event-reviewed-dialog">
        <DialogHeader>
          <DialogTitle>
            {mode === 'prepare'
              ? 'Prepare next-event lessons'
              : 'Apply lesson checklist'}
          </DialogTitle>
          <DialogDescription>
            {mode === 'prepare'
              ? 'Write actions based on what you observed, then edit and approve the lessons to reuse. The downloaded checklist contains only the title and selected task text, stages and notes.'
              : 'Review and select the tasks to add to this event. Dates, handling notes and completion reset. Existing tasks stay in place; duplicate titles are skipped.'}
          </DialogDescription>
        </DialogHeader>
        <div className={styles.form + ' event-product-form'}>
          {mode === 'import' ? (
            <label className={styles.field}>
              Lesson checklist file
              <input
                className={styles.file}
                type="file"
                accept=".json,application/json"
                disabled={disabled}
                onChange={(event) => void importFile(event.target.files?.[0])}
              />
            </label>
          ) : (
            <>
              <label className={styles.field} htmlFor="lesson-lines">
                Lessons to turn into tasks, one per line
                <Textarea
                  id="lesson-lines"
                  maxLength={8000}
                  rows={4}
                  value={draft.text}
                  disabled={disabled}
                  onChange={(event) =>
                    update({ ...draft, text: event.target.value })
                  }
                  placeholder="Open check-in 15 minutes earlier"
                />
              </label>
              <div className="event-inline-actions">
                <Button
                  variant="outline"
                  disabled={disabled || !draft.text.trim()}
                  onClick={() => reviewLines(draft.text)}
                >
                  Review lesson lines
                </Button>
                {plan.reflection && (
                  <Button
                    variant="ghost"
                    disabled={disabled}
                    onClick={() => reviewLines(plan.reflection)}
                  >
                    Use event note lines
                  </Button>
                )}
              </div>
            </>
          )}
          {!!draft.rows.length && (
            <>
              <label className={styles.field} htmlFor="lesson-checklist-name">
                Checklist name
                <Input
                  id="lesson-checklist-name"
                  value={draft.title}
                  maxLength={150}
                  disabled={disabled}
                  onChange={(event) =>
                    update({ ...draft, title: event.target.value })
                  }
                />
              </label>
              <div className={styles.scroll}>
                {draft.rows.map((row, index) => (
                  <div key={index} className={styles.lesson}>
                    <label className={styles.selectLesson}>
                      <input
                        type="checkbox"
                        checked={row.selected}
                        disabled={disabled}
                        onChange={(event) =>
                          patch(index, { selected: event.target.checked })
                        }
                      />
                      Approve lesson {index + 1}
                    </label>
                    <label className={styles.field}>
                      Task {index + 1}
                      <Input
                        value={row.title}
                        maxLength={200}
                        disabled={disabled}
                        onChange={(event) =>
                          patch(index, { title: event.target.value })
                        }
                      />
                    </label>
                    <label className={styles.field}>
                      Stage for task {index + 1}
                      <select
                        value={row.phase}
                        disabled={disabled}
                        onChange={(event) => {
                          const phase = EVENT_PHASES.find(
                            (phase) => phase === event.target.value,
                          );
                          if (phase) patch(index, { phase });
                        }}
                      >
                        {EVENT_PHASES.map((phase) => (
                          <option key={phase} value={phase}>
                            {EVENT_PHASE_LABELS[phase]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={styles.field}>
                      Notes for task {index + 1}
                      <Textarea
                        maxLength={1500}
                        rows={2}
                        value={row.notes}
                        disabled={disabled}
                        onChange={(event) =>
                          patch(index, { notes: event.target.value })
                        }
                      />
                    </label>
                  </div>
                ))}
              </div>
              <p className={styles.hint}>
                {selected.length} of {draft.rows.length} lessons approved. No
                guests, conversation, spending or payment records are included.
                Review task text for private details before sharing the file.
              </p>
            </>
          )}
          {error && (
            <p className="event-product-error" role="alert">
              {error}
            </p>
          )}
          {downloaded && (
            <output className={styles.hint}>
              Checklist downloaded. In the next event, open Checklist, Plan
              options, then Apply lesson checklist.
            </output>
          )}
          <div className={styles.actions}>
            <Button variant="outline" disabled={disabled} onClick={onClose}>
              Close
            </Button>
            {mode === 'prepare' ? (
              <Button
                disabled={disabled || !checklist.success}
                onClick={() => {
                  if (!checklist.success) return;
                  downloadEventFile(
                    JSON.stringify(checklist.data, null, 2),
                    'event-lesson-checklist.json',
                    'application/json',
                  );
                  setDownloaded(true);
                }}
              >
                Download approved checklist
              </Button>
            ) : (
              <Button
                disabled={disabled || !checklist.success}
                onClick={() => {
                  if (checklist.success) void apply(checklist.data);
                }}
              >
                Add approved tasks
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
