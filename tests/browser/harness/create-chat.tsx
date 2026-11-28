import '@/app/globals.css';
import '@/app/tokens.css';
import '@fontsource-variable/inter';
import '@/app/brand.css';
import '@/app/studio-theme.css';
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { blankCampaign, type Campaign } from '@/lib/document';
import CreateEvent, { type CreatePosterState } from '@/components/studio/create-event';
import ChatSheet from '@/components/studio/chat-sheet';
import { ComposerRow } from '@/components/studio/composer-row';

type Calls = { name: string; args: unknown[] }[];
declare global {
  interface Window {
    harnessCalls: Calls;
    harnessFill: (step: number) => void;
    harnessSetCreateOpen: (open: boolean) => void;
  }
}
window.harnessCalls = [];
const record =
  (name: string) =>
  (...args: unknown[]) => {
    window.harnessCalls.push({ name, args });
  };
const params = new URLSearchParams(location.search);
const view = params.get('view') ?? 'create';
if (params.get('theme') === 'dark') document.documentElement.classList.add('dark');

const organization = { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Northgate Student Union' };
const posterUrl = '/landing/art-640.webp';

function CreateHarness() {
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [poster, setPoster] = useState<CreatePosterState>({ kind: 'none' });
  const [tickets, setTickets] = useState<string | null>(null);
  const [planCount, setPlanCount] = useState(0);
  const [org, setOrg] = useState(view === 'no-org' ? null : organization);
  const [published, setPublished] = useState<{ url: string } | null>(null);
  const [open, setOpen] = useState(true);
  const fill = useCallback((step: number) => {
    setCampaign((current) => {
      const base = current ?? { ...blankCampaign('Untitled event', organization.id), id: 'draft-1', revision: 1 };
      if (step === 1) return { ...base, name: 'Welcome Back Night' };
      if (step === 2)
        return { ...base, lifecycle: { startsAt: '2026-10-31T02:00:00.000Z', timeZone: 'America/Edmonton', settlement: 'auto' } };
      if (step === 3) return { ...base, event: { ...base.event, venue: 'Student Union Courtyard' } };
      return base;
    });
    if (step === 4) setTickets('Free · 150 spots');
    if (step === 5) setPlanCount(4);
    if (step === 6) setPoster({ kind: 'making' });
    if (step === 7) setPoster({ kind: 'ready', url: posterUrl, alt: 'Welcome Back Night poster' });
    if (step === 8) setPublished({ url: 'https://irsal.ai/e/welcome-back-night' });
  }, []);
  useEffect(() => {
    window.harnessFill = fill;
    window.harnessSetCreateOpen = setOpen;
  }, [fill]);
  return (
    <CreateEvent
      open={open}
      onClose={() => {
        record('onClose')();
        setOpen(false);
      }}
      organization={org}
      onCreateOrganization={async (name) => {
        record('onCreateOrganization')(name);
        setOrg({ id: 'new-org', name });
      }}
      campaign={campaign}
      poster={poster}
      tickets={tickets}
      planCount={planCount}
      published={published}
      onCreateDraft={async (fields) => {
        record('onCreateDraft')(fields);
        setCampaign({
          ...blankCampaign(fields.name || 'Untitled event', organization.id),
          id: 'draft-1',
          revision: 1,
          composerDraft: fields.text,
          lifecycle: { startsAt: fields.startsAt, timeZone: fields.timeZone, settlement: 'auto' },
        });
      }}
      onRename={async (name) => {
        record('onRename')(name);
        setCampaign((current) => (current ? { ...current, name } : current));
      }}
      onSentence={async (text) => record('onSentence')(text)}
      onMakePoster={record('onMakePoster')}
      onPublish={record('onPublish')}
      onVoice={record('onVoice')}
      onEditRow={record('onEditRow')}
      onOpenEvent={record('onOpenEvent')}
      onShare={record('onShare')}
    />
  );
}

function SheetHarness() {
  const [open, setOpen] = useState(view === 'sheet');
  const composer = (
    <div className="event-composer-container">
      <textarea aria-label="Message Irsal" placeholder="Ask Irsal…" rows={1} style={{ width: '100%', border: '1px solid var(--border)', borderRadius: 10, padding: 10, background: 'transparent', color: 'inherit', font: 'inherit' }} />
    </div>
  );
  return (
    <div style={{ height: '100dvh', display: 'grid', gridTemplateRows: '56px 1fr auto', background: 'var(--background)', color: 'var(--foreground)' }}>
      <header style={{ background: 'var(--design-canvas)', padding: '0 16px', display: 'flex', alignItems: 'center' }}>Welcome Back Night</header>
      <main id="screen" style={{ overflowY: 'auto', padding: 24 }}>
        {Array.from({ length: 40 }, (_, index) => (
          <p key={index}>Event page row {index + 1}</p>
        ))}
      </main>
      <ComposerRow composer={open ? null : composer} unread onConversation={() => setOpen(true)} />
      <ChatSheet
        open={open}
        onClose={() => setOpen(false)}
        composer={composer}
        chat={
          <div style={{ overflowY: 'auto', padding: 16, display: 'grid', gap: 12, alignContent: 'start' }}>
            <p style={{ justifySelf: 'end', background: 'var(--studio-brand-fill)', color: '#fff', padding: '8px 12px', borderRadius: 14, margin: 0 }}>
              Welcome back night for new students on Friday at 8pm in the courtyard.
            </p>
            <p style={{ margin: 0 }}>Filled the name, date, place and a first plan. Making the poster now.</p>
          </div>
        }
      />
    </div>
  );
}

createRoot(document.getElementById('harness')!).render(
  <StrictMode>{view === 'sheet' || view === 'composer' ? <SheetHarness /> : <CreateHarness />}</StrictMode>,
);
