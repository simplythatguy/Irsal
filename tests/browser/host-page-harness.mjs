// Loaded by host-event-page.spec.mjs through the dev server; it never ships.
import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { StudioReadCache } from '@/components/studio/read-cache';
import HostEventPageSlot from '@/components/event-page/host-event-page';
import '@/app/studio-theme.css';

export function mountHostPage(campaign, { dark = false } = {}) {
  const calls = [];
  window.__hostPageCalls = calls;
  document.documentElement.classList.toggle('dark', dark);
  // The page underneath stays mounted; take it out of the accessibility tree so
  // its own controls (the landing replica has an Open poster button) never match.
  for (const node of document.body.children) {
    node.setAttribute('aria-hidden', 'true');
    node.inert = true;
  }
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;inset:0;z-index:2147483647;overflow:auto;background:${dark ? '#202020' : '#ffffff'}`;
  document.body.append(host);
  const record = (name) => (value) => calls.push(value === undefined ? name : [name, value]);
  createRoot(host).render(
    h(
      StudioReadCache,
      null,
      h(HostEventPageSlot, {
        campaign,
        route: null,
        index: { campaigns: [], designs: [] },
        href: (destination) => '#event/' + campaign.id + '/' + destination,
        onOpen: record('open'),
        onRename: record('rename'),
        onCopy: record('copy'),
        onPublish: record('publish'),
        onReopen: record('reopen'),
      }),
    ),
  );
}
