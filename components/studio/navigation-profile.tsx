'use client';
import { useContext, useEffect, useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { SessionContext } from '@/components/auth/session-context';
import {
  accountRequest,
  PROFILE_UPDATED_EVENT,
  type Profile,
} from '@/components/auth/account-request';
import { useReadCache } from './read-cache';
import { loadSettings } from './screen-modules';
import { RailTooltip } from './rail-tooltip';

export function NavigationProfile({
  current = false,
  tooltip = false,
  tooltipSide,
  onNavigate,
}: {
  current?: boolean;
  tooltip?: boolean;
  tooltipSide?: 'right' | 'bottom';
  onNavigate: () => void;
}) {
  const cache = useReadCache();
  const user = useContext(SessionContext);
  const userId = user?.id;
  const [profile, setProfile] = useState<Partial<Profile>>(
    () => cache.peek<Profile>('profile') ?? {},
  );
  useEffect(() => {
    if (!userId) return;
    let active = true;
    const controller = new AbortController();
    const update = (event: Event) => {
      const changes = (event as CustomEvent<Partial<Profile>>).detail;
      const cached = cache.peek<Profile>('profile');
      if (cached) cache.remember('profile', { ...cached, ...changes });
      setProfile((previous) => ({ ...previous, ...changes }));
    };
    window.addEventListener(PROFILE_UPDATED_EVENT, update);
    void cache.read(
      'profile',
      (sharedSignal) => accountRequest('', undefined, 'GET', sharedSignal),
      false,
      controller.signal,
    )
      .then((result) => {
        if (active) setProfile((previous) => ({ ...result, ...previous }));
      })
      .catch(() => {
        /* Session initials remain usable if the profile is unavailable. */
      });
    return () => {
      active = false;
      controller.abort();
      window.removeEventListener(PROFILE_UPDATED_EVENT, update);
    };
  }, [userId, cache]);
  const email = profile.email ?? user?.email ?? '';
  const name =
    profile.firstName?.trim() || email.split('@')[0] || 'Your account';
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join('')
    .toUpperCase();
  const avatar = (
    <Avatar className="nav-profile-avatar">
      {profile.avatarUrl ? (
        <AvatarImage src={profile.avatarUrl} alt="" />
      ) : null}
      <AvatarFallback>{initials}</AvatarFallback>
    </Avatar>
  );
  return (
    <RailTooltip label="Settings" enabled={tooltip} side={tooltipSide} slot="tooltip-trigger">
      <button
        type="button"
        className="nav-profile-trigger"
        aria-label={'Open settings for ' + name}
        data-prefetch-href="#settings"
        onPointerEnter={() => void loadSettings().catch(() => {})}
        onFocus={() => void loadSettings().catch(() => {})}
        aria-current={current ? 'page' : undefined}
        onClick={onNavigate}
      />
      {avatar}
    </RailTooltip>
  );
}
