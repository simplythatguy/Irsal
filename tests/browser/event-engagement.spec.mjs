import { test, expect } from '@playwright/test';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { checkPage } from 'lintapple';
import { studioUiPolicy } from './studio-ui-policy.mjs';
const evidence = 'work/feature-program/regressions/attendee-hub';
async function install(page) {
  const child = fork(
    fileURLToPath(
      new URL('../fixtures/event-engagement-api.mjs', import.meta.url),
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
        'Engagement fixture exited ' + code + ': ' + diagnostic,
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
    loseHost = false,
    nextRead = null;
  const heldReads = new Set();
  await page.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname))
      return route.abort();
    if (/\/engagement$|\/hub$/.test(url.pathname)) {
      const call = {
        path: url.pathname + url.search,
        method: request.method(),
        origin: url.origin,
        body: request.postData(),
      };
      calls.push(call);
      if (request.method() === 'GET' && nextRead) {
        const held = nextRead;
        nextRead = null;
        held.started();
        await held.promise;
        heldReads.delete(held);
      }
      const response = await api(call);
      if (loseHost && request.method() === 'PUT' && response.status === 200) {
        loseHost = false;
        return route.abort('failed');
      }
      if (
        lose &&
        request.method() === 'POST' &&
        request.postDataJSON().action !== 'read' &&
        response.status === 200
      ) {
        lose = false;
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
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    await import('/app/studio-theme.css');
    for (const child of document.body.children) child.style.display = 'none';
    const host = document.createElement('main');
    host.id = 'engagement-fixture';
    host.style.cssText =
      'display:block;max-width:760px;margin:32px auto;padding:24px;background:var(--background);';
    document.body.append(host);
    document.body.style.background = 'var(--background)';
    document.documentElement.style.background = 'var(--background)';
    const [React, ReactDOM] = await Promise.all([
      import('/node_modules/.vite/deps/react.js'),
      import('/node_modules/.vite/deps/react-dom_client.js'),
    ]);
    window.__engagementMount = {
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
    loseNextHostWrite() {
      loseHost = true;
    },
    holdNextRead() {
      let release, started;
      const promise = new Promise((resolve) => {
        release = resolve;
      });
      const reading = new Promise((resolve) => {
        started = resolve;
      });
      nextRead = { promise, started, release };
      heldReads.add(nextRead);
      return { reading, release };
    },
    async close() {
      for (const held of heldReads) held.release();
      try {
        if (!page.isClosed()) await page.unrouteAll({ behavior: 'wait' });
      } finally {
        if (child.connected) child.disconnect();
      }
    },
  };
}
async function leaveHub(page) {
  await page.evaluate(async () => {
    const { React, root } = window.__engagementMount;
    const { StudioReadCache } =
      await import('/components/studio/read-cache.tsx');
    root.render(
      React.createElement(
        StudioReadCache,
        null,
        React.createElement('p', null, 'Another event screen'),
      ),
    );
  });
  await expect(
    page.getByRole('region', { name: 'Attendee hub settings' }),
  ).toHaveCount(0);
}
async function saveRemoteDraft(page, fixture, record, draft) {
  const response = await fixture.api({
    path: '/api/events/' + fixture.eventId + '/engagement',
    origin: new URL(page.url()).origin,
    method: 'PUT',
    body: JSON.stringify({
      action: 'save',
      requestId: crypto.randomUUID(),
      revision: record.revision,
      draft,
    }),
  });
  expect(response.status).toBe(200);
  return JSON.parse(response.body);
}
async function mount(page, fixture, kind = 'owner') {
  await page.evaluate(
    async ({ fixture, kind }) => {
      const { React, root } = window.__engagementMount;
      const { StudioReadCache } =
        await import('/components/studio/read-cache.tsx');
      const component =
        kind === 'owner'
          ? (await import('/components/studio/event-engagement.tsx'))
              .EventEngagement
          : (await import('/components/events/attendee-hub.tsx')).AttendeeHub;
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
  // The owner tool is titled by its Manage screen heading, so it is identified by its settings region.
  await expect(
    kind === 'owner'
      ? page.getByRole('region', { name: 'Attendee hub settings' })
      : page.getByRole('heading', { name: 'Attendee hub', exact: true }),
  ).toBeVisible();
}
async function createHub(page) {
  await page.getByRole('checkbox', { name: 'Enable attendee hub' }).check();
  await page
    .getByRole('checkbox', { name: 'Accept private questions for review' })
    .check();
  await page.getByRole('button', { name: 'Add resource', exact: true }).click();
  await page
    .getByLabel('Resource title', { exact: true })
    .fill('Arrival guide');
  await page
    .getByRole('textbox', { name: 'Resource notes', exact: true })
    .fill('Use the east entrance.');
  await page
    .getByLabel('HTTPS resource link', { exact: true })
    .fill('https://example.test/arrival');
  await page.getByRole('button', { name: 'Add poll', exact: true }).click();
  await page.getByLabel('Question', { exact: true }).fill('Which session?');
  await page.getByLabel('Option 1', { exact: true }).fill('Morning');
  await page.getByLabel('Option 2', { exact: true }).fill('Afternoon');
  await page
    .getByRole('checkbox', { name: 'Show totals to attendees' })
    .check();
  await page
    .getByRole('button', { name: 'Add private survey', exact: true })
    .click();
  await page
    .getByLabel('Question', { exact: true })
    .last()
    .fill('How can we improve?');
  await page
    .getByRole('button', { name: 'Save hub draft', exact: true })
    .click();
  await expect(
    page.getByText('Draft saved. Attendees still see the published round.'),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Review & publish hub', exact: true })
    .click();
  await expect(
    page.getByRole('dialog', { name: 'Publish attendee hub?' }),
  ).toContainText('Which session?');
  await page
    .getByRole('button', { name: 'Publish response round', exact: true })
    .click();
  await expect(
    page.getByText('Response round 1 published.', { exact: true }),
  ).toBeVisible();
  await expect(page.locator('[data-slot=dialog-content]')).toHaveCount(0);
}
test('owner publishes exact resources and polls, privately reviews Q&A, and attendee retries retain canonical bytes', async ({
  page,
}) => {
  const fixture = await install(page);
  try {
    await mount(page, fixture);
    await createHub(page);
    await fixture.api({
      operation: 'question',
      question: 'Private submission contains Sam and private@example.test',
    });
    await page
      .getByRole('button', { name: 'Refresh hub', exact: true })
      .click();
    await page
      .getByLabel('Public question', { exact: true })
      .fill('Is there step-free access?');
    await page
      .getByLabel('Public answer', { exact: true })
      .fill('Yes, use the east entrance.');
    await page
      .getByRole('button', { name: 'Review public answer', exact: true })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Publish this answer?' });
    await expect(dialog).toContainText('Is there step-free access?');
    await expect(dialog).not.toContainText('private@example.test');
    await dialog
      .getByRole('button', { name: 'Confirm question review' })
      .click();
    await expect(page.getByText('Question review saved.')).toBeVisible();
    await mkdir(evidence, { recursive: true });
    await page.screenshot({
      path: evidence + '/owner-desktop.png',
      fullPage: true,
    });
    await mount(page, fixture, 'attendee');
    await expect(
      page.getByRole('link', { name: 'Open Arrival guide' }),
    ).toHaveAttribute('href', 'https://example.test/arrival');
    await expect(
      page.getByText('Is there step-free access?', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText('private@example.test', { exact: false }),
    ).toHaveCount(0);
    fixture.loseNext();
    await page.getByRole('radio', { name: 'Morning', exact: true }).check();
    await page
      .getByRole('button', { name: 'Send response', exact: true })
      .first()
      .click();
    await expect(
      page.getByRole('button', { name: 'Retry submission', exact: true }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Retry submission', exact: true })
      .click();
    await expect(
      page.getByText('Response saved.', { exact: true }),
    ).toBeVisible();
    const attempts = fixture.calls.filter(
      (call) => call.body && JSON.parse(call.body).action === 'respond',
    );
    expect(attempts).toHaveLength(2);
    expect(attempts[0].body).toBe(attempts[1].body);
    await page
      .getByLabel('Your private response', { exact: true })
      .fill('Private survey response only for host');
    await page
      .getByRole('button', { name: 'Send response', exact: true })
      .click();
    await expect(
      page.getByText('Response saved. Private survey response only for host', {
        exact: true,
      }),
    ).toBeVisible();
    expect(
      JSON.stringify(await fixture.api({ operation: 'other-hub' })),
    ).not.toContain('Private survey response only for host');
    await page
      .getByLabel('Ask the organizer', { exact: true })
      .fill('Will the doors open early?');
    await page
      .getByRole('button', { name: 'Send question', exact: true })
      .click();
    await expect(
      page.getByText('Question sent privately to the organizer.'),
    ).toBeVisible();
    await page.screenshot({
      path: evidence + '/attendee-desktop.png',
      fullPage: true,
    });
    expect(
      (await new AxeBuilder({ page }).include('#engagement-fixture').analyze())
        .violations,
    ).toEqual([]);
    const report = await checkPage(page, {
      ...studioUiPolicy(1440),
      typeRules: [
        { selector: 'h2,h3,legend', sizes: [16] },
        ...studioUiPolicy(1440).typeRules,
      ],
    });
    await writeFile(
      evidence + '/lintapple.json',
      JSON.stringify(report, null, 2),
    );
    expect(report.findings).toEqual([]);
  } finally {
    await fixture.close();
  }
});
for (const width of [320, 390])
  test(
    'mobile ' +
      width +
      ' hub stays within the viewport and revocation removes private content',
    async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      const fixture = await install(page);
      try {
        await mount(page, fixture);
        await createHub(page);
        await page.screenshot({
          path: evidence + '/owner-' + width + '.png',
          fullPage: true,
        });
        await mount(page, fixture, 'attendee');
        await expect(
          page.getByRole('radio', { name: 'Morning', exact: true }),
        ).toBeVisible();
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        ).toBe(true);
        await page.screenshot({
          path: evidence + '/attendee-' + width + '.png',
          fullPage: true,
        });
        const controls = await page
          .locator('#engagement-fixture button')
          .evaluateAll((elements) =>
            elements.map((element) => element.getBoundingClientRect().height),
          );
        expect(controls.every((height) => height >= 44)).toBe(true);
        await fixture.api({ operation: 'cancel' });
        await page
          .getByRole('button', { name: 'Refresh hub', exact: true })
          .click();
        await expect(page.getByRole('alert')).toContainText('unavailable');
        await expect(
          page.getByRole('link', { name: 'Open Arrival guide' }),
        ).toHaveCount(0);
      } finally {
        await fixture.close();
      }
    },
  );

for (const revisit of ['refresh', 'remount']) {
  test(`edited hub keeps its base revision through ${revisit} and cannot overwrite a concurrent save`, async ({
    page,
  }) => {
    const fixture = await install(page);
    try {
      await mount(page, fixture);
      await createHub(page);
      const original = await fixture.api({ operation: 'inspect' });
      await page
        .getByRole('textbox', { name: 'Resource notes', exact: true })
        .fill('Local entrance edit');
      const remote = await saveRemoteDraft(page, fixture, original, {
        ...original.draft,
        qaEnabled: false,
      });
      const readsBefore = fixture.calls.filter(
        (call) => call.method === 'GET',
      ).length;
      if (revisit === 'refresh') {
        const held = fixture.holdNextRead();
        await page
          .getByRole('button', { name: 'Refresh hub', exact: true })
          .click();
        await held.reading;
        await expect(
          page.getByRole('textbox', { name: 'Resource notes', exact: true }),
        ).toBeEnabled();
        await page
          .getByRole('textbox', { name: 'Resource notes', exact: true })
          .fill('Local edit during refresh');
        held.release();
      } else {
        await leaveHub(page);
        await mount(page, fixture);
      }
      await expect
        .poll(
          () => fixture.calls.filter((call) => call.method === 'GET').length,
        )
        .toBe(readsBefore + 1);
      await expect(
        page.getByRole('region', { name: 'Attendee hub settings' }),
      ).toHaveAttribute('aria-busy', 'false');
      await expect(
        page.getByRole('textbox', { name: 'Resource notes', exact: true }),
      ).toHaveValue(
        revisit === 'refresh'
          ? 'Local edit during refresh'
          : 'Local entrance edit',
      );
      await expect(
        page.getByRole('checkbox', {
          name: 'Accept private questions for review',
        }),
      ).toBeChecked();
      const writesBefore = fixture.calls.filter(
        (call) => call.method === 'PUT',
      ).length;
      await page
        .getByRole('button', { name: 'Save hub draft', exact: true })
        .click();
      await expect(page.getByRole('alert')).toContainText(
        'The saved hub changed while you were editing. Your draft is kept.',
      );
      await expect(
        page.getByRole('button', { name: 'Review & publish hub', exact: true }),
      ).toBeDisabled();
      await expect(
        page.getByRole('dialog', { name: 'Publish attendee hub?' }),
      ).toHaveCount(0);
      const preserved = await fixture.api({ operation: 'inspect' });
      expect(preserved).toMatchObject({
        revision: remote.revision,
        publishedRevision: original.publishedRevision,
        draft: {
          qaEnabled: false,
          resources: [{ body: 'Use the east entrance.' }],
        },
      });
      expect(
        fixture.calls.filter((call) => call.method === 'PUT'),
      ).toHaveLength(writesBefore);
      await page
        .getByRole('button', { name: 'Discard draft changes', exact: true })
        .click();
      await expect(
        page.getByRole('textbox', { name: 'Resource notes', exact: true }),
      ).toHaveValue('Use the east entrance.');
      await expect(
        page.getByRole('checkbox', {
          name: 'Accept private questions for review',
        }),
      ).not.toBeChecked();
      await page
        .getByRole('textbox', { name: 'Resource notes', exact: true })
        .fill('Reviewed entrance update');
      await page
        .getByRole('button', { name: 'Save hub draft', exact: true })
        .click();
      await expect(
        page.getByRole('button', { name: 'Refresh hub', exact: true }),
      ).toBeEnabled();
      const resumed = await fixture.api({ operation: 'inspect' });
      expect(resumed).toMatchObject({
        revision: remote.revision + 1,
        draft: {
          qaEnabled: false,
          resources: [{ body: 'Reviewed entrance update' }],
        },
      });
      await mkdir(evidence, { recursive: true });
      await writeFile(
        evidence + '/concurrency-' + revisit + '.json',
        JSON.stringify({ original, remote, preserved, resumed }, null, 2),
      );
    } finally {
      await fixture.close();
    }
  });
}

test('pristine hub refresh adopts the latest saved draft and revision', async ({
  page,
}) => {
  const fixture = await install(page);
  try {
    await mount(page, fixture);
    await createHub(page);
    const original = await fixture.api({ operation: 'inspect' });
    const remote = await saveRemoteDraft(page, fixture, original, {
      ...original.draft,
      qaEnabled: false,
      resources: original.draft.resources.map((resource) => ({
        ...resource,
        body: 'Saved by another organizer tab',
      })),
    });
    await page
      .getByRole('button', { name: 'Refresh hub', exact: true })
      .click();
    await expect(
      page.getByRole('textbox', { name: 'Resource notes', exact: true }),
    ).toHaveValue('Saved by another organizer tab');
    await expect(
      page.getByRole('checkbox', {
        name: 'Accept private questions for review',
      }),
    ).not.toBeChecked();
    await expect(
      page.getByRole('button', { name: 'Discard draft changes', exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole('textbox', { name: 'Resource notes', exact: true })
      .fill('A new edit on the latest revision');
    await page
      .getByRole('button', { name: 'Save hub draft', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Refresh hub', exact: true }),
    ).toBeEnabled();
    expect(await fixture.api({ operation: 'inspect' })).toMatchObject({
      revision: remote.revision + 1,
      draft: {
        qaEnabled: false,
        resources: [{ body: 'A new edit on the latest revision' }],
      },
    });
  } finally {
    await fixture.close();
  }
});

test('an unconfirmed pristine hub publish survives a same-cache remount and retries its exact original request', async ({
  page,
}) => {
  const fixture = await install(page);
  try {
    await mount(page, fixture);
    await createHub(page);
    fixture.loseNextHostWrite();
    await page
      .getByRole('button', { name: 'Review & publish hub', exact: true })
      .click();
    await page
      .getByRole('button', { name: 'Publish response round', exact: true })
      .click();
    await expect(
      page.getByRole('button', {
        name: 'Retry original operation',
        exact: true,
      }),
    ).toBeVisible();
    const accepted = await fixture.api({ operation: 'inspect' });
    expect(accepted.publishedRevision).toBe(2);
    const readsBefore = fixture.calls.filter(
      (call) => call.method === 'GET',
    ).length;
    await leaveHub(page);
    await mount(page, fixture);
    await expect
      .poll(() => fixture.calls.filter((call) => call.method === 'GET').length)
      .toBe(readsBefore + 1);
    await expect(
      page.getByRole('region', { name: 'Attendee hub settings' }),
    ).toHaveAttribute('aria-busy', 'false');
    await expect(
      page.getByText('Published response round 2', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: 'Resource notes', exact: true }),
    ).toHaveValue('Use the east entrance.');
    await expect(
      page.getByRole('textbox', { name: 'Resource notes', exact: true }),
    ).toBeDisabled();
    await page
      .getByRole('button', { name: 'Retry original operation', exact: true })
      .click();
    await expect(
      page.getByText('Response round 2 published.', { exact: true }),
    ).toBeVisible();
    const result = await fixture.api({ operation: 'inspect' });
    expect(result).toMatchObject({
      revision: accepted.revision,
      publishedRevision: 2,
    });
    const attempts = fixture.calls.filter(
      (call) =>
        call.method === 'PUT' && JSON.parse(call.body).action === 'publish',
    );
    expect(attempts).toHaveLength(3);
    expect(attempts[2].body).toBe(attempts[1].body);
    await expect(
      page.getByRole('button', {
        name: 'Retry original operation',
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('textbox', { name: 'Resource notes', exact: true }),
    ).toBeEnabled();
    await mkdir(evidence, { recursive: true });
    await writeFile(
      evidence + '/pristine-publish-replay.json',
      JSON.stringify({ accepted, result, attempts }, null, 2),
    );
  } finally {
    await fixture.close();
  }
});
