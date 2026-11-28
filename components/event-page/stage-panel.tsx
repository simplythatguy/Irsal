'use client';
import type { ReactNode } from 'react';
import { Bell, ChevronRight, FileText, Image, PencilLine, Play, Share2, Timer, UserPlus } from 'lucide-react';
import type { StageDestination, StageIcon, StagePanel, StageRow } from '@/lib/event-stage';
import type { SocialPlatform } from '@/lib/social-platforms';
import { SocialPlatformIcon } from '@/components/studio/social-platform-icon';
import { DrawnTick, ProgressTrack } from '@/components/studio/climbing-count';

const ICONS = {
  share: Share2,
  bell: Bell,
  now: Play,
  next: Timer,
  walk_in: UserPlus,
  report: FileText,
  notes: PencilLine,
  poster: Image,
} as const;

function Mark({ icon }: { icon: StageIcon | 'ready' | 'attention' }) {
  if (icon === 'ready')
    return (
      <span className="ep-stage-mark" data-tone="ready" aria-hidden="true">
        <DrawnTick size={20} />
      </span>
    );
  if (icon === 'attention') return <span className="ep-stage-mark" data-tone="attention" aria-hidden="true" />;
  if (typeof icon === 'object')
    return (
      <span className="ep-stage-icon" data-platform aria-hidden="true">
        <SocialPlatformIcon platform={icon.platform as SocialPlatform} />
      </span>
    );
  const Icon = ICONS[icon];
  return (
    <span className="ep-stage-icon" aria-hidden="true">
      <Icon size={18} strokeWidth={1.75} />
    </span>
  );
}

function rowParts(row: Exclude<StageRow, { kind: 'task' }>) {
  switch (row.kind) {
    case 'ready':
      return {
        mark: 'ready' as const,
        end: (
          <span className="ep-stage-value">
            {row.value}
            {row.detail && <span className="ep-stage-detail"> · {row.detail}</span>}
          </span>
        ),
      };
    case 'missing':
      return { mark: 'attention' as const, end: <span className="ep-stage-value">{row.action}</span> };
    case 'value':
      return {
        mark: row.icon,
        end: (
          <span className="ep-stage-value ds-num">
            {row.value}
          </span>
        ),
      };
    case 'nudge':
      return { mark: row.icon, end: <span className="ep-stage-value" data-tone="needs">{row.action}</span> };
  }
}

/**
 * The event's moment under the action row: up to four live rows, each opening its
 * existing tool, then Manage. Rows only open places; none writes on its own.
 */
export function StagePanelView({
  panel,
  task,
  onOpen,
  href,
  onManage,
  manageHref,
}: {
  panel: StagePanel;
  /** The next Plan task row, rendered where the panel places it. */
  task: ReactNode;
  onOpen: (to: StageDestination) => void;
  href?: (to: StageDestination) => string | undefined;
  onManage: () => void;
  manageHref?: string;
}) {
  const rows = panel.rows.filter((row) => row.kind !== 'task' || task);
  const list = (items: StageRow[], offset = 0) => (
    <ul className="ep-stage-rows">
      {items.map((row, index) => {
        if (row.kind === 'task')
          return (
            <li key="task" className="ep-stage-task" style={{ animationDelay: `${(offset + index) * 40}ms` }}>
              {task}
            </li>
          );
        const { mark, end } = rowParts(row);
        return (
          <li key={row.id} style={{ animationDelay: `${(offset + index) * 40}ms` }}>
            <button
              type="button"
              className="ep-stage-row"
              data-row={row.id}
              data-prefetch-href={href?.(row.to)}
              onClick={() => onOpen(row.to)}
            >
              <Mark icon={mark} />
              <span className="ep-stage-label">{row.label}</span>
              {end}
              <ChevronRight className="ep-stage-chevron" size={16} aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
  return (
    <section className="ep-stage" aria-labelledby={rows.length ? 'ep-stage-title' : undefined}>
      {!!rows.length && (
        <div className="ep-stage-group">
          <h2 id="ep-stage-title">{panel.title}</h2>
          {panel.progress && <ProgressTrack value={panel.progress.value} max={panel.progress.max} />}
          {list(rows)}
        </div>
      )}
      {!!panel.after?.rows.length && (
        <div className="ep-stage-group">
          <h2 id="ep-stage-after">{panel.after.title}</h2>
          {list(panel.after.rows, rows.length)}
        </div>
      )}
      <button type="button" className="ep-stage-manage" data-prefetch-href={manageHref} onClick={onManage}>
        Manage
        <ChevronRight size={14} aria-hidden="true" />
      </button>
    </section>
  );
}
