'use client';
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArchiveRestore, ChevronRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ProfileSettings } from '@/components/auth/profile-settings';
import { SessionContext } from '@/components/auth/session-context';
import { StudioBackLink } from './studio-shell';
import { ValueList, ValueRow } from '@/components/ui/value-row';
import { SaveNote } from '@/components/ui/save-state';
import { useKeybindPreferences } from '@/hooks/use-studio-keybinds';
import {
  defaultKeybinds,
  keybindConflict,
  keybindFromEvent,
  STUDIO_COMMANDS,
} from '@/lib/studio-keybinds';
import type { WorkspaceIndex } from '@/lib/workspace';
import type { SocialAccountsResponse } from '@/lib/social-platforms';
import type { Profile } from '@/components/auth/account-request';
import type { Team } from '@/lib/event-workspace';
import { useOverviewRead } from './use-overview';
import { useReadCache } from './read-cache';
import { toast } from '@/lib/notifications';

function KeybindSettings({ onSaved }: { onSaved: () => void }) {
  const { bindings, update } = useKeybindPreferences();
  const [error, setError] = useState('');
  return (
    <div className="event-keybinds">
      <div className="event-settings-section-title">
        <h2>Keyboard shortcuts</h2>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            update({ ...defaultKeybinds });
            setError('');
            onSaved();
          }}
        >
          Reset
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        Select a shortcut, then press its new keys. Delete clears it.
      </p>
      {STUDIO_COMMANDS.map((command) => (
        <div className="event-keybind-row" key={command.id}>
          <Label htmlFor={'keybind-' + command.id}>{command.label}</Label>
          <Input
            id={'keybind-' + command.id}
            readOnly
            aria-label={command.label + ' shortcut'}
            value={bindings[command.id].replace(
              'Mod',
              typeof navigator !== 'undefined' &&
                /Mac|iPhone|iPad/.test(navigator.platform)
                ? '⌘'
                : 'Ctrl',
            )}
            placeholder="Unassigned"
            onKeyDown={(event) => {
              if (event.key === 'Tab' || event.key === 'Escape') return;
              event.preventDefault();
              event.stopPropagation();
              if (event.nativeEvent.isComposing || event.repeat) return;
              const shortcut =
                event.key === 'Delete' || event.key === 'Backspace'
                  ? ''
                  : keybindFromEvent(event.nativeEvent);
              if (!shortcut && !['Delete', 'Backspace'].includes(event.key))
                return;
              if (shortcut && !/[+]/.test(shortcut)) {
                setError('Include Control, Command, Alt or Shift.');
                return;
              }
              const conflict = keybindConflict(bindings, command.id, shortcut);
              if (conflict) {
                setError('Already used by ' + conflict + '.');
                return;
              }
              update({ ...bindings, [command.id]: shortcut });
              setError('');
              onSaved();
            }}
          />
        </div>
      ))}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
    </div>
  );
}

const ORGANIZATION_ROWS = [
  { path: 'brand', label: 'Brand' },
  { path: 'teams', label: 'Teams' },
  { path: 'accounts', label: 'Default accounts' },
  { path: 'public', label: 'Public page' },
  { path: 'payments', label: 'Payments' },
  { path: 'places', label: 'Saved places' },
] as const;

const THEMES = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
] as const;

const eventCount = (count: number) => count + (count === 1 ? ' event' : ' events');

/** An organization's initial in the 16px leading slot every Settings list shares. */
function OrganizationMark({ name }: { name: string }) {
  return <span className="settings-initial">{name.trim().slice(0, 1).toUpperCase() || '?'}</span>;
}

function SettingsScreen({
  title,
  back = '#settings',
  backLabel,
  context,
  saved = false,
  children,
}: {
  title: string;
  back?: string;
  backLabel?: string;
  context?: string;
  saved?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="calm-page settings-page event-settings studio-settings-screen ds-screen">
      <StudioBackLink href={back} label={backLabel ?? (back === '#settings' ? 'Settings' : 'Organizations')} />
      <header className="page-heading studio-settings-heading ds-screen-head">
        <h1>{title}</h1>
        <SaveNote state={{ kind: saved ? 'saved' : 'idle' }} />
      </header>
      {context && <p className="settings-context">{context}</p>}
      {children}
    </section>
  );
}

