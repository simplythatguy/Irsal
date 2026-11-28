// Loaded by manage-groups.spec.mjs through the dev server; it never ships.
import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { StudioReadCache } from '@/components/studio/read-cache';
import EventManage from '@/components/studio/event-manage';
import '@/app/studio-theme.css';

export function mountManage(campaign, { dark = false, settled = false } = {}) {
  const calls = [];
  window.__manageCalls = calls;
  document.documentElement.classList.toggle('dark', dark);
  for (const node of document.body.children) {
    node.setAttribute('aria-hidden', 'true');
    node.inert = true;
  }
  const host = document.createElement('div');
  host.className = 'studio-content';
  host.style.cssText = `position:fixed;inset:0;z-index:2147483647;overflow:auto;background:${dark ? '#1a1917' : '#ffffff'}`;
  document.body.append(host);
  const design = { id: campaign.id, name: campaign.name, revision: campaign.revision, lifecycle: { ...campaign.lifecycle, ...(settled ? { settlement: 'settled' } : {}) } };
  createRoot(host).render(
    h(
      StudioReadCache,
      null,
      h(EventManage, {
        campaign,
        route: null,
        row: null,
        tool: null,
        index: { campaigns: [{ id: campaign.campaignId, name: 'Northgate Student Union' }], designs: [design] },
        href: (destination) => '#to/' + destination,
        onOpen: (destination) => calls.push(['open', destination]),
        onCopy: () => calls.push('copy'),
        onLifecycle: (action) => calls.push(['lifecycle', action]),
      }),
    ),
  );
}
