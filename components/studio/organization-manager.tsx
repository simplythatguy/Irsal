'use client';

import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { LoadingIndicator } from '@/components/loading-indicator';
import { LoaderCircle, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useCachedRead } from '@/hooks/use-cached-read';
import { useStudioLocation } from '@/hooks/use-studio-location';
import { studioOrganizationSectionSchema, studioNavigationSectionHref } from '@/lib/studio-navigation';
import { api } from '@/lib/client';
import { readBrandKit } from '@/lib/campaign-brand';
import type { CampaignGroup } from '@/lib/document';
import type { OrganizationDefaults, Team } from '@/lib/event-workspace';
import type { WorkspaceIndex } from '@/lib/workspace';
import type { SocialAccount } from '@/lib/social-contract';
import { CampaignBrandFields } from './campaign-brand-fields';
import { ChoiceSelect } from './choice-select';
import type { Services } from './campaign-panels';
import { AccountList } from './social-accounts';
import { useReadCache } from './read-cache';
const OrganizerProfileEditor = lazy(() =>
  import('./organizer-profile').then((module) => ({
    default: module.OrganizerProfileEditor,
  })),
);
const OrganizerPaymentsEditor = lazy(() =>
  import('./organizer-payments').then((module) => ({
    default: module.OrganizerPaymentsEditor,
  })),
);
import { ReadPlaceholder } from './read-placeholder';
import { OrganizationAccountChoices } from './organization-account-choices';
import { loadLocationLibrary } from './screen-modules';

export type OrganizationManagerTab =
  | 'brand'
  | 'accounts'
  | 'teams'
  | 'public'
  | 'payments';

type ManagerProps = {
  open: boolean;
  initialTab?: OrganizationManagerTab;
  onOpenChange: (open: boolean) => void;
  index: WorkspaceIndex;
  selectedOrganizationId: string | null;
  onSelectOrganization: (id: string) => void;
  onRefresh: () => void | Promise<void>;
  services: Services;
  accounts: SocialAccount[];
  onRefreshAccounts: () => Promise<void>;
  onManagePlaces?: (organizationId: string, teamId?: string | null) => void;
};

export function OrganizationManager(props: ManagerProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="event-management-dialog organization-manager-dialog">
        <DialogHeader>
          <DialogTitle>Organizations</DialogTitle>
          <DialogDescription>
            Branding, teams and connected account defaults.
          </DialogDescription>
        </DialogHeader>
        {props.open && <OrganizationManagerBody {...props} />}
      </DialogContent>
    </Dialog>
  );
}

function OrganizationManagerBody(props: ManagerProps) {
  const cache = useReadCache();
  const [selected, setSelected] = useState(
    props.selectedOrganizationId ?? props.index.campaigns[0]?.id ?? '',
  );
  const [saved, setSaved] = useState<CampaignGroup[]>([]);
  const [creating, setCreating] = useState(!props.index.campaigns.length);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  const currentRevisions = new Map<string, number>();
  for (const group of props.index.campaigns) {
    const revision = currentRevisions.get(group.id);
    if (revision === undefined || group.revision > revision)
      currentRevisions.set(group.id, group.revision);
  }
  const organizations = [
    ...new Map(
      [
        ...props.index.campaigns,
        ...saved.filter((local) => {
          const revision = currentRevisions.get(local.id);
          return revision === undefined || !(revision > local.revision);
        }),
      ].map((group) => [group.id, group]),
    ).values(),
  ];
  const organization = organizations.find((group) => group.id === selected);
  async function changed(group: CampaignGroup) {
    cache.invalidate('/api/workspace');
    cache.remember(
      '/api/campaign-groups/' + encodeURIComponent(group.id),
      group,
    );
    setSaved((previous) => [
      ...previous.filter((item) => item.id !== group.id),
      group,
    ]);
    await props.onRefresh();
  }
  async function create() {
    if (!name.trim() || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const group = await api<CampaignGroup>('/api/campaign-groups', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          brandBrief: '',
          brandKit: readBrandKit(null),
          pinned: false,
          archived: false,
        }),
      });
      setSelected(group.id);
      setCreating(false);
      setName('');
      props.onSelectOrganization(group.id);
      await changed(group);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="event-management-body">
      <div className="event-management-toolbar">
        <ChoiceSelect
          aria-label="Organization to manage"
          value={selected}
          disabled={!organizations.length || busy}
          items={organizations.map((group) => ({
            value: group.id,
            label: group.name + (group.archived ? ' · Archived' : ''),
          }))}
          onValueChange={(id) => {
            setSelected(id);
            setCreating(false);
            props.onSelectOrganization(id);
          }}
        />
        <Button
          variant="outline"
          onClick={() => setCreating(true)}
          disabled={busy}
        >
          <Plus size={16} />
          New organization
        </Button>
      </div>
      {error && (
        <p className="event-management-error" role="alert">
          {error}
        </p>
      )}
      {creating ? (
        <form
          className="event-management-form"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <div className="event-management-field">
            <Label htmlFor="organization-new-name">Organization name</Label>
            <Input
              id="organization-new-name"
              value={name}
              maxLength={150}
              required
              onChange={(event) => setName(event.target.value)}
              disabled={busy}
            />
          </div>
          <div className="event-management-actions">
            {organizations.length > 0 && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setCreating(false)}
              >
                Cancel
              </Button>
            )}
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy && <LoaderCircle size={16} className="animate-spin" />}
              Create organization
            </Button>
          </div>
        </form>
      ) : organization ? (
        <OrganizationSettings
          key={organization.id}
          {...props}
          organization={organization}
          onSaved={changed}
        />
      ) : (
        <p className="event-management-note">
          Choose an organization to manage.
        </p>
      )}
    </div>
  );
}

