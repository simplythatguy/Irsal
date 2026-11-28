// Loaded by public-event-hydration.spec.mjs through the dev server; it never ships.
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { PublicEventPage } from '@/app/e/[slug]/public-event-page';
import { eventDateLine } from '@/lib/event-page-state';
import '@/app/e/event-page.css';

/** Runs `render` as a Workers server would: viewer zone UTC, older rules for the event's zone. */
function asServer(render, rules) {
  const Browser = Intl.DateTimeFormat;
  function Server(locales, options = {}) {
    return new Browser(locales, { ...options, timeZone: rules[options.timeZone] ?? options.timeZone ?? 'UTC' });
  }
  Server.prototype = Browser.prototype;
  Server.supportedLocalesOf = (locales, options) => Browser.supportedLocalesOf(locales, options);
  Intl.DateTimeFormat = Server;
  try {
    return render();
  } finally {
    Intl.DateTimeFormat = Browser;
  }
}

export async function hydratePublicPage(event, rules) {
  for (const node of document.body.children) {
    node.setAttribute('aria-hidden', 'true');
    node.inert = true;
  }
  // The server's own line reaches the browser in the page props, as app/e/[slug]/page.tsx sends it.
  const initialDateLine = asServer(() => eventDateLine(event, event), rules);
  const page = () => h(PublicEventPage, { slug: event.slug, initialEvent: event, initialDateLine });
  const html = asServer(() => renderToString(page()), rules);
  const host = document.createElement('div');
  host.id = 'hydration-harness';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;overflow:auto;background:#fff';
  host.innerHTML = html;
  document.body.append(host);
  const server = [...host.querySelectorAll('.ep-date, dialog[aria-label="You’re in"] .ep-result p')].map((node) => node.textContent);
  const errors = [];
  hydrateRoot(host, page(), { onRecoverableError: (error) => errors.push(String(error.message ?? error)) });
  await new Promise((resolve) => setTimeout(resolve, 500));
  return { server, errors };
}
