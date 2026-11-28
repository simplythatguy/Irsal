'use client';
import type { ComponentProps, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { PLATFORM_NAMES, type SocialPlatform } from '@/lib/social-contract';
import { SocialPlatformIcon } from './social-platform-icon';

/** Provider inbox platforms use Zernio's names; the icon set uses Irsal's. */
export function inboxPlatform(platform: string): SocialPlatform | null {
  const value = platform === 'twitter' ? 'x' : platform;
  return value in PLATFORM_NAMES ? (value as SocialPlatform) : null;
}

/** The short platform name for sentences: X, not X (Twitter). */
export function platformName(platform: string) {
  const known = inboxPlatform(platform);
  if (known === 'x') return 'X';
  return known ? PLATFORM_NAMES[known] : platform.charAt(0).toUpperCase() + platform.slice(1);
}

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '') + (words.length > 1 ? (words.at(-1)?.[0] ?? '') : '')).toUpperCase() || '?';
}

/** A person's initials with their platform's mark at the corner. */
export function InboxAvatar({ name, platform, size = 'md' }: { name: string; platform?: string; size?: 'md' | 'lg' }) {
  const known = platform ? inboxPlatform(platform) : null;
  return (
    <span className="ibx-avatar" data-size={size} aria-hidden="true">
      {initials(name)}
      {known && (
        <span className="ibx-avatar-badge">
          <SocialPlatformIcon platform={known} />
        </span>
      )}
    </span>
  );
}

/** A quiet icon button whose name also shows on hover and keyboard focus. */
export function TipButton({
  label,
  children,
  ...props
}: { label: string; children: ReactNode } & Omit<ComponentProps<typeof Button>, 'aria-label' | 'children'>) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label={label} {...props} />}>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** An account's name for a sentence that already names its platform: "Library", not "Sandbox X · X". */
export function accountLabel(name: string, platform: string) {
  const known = platformName(platform);
  return name.trim().toLowerCase() === ('sandbox ' + known).toLowerCase() || name.trim() === known ? '' : name;
}

type InboxAccount = { id: string; name: string; platform: string };

/** One circle per connected account, named by tooltip; Messages and Contacts choose accounts the same way. */
export function AccountChoice({
  accounts,
  selected,
  prefetch,
  onSelect,
}: {
  accounts: readonly InboxAccount[];
  selected: string | undefined;
  prefetch: (account: InboxAccount) => string;
  onSelect: (id: string) => void;
}) {
  return (
    <fieldset className="ibx-accounts">
      <legend className="sr-only">Messaging account</legend>
      {accounts.map((a) => {
        const known = inboxPlatform(a.platform);
        return (
          <TipButton
            key={a.id}
            label={[accountLabel(a.name, a.platform), platformName(a.platform)].filter(Boolean).join(' · ')}
            className="ibx-account"
            aria-pressed={a.id === selected}
            data-prefetch-read={prefetch(a)}
            onClick={() => onSelect(a.id)}
          >
            {known ? <SocialPlatformIcon platform={known} /> : a.name.slice(0, 1).toUpperCase()}
          </TipButton>
        );
      })}
    </fieldset>
  );
}

const RECENCY = ['Today', 'Yesterday', 'This week', 'Earlier'] as const;

/** Newest-first items in four buckets: Today, Yesterday, This week, Earlier. Undated items count as Earlier. */
export function groupByRecency<T>(items: readonly T[], dateOf: (item: T) => string | null, now = new Date()) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 86_400_000;
  const groups = RECENCY.map((label) => ({ label, items: [] as T[] }));
  for (const item of items) {
    const at = Date.parse(dateOf(item) ?? '');
    const index = !Number.isFinite(at) ? 3 : at >= midnight ? 0 : at >= midnight - day ? 1 : at >= midnight - 6 * day ? 2 : 3;
    groups[index].items.push(item);
  }
  return groups.filter((group) => group.items.length);
}
