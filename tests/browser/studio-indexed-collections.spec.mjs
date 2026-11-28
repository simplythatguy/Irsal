import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

test('Chat keeps unanchored activity first and attaches each run to its exact message', async ({ page }) => {
  await installStudio(page);
  await page.evaluate((eventId) => {
    const stamp = '2026-10-15T12:00:00.000Z';
    const event = window.__eventQA.events.get(eventId);
    event.messages = [
      { id: 'request-a', role: 'user', text: 'First request', createdAt: stamp },
      { id: 'answer-a', role: 'assistant', text: 'First answer', createdAt: stamp },
      { id: 'request-b', role: 'user', source: 'voice', text: 'Voice request', createdAt: stamp },
      { id: 'request-b-reply', role: 'assistant', source: 'voice', text: 'Exact voice task result', createdAt: stamp },
      { id: 'ordinary-answer', role: 'assistant', source: 'voice', text: 'Ordinary voice answer', createdAt: stamp },
    ];
    window.__eventQA.messages.set(eventId, structuredClone(event.messages));
    const entries = ['missing-a', 'request-b', 'missing-b', 'request-a'].flatMap((runId, index) => {
      const at = new Date(Date.parse(stamp) + index * 1000).toISOString();
      return [
        { kind: 'run_started', id: runId + ':started', eventId, runId, at, source: runId === 'request-b' ? 'voice' : 'text' },
        { kind: 'tool', id: runId + ':tool', eventId, runId, at, activity: { id: runId + ':activity', tool: 'read_event', label: 'Activity ' + runId, status: 'completed', startedAt: at, endedAt: at } },
        { kind: 'run_finished', id: runId + ':finished', eventId, runId, at, status: 'completed' },
      ];
    });
    const fixtureFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input.url, location.href);
      return url.pathname === '/api/studio-agent/runs'
        ? Promise.resolve(Response.json({ eventId, entries, nextCursor: null }))
        : fixtureFetch(input, init);
    };
  }, eventId);
  await screen(page, '#chat/' + eventId);
  await expect(page.locator('.agent-run')).toHaveCount(4);
  await expect(page.locator('.event-chat-transcript > .event-chat-turn')).toHaveCount(4);
  expect(await page.locator('.event-chat-transcript').evaluate((transcript) =>
    [...transcript.children].flatMap((node) => {
      if (node.matches('.agent-run')) return [node.querySelector('.agent-tool-label')?.textContent];
      if (node.matches('.event-chat-turn')) return [node.querySelector('[data-message-id]')?.getAttribute('data-message-id')];
      return [];
    }),
  )).toEqual([
    'Activity missing-a',
    'Activity missing-b',
    'request-a',
    'Activity request-a',
    'answer-a',
    'request-b',
    'Activity request-b',
    'ordinary-answer',
  ]);
  const voiceRun = page.locator('.agent-run').filter({ hasText: 'Activity request-b' });
  await expect(voiceRun.locator('[data-message-id="request-b-reply"]')).toHaveCount(1);
  await voiceRun.getByText('Task result', { exact: true }).click();
  await expect(voiceRun).toContainText('Exact voice task result');
  await expect(page.locator('[data-message-id="ordinary-answer"]')).toContainText('Ordinary voice answer');
});

test('Connections keep profile insertion order, latest metadata and original destination order', async ({ page }) => {
  await installStudio(page);
  await page.evaluate(() => {
    const base = window.__eventQA.accounts[0];
    window.__eventQA.accounts.splice(0, window.__eventQA.accounts.length,
      { ...base, id: 'account-a-first', profileId: 'profile-a', name: 'A first destination', connectionName: 'Old profile A', placementId: 'a-first' },
      { ...base, id: 'account-b', profileId: 'profile-b', name: 'B destination', connectionName: 'Profile B', placementId: 'b' },
      { ...base, id: 'account-a-last', profileId: 'profile-a', name: 'A second destination', connectionName: 'Latest profile A', placementId: 'a-last' },
    );
  });
  await screen(page, '#accounts');
  await expect(page.locator('.social-connection .ds-value-row-label')).toHaveText(['Latest profile A', 'Profile B']);
  // Each connection's destinations show in its detail, opened from its row.
  const rows = page.locator('.social-connection > .ds-value-row');
  await rows.nth(0).click();
  await expect(page.locator('.social-placement-list')).toHaveText(['A first destination · A second destination']);
  await rows.nth(1).click();
  await expect(page.locator('.social-placement-list')).toHaveText(['B destination']);
});

