'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { ChevronLeft, Inbox, Plus, Search } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { keybindAria, keybindLabel } from '@/lib/studio-keybinds';
import type { StudioRoute } from '@/lib/studio-route';
import { NavigationProfile } from './navigation-profile';
import { RailTooltip } from './rail-tooltip';

/**
 * Desktop: one 56px bar with the Irsal mark (Home), the open event's title, then the event's
 * own actions, New event, Search, Inbox and the profile picture. Home's own New event button replaces
 * the bar's; Search, Inbox and the profile picture keep their place. Phones: Home shows profile, Search,
 * Inbox and +; every other screen shows Back, the open event's title, Search and the event's More
 * menu, and names itself once as its page title. A phone screen with its own search field (Inbox,
 * Invite) leaves Search out of its header, so its field is its only search.
 */
export function StudioHeader({
  route,
  isPhone,
  title,
  eventActions,
  inboxUnread,
  backHref,
  onNew,
  onSearch,
  onSearchIntent,
  searchKeybind,
}: {
  route: StudioRoute | null;
  isPhone: boolean;
  title: ReactNode;
  eventActions: ReactNode;
  inboxUnread: boolean;
  backHref: string | null;
  onNew: () => void;
  onSearch: () => void;
  /** Hover or focus warms the palette's code. */
  onSearchIntent: () => void;
  /** The customizable Search keybind, such as Mod+K; empty when unassigned. */
  searchKeybind: string;
}) {
  const kind = route?.kind ?? 'home';
  useScreenFocus(route);
  const profile = (
    <NavigationProfile
      tooltip={!isPhone}
      tooltipSide="bottom"
      current={kind === 'settings'}
      onNavigate={() => {
        window.location.hash = '#settings';
      }}
    />
  );
  const inboxHref = inboxUnread ? '#inbox?view=activity' : '#inbox?view=messages';
  const inbox = (
    <RailTooltip label="Inbox" enabled={!isPhone} side="bottom">
      <a
        href={inboxHref}
        className={buttonVariants({ variant: 'ghost', size: 'icon', className: 'studio-inbox-trigger' })}
        data-slot="button"
        data-variant="ghost"
        data-size="icon"
        aria-label={inboxUnread ? 'Inbox, unread activity' : 'Inbox'}
        aria-current={kind === 'inbox' ? 'page' : undefined}
        data-prefetch-href={inboxHref}
      />
      <Inbox size={20} aria-hidden="true" />
      {inboxUnread && <span className="studio-unread-dot" aria-hidden="true" />}
    </RailTooltip>
  );
  const create = (
    <RailTooltip label="New event" enabled={!isPhone} side="bottom">
      <Button
        variant="ghost"
        size="icon"
        className="studio-new-event"
        aria-label="New event"
        onClick={onNew}
      />
      <Plus size={21} aria-hidden="true" />
    </RailTooltip>
  );
  const search = isPhone ? (
    <RailTooltip label="Search" enabled={false} side="bottom">
      <Button
        variant="ghost"
        size="icon"
        className="studio-search-trigger"
        aria-label="Search"
        aria-haspopup="dialog"
        onClick={onSearch}
        onPointerEnter={onSearchIntent}
        onFocus={onSearchIntent}
      />
      <Search size={20} aria-hidden="true" />
    </RailTooltip>
  ) : (
    <button
      type="button"
      className="studio-search-field"
      aria-haspopup="dialog"
      aria-keyshortcuts={searchKeybind ? keybindAria(searchKeybind) : undefined}
      onClick={onSearch}
      onPointerEnter={onSearchIntent}
      onFocus={onSearchIntent}
    >
      <Search size={16} aria-hidden="true" />
      <span>Search</span>
      {searchKeybind && <kbd aria-hidden="true">{keybindLabel(searchKeybind)}</kbd>}
    </button>
  );
  if (isPhone && kind === 'home')
    return (
      <header className="studio-header" data-phone="" data-kind="home">
        {profile}
        <span className="studio-header-spacer" />
        {search}
        {inbox}
        {create}
      </header>
    );
  if (isPhone)
    return (
      <header className="studio-header" data-phone="" data-kind={kind}>
        <a
          href={backHref ?? '#events'}
          className={buttonVariants({ variant: 'ghost', size: 'icon', className: 'studio-back' })}
          data-slot="button"
          data-variant="ghost"
          data-size="icon"
          aria-label="Back"
        >
          <ChevronLeft size={22} aria-hidden="true" />
        </a>
        <div className="studio-header-title">{title}</div>
        <div className="studio-header-actions">
          {!hasOwnSearch(route) && search}
          {eventActions}
        </div>
      </header>
    );
  return (
    <header className="studio-header" data-kind={kind}>
      <a className="studio-mark" href="#events" aria-label="Home" data-prefetch-href="#events">
        {/* oxlint-disable-next-line next/no-img-element */}
        <img src="/irsal-icon.png" width={28} height={28} alt="" decoding="async" />
      </a>
      <div className="studio-header-title">{title}</div>
      {/* Search, Inbox and the profile picture keep one place on every screen; New event and an
          event's own actions sit before Search, so Home, whose own New event replaces the bar's,
          leaves no gap among them. */}
      <div className="studio-header-actions">
        {eventActions}
        {kind !== 'home' && create}
        {search}
        {inbox}
        {profile}
      </div>
    </header>
  );
}

function hasOwnSearch(route: StudioRoute | null) {
  return route?.kind === 'inbox' || (route?.kind === 'event' && route.screen === 'invite');
}

/** Back to the screen a sub-screen opened from: a ‹ in its title's row on desktop. */
export function StudioBackLink({ href, label }: { href: string; label: string }) {
  return (
    <nav className="studio-back-row" aria-label="Back">
      <RailTooltip label={label} enabled side="bottom">
        <a
          href={href}
          className={buttonVariants({ variant: 'ghost', size: 'icon', className: 'studio-back-link' })}
          data-slot="button"
          data-variant="ghost"
          data-size="icon"
          aria-label={label}
          data-prefetch-href={href}
        />
        <ChevronLeft size={20} aria-hidden="true" />
      </RailTooltip>
    </nav>
  );
}

function screenKey(route: StudioRoute | null) {
  if (!route) return 'home';
  if (route.kind === 'event') return `event/${route.eventId}/${route.screen}/${route.row ?? ''}`;
  if (route.kind === 'settings') return `settings/${route.path.join('/')}`;
  if (route.kind === 'inbox') return `inbox/${route.view}`;
  return 'home';
}

/** A new screen takes focus at its title when the control that led there has gone, so keyboard
 * and screen reader users land at the top of the screen instead of on the page body. */
function useScreenFocus(route: StudioRoute | null) {
  const key = screenKey(route);
  const previous = useRef(key);
  useEffect(() => {
    if (previous.current === key) return;
    previous.current = key;
    let frame = 0;
    let tries = 0;
    const settle = () => {
      const active = document.activeElement;
      if (active && active !== document.body) return;
      const title = document.querySelector<HTMLElement>('main h1');
      if (!title) {
        if (++tries < 30) frame = requestAnimationFrame(settle);
        return;
      }
      if (!title.hasAttribute('tabindex')) title.tabIndex = -1;
      title.focus({ preventScroll: true });
    };
    frame = requestAnimationFrame(settle);
    return () => cancelAnimationFrame(frame);
  }, [key]);
}
