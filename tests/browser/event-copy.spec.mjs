import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFile, mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {
  installStudio,
  screen,
  eventId,
  expectInViewport,
} from './fixture.mjs';

const evidence = 'work/event-copy-2026-10-13/browser';
test.use({ video: { mode: 'on', size: { width: 1440, height: 960 } } });
test.setTimeout(60_000);
async function installCopy(page) {
  const child = fork(
    fileURLToPath(new URL('../fixtures/event-copy-api.mjs', import.meta.url)),
    [],
    {
      execArgv: ['--experimental-strip-types'],
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    },
  );
  const pending = new Map();
  let serial = 0;
  let diagnostic = '';
  let closed = false;
  child.stderr.on('data', (chunk) => {
    diagnostic += chunk;
  });
  const ready = new Promise((resolve, reject) => {
    child.on('message', (message) => {
      if (message.ready) return resolve();
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      if (message.error) request.reject(Error(message.error));
      else request.resolve(message.result);
    });
    child.on('exit', (code) => {
      const error = Error(
        'Isolated event-copy API exited ' + code + ': ' + diagnostic,
      );
      reject(error);
      for (const request of pending.values()) request.reject(error);
    });
  });
  function api(value) {
    if (closed || !child.connected)
      return Promise.resolve({
        status: 503,
        body: { error: 'Fixture closed.' },
      });
    return new Promise((resolve, reject) => {
      const id = ++serial;
      pending.set(id, { resolve, reject });
      child.send({ id, ...value }, (error) => {
        if (error) {
          pending.delete(id);
          reject(error);
        }
      });
    });
  }
  await ready;
  await installStudio(page);
  await page.evaluate(
    await readFile(
      new URL('../fixtures/organizer-ui-browser.js', import.meta.url),
      'utf8',
    ),
  );
  const data = await page.evaluate(
    (id) => ({
      campaign: window.__eventQA.events.get(id),
      groups: window.__eventQA.groups,
      teams: window.__eventQA.teams,
      plan: window.__operationsQA.plans.get(id).plan,
      ticketing: window.__organizerQA.ticketing.get(id).settings,
    }),
    eventId,
  );
  data.plan.tasks[0].done = true;
  data.plan.tasks[0].status = 'done';
  data.ticketing.questions = [
    {
      id: crypto.randomUUID(),
      label: 'Meal preference',
      type: 'single',
      required: true,
      options: ['Vegetarian', 'Omnivore'],
      ticketIds: [data.ticketing.tickets[0].id],
      condition: null,
    },
  ];
  data.ticketing.faqs = [
    {
      id: crypto.randomUUID(),
      question: 'Is the venue accessible?',
      answer: 'Step-free garden entrance.',
    },
  ];
  const source = await api({ operation: 'seed', data });
  await page.exposeFunction('__eventCopyApi', api);
  await page.evaluate(
    ({ id, source }) => {
      const fallback = window.fetch.bind(window);
      const state = (window.__copyQA = {
        calls: [],
        loseResponse: false,
        delay: 0,
        copies: new Set(),
        sourceId: id,
      });
      window.__eventQA.events.set(id, source);
      window.fetch = async (input, init = {}) => {
        const url = new URL(
          typeof input === 'string' ? input : input.url,
          location.origin,
        );
        if (
          /^\/api\/designs\/[^/]+$/.test(url.pathname) &&
          state.copies.has(url.pathname.split('/').at(-1))
        ) {
          const call = {
            path: url.pathname,
            method: init.method ?? 'GET',
            body: init.body,
          };
          state.calls.push(call);
          const result = await window.__eventCopyApi(call);
          return Response.json(result.body, { status: result.status });
        }
        const match =
          /^\/api\/events\/([^/]+)\/(copy|plan|ticketing|registration|guests|reports)$/.exec(
            url.pathname,
          );
        if (!match || (match[1] !== id && !state.copies.has(match[1])))
          return fallback(input, init);
        const call = {
          path: url.pathname + url.search,
          method: init.method ?? 'GET',
          body: init.body,
        };
        state.calls.push(call);
        if (state.rejectNext && call.method === 'POST') {
          const status = state.rejectNext;
          state.rejectNext = null;
          return Response.json(
            { error: 'Simulated sign-in interruption.' },
            { status },
          );
        }
        if (state.delay && call.method === 'POST')
          await new Promise((resolve) => setTimeout(resolve, state.delay));
        const result = await window.__eventCopyApi(call);
        if (
          match[2] === 'copy' &&
          call.method === 'POST' &&
          result.status === 200
        ) {
          const campaign = result.body.campaign;
          window.__eventQA.events.set(campaign.id, campaign);
          state.copies.add(campaign.id);
          if (state.loseResponse) {
            state.loseResponse = false;
            throw Error('Simulated lost copy response.');
          }
        }
        return Response.json(result.body, { status: result.status });
      };
    },
    { id: eventId, source },
  );
  await screen(page, '#event/' + eventId + '/plan');
  return {
    api,
    close: async () => {
      closed = true;
      if (!page.isClosed()) await page.goto('about:blank').catch(() => {});
      if (child.connected) child.disconnect();
    },
  };
}
async function openCopy(page) {
  await screen(page, '#event/' + eventId + '/manage');
  await page.getByRole('button', { name: 'Copy event', exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: 'Copy event', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('New event name', { exact: true })).toHaveValue(
    'The Long Table copy',
  );
}
const dialog = (page) => page.getByRole('dialog');
const create = (page) =>
  page.getByRole('button', { name: 'Create copy', exact: true });

test('copies actual saved setup atomically, resets operations, and reopens the persisted Kanban and tickets', async ({
  page,
}) => {
  const fixture = await installCopy(page);
  try {
    await openCopy(page);
    await expect(dialog(page)).toContainText('2 tasks');
    await page.getByLabel('New event name').fill('The Long Table · November');
    await create(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(
      page.getByRole('heading', {
        name: 'The Long Table · November',
        exact: true,
      }),
    ).toBeVisible();
    const copyId = (await page.evaluate(() => location.hash)).split('/')[1];
    expect(copyId).not.toBe(eventId);
    await screen(page, '#event/' + copyId + '/plan?view=checklist');
    await expect(
      page.getByRole('button', { name: 'Edit Book venue', exact: true }),
    ).toBeVisible();
    await mkdir(evidence, { recursive: true });
    await page.screenshot({ path: `${evidence}/copied-kanban.png` });
    const saved = await fixture.api({
      path: '/api/events/' + copyId + '/plan',
    });
    expect(
      saved.body.plan.tasks.every(
        (task) => !task.done && task.status === 'todo' && task.due === null,
      ),
    ).toBe(true);
    expect(
      saved.body.plan.expenses.every(
        (item) => !item.paid && item.actual === null,
      ),
    ).toBe(true);
    const registration = await fixture.api({
      path: '/api/events/' + copyId + '/registration',
    });
    expect(registration.body).toMatchObject({
      state: 'draft',
      registered: 0,
      capacity: 80,
      snapshot: null,
    });
    const source = await fixture.api({
      path: '/api/events/' + eventId + '/plan',
    });
    expect(source.body.plan.tasks[0].done).toBe(true);
    const ticketing = await fixture.api({
      path: '/api/events/' + copyId + '/ticketing',
    });
    expect(ticketing.body.settings.questions[0].ticketIds).toEqual([
      ticketing.body.settings.tickets[0].id,
    ]);
    expect(ticketing.body.settings.startsAt).toBeNull();
    await screen(page, '#guests/' + copyId + '?view=tickets');
    await expect(
      page.getByText('Dinner admission', { exact: true }).first(),
    ).toBeVisible();
    await screen(page, '#event/' + eventId + '/plan');
    await screen(page, '#event/' + copyId + '/plan');
    await expect(
      page.getByRole('button', { name: 'Edit Book venue', exact: true }),
    ).toBeVisible();
    const inspect = await fixture.api({ operation: 'inspect' });
    expect(inspect.campaigns).toHaveLength(2);
    expect(inspect.receipts).toBe(1);
  } finally {
    await fixture.close();
  }
});

test('lost acknowledgement survives dismissal and retries the exact copy without creating twice', async ({
  page,
}) => {
  const fixture = await installCopy(page);
  try {
    await openCopy(page);
    await page.evaluate(() => {
      window.__copyQA.loseResponse = true;
    });
    await create(page).click();
    await expect(dialog(page).getByRole('alert')).toContainText(
      'Simulated lost copy response',
    );
    await mkdir(evidence, { recursive: true });
    await page.screenshot({ path: `${evidence}/copy-unconfirmed.png` });
    await expect(page.getByLabel('New event name')).toHaveAttribute('readonly');
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await openCopy(page);
    await page.evaluate(() => {
      window.__copyQA.rejectNext = 401;
    });
    await page.getByRole('button', { name: 'Retry copy', exact: true }).click();
    await expect(dialog(page).getByRole('alert')).toContainText(
      'sign-in interruption',
    );
    await expect(page.getByLabel('New event name')).toHaveAttribute('readonly');
    await page.getByRole('button', { name: 'Retry copy', exact: true }).click();
    await expect(dialog(page)).toHaveCount(0);
    const requests = await page.evaluate(() =>
      window.__copyQA.calls.filter((call) => call.method === 'POST'),
    );
    expect(requests).toHaveLength(3);
    expect(requests[1].body).toBe(requests[0].body);
    expect(requests[2].body).toBe(requests[0].body);
    expect(
      (await fixture.api({ operation: 'inspect' })).campaigns,
    ).toHaveLength(2);
  } finally {
    await fixture.close();
  }
});

test('stale review preserves the entered name and requires a fresh source review', async ({
  page,
}) => {
  const fixture = await installCopy(page);
  try {
    await openCopy(page);
    await page.getByLabel('New event name').fill('Next dinner');
    await fixture.api({ operation: 'change-plan', eventId });
    await create(page).click();
    await expect(dialog(page).getByRole('alert')).toContainText('changed');
    await expect(create(page)).toBeDisabled();
    await mkdir(evidence, { recursive: true });
    await page.screenshot({ path: `${evidence}/copy-stale-review.png` });
    await page.getByRole('button', { name: 'Review latest setup' }).click();
    await expect(page.getByLabel('New event name')).toHaveValue('Next dinner');
    await expect(create(page)).toBeEnabled();
    await create(page).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(
      (await fixture.api({ operation: 'inspect' })).campaigns,
    ).toHaveLength(2);
  } finally {
    await fixture.close();
  }
});

for (const change of ['edit', 'delete']) {
  test(`created recovery reads the current destination after ${change}`, async ({
    page,
  }) => {
    const fixture = await installCopy(page);
    try {
      await page.evaluate(async (id) => {
        const [React, ReactDOM, { StudioReadCache }, { EventCopyDialog }] =
          await Promise.all([
            import('/node_modules/.vite/deps/react.js'),
            import('/node_modules/.vite/deps/react-dom_client.js'),
            import('/components/studio/read-cache.tsx'),
            import('/components/studio/event-copy-dialog.tsx'),
          ]);
        const host = document.createElement('div');
        document.body.append(host);
        const root = ReactDOM.default.createRoot(host, {
          identifierPrefix: 'copy-recovery-',
        });
        const state = (window.__copyRecovery = {
          fail: true,
          opened: [],
          closed: false,
        });
        root.render(
          React.default.createElement(
            StudioReadCache,
            null,
            React.default.createElement(EventCopyDialog, {
              eventId: id,
              onClose: () => {
                state.closed = true;
                root.unmount();
                host.remove();
              },
              onCopied: async (campaign) => {
                state.opened.push(campaign);
                if (state.fail) throw Error('Simulated navigation failure.');
              },
            }),
          ),
        );
      }, eventId);
      await expect(page.getByLabel('New event name')).toHaveValue(
        'The Long Table copy',
      );
      await create(page).click();
      await expect(dialog(page).getByRole('alert')).toHaveText(
        'Simulated navigation failure.',
      );
      const initial = await page.evaluate(
        () => window.__copyRecovery.opened[0],
      );
      const result = await fixture.api({
        path: '/api/designs/' + initial.id,
        method: change === 'edit' ? 'PUT' : 'DELETE',
        ...(change === 'edit'
          ? {
              body: JSON.stringify({
                ...initial,
                name: 'Changed in another window',
              }),
            }
          : { body: JSON.stringify({ revision: initial.revision }) }),
      });
      expect(result.status).toBe(200);
      await page.evaluate(() => {
        window.__copyRecovery.fail = false;
      });
      await page
        .getByRole('button', { name: 'Open event', exact: true })
        .click();
      if (change === 'edit') {
        await expect(dialog(page)).toHaveCount(0);
        const opened = await page.evaluate(() =>
          window.__copyRecovery.opened.at(-1),
        );
        expect(opened.name).toBe('Changed in another window');
        expect(opened.revision).toBe(initial.revision + 1);
      } else {
        await expect(dialog(page).getByRole('alert')).toHaveText(
          'The copied event is no longer available.',
        );
        await expect(dialog(page)).toHaveAccessibleName('Copy unavailable');
        await expect(dialog(page)).not.toContainText('Your copied event is saved.');
        await mkdir(evidence, { recursive: true });
        await page.screenshot({ path: `${evidence}/copy-missing-recovery.png` });
        expect(
          await page.evaluate(() => window.__copyRecovery.opened.length),
        ).toBe(1);
      }
      const copies = await page.evaluate(() =>
        window.__copyQA.calls.filter(
          (call) => call.path.endsWith('/copy') && call.method === 'POST',
        ),
      );
      expect(copies).toHaveLength(1);
      if (change === 'delete') {
        await page.getByRole('button', { name: 'Review new copy' }).click();
        await expect(page.getByLabel('New event name')).toHaveValue(
          'The Long Table copy',
        );
        expect(
          await page.evaluate(() =>
            window.__copyQA.calls.filter(
              (call) => call.path.endsWith('/copy') && call.method === 'POST',
            ).length,
          ),
        ).toBe(1);
        await page.getByLabel('New event name').fill('Replacement dinner');
        await create(page).click();
        await expect(dialog(page)).toHaveCount(0);
        const replacement = await page.evaluate(() =>
          window.__copyRecovery.opened.at(-1),
        );
        expect(replacement.id).not.toBe(initial.id);
        expect(replacement.name).toBe('Replacement dinner');
        expect((await fixture.api({ operation: 'inspect' })).receipts).toBe(2);
      }
    } finally {
      await fixture.close();
    }
  });
}

for (const [width, theme] of [
  [1440, 'light'],
  [390, 'light'],
  [320, 'dark'],
]) {
  test(`copy dialog is keyboard accessible and fits ${width}px ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await installCopy(page);
    try {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
        document.documentElement.classList.toggle('dark', value === 'dark');
      }, theme);
      await openCopy(page);
      await expectInViewport(dialog(page));
      await expectInViewport(create(page));
      await page.getByLabel('New event name').focus();
      await page.keyboard.press('Tab');
      await expect(
        page.getByRole('checkbox', { name: /Include 4 posters/ }),
      ).toBeFocused();
      await page.keyboard.press('Space');
      await expect(page.getByRole('checkbox')).not.toBeChecked();
      const a11y = await new AxeBuilder({ page })
        .include('.event-copy-dialog')
        .analyze();
      expect(a11y.violations).toEqual([]);
      await mkdir(evidence, { recursive: true });
      await page.screenshot({ path: `${evidence}/copy-${width}-${theme}.png` });
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0);
      await openCopy(page);
      await expect(page.getByRole('checkbox')).not.toBeChecked();
      await create(page).click();
      await expect(dialog(page)).toHaveCount(0);
      const inspect = await fixture.api({ operation: 'inspect' });
      const copy = inspect.campaigns.find((item) => item.id !== eventId);
      expect(copy.document.layers).toEqual([]);
    } finally {
      await fixture.close();
    }
  });
}