test('Organization merges retain local saves at equal revisions and accept newer remote revisions in place', async ({ page }) => {
  await installStudio(page);
  await screen(page, '#settings/organizations/10000000-0000-4000-8000-000000000001/brand');
  const manager = page.locator('.event-settings');
  const identity = manager.locator('.settings-context');
  await manager.getByRole('textbox', { name: 'Organization name', exact: true }).fill('Locally saved organization');
  await manager.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(identity).toContainText('Locally saved organization');
  await expect(manager.getByRole('button', { name: 'Save changes', exact: true })).toBeDisabled();

  async function refreshRemote(name, revision) {
    const reads = await page.evaluate(({ name, revision }) => {
      const group = window.__eventQA.groups[0];
      group.name = name;
      group.revision = revision;
      return window.__eventQA.reads.filter((url) => url === '/api/workspace').length;
    }, { name, revision });
    await screen(page, '#settings/organizations/10000000-0000-4000-8000-000000000001/teams');
    await manager.getByRole('textbox', { name: 'New team name', exact: true }).fill('Refresh fixture ' + revision);
    await manager.getByRole('button', { name: 'Create team', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__eventQA.reads.filter((url) => url === '/api/workspace').length)).toBeGreaterThan(reads);
    await screen(page, '#settings/organizations/10000000-0000-4000-8000-000000000001/brand');
  }

  await refreshRemote('Older remote organization', 1);
  await expect(identity).toContainText('Locally saved organization');
  await refreshRemote('Equal remote organization', 2);
  await expect(identity).toContainText('Locally saved organization');
  await manager.getByRole('textbox', { name: 'Organization name', exact: true }).fill('Keep this unsaved draft');

  await refreshRemote('Newer remote organization', 3);
  await expect(identity).toContainText('Newer remote organization');
  await expect(manager).toContainText('This organization changed elsewhere.');
  await expect(manager.getByRole('button', { name: 'Save changes', exact: true })).toBeDisabled();
  await expect(manager.getByRole('textbox', { name: 'Organization name', exact: true })).toHaveValue('Keep this unsaved draft');
  await manager.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(manager.getByRole('textbox', { name: 'Organization name', exact: true })).toHaveValue('Newer remote organization');
});

for (const { hash, dialog, tab, next } of [
  { hash: '#settings/organizations/10000000-0000-4000-8000-000000000001', dialog: 'Organizations', tab: 'Teams', next: '#settings/organizations/10000000-0000-4000-8000-000000000001/teams' },
]) {
  test(`${dialog} sections navigate straight to their page and preserve browser history`, async ({ page }) => {
    await installStudio(page);
    await screen(page, hash);
    const open = page.locator('.event-settings');
    await expect(open).toBeVisible();
    await page.evaluate(() => {
      window.__visitedHashes = [];
      addEventListener('hashchange', (event) => window.__visitedHashes.push(new URL(event.newURL).hash));
    });
    await open.getByRole('link', { name: tab, exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__visitedHashes)).toEqual([next]);
    expect(await page.evaluate(() => location.hash)).toBe(next);
    await expect(open.getByRole('heading', { name: tab, exact: true })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(hash + '$'));
    await page.goForward();
    await expect(page).toHaveURL(new RegExp(next + '$'));
  });
}

test.describe('calendar local days', () => {
  test.use({ timezoneId: 'America/Edmonton' });

  async function openCalendar(page, nextCursor) {
    await installStudio(page);
    await page.evaluate((nextCursor) => {
      const base = window.__studioQA.posts[0];
      const make = (id, name, scheduledAt, patch = {}) => ({
        ...base, id, designId: id, designName: name, status: 'scheduled', scheduledAt,
        publishedAt: null, createdAt: '2026-10-14T18:00:00.000Z',
        hiddenAt: null, error: null, canRetry: false, canCancel: false, ...patch,
      });
      const posts = [
        make('tie-first', 'First equal-time post', '2026-10-16T05:30:00.000Z'),
        make('next-day', 'Next local day', '2026-10-16T06:30:00.000Z', { status: 'unconfirmed' }),
        make('earlier', 'Earlier selected-day post', null, { publishedAt: '2026-10-15T16:00:00.000Z' }),
        make('tie-second', 'Second equal-time post', '2026-10-16T05:30:00.000Z', { status: 'failed' }),
        make('hidden', 'Hidden post', '2026-10-16T05:30:00.000Z', { hiddenAt: '2026-10-15T00:00:00.000Z' }),
        make('created', 'Created-time fallback', null),
      ];
      const fixtureFetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const url = new URL(typeof input === 'string' ? input : input.url, location.href);
        return url.pathname === '/api/publish'
          ? Promise.resolve(Response.json({ deliveries: posts, updates: [], nextCursor }))
          : fixtureFetch(input, init);
      };
    }, nextCursor);
    await screen(page, '#publishing/calendar?day=2026-10-15');
    const grid = page.locator('.social-calendar-grid');
    return (date) => grid.locator('button').filter({ has: page.locator(`time[datetime="${date}"]`) });
  }

  test('Calendar groups local days, hides removed posts and keeps equal-time input order', async ({ page }) => {
    const loops = [];
    page.on('console', (message) => {
      if (/Maximum update depth/.test(message.text())) loops.push(message.text());
    });
    const day = await openCalendar(page, null);
    await expect(day('2026-10-15')).toHaveAttribute('aria-label', /, 3 posts, needs attention$/);
    await expect(day('2026-10-16')).toHaveAttribute('aria-label', /, 1 post, needs attention$/);
    await expect(day('2026-10-14')).toHaveAttribute('aria-label', /, 1 post$/);
    const names = page.locator('.social-calendar-day .social-delivery-title');
    // One row per event, newest first as the list orders a day; equal times keep their input order.
    await expect(names).toHaveText(['First equal-time post', 'Second equal-time post', 'Earlier selected-day post']);
    await expect(page.locator('.social-calendar-day')).not.toContainText('Hidden post');
    await day('2026-10-16').click();
    await expect(names).toHaveText(['Next local day']);
    await day('2026-10-14').click();
    await expect(names).toHaveText(['Created-time fallback']);
    expect(loops, 'opening Activity renders once, not in a loop').toEqual([]);
  });

  test('Calendar day counts say loaded while more posts remain', async ({ page }) => {
    const day = await openCalendar(page, 'next-page');
    await expect(page.getByRole('button', { name: 'Load more posts' })).toBeVisible();
    await expect(day('2026-10-15')).toHaveAttribute('aria-label', /, 3 loaded posts, needs attention$/);
    await expect(day('2026-10-14')).toHaveAttribute('aria-label', /, 1 loaded post$/);
  });
});