function OrganizationSection({ selected, value, standalone, children }: {
  selected: string;
  value: OrganizationManagerTab;
  standalone: boolean;
  children: ReactNode;
}) {
  if (standalone) return selected === value ? children : null;
  return <TabsContent value={value} keepMounted>{children}</TabsContent>;
}

type BrandDraft = {
  original: CampaignGroup;
  name: string;
  brief: string;
  kit: ReturnType<typeof readBrandKit>;
};
const brandDraft = (group: CampaignGroup): BrandDraft => ({
  original: group,
  name: group.name,
  brief: group.brandBrief,
  kit: readBrandKit(group.brandKit),
});

export function OrganizationSettings({
  organization,
  accounts,
  services,
  onRefreshAccounts,
  onRefresh,
  onSaved,
  onManagePlaces,
  initialTab = 'brand',
  section,
}: Pick<ManagerProps, 'accounts' | 'services' | 'onRefreshAccounts' | 'onRefresh' | 'onManagePlaces' | 'initialTab'> & {
  organization: CampaignGroup;
  onSaved: (group: CampaignGroup) => Promise<void>;
  section?: OrganizationManagerTab;
}) {
  const cache = useReadCache();
  const draftKey = 'organization-brand-draft:' + organization.id;
  const [draft, setDraft] = useState(() => cache.peekState<BrandDraft>(draftKey) ?? brandDraft(organization));
  const { original, name, brief, kit } = draft;
  const dirty = name !== original.name || brief !== original.brandBrief || JSON.stringify(kit) !== JSON.stringify(readBrandKit(original.brandKit));
  function changeDraft(update: Partial<BrandDraft> | ((current: BrandDraft) => Partial<BrandDraft>)) {
    const current = cache.peekState<BrandDraft>(draftKey) ?? draft;
    const next = { ...current, ...(typeof update === 'function' ? update(current) : update) };
    setDraft(next);
    cache.rememberState(draftKey, next);
  }
  const location = useStudioLocation();
  const routeTab = studioOrganizationSectionSchema.safeParse(location.params.get('panel') === 'organization' ? location.params.get('section') : null);
  const [savedTab, setTab] = useState<string>(initialTab);
  const tab = section ?? (routeTab.success ? routeTab.data : savedTab);
  const tabList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = tabList.current;
    if (!list) return;
    const keepSelectedVisible = () => {
      const active = list.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!active) return;
      const bounds = list.getBoundingClientRect(),
        selected = active.getBoundingClientRect();
      if (selected.left < bounds.left)
        list.scrollLeft += selected.left - bounds.left;
      else if (selected.right > bounds.right)
        list.scrollLeft += selected.right - bounds.right;
    };
    keepSelectedVisible();
    const observer = new ResizeObserver(keepSelectedVisible);
    observer.observe(list);
    return () => observer.disconnect();
  }, [tab]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  async function save() {
    if (locked.current || uploading || !name.trim()) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const saved = await api<CampaignGroup>(
        '/api/campaign-groups/' + encodeURIComponent(original.id),
        {
          method: 'PUT',
          body: JSON.stringify({
            ...original,
            name: name.trim(),
            brandBrief: brief,
            brandKit: kit,
          }),
        },
      );
      setDraft(brandDraft(saved));
      if (cache.peekState(draftKey) === draft) cache.rememberState(draftKey, null);
      await onSaved(saved);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  function warm(value: string) {
    if (value === 'payments') {
      void import('./organizer-payments').catch(() => {});
      const url =
        '/api/organizers/' + encodeURIComponent(original.id) + '/payments';
      void cache
        .read(url, (sharedSignal) => api(url, { signal: sharedSignal }))
        .catch(() => {});
    }
    if (value === 'public') {
      void import('./organizer-profile').catch(() => {});
      const url = '/api/organizers/' + original.id;
      void cache
        .read(url, (sharedSignal) => api(url, { signal: sharedSignal }))
        .catch(() => {});
    }
    if (value === 'teams' || value === 'accounts') {
      const url =
        (value === 'teams' ? '/api/teams' : '/api/organization-defaults') +
        '?organizationId=' +
        encodeURIComponent(original.id);
      void cache
        .read(url, (sharedSignal) => api(url, { signal: sharedSignal }))
        .catch(() => {});
    }
  }
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        setTab(String(value));
        if (routeTab.success) window.location.hash = studioNavigationSectionHref(window.location.hash, String(value));
      }}
      className="event-management-tabs"
    >
      {!section && <TabsList ref={tabList} aria-label="Organization settings">
        {['brand', 'teams', 'accounts', 'public', 'payments'].map((value) => (
          <TabsTrigger
            key={value}
            value={value}
            onPointerEnter={() => warm(value)}
            onFocus={() => warm(value)}
          >
            {
              {
                brand: 'Branding',
                teams: 'Teams',
                accounts: 'Accounts',
                public: 'Public page',
                payments: 'Payments',
              }[value]
            }
          </TabsTrigger>
        ))}
      </TabsList>}
      <OrganizationSection selected={tab} value="payments" standalone={!!section}>
        {tab === 'payments' && (
          <Suspense fallback={<LoadingIndicator label="Loading payments" />}>
            <OrganizerPaymentsEditor
              key={original.id}
              organizationId={original.id}
            />
          </Suspense>
        )}
      </OrganizationSection>
      <OrganizationSection selected={tab} value="public" standalone={!!section}>
        {tab === 'public' && (
          <Suspense
            fallback={<LoadingIndicator label="Loading public profile" />}
          >
            <OrganizerProfileEditor
              key={original.id}
              organizationId={original.id}
            />
          </Suspense>
        )}
      </OrganizationSection>
      <OrganizationSection selected={tab} value="brand" standalone={!!section}>
        <form
          className="event-management-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="event-management-field">
            <Label htmlFor="organization-name">Organization name</Label>
            <Input
              id="organization-name"
              value={name}
              maxLength={150}
              required
              disabled={busy}
              onChange={(event) => changeDraft({ name: event.target.value })}
            />
          </div>
          <div className="event-management-field">
            <Label htmlFor="organization-brief">Brand direction</Label>
            <Textarea
              id="organization-brief"
              value={brief}
              maxLength={3000}
              disabled={busy}
              onChange={(event) => changeDraft({ brief: event.target.value })}
            />
          </div>
          <CampaignBrandFields
            value={kit}
            onChange={(update) => changeDraft((current) => ({ kit: typeof update === 'function' ? update(current.kit) : update }))}
            disabled={busy}
            onUploading={setUploading}
          />
          {error && (
            <p className="event-management-error" role="alert">
              {error}
            </p>
          )}
          {organization.revision > original.revision && (
            <p className="event-management-note">
              This organization changed elsewhere. Discard your changes to load the latest version.
            </p>
          )}
          <div className="event-management-actions">
            {(dirty || organization.revision > original.revision) && (
              <Button type="button" variant="ghost" disabled={busy || uploading} onClick={() => {
                cache.rememberState(draftKey, null);
                setDraft(brandDraft(organization));
                setError('');
              }}>Discard changes</Button>
            )}
            {!section && onManagePlaces && (
              <Button
                type="button"
                variant="outline"
                onClick={() => onManagePlaces(original.id, null)}
                onPointerEnter={() =>
                  void loadLocationLibrary().catch(() => {})
                }
                onFocus={() => void loadLocationLibrary().catch(() => {})}
              >
                Saved places
              </Button>
            )}
            <Button
              type="submit"
              disabled={
                busy ||
                uploading ||
                !dirty ||
                !name.trim() ||
                organization.revision > original.revision
              }
            >
              {busy && <LoaderCircle size={16} className="animate-spin" />}Save
              changes
            </Button>
          </div>
        </form>
      </OrganizationSection>
      <OrganizationSection selected={tab} value="teams" standalone={!!section}>
        <OrganizationTeams
          organizationId={original.id}
          active={tab === 'teams'}
          onRefresh={onRefresh}
          onManagePlaces={onManagePlaces}
          heading={!section}
        />
      </OrganizationSection>
      <OrganizationSection selected={tab} value="accounts" standalone={!!section}>
        <OrganizationAccounts
          organizationId={original.id}
          active={tab === 'accounts'}
          accounts={accounts}
          heading={!section}
        />
        {!section && <section className="organization-connections">
          <h3>Connected accounts</h3>
          <p className="event-management-note">
            Connections belong to your workspace. Defaults above select which
            this organization uses.
          </p>
          <AccountList
            accounts={accounts}
            services={services}
            onRefresh={onRefreshAccounts}
          />
        </section>}
      </OrganizationSection>
    </Tabs>
  );
}

