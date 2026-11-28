'use client';
import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { EVENT_NETWORKS } from '@/lib/event-management';
import { PLATFORM_NAMES, type SocialAccount } from '@/lib/social-contract';
import { PlatformMark } from './social-accounts';

export function OrganizationAccountChoices({
  accounts,
  value,
  onChange,
  disabled = false,
}: {
  accounts: SocialAccount[];
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const controlId = useId();
  const visible = accounts.filter(
    (account) =>
      (EVENT_NETWORKS as readonly string[]).includes(account.platform) ||
      value.includes(account.id),
  );
  const missing = value.filter(
    (id) => !accounts.some((account) => account.id === id),
  );
  return (
    <div className="organization-account-choices">
      {visible.map((account) => (
        <label
          key={account.id}
          htmlFor={controlId + account.id}
          className="organization-account-choice"
          data-selected={value.includes(account.id)}
        >
          <Checkbox
            id={controlId + account.id}
            checked={value.includes(account.id)}
            disabled={
              disabled || (!!account.unavailable && !value.includes(account.id))
            }
            onCheckedChange={(checked) =>
              onChange(
                checked
                  ? [...value, account.id]
                  : value.filter((id) => id !== account.id),
              )
            }
          />
          <PlatformMark platform={account.platform} small />
          <span className="organization-account-identity">
            <strong>{account.name}</strong>
            <small>
              {PLATFORM_NAMES[account.platform]}
              {account.username ? ` · ${account.username}` : ''}
              {account.unavailable ? ` · ${account.unavailable}` : ''}
            </small>
          </span>
        </label>
      ))}
      {missing.map((id, position) => (
        <div key={id} className="organization-account-choice">
          <span className="organization-account-identity">
            Unavailable saved account {position + 1}
          </span>
          <Button
            type="button"
            variant="ghost"
            disabled={disabled}
            onClick={() => onChange(value.filter((value) => value !== id))}
          >
            Remove
          </Button>
        </div>
      ))}
      {!visible.length && !missing.length && (
        <p className="event-management-note">No connected accounts.</p>
      )}
    </div>
  );
}
