'use client';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { SocialPlatformIcon } from './social-platform-icon';
import { safeWebUrl, type SocialAccount } from '@/lib/social-contract';
export function ShareAccountAvatar({
  account,
  small = false,
  platformOnly = false,
}: {
  account: SocialAccount;
  small?: boolean;
  platformOnly?: boolean;
}) {
  const avatarUrl = platformOnly ? null : safeWebUrl(account.avatarUrl);
  return (
    <span
      className={`share-account-avatar${small ? ' is-small' : ''}`}
      aria-hidden="true"
    >
      <Avatar>
        {avatarUrl && <AvatarImage src={avatarUrl} alt="" />}
        <AvatarFallback>
          <SocialPlatformIcon platform={account.platform} />
        </AvatarFallback>
      </Avatar>
      {avatarUrl && (
        <span className="share-platform-badge">
          <SocialPlatformIcon platform={account.platform} />
        </span>
      )}
    </span>
  );
}
