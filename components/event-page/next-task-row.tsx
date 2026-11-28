'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { api } from '@/lib/client';
import { nextEventTask } from '@/lib/event-planning';
import { nextTaskValue } from '@/lib/event-stage';
import { EVENT_PHASE_LABELS, type EventPlanRecord, type EventTask } from '@/lib/event-operations';
import { useReadCache } from '@/components/studio/read-cache';
import { DrawnTick } from '@/components/studio/climbing-count';
import { completeTask, planCountLabel } from './host-page-model';

const ADVANCE_MS = 1300;

/** Shared with Plan, so a save started here blocks a concurrent Plan save until it settles. */
type PlanOperation = {
  kind: 'save' | 'task-move' | 'reload';
  promise: Promise<EventPlanRecord>;
};

type Completion = {
  task: EventTask;
  count: string;
  /** The last open task stays ticked instead of leaving an empty gap. */
  final?: boolean;
};

export function NextTaskRow({
  eventId,
  record,
  today,
  disabled,
  onOpen,
  onReload,
}: {
  eventId: string;
  record: EventPlanRecord;
  today: string;
  disabled: boolean;
  onOpen: (taskId: string) => void;
  onReload: () => void;
}) {
  const cache = useReadCache();
  const url = '/api/events/' + eventId + '/plan',
    operationKey = 'event-plan-operation:' + eventId;
  const [completion, setCompletion] = useState<Completion | null>(null);
  const [entering, setEntering] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ task: EventTask; message: string } | null>(
    null,
  );
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const preferred = cache.peekState<string>('event-next-task:' + eventId) ?? null;
  const next = nextEventTask(record.plan.tasks, today, preferred)?.task ?? null;
  const task = completion?.task ?? next;

  async function complete(target: EventTask) {
    if (completion || disabled || cache.peekState(operationKey)) return;
    const plan = completeTask(record.plan, target.id);
    setFailed(null);
    setEntering(null);
    setCompletion({ task: target, count: planCountLabel(plan) });
    const operation: PlanOperation = {
      kind: 'task-move',
      promise: api<EventPlanRecord>(url, {
        method: 'PUT',
        body: JSON.stringify({ revision: record.revision, plan }),
      })
        .then((result) => {
          if (cache.peekState(operationKey) !== operation) return result;
          const known = cache.peek<EventPlanRecord>(url);
          const latest = known && known.revision > result.revision ? known : result;
          cache.remember(url, latest);
          return latest;
        })
        .finally(() => {
          if (cache.peekState(operationKey) === operation)
            cache.rememberState(operationKey, null);
        }),
    };
    cache.rememberState(operationKey, operation);
    try {
      const [saved] = await Promise.all([
        operation.promise,
        new Promise((resolve) => setTimeout(resolve, ADVANCE_MS)),
      ]);
      if (!mounted.current) return;
      const following = nextEventTask(saved.plan.tasks, today, preferred)?.task;
      if (following) {
        setCompletion(null);
        setEntering(following.id);
      } else {
        setCompletion((value) => value && { ...value, final: true });
      }
    } catch (error) {
      if (!mounted.current) return;
      setCompletion(null);
      setFailed({
        task: target,
        message: error instanceof Error ? error.message : 'Not saved.',
      });
    }
  }

  const total = record.plan.tasks.length;
  if (completion?.final || (!task && total > 0))
    return (
      <div className="ep-next" data-complete="">
        <span className="ep-next-mark" aria-hidden="true">
          <DrawnTick size={20} draw={!!completion?.final} />
        </span>
        <p className="ep-next-open" aria-live="polite">
          <span className="ep-next-text">
            <span className="ep-next-title">All {total} done.</span>
          </span>
        </p>
      </div>
    );
  if (!task) return null;
  const done = !!completion;
  // The row ends in this task's due day or owner, and once it is done, the plan's progress. Without
  // either, its stage sits under the title as quiet meta, never where a value goes.
  const value = done ? completion.count : nextTaskValue(task, today);
  return (
    <>
      <div
        key={task.id}
        className="ep-next"
        data-done={done || undefined}
        data-entering={entering === task.id || undefined}
      >
        <button
          type="button"
          className="ep-next-mark"
          data-done={done || undefined}
          aria-label={'Complete ' + task.title}
          aria-pressed={done}
          disabled={disabled}
          onClick={() => void complete(task)}
        >
          {done && <Check size={13} strokeWidth={3} aria-hidden="true" />}
        </button>
        <button type="button" className="ep-next-open" onClick={() => onOpen(task.id)}>
          <span className="ep-next-text">
            <span className="ep-next-title">{task.title}</span>
            {value ? (
              <span className="ep-next-due ds-num" aria-live="polite">
                {value}
              </span>
            ) : (
              <span className="ep-next-meta">{EVENT_PHASE_LABELS[task.phase]}</span>
            )}
          </span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
      {failed && (
        <div className="ep-next-error" role="alert">
          <span>{failed.message}</span>
          <button
            type="button"
            className="ep-ghost"
            onClick={() => {
              setFailed(null);
              void complete(failed.task);
            }}
          >
            Retry
          </button>
          <button
            type="button"
            className="ep-ghost"
            onClick={() => {
              setFailed(null);
              onReload();
            }}
          >
            Reload
          </button>
        </div>
      )}
    </>
  );
}