/** Settings: one grouped list; each row opens its section as a screen with Back. */
export function EventStudioSettings({
  path,
  settings,
  onChange,
  index,
  onRestore,
  accounts,
  onNewOrganization,
  organizationContent,
  organizationTeam,
}: {
  path: string[];
  settings: {
    guides: boolean;
    reduceMotion: boolean;
    theme: 'light' | 'dark' | 'system';
  };
  onChange: (patch: Partial<typeof settings>) => void;
  index: WorkspaceIndex;
  onRestore: (id: string) => Promise<void>;
  /** Today's connected accounts tool, wired by the shell. */
  accounts: ReactNode;
  onNewOrganization: () => void;
  organizationContent: ReactNode;
  organizationTeam?: Team;
}) {
  const [section, organizationId] = path;
  const user = useContext(SessionContext);
  const profile = useReadCache().peek<Profile>('profile');
  const email = profile?.email || user?.email;
  const firstName = profile?.firstName?.trim() ?? '';
  const connected = useOverviewRead<SocialAccountsResponse>('/api/accounts').data?.accounts.length ?? 0;
  const [savedSection, setSavedSection] = useState('');
  const savedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(savedTimer.current), []);
  const markSaved = () => {
    const current = section ?? '';
    clearTimeout(savedTimer.current);
    setSavedSection(current);
    savedTimer.current = setTimeout(() => setSavedSection(''), 2400);
  };
  const saved = !!section && savedSection === section;
  const [query, setQuery] = useState('');
  const [restoring, setRestoring] = useState('');
  const archived = index.designs.filter(
    (event) =>
      event.archived &&
      event.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const organizations = index.campaigns.filter((group) => !group.archived);
  const reduceMotion = (
    <ValueRow
      label={<Label htmlFor="studio-reduce-motion">Reduce motion</Label>}
      control={
        <Switch
          id="studio-reduce-motion"
          checked={settings.reduceMotion}
          onCheckedChange={(reduceMotion) => {
            onChange({ reduceMotion });
            markSaved();
          }}
        />
      }
    />
  );
  if (section === 'account')
    return (
      <SettingsScreen title="Account" saved={saved}>
        <ProfileSettings embedded onSaved={markSaved} />
      </SettingsScreen>
    );
  if (section === 'accounts')
    return <SettingsScreen title="Connected accounts">{accounts}</SettingsScreen>;
  if (section === 'organizations' && organizationId) {
    const organization = index.campaigns.find((group) => group.id === organizationId);
    const row = ORGANIZATION_ROWS.find((row) => row.path === path[2]);
    if (!organization || organization.archived)
      return (
        <SettingsScreen title="Organization" back="#settings/organizations">
          <output className="studio-settings-empty">This organization is unavailable.</output>
        </SettingsScreen>
      );
    if (row) {
      const back = '#settings/organizations/' + encodeURIComponent(organizationId) + (organizationTeam ? '/teams' : '');
      return (
        <SettingsScreen title={row.label} context={organizationTeam ? organization.name + ' · ' + organizationTeam.name : organization.name} back={back} backLabel={organizationTeam ? 'Teams' : organization.name}>
          <div className="settings-organization-content">{organizationContent}</div>
        </SettingsScreen>
      );
    }
    return (
      <SettingsScreen title={organization.name} back="#settings/organizations">
        <ValueList>
          {ORGANIZATION_ROWS.map((row) => {
            const href = '#settings/organizations/' + encodeURIComponent(organizationId) + '/' + row.path;
            return (
              <ValueRow key={row.path} label={row.label} href={href} data-prefetch-href={href} />
            );
          })}
        </ValueList>
      </SettingsScreen>
    );
  }
  if (section === 'organizations')
    return (
      <SettingsScreen title="Organizations">
        <ValueList>
          {organizations.map((group) => {
            const href = '#settings/organizations/' + encodeURIComponent(group.id);
            return (
              <ValueRow
                key={group.id}
                icon={<OrganizationMark name={group.name} />}
                label={group.name}
                value={eventCount(index.designs.filter((event) => event.campaignId === group.id && !event.archived).length)}
                href={href}
                data-prefetch-href={href}
              />
            );
          })}
          <ValueRow icon={<Plus />} label="New organization" onClick={onNewOrganization} />
        </ValueList>
      </SettingsScreen>
    );
  if (section === 'keybinds')
    return (
      <SettingsScreen title="Keybinds" saved={saved}>
        <div className="event-settings-content">
          <KeybindSettings onSaved={markSaved} />
        </div>
      </SettingsScreen>
    );
  if (section === 'archived')
    return (
      <SettingsScreen title="Archived events">
        <div className="event-settings-content">
          {index.designs.some((event) => event.archived) && (
            <Input
              aria-label="Search archived events"
              placeholder="Search archived events"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          )}
          {archived.length ? (
            <ul className="event-archived-list">
              {archived.map((event) => (
                <li key={event.id}>
                  <span>
                    {event.name}
                    <small>
                      {
                        index.campaigns.find(
                          (group) => group.id === event.campaignId,
                        )?.name
                      }
                    </small>
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={restoring === event.id}
                    onClick={async () => {
                      setRestoring(event.id);
                      try {
                        await onRestore(event.id);
                      } catch (error) {
                        toast.error((error as Error).message);
                      } finally {
                        setRestoring('');
                      }
                    }}
                  >
                    <ArchiveRestore size={16} />
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="studio-settings-empty">
              {query ? 'No matching events' : 'No archived events'}
            </p>
          )}
        </div>
      </SettingsScreen>
    );
  const archivedCount = index.designs.filter((event) => event.archived).length;
  return (
    <section className="calm-page settings-page event-settings studio-settings-list ds-screen">
      <header className="page-heading ds-screen-head">
        <h1>Settings</h1>
      </header>
      <div className="studio-value-list">
        <a className="studio-value-row settings-identity" href="#settings/account" data-prefetch-href="#settings/account" aria-label={'Account' + (email ? ', ' + email : '')}>
          <Avatar className="settings-identity-avatar">
            {profile?.avatarUrl && <AvatarImage src={profile.avatarUrl} alt="" />}
            <AvatarFallback>{(firstName || email || '?').slice(0, 1).toUpperCase()}</AvatarFallback>
          </Avatar>
          <span>
            <strong>{firstName || 'Account'}</strong>
            {email && <span className="settings-identity-email">{email}</span>}
          </span>
          <ChevronRight size={16} aria-hidden="true" />
        </a>
      </div>
      <ValueList className="settings-root-rows">
        <ValueRow
          label="Organizations"
          value={organizations.length === 1 ? organizations[0].name : organizations.length ? String(organizations.length) : undefined}
          href="#settings/organizations"
          data-prefetch-href="#settings/organizations"
        />
        <ValueRow
          label="Connected accounts"
          value={connected ? String(connected) : undefined}
          href="#settings/accounts"
          data-prefetch-href="#settings/accounts"
        />
        <ValueRow
          label="Appearance"
          control={
            <fieldset className="ds-segmented settings-theme" aria-label="Appearance">
              {THEMES.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={settings.theme === value}
                  onClick={() => onChange({ theme: value })}
                >
                  {label}
                </button>
              ))}
            </fieldset>
          }
        />
        {reduceMotion}
        {/* Keybinds matter only with a keyboard; touch screens leave the row out. */}
        <ValueRow label="Keybinds" href="#settings/keybinds" data-prefetch-href="#settings/keybinds" className="settings-keybinds-row" />
        {archivedCount > 0 && (
          <ValueRow label="Archived events" value={String(archivedCount)} href="#settings/archived" data-prefetch-href="#settings/archived" />
        )}
      </ValueList>
    </section>
  );
}