function OrganizationAccounts({
  organizationId,
  active,
  accounts,
  heading = true,
}: {
  organizationId: string;
  active: boolean;
  accounts: SocialAccount[];
  heading?: boolean;
}) {
  const url =
    '/api/organization-defaults?organizationId=' +
    encodeURIComponent(organizationId);
  const read = useCachedRead<OrganizationDefaults>(url, active);
  return (
    <section className="event-management-section">
      <div className="event-management-section-heading">
        {heading && <h3>Default accounts</h3>}
        <Button
          variant="ghost"
          size="icon"
          aria-label="Refresh account defaults"
          disabled={read.busy}
          onClick={() => void read.load(true)}
        >
          <RefreshCw size={16} />
        </Button>
      </div>
      {read.error && (
        <p className="event-management-error" role="alert">
          {read.error}
        </p>
      )}
      {read.data ? (
        <AccountDefaultsForm
          key={`${organizationId}:${read.data.revision}`}
          defaults={read.data}
          accounts={accounts}
          onSaved={() => read.load(true)}
        />
      ) : read.busy ? (
        <ReadPlaceholder label="Opening account defaults" />
      ) : null}
    </section>
  );
}

function AccountDefaultsForm({
  defaults,
  accounts,
  onSaved,
}: {
  defaults: OrganizationDefaults;
  accounts: SocialAccount[];
  onSaved: () => Promise<void>;
}) {
  const cache = useReadCache();
  const draftKey = 'organization-accounts-draft:' + defaults.organizationId;
  const [draft, setDraft] = useState(() => cache.peekState<OrganizationDefaults>(draftKey) ?? defaults);
  const ids = draft.connectedAccountIds;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  return (
    <form
      className="event-management-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (locked.current) return;
        locked.current = true;
        setBusy(true);
        setError('');
        try {
          const saved = await api<OrganizationDefaults>(
            '/api/organization-defaults',
            {
              method: 'PUT',
              body: JSON.stringify({
                organizationId: defaults.organizationId,
                connectedAccountIds: ids,
                revision: draft.revision,
              }),
            },
          );
          cache.remember(
            '/api/organization-defaults?organizationId=' +
              encodeURIComponent(defaults.organizationId),
            saved,
          );
          if (cache.peekState(draftKey) === draft) cache.rememberState(draftKey, null);
          await onSaved();
        } catch (cause) {
          setError((cause as Error).message);
        } finally {
          locked.current = false;
          setBusy(false);
        }
      }}
    >
      <OrganizationAccountChoices
        accounts={accounts}
        value={ids}
        onChange={(connectedAccountIds) => {
          const next = { ...draft, connectedAccountIds };
          setDraft(next);
          cache.rememberState(draftKey, next);
        }}
        disabled={busy}
      />
      {error && (
        <p className="event-management-error" role="alert">
          {error}
        </p>
      )}
      <div className="event-management-actions">
        {!!cache.peekState(draftKey) && (
          <Button type="button" variant="ghost" disabled={busy} onClick={() => {
            cache.rememberState(draftKey, null);
            setDraft(defaults);
            setError('');
          }}>Discard changes</Button>
        )}
        <Button type="submit" disabled={busy}>
          {busy && <LoaderCircle size={16} className="animate-spin" />}Save
          defaults
        </Button>
      </div>
    </form>
  );
}

