'use client';
import { useRef, useState, type RefObject } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Link2,
  LoaderCircle,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ValueList, ValueRow } from '@/components/ui/value-row';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { api } from '@/lib/client';
import { toast } from '@/lib/notifications';
import {
  PLATFORM_NAMES,
  type SocialAccount,
  type SocialPlatform,
} from '@/lib/social-contract';
import type { Services } from './campaign-panels';

import { SocialPlatformIcon } from './social-platform-icon';
import { eventConnectionNetworks } from '@/lib/event-management';

// New connections use the requested event-marketing networks. Existing account
// rows and receipts keep their historical platform identities.

export function PlatformMark({
  platform,
  small = false,
}: {
  platform: SocialPlatform;
  small?: boolean;
}) {
  return (
    <span
      className={'social-mark' + (small ? ' social-mark-small' : '')}
      data-platform={platform}
      aria-hidden="true"
    >
      <SocialPlatformIcon platform={platform} />
    </span>
  );
}
function ActiveConnectionDialog({
  open,
  onOpenChange,
  services,
  onRefresh,
  beforeConnect,
  reconnect,
  initialPlatform,
  returnTo = 'accounts',
  finalFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  services: Services;
  onRefresh: () => Promise<void>;
  beforeConnect?: () => Promise<unknown>;
  reconnect?: SocialAccount;
  initialPlatform?: SocialPlatform;
  returnTo?: string;
  finalFocus?: RefObject<HTMLElement | null>;
}) {
  const [platform, setPlatform] = useState<SocialPlatform | null>(
    reconnect?.platform ?? initialPlatform ?? null,
  );
  const networks = eventConnectionNetworks(services.socialProvider);
  const platformAvailable =
    !!platform &&
    (reconnect?.platform === platform || networks.includes(platform));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const request = useRef<{ body: string; id: string } | null>(null);
  async function connect() {
    if (!platform || busy || !platformAvailable || !services.social) return;
    setError('');
    setBusy(true);
    try {
      await beforeConnect?.();
      const fields = {
        platform,
        profileId: reconnect?.profileId,
        returnTo,
      };
      const body = JSON.stringify(fields);
      if (request.current?.body !== body)
        request.current = { body, id: crypto.randomUUID() };
      const result = await api<{ url?: string; connected?: boolean }>(
        '/api/accounts',
        {
          method: 'POST',
          body: JSON.stringify({ ...fields, requestId: request.current.id }),
        },
      );
      if (result.url) {
        window.location.assign(result.url);
      } else {
        await onRefresh();
        onOpenChange(false);
        toast.success('Account connected.');
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) onOpenChange(value);
      }}
    >
      <DialogContent
        className="share-dialog social-connect-dialog"
        finalFocus={finalFocus}
      >
        <DialogHeader>
          <DialogTitle>
            {reconnect ? 'Reconnect account' : 'Connect an account'}
          </DialogTitle>
        </DialogHeader>
        <div className="share-dialog-body">
          {services.socialSandbox && (
            <div className="social-sandbox">Sandbox · Test accounts only</div>
          )}
          {!services.social ? (
            <output className="social-notice">
              <h3>Connections are being set up</h3>
              <p>Copy or download your design from Share in the meantime.</p>
              <Button
                variant="outline"
                onClick={() =>
                  void onRefresh().catch((e) => setError(e.message))
                }
              >
                <RefreshCw size={15} /> Check again
              </Button>
            </output>
          ) : !platform ? (
            <div className="social-platform-grid">
              {networks.map((p) => (
                <button type="button" key={p} onClick={() => setPlatform(p)}>
                  <PlatformMark platform={p} />
                  <span>{PLATFORM_NAMES[p]}</span>
                  <ChevronRight size={14} />
                </button>
              ))}
            </div>
          ) : (
            <div className="social-connect-detail">
              {!reconnect && (
                <Button
                  variant="ghost"
                  className="social-back"
                  onClick={() => {
                    setPlatform(null);
                    setError('');
                  }}
                >
                  <ArrowLeft size={14} /> All platforms
                </Button>
              )}
              <PlatformMark platform={platform} />
              <h3>{PLATFORM_NAMES[platform]}</h3>
              {platform === 'facebook' && (
                <p>Connect the account that manages your Facebook Pages.</p>
              )}
              {platform === 'linkedin' && (
                <p>Connect your profile and company pages.</p>
              )}
              {platform === 'instagram' && (
                <p>Requires a Business or Creator account.</p>
              )}
              {!platformAvailable && (
                <p>This platform’s connections are not available yet.</p>
              )}
              <Button
                disabled={busy || !platformAvailable}
                onClick={() => void connect()}
              >
                {busy ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : (
                  <Link2 size={15} />
                )}
                {busy ? 'Connecting…' : `Connect ${PLATFORM_NAMES[platform]}`}
              </Button>
            </div>
          )}
          {error && (
            <div className="social-notice social-error" role="alert">
              {error}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function AccountList({
  accounts,
  services,
  onRefresh,
}: {
  accounts: SocialAccount[];
  services: Services;
  onRefresh: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false),
    [reconnect, setReconnect] = useState<SocialAccount>();
  const [detail, setDetail] = useState(''),
    [confirm, setConfirm] = useState(''),
    [busy, setBusy] = useState(''),
    [error, setError] = useState('');
  const [now] = useState(() => Date.now());
  const connectionTrigger = useRef<HTMLButtonElement>(null);
  const connections = [
    ...new Map(accounts.map((a) => [a.profileId, a])).values(),
  ];
  const destinationsByProfile = new Map<string, SocialAccount[]>();
  for (const account of accounts) {
    const destinations = destinationsByProfile.get(account.profileId);
    if (destinations) destinations.push(account);
    else destinationsByProfile.set(account.profileId, [account]);
  }
  async function disconnect(account: SocialAccount) {
    setBusy(account.profileId);
    setError('');
    try {
      await api('/api/accounts', {
        method: 'DELETE',
        body: JSON.stringify({
          profileId: account.profileId,
          requestId: crypto.randomUUID(),
        }),
      });
      setConfirm('');
      await onRefresh();
      toast.success('Account disconnected.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }
  const connect = (event: { currentTarget: HTMLButtonElement }, account?: SocialAccount) => {
    connectionTrigger.current = event.currentTarget;
    setReconnect(account);
    setOpen(true);
  };
  return (
    <div className="social-accounts">
      <ValueList className="social-connections">
        {connections.map((account) => {
          const destinations = destinationsByProfile.get(account.profileId) ?? [];
          const ready =
            account.status === 'active' &&
            !account.unavailable &&
            (!account.expiresAt || Date.parse(account.expiresAt) > now);
          const opened = detail === account.profileId;
          return (
            <article className="social-connection" key={account.profileId}>
              <ValueRow
                icon={<PlatformMark platform={account.platform} />}
                label={account.connectionName}
                value={ready ? (account.username ? '@' + account.username.replace(/^@/, '') : undefined) : 'Reconnect'}
                tone={ready ? undefined : 'needs'}
                aria-expanded={opened}
                onClick={() => {
                  setDetail(opened ? '' : account.profileId);
                  setConfirm('');
                }}
              />
              {opened && (
                <div className="social-connection-detail">
                  <p>
                    {account.username ? '@' + account.username.replace(/^@/, '') : PLATFORM_NAMES[account.platform].replace(' (Twitter)', '')}
                    {!ready && ' · ' + (account.unavailable || 'Reconnect to continue sharing')}
                  </p>
                  {destinations.some((a) => a.placementId) && (
                    <p className="social-placement-list">{destinations.map((a) => a.name).join(' · ')}</p>
                  )}
                  {confirm === account.profileId ? (
                    <div className="social-disconnect-confirm">
                      <p>
                        Disconnect {account.connectionName}? Cancel scheduled posts for this connection first.
                        Published posts stay on the platform.
                      </p>
                      <Button variant="ghost" size="sm" onClick={() => setConfirm('')}>
                        Keep connected
                      </Button>
                      <Button className="social-danger" size="sm" disabled={!!busy} onClick={() => void disconnect(account)}>
                        {busy === account.profileId ? 'Disconnecting…' : 'Disconnect'}
                      </Button>
                    </div>
                  ) : (
                    <div className="social-connection-actions">
                      {!ready && (
                        <Button variant="outline" size="sm" onClick={(event) => connect(event, account)}>
                          Reconnect
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="social-disconnect"
                        aria-label={`Disconnect ${account.connectionName}`}
                        onClick={() => setConfirm(account.profileId)}
                      >
                        Disconnect
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
        <ValueRow
          icon={<Plus />}
          label={connections.length ? 'Connect another account' : 'Connect an account'}
          aria-label="Connect account"
          onClick={(event) => connect(event)}
        />
      </ValueList>
      {/* Under the rows, so every Settings page starts on a row at the same depth. */}
      {services.socialSandbox && (
        <div className="social-sandbox">
          Sandbox workspace · Connected profiles and posts are simulated.
        </div>
      )}
      {error && (
        <p className="social-notice social-error" role="alert">
          {error}
        </p>
      )}
      <ConnectionDialog
        open={open}
        onOpenChange={setOpen}
        services={services}
        onRefresh={onRefresh}
        reconnect={reconnect}
        finalFocus={connectionTrigger}
      />
    </div>
  );
}

export function ConnectionDialog(
  props: Parameters<typeof ActiveConnectionDialog>[0],
) {
  return props.open ? <ActiveConnectionDialog {...props} /> : null;
}
