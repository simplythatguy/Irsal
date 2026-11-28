import { fillDateField } from './fixture.mjs';
import { test, expect } from '@playwright/test';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { checkPage } from 'lintapple';
import { studioUiPolicy } from './studio-ui-policy.mjs';
const evidence = 'work/attendee-sessions';
async function install(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const child = fork(
    fileURLToPath(
      new URL('../fixtures/event-sessions-api.mjs', import.meta.url),
    ),
    [],
    {
      execArgv: ['--experimental-strip-types'],
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    },
  );
  const pending = new Map();
  let serial = 0,
    diagnostic = '';
  child.stderr.on('data', (value) => {
    diagnostic += value;
  });
  await new Promise((resolve, reject) => {
    child.on('message', (message) => {
      if (message.ready) return resolve();
      const p = pending.get(message.id);
      if (p) {
        pending.delete(message.id);
        if (message.error) p.reject(Error(message.error));
        else p.resolve(message.result);
      }
    });
    child.on('exit', (code) => {
      const error = Error(
        'Sessions fixture exited ' + code + ': ' + diagnostic,
      );
      reject(error);
      for (const p of pending.values()) p.reject(error);
    });
  });
  const api = (message) =>
    new Promise((resolve, reject) => {
      const id = ++serial;
      pending.set(id, { resolve, reject });
      child.send({ id, ...message });
    });
  const fixture = await api({ operation: 'seed' }),
    calls = [],
    blocked = [];
  let lose = false,
    loseHost = false;
  await page.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname))
      return route.abort();
    if (/\/sessions$|\/sessions$/.test(url.pathname)) {
      const call = {
        path: url.pathname + url.search,
        method: request.method(),
        origin: url.origin,
        body: request.postData(),
      };
      calls.push(call);
      const response = await api(call);
      if (
        lose &&
        request.method() === 'POST' &&
        request.postDataJSON().action !== 'read' &&
        response.status === 200
      ) {
        lose = false;
        return route.abort('failed');
      }
      if (loseHost && request.method() === 'PUT' && response.status === 200) {
        loseHost = false;
        return route.abort('failed');
      }
      return route.fulfill(response);
    }
    if (url.pathname.startsWith('/api/')) {
      blocked.push(url.pathname);
      return route.fulfill({
        status: 503,
        json: { error: 'Unrelated API blocked.' },
      });
    }
    return route.continue();
  });
  await page.route('**/inter-latin-wght-normal.woff2', (route) =>
    route.fulfill({
      path: fileURLToPath(
        new URL(
          '../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
          import.meta.url,
        ),
      ),
    }),
  );
  await page.goto('/');
  await page.evaluate(async () => {
    await import('/app/studio-theme.css');
    for (const child of document.body.children) child.style.display = 'none';
    const host = document.createElement('main');
    host.id = 'sessions-fixture';
    host.style.cssText =
      'display:block;max-width:760px;margin:32px auto;padding:24px;background:var(--background);';
    document.body.append(host);
    document.body.style.background = 'var(--background)';
    document.documentElement.style.background = 'var(--background)';
    const [React, ReactDOM] = await Promise.all([
      import('/node_modules/.vite/deps/react.js'),
      import('/node_modules/.vite/deps/react-dom_client.js'),
    ]);
    window.__sessionsMount = {
      React: React.default,
      root: ReactDOM.default.createRoot(host),
    };
  });
  return {
    ...fixture,
    calls,
    api,
    blocked,
    loseNext() {
      lose = true;
    },
    loseNextHost() {
      loseHost = true;
    },
    async close() {
      await page.unrouteAll({ behavior: 'wait' });
      if (child.connected) child.disconnect();
    },
  };
}
async function mount(page, fixture, kind = 'owner') {
  await page.evaluate(
    async ({ fixture, kind }) => {
      const { React, root } = window.__sessionsMount;
      const { StudioReadCache } =
        await import('/components/studio/read-cache.tsx');
      const component =
        kind === 'owner'
          ? (await import('/components/studio/event-sessions.tsx'))
              .EventSessions
          : (await import('/components/events/attendee-sessions.tsx'))
              .AttendeeSessions;
      const props =
        kind === 'owner'
          ? { eventId: fixture.eventId }
          : { slug: fixture.slug, capability: fixture.capability };
      root.render(
        React.createElement(
          StudioReadCache,
          null,
          React.createElement(component, props),
        ),
      );
    },
    {
      fixture: {
        eventId: fixture.eventId,
        slug: fixture.slug,
        capability: fixture.capability,
      },
      kind,
    },
  );
  await expect(
    kind === 'owner'
      ? page.getByRole('region', { name: 'Event sessions', exact: true })
      : page.getByRole('heading', { name: 'Sessions & your agenda', exact: true }),
  ).toBeVisible();
}
async function createSession(page) {
  await page.getByRole('checkbox', { name: 'Enable attendee agenda' }).check();
  await fillDateField(page.getByLabel('Agenda expiry (UTC)'), '2037-01-01T00:00');
  await page.getByRole('button', { name: 'Add session', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Session title', { exact: true })
    .fill('Making good things');
  await dialog.getByLabel('Speaker', { exact: true }).fill('Avery Lee');
  await dialog.getByLabel('Room', { exact: true }).fill('East room');
  await fillDateField(dialog
    .getByLabel('Session start', { exact: true }), '2036-10-24T12:00');
  await fillDateField(dialog
    .getByLabel('Session end', { exact: true }), '2036-10-24T13:00');
  await dialog
    .getByLabel('Session time zone', { exact: true })
    .fill('America/Edmonton');
  await dialog
    .getByLabel('Capacity (blank for no limit)', { exact: true })
    .fill('2');
  await dialog.getByRole('button', { name: 'Use session details' }).click();
  await page.getByRole('button', { name: 'Save schedule draft' }).click();
  await expect(
    page.getByText('Private schedule saved.', { exact: false }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Review publication' }).click();
  await expect(
    page.getByRole('dialog').getByText('Making good things', { exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Publish sessions', exact: true })
    .click();
  await expect(
    page.getByText('Reviewed schedule published.', { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
}
test('owner reviewed schedule and per-ticket agenda with exact retry, capacity, private calendar and cancellation', async ({
  page,
}) => {
  const f = await install(page);
  try {
    await mount(page, f);
    await createSession(page);
    await mkdir(evidence, { recursive: true });
    await page.screenshot({
      path: evidence + '/owner-desktop.png',
      fullPage: true,
      animations: 'disabled',
    });
    await mount(page, f, 'attendee');
    f.loseNext();
    await page
      .getByRole('button', { name: 'Book Making good things', exact: true })
      .click();
    await expect(
      page.getByText('The result is unconfirmed.', { exact: false }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Retry exact request' }).click();
    await expect(
      page.getByRole('button', {
        name: 'Cancel booking for Making good things',
      }),
    ).toBeVisible();
    const bookCalls = f.calls.filter(
      (call) =>
        call.method === 'POST' && JSON.parse(call.body).action === 'book',
    );
    assertSame(bookCalls[0].body, bookCalls[1].body);
    await page.getByLabel('Ticket for this agenda').selectOption({ index: 1 });
    await page
      .getByRole('button', { name: 'Book Making good things', exact: true })
      .click();
    await expect(
      page.getByRole('button', {
        name: 'Cancel booking for Making good things',
      }),
    ).toBeVisible();
    const other = await f.api({ operation: 'other-agenda' });
    expect(other.bookings).toHaveLength(0);
    expect(other.sessions[0].booked).toBe(2);
    const downloadPromise = page.waitForEvent('download');
    await page
      .getByRole('button', { name: 'Download private agenda calendar' })
      .click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('personal-agenda.ics');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: evidence + '/attendee-phone.png',
      fullPage: true,
      animations: 'disabled',
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const axe = await new AxeBuilder({ page })
      .include('[aria-label="Personal session agenda"]')
      .analyze();
    expect(axe.violations).toEqual([]);
    const policy = await checkPage(page, studioUiPolicy());
    await writeFile(
      evidence + '/lintapple.json',
      JSON.stringify(policy, null, 2),
    );
    await page
      .getByRole('button', { name: 'Cancel booking for Making good things' })
      .click();
    await expect(
      page.getByRole('button', {
        name: 'Book Making good things',
        exact: true,
      }),
    ).toBeVisible();
    const record = await f.api({ operation: 'inspect' });
    expect(record.counts[0].booked).toBe(1);
    await f.api({ operation: 'cancel' });
    await page.getByRole('button', { name: 'Refresh sessions' }).click();
    await expect(page.getByRole('alert')).toContainText('unavailable');
    expect(
      await page
        .getByRole('button', { name: 'Book Making good things' })
        .count(),
    ).toBe(0);
    expect(f.blocked).toEqual([]);
  } finally {
    await f.close();
  }
});
function assertSame(a, b) {
  expect(a).toBe(b);
}
test('phone owner session editor and publication review fit without horizontal overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const f = await install(page);
  try {
    await mount(page, f);
    await createSession(page);
    await page.getByRole('button', { name: 'Edit Making good things' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await page.screenshot({
      path: evidence + '/owner-phone-editor.png',
      fullPage: true,
      animations: 'disabled',
    });
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  } finally {
    await f.close();
  }
});
test('session editor requires an explicit occurrence for a repeated daylight-saving time', async ({
  page,
}) => {
  const f = await install(page);
  try {
    await mount(page, f);
    await page
      .getByRole('button', { name: 'Add session', exact: true })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog
      .getByLabel('Session title', { exact: true })
      .fill('Clock change session');
    await dialog
      .getByLabel('Session time zone', { exact: true })
      .fill('America/New_York');
    await fillDateField(dialog
      .getByLabel('Session start', { exact: true }), '2036-11-02T01:30');
    await fillDateField(dialog
      .getByLabel('Session end', { exact: true }), '2036-11-02T02:30');
    await expect(
      dialog.getByRole('combobox', { name: 'Start occurrence', exact: true }),
    ).toBeVisible();
    await dialog
      .getByRole('combobox', { name: 'Start occurrence', exact: true })
      .selectOption({ index: 2 });
    await dialog.getByRole('button', { name: 'Use session details' }).click();
    await expect(
      page.getByRole('heading', { name: 'Clock change session', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Save schedule draft' }).click();
    await expect(
      page.getByText('Private schedule saved.', { exact: false }),
    ).toBeVisible();
    const saved = await f.api({ operation: 'inspect' });
    expect(saved.draft.sessions[0].startsAt).toBe('2036-11-02T06:30:00.000Z');
  } finally {
    await f.close();
  }
});
async function editSessionTitle(page, current, next) {
  await page
    .getByRole('button', { name: 'Edit ' + current, exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Session title', { exact: true }).fill(next);
  await dialog.getByRole('button', { name: 'Use session details' }).click();
  await expect(dialog).toBeHidden();
}
test('edited schedule keeps its original revision through concurrent refresh and remount until explicit discard', async ({
  page,
}) => {
  const f = await install(page);
  try {
    await mount(page, f);
    await createSession(page);
    await editSessionTitle(page, 'Making good things', 'My local workshop');
    const remote = await f.api({
      operation: 'remote-save',
      patch: { title: 'Another host’s workshop', room: 'North room' },
    });
    await page.getByRole('button', { name: 'Refresh sessions' }).click();
    await expect(
      page.getByRole('button', { name: 'Refresh sessions' }),
    ).toBeEnabled();
    await expect(
      page.getByRole('heading', { name: 'My local workshop', exact: true }),
    ).toBeVisible();
    const puts = f.calls.filter((call) => call.method === 'PUT').length;
    await page.getByRole('button', { name: 'Save schedule draft' }).click();
    await expect(
      page.getByRole('region', { name: 'Event sessions' }),
    ).toHaveAttribute('aria-busy', 'false');
    expect((await f.api({ operation: 'inspect' })).draft).toEqual(remote.draft);
    await expect(page.getByRole('alert')).toContainText('Your draft is kept');
    expect(f.calls.filter((call) => call.method === 'PUT')).toHaveLength(puts);
    await expect(
      page.getByRole('button', { name: 'Review publication' }),
    ).toBeDisabled();
    expect((await f.api({ operation: 'inspect' })).draft).toEqual(remote.draft);
    await mount(page, f, 'attendee');
    await mount(page, f);
    await expect(
      page.getByRole('heading', { name: 'My local workshop', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(
        'The saved schedule changed while you were editing. Your draft is kept. Discard draft changes to load the latest saved schedule.',
        { exact: true },
      ),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Save schedule draft' }).click();
    expect(f.calls.filter((call) => call.method === 'PUT')).toHaveLength(puts);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: evidence + '/owner-stale-draft-phone.png',
      fullPage: true,
      animations: 'disabled',
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.getByRole('button', { name: 'Discard draft changes' }).click();
    await expect(
      page.getByRole('heading', {
        name: 'Another host’s workshop',
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText('Avery Lee · North room', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Discard draft changes' }),
    ).toHaveCount(0);
    await editSessionTitle(page, 'Another host’s workshop', 'Final workshop');
    await page.getByRole('button', { name: 'Save schedule draft' }).click();
    await expect(
      page.getByText('Private schedule saved.', { exact: false }),
    ).toBeVisible();
    const saved = await f.api({ operation: 'inspect' });
    expect(saved.draft.sessions[0].title).toBe('Final workshop');
    expect(saved.draft.sessions[0].room).toBe('North room');
    expect(
      JSON.parse(f.calls.filter((call) => call.method === 'PUT').at(-1).body)
        .revision,
    ).toBe(remote.revision);
  } finally {
    await f.close();
  }
});
test('a pristine saved schedule adopts concurrent changes on remount and later refresh', async ({
  page,
}) => {
  const f = await install(page);
  try {
    await mount(page, f);
    await createSession(page);
    await mount(page, f, 'attendee');
    await f.api({
      operation: 'remote-save',
      patch: { title: 'Fresh saved workshop', room: 'West room' },
    });
    await mount(page, f);
    await expect(
      page.getByRole('heading', { name: 'Fresh saved workshop', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Discard draft changes' }),
    ).toHaveCount(0);
    const remote = await f.api({
      operation: 'remote-save',
      patch: { title: 'Newest saved workshop', room: 'South room' },
    });
    await page.getByRole('button', { name: 'Refresh sessions' }).click();
    await expect(
      page.getByRole('heading', { name: 'Newest saved workshop', exact: true }),
    ).toBeVisible();
    await editSessionTitle(page, 'Newest saved workshop', 'My newest title');
    await page.getByRole('button', { name: 'Save schedule draft' }).click();
    await expect(
      page.getByText('Private schedule saved.', { exact: false }),
    ).toBeVisible();
    const saved = await f.api({ operation: 'inspect' });
    expect(saved.draft.sessions[0].title).toBe('My newest title');
    expect(saved.draft.sessions[0].room).toBe('South room');
    expect(
      JSON.parse(f.calls.filter((call) => call.method === 'PUT').at(-1).body)
        .revision,
    ).toBe(remote.revision);
  } finally {
    await f.close();
  }
});
test('an ambiguous owner save retains exact request across remount and cannot be discarded', async ({
  page,
}) => {
  const f = await install(page);
  try {
    await mount(page, f);
    await createSession(page);
    await editSessionTitle(
      page,
      'Making good things',
      'Accepted but unconfirmed',
    );
    f.loseNextHost();
    await page.getByRole('button', { name: 'Save schedule draft' }).click();
    await expect(
      page.getByText(
        'The result is unconfirmed. Retry the exact saved request.',
        { exact: true },
      ),
    ).toBeVisible();
    const request = f.calls.filter((call) => call.method === 'PUT').at(-1).body;
    await mount(page, f, 'attendee');
    await mount(page, f);
    await expect(
      page.getByText(
        'The result is unconfirmed. Retry the exact saved request.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Discard draft changes' }),
    ).toBeDisabled();
    const remote = await f.api({
      operation: 'remote-save',
      patch: { title: 'Concurrent later title', room: 'New room' },
    });
    await page.getByRole('button', { name: 'Retry exact request' }).click();
    await expect(
      page.getByRole('heading', {
        name: 'Concurrent later title',
        exact: true,
      }),
    ).toBeVisible();
    expect(f.calls.filter((call) => call.method === 'PUT').at(-1).body).toBe(
      request,
    );
    expect((await f.api({ operation: 'inspect' })).draft).toEqual(remote.draft);
  } finally {
    await f.close();
  }
});