function OrganizationTeams({
  organizationId,
  active,
  onRefresh,
  onManagePlaces,
  heading = true,
}: {
  organizationId: string;
  active: boolean;
  onRefresh: () => void | Promise<void>;
  onManagePlaces?: ManagerProps['onManagePlaces'];
  heading?: boolean;
}) {
  const cache = useReadCache();
  const url = '/api/teams?organizationId=' + encodeURIComponent(organizationId);
  const read = useCachedRead<{ teams: Team[] }>(url, active);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  async function changed() {
    cache.invalidate(url);
    cache.invalidate('/api/workspace');
    await read.load(true);
    await onRefresh();
  }
  return (
    <section className="event-management-section">
      <div className="event-management-section-heading">
        {heading && <h3>Teams</h3>}
        <Button
          variant="ghost"
          size="icon"
          aria-label="Refresh teams"
          disabled={read.busy}
          onClick={() => void read.load(true)}
        >
          <RefreshCw size={16} />
        </Button>
      </div>
      <form
        className="event-management-inline-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!name.trim() || locked.current) return;
          locked.current = true;
          setBusy(true);
          setError('');
          try {
            await api<Team>('/api/teams', {
              method: 'POST',
              body: JSON.stringify({ organizationId, name: name.trim() }),
            });
            setName('');
            await changed();
          } catch (cause) {
            setError((cause as Error).message);
          } finally {
            locked.current = false;
            setBusy(false);
          }
        }}
      >
        <Input
          aria-label="New team name"
          placeholder="Team name"
          maxLength={150}
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={busy}
        />
        <Button type="submit" disabled={busy || !name.trim()}>
          {busy && <LoaderCircle size={16} className="animate-spin" />}Create
          team
        </Button>
      </form>
      {(error || read.error) && (
        <p className="event-management-error" role="alert">
          {error || read.error}
        </p>
      )}
      {!read.data && read.busy ? (
        <ReadPlaceholder label="Opening teams" />
      ) : (
        <div className="organization-team-list">
          {read.data?.teams.map((team) => (
            <TeamRow
              key={`${team.id}:${team.revision}`}
              team={team}
              onChanged={changed}
              onManagePlaces={
                onManagePlaces
                  ? () => onManagePlaces(organizationId, team.id)
                  : undefined
              }
            />
          ))}
          {read.data && !read.data.teams.length && (
            <p className="event-management-note">
              No teams. Events can belong directly to this organization.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function TeamRow({
  team,
  onChanged,
  onManagePlaces,
}: {
  team: Team;
  onChanged: () => Promise<void>;
  onManagePlaces?: () => void;
}) {
  const [name, setName] = useState(team.name);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  async function mutate(remove: boolean) {
    if (locked.current || (!remove && !name.trim())) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      await api('/api/teams/' + encodeURIComponent(team.id), {
        method: remove ? 'DELETE' : 'PUT',
        body: JSON.stringify({
          revision: team.revision,
          ...(!remove ? { name: name.trim() } : {}),
        }),
      });
      setEditing(false);
      setConfirm(false);
      await onChanged();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="organization-team-row">
      {editing ? (
        <form
          className="event-management-inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            void mutate(false);
          }}
        >
          <Input
            aria-label="Team name"
            value={name}
            maxLength={150}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setEditing(false);
              setName(team.name);
            }}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !name.trim()}>
            Save
          </Button>
        </form>
      ) : (
        <div className="event-management-section-heading">
          <span>{team.name}</span>
          <div>
            {onManagePlaces && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={onManagePlaces}
              >
                Saved places
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setEditing(true)}
            >
              Rename
            </Button>
            <Button
              variant="ghost"
              size="icon"
              disabled={busy}
              aria-label={`Delete ${team.name}`}
              onClick={() => setConfirm(true)}
            >
              <Trash2 size={16} />
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p className="event-management-error" role="alert">
          {error}
        </p>
      )}
      <Dialog
        open={confirm}
        onOpenChange={(open) => {
          if (!busy) setConfirm(open);
        }}
      >
        <DialogContent className="event-management-dialog event-management-confirm">
          <DialogHeader>
            <DialogTitle>Delete {team.name}?</DialogTitle>
            <DialogDescription>
              Move its events and saved pins first. Only this team grouping will
              be deleted.
            </DialogDescription>
          </DialogHeader>
          {error && (
            <p className="event-management-error" role="alert">
              {error}
            </p>
          )}
          <div className="event-management-actions">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => void mutate(true)}
            >
              {busy && <LoaderCircle size={16} className="animate-spin" />}
              Delete team
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
