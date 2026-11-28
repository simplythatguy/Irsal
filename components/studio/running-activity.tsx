'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import type { StudioAgentRun } from '@/lib/studio-agent-runs';
import {
  AgentGlyph,
  ShineIcon,
  elapsed,
  toolIcon,
  useClock,
} from './agent-run-activity';

/**
 * Work still running that the organizer cannot currently see in Chat:
 * running tools, subagents and reviews waiting off screen or on another
 * screen. Rows join and leave one at a time as they scroll out of or back
 * into view, start or finish. Layout follows T3 Code's agent list.
 */
type Item = {
  key: string;
  kind: 'tool' | 'agent';
  tool: string;
  label: string;
  startedAt: string;
  review: boolean;
  /** The subagent's name, brief and tools, for its kind icon. */
  agent?: { name: string; instruction: string; tools: { tool: string }[] };
};
type Row = Item & { leaving?: boolean };

const INITIAL_ROWS = 5;
const LEAVE_MS = 220;

export function runningActivity(runs: StudioAgentRun[]): Item[] {
  const items: Item[] = [];
  for (const run of runs) {
    if (run.status !== 'thinking' && run.status !== 'working') continue;
    for (const tool of run.tools) {
      // Subagents appear individually below, not as their delegation step.
      if (tool.tool === 'delegate_tasks') continue;
      if (tool.status !== 'running' && tool.status !== 'needs_confirmation')
        continue;
      items.push({
        key: 'tool:' + tool.id,
        kind: 'tool',
        tool: tool.tool,
        label: tool.label,
        startedAt: tool.startedAt,
        review: tool.status === 'needs_confirmation',
      });
    }
    for (const child of run.children)
      if (child.status === 'thinking' || child.status === 'working')
        items.push({
          agent: child,
          key: 'agent:' + child.id,
          kind: 'agent',
          tool: 'delegate_tasks',
          label: child.name,
          startedAt: child.startedAt,
          review: false,
        });
  }
  return items;
}

const signature = (rows: Row[]) =>
  rows.map((row) => row.key + (row.leaving ? '-' : '+') + row.label).join('|');

export function RunningActivity({
  runs,
  visible,
  onOpen,
}: {
  runs: StudioAgentRun[];
  /** Activity rows currently on screen in Chat. */
  visible: ReadonlySet<string>;
  onOpen: (key: string) => void;
}) {
  const current = runningActivity(runs).filter(
    (item) => !visible.has(item.key),
  );
  const [rows, setRows] = useState<Row[]>([]);
  // Phones start as a compact pill so page headers stay usable.
  const [expanded, setExpanded] = useState(
    () => !window.matchMedia('(max-width: 640px)').matches,
  );
  const [limit, setLimit] = useState(INITIAL_ROWS);
  // Reconcile during render: rows that disappear stay briefly as leaving so
  // they can animate out; new rows append in order.
  const next: Row[] = rows.map((row) => {
    const item = current.find((value) => value.key === row.key);
    return item ? item : { ...row, leaving: true };
  });
  for (const item of current)
    if (!rows.some((row) => row.key === item.key)) next.push(item);
  if (signature(next) !== signature(rows)) setRows(next);
  const leaving = rows.some((row) => row.leaving);
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(
      () => setRows((value) => value.filter((row) => !row.leaving)),
      LEAVE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [leaving]);
  const now = useClock(rows.length > 0);
  if (!rows.length) return null;
  const live = rows.filter((row) => !row.leaving);
  const reviews = live.filter((row) => row.review).length;
  const shown = rows.slice(0, limit);
  const hidden = rows.length - shown.length;
  return (
    <aside
      className="running-activity"
      aria-label="Running in the background"
      data-leaving={!live.length || undefined}
    >
      <button
        type="button"
        className="running-activity-header"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <span>
          Running{!expanded && ` (${live.length})`}
        </span>
        <span aria-hidden="true" className="running-activity-line" />
        {reviews > 0 && (
          <span className="running-activity-review">
            {reviews === 1 ? '1 needs review' : `${reviews} need review`}
          </span>
        )}
        <ChevronDown aria-hidden="true" className="running-activity-chevron" />
      </button>
      {expanded && (
        <ul className="running-activity-list">
          {shown.map((row) => (
            <li
              key={row.key}
              className="running-activity-row"
              data-leaving={row.leaving || undefined}
              aria-hidden={row.leaving || undefined}
            >
              <div>
                <button
                  type="button"
                  data-review={row.review || undefined}
                  disabled={row.leaving}
                  onClick={() => onOpen(row.key)}
                  aria-label={`Show ${row.label} in Chat`}
                >
                  <span className="running-activity-icon">
                    {row.agent ? (
                      <AgentGlyph
                        child={{ ...row.agent, status: 'working' }}
                      />
                    ) : (
                      <ShineIcon icon={toolIcon(row.tool)} active={!row.review} />
                    )}
                  </span>
                  <span
                    className={
                      'running-activity-label' +
                      (row.review ? '' : ' agent-shimmer')
                    }
                  >
                    {row.label}
                  </span>
                  <span className="running-activity-meta">
                    {row.review
                      ? 'Review'
                      : elapsed(row.startedAt, undefined, now)}
                  </span>
                </button>
              </div>
            </li>
          ))}
          {hidden > 0 && (
            <li>
              <button
                type="button"
                className="running-activity-more"
                onClick={() => setLimit(limit + INITIAL_ROWS)}
              >
                <Plus aria-hidden="true" />
                Show {Math.min(hidden, INITIAL_ROWS)} more
              </button>
            </li>
          )}
        </ul>
      )}
    </aside>
  );
}
