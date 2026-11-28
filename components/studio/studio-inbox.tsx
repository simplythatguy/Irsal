'use client';
import { lazy, Suspense, useSyncExternalStore } from 'react';
import { Bell, CalendarDays, Check, List, MoreHorizontal, TriangleAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { InboxView } from '@/lib/studio-route';
import { momentLabel } from '@/lib/moment-label';
import { openStudioHash } from '@/hooks/use-studio-location';
import { ReadPlaceholder } from './read-placeholder';
import type { useStudioNotices } from './studio-notices';
import { loadAudience, loadInbox } from './screen-modules';
import { InboxAttention } from './studio-overview';

const Messages = loadInbox.Screen;
const Contacts = loadAudience.Screen;
const SocialActivity = lazy(() => import('./social-activity').then((module) => ({ default: module.SocialActivity })));
const SocialCalendar = lazy(() => import('./social-calendar').then((module) => ({ default: module.SocialCalendar })));

const VIEWS: { value: InboxView; label: string }[] = [
  { value: 'messages', label: 'Messages' },
  { value: 'activity', label: 'Activity' },
  { value: 'contacts', label: 'Contacts' },
];

/** Needs attention is pinned above the timeline and removed posts sit behind the ··· menu, so
 * neither is a standing filter; either shows as the current filter while it applies. */
const FILTERS = [
  ['all', 'All'],
  ['scheduled', 'Upcoming'],
  ['published', 'Live'],
  ['deleted', 'Removed'],
  ['attention', 'Needs attention'],
] as const;
const OCCASIONAL_FILTERS: readonly string[] = ['deleted', 'attention'];

const NOTICE_ICONS = { success: Check, error: TriangleAlert, info: Bell } as const;

/** Where the Inbox has room for Messages' two panes, Activity puts its month beside the posts. */
const SPLIT = '(min-width: 900px)';
function useSplit() {
  return useSyncExternalStore(
    (change) => {
      const query = matchMedia(SPLIT);
      query.addEventListener('change', change);
      return () => query.removeEventListener('change', change);
    },
    () => matchMedia(SPLIT).matches,
    () => false,
  );
}

function inboxHref(view: InboxView, query: Record<string, string> = {}) {
  const params = new URLSearchParams({ view });
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
  return '#inbox?' + params;
}

/** Inbox: account-level messages, all-event activity and contacts behind one segmented control. */
export function StudioInbox({
  view,
  query,
  notices,
  onManageAccounts,
}: {
  view: InboxView;
  query: URLSearchParams;
  notices: ReturnType<typeof useStudioNotices>;
  onManageAccounts: () => void;
}) {
  const values = Object.fromEntries(query);
  const split = useSplit();
  // Beside the list the month is the calendar, so there is no layout to switch: a chosen day
  // filters the list and choosing it again shows every day. Phones switch between the two.
  const calendar = !split && query.get('layout') === 'calendar';
  const day = split ? (values.day ?? '') : '';
  const filter = FILTERS.some(([value]) => value === values.filter) ? values.filter : 'all';
  const filterQuery = filter === 'all' ? '' : filter;
  const dayHref = (key: string) =>
    split
      ? inboxHref('activity', key === day ? { filter: filterQuery, month: key.slice(0, 7) } : { filter: filterQuery, day: key })
      : inboxHref('activity', { filter: filterQuery, layout: 'calendar', day: key });
  const monthHref = (key: string) => inboxHref('activity', { filter: filterQuery, month: key.slice(0, 7) });
  const layoutHref = inboxHref('activity', { filter: filterQuery, layout: calendar ? '' : 'calendar', day: calendar ? '' : (values.day ?? '') });
  const filterHref = (value: string) =>
    inboxHref('activity', {
      filter: value === 'all' ? '' : value,
      layout: calendar ? 'calendar' : '',
      day: calendar || split ? (values.day ?? '') : '',
      month: split ? (values.month ?? '') : '',
    });
  return (
    <section className="studio-inbox ds-screen" data-column="event" data-view={view} aria-labelledby="studio-inbox-title">
      <header className="studio-inbox-heading ds-screen-head">
        <h1 id="studio-inbox-title">Inbox</h1>
        <nav className="studio-segmented" aria-label="Inbox views">
          {VIEWS.map((item) => (
            <a
              key={item.value}
              href={inboxHref(item.value)}
              aria-current={item.value === view ? 'page' : undefined}
              data-prefetch-href={inboxHref(item.value)}
            >
              {item.label}
            </a>
          ))}
        </nav>
      </header>
      {view === 'messages' && (
        <Suspense fallback={<ReadPlaceholder label="Opening inbox" />}>
          <Messages
            monitoring={{
              query: values,
              onNavigate: (next, replace) => {
                const href = inboxHref('messages', next);
                if (!replace) {
                  openStudioHash(href);
                  return;
                }
                window.history.replaceState(window.history.state, '', href);
                window.dispatchEvent(new HashChangeEvent('hashchange'));
              },
              onManageAccounts,
            }}
          />
        </Suspense>
      )}
      {view === 'contacts' && (
        <Suspense fallback={<ReadPlaceholder label="Opening contacts" />}>
          <Contacts
            monitoring={{
              account: values.account ?? '',
              onAccountChange: (account) => openStudioHash(inboxHref('contacts', { account })),
              onManageAccounts,
            }}
          />
        </Suspense>
      )}
      {view === 'activity' && (
        <div className="ibx-activity" data-split={split || undefined}>
          {split && (
            <aside className="ibx-activity-month" aria-label="Publishing calendar">
              <Suspense fallback={<ReadPlaceholder label="Reading scheduled posts" />}>
                <SocialCalendar filter={filter} dayHref={dayHref} monthHref={monthHref} part="month" pressed={!!day} />
              </Suspense>
            </aside>
          )}
          <div className="ibx-activity-main">
            <InboxAttention />
            {!!notices.notices.length && (
              <section className="ibx-notices" aria-labelledby="inbox-notices-title">
                <div className="ibx-section-heading">
                  <h2 id="inbox-notices-title">Notifications</h2>
                  <Button variant="ghost" size="sm" onClick={notices.clear} aria-label="Clear notifications">
                    Clear all
                  </Button>
                </div>
                <ul className="studio-inbox-notices">
                  {notices.notices.map((notice) => {
                    const Icon = NOTICE_ICONS[notice.kind];
                    return (
                      <li key={notice.id}>
                        <a href={notice.href ?? undefined} aria-disabled={!notice.href || undefined}>
                          <span className="ibx-notice-icon" data-tone={notice.kind} aria-hidden="true">
                            <Icon size={16} />
                          </span>
                          <span data-kind={notice.kind}>{notice.text}</span>
                          <time dateTime={notice.at}>{momentLabel(notice.at)}</time>
                        </a>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={'Dismiss notification: ' + notice.text}
                          title="Dismiss notification"
                          onClick={() => notices.dismiss(notice.id)}
                        >
                          <X size={16} aria-hidden="true" />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            <section className="ibx-timeline" aria-labelledby="inbox-activity-title">
              <h2 id="inbox-activity-title" className="sr-only">
                Posts
              </h2>
              <div className="ibx-toolbar">
                <nav className="ds-filters" aria-label="Filter deliveries">
                  {FILTERS.filter(([value]) => !OCCASIONAL_FILTERS.includes(value) || filter === value).map(([value, label]) => {
                    const href = filterHref(value);
                    return (
                      <a key={value} href={href} data-prefetch-href={href} aria-current={filter === value ? 'page' : undefined}>
                        {label}
                      </a>
                    );
                  })}
                </nav>
                <DropdownMenu>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <DropdownMenuTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="icon"
                              className="ibx-layout"
                              aria-label="More filters"
                              data-active={filter === 'deleted' || undefined}
                            />
                          }
                        />
                      }
                    >
                      <MoreHorizontal size={18} aria-hidden="true" />
                    </TooltipTrigger>
                    <TooltipContent>More filters</TooltipContent>
                  </Tooltip>
                  <DropdownMenuContent align="end">
                    <DropdownMenuCheckboxItem
                      checked={filter === 'deleted'}
                      onCheckedChange={(checked) => openStudioHash(filterHref(checked ? 'deleted' : 'all'))}
                    >
                      Removed posts
                    </DropdownMenuCheckboxItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                {!split && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <a
                          href={layoutHref}
                          data-prefetch-href={layoutHref}
                          className="ibx-layout"
                          aria-label={calendar ? 'Show as list' : 'Show calendar'}
                        />
                      }
                    >
                      {calendar ? <List size={18} aria-hidden="true" /> : <CalendarDays size={18} aria-hidden="true" />}
                    </TooltipTrigger>
                    <TooltipContent>{calendar ? 'Show as list' : 'Show calendar'}</TooltipContent>
                  </Tooltip>
                )}
              </div>
              <Suspense fallback={<ReadPlaceholder label="Opening activity" />}>
                {calendar || day ? (
                  <SocialCalendar filter={filter} dayHref={dayHref} part={split ? 'day' : 'both'} />
                ) : (
                  <SocialActivity
                    onCompose={() => {
                      window.location.hash = '#events';
                    }}
                  />
                )}
              </Suspense>
            </section>
          </div>
        </div>
      )}
    </section>
  );
}
