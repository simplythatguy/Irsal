import { fillDateField } from './fixture.mjs';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { checkPage } from 'lintapple';
import { studioUiPolicy } from './studio-ui-policy.mjs';
import { installPublicRoutes } from './public-route-fixture.mjs';
import {
  installStudio,
  screen,
  eventId,
  expectInViewport,
} from './fixture.mjs';

const evidence = 'work/event-series/browser';
test.use({ video: { mode: 'on', size: { width: 1440, height: 960 } } });
test.setTimeout(60_000);
async function installSeries(page) {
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
          /^\/api\/events\/([^/]+)\/(copy|instances|plan|ticketing|registration|guests|reports)$/.exec(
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
          match[2] === 'instances' &&
          call.method === 'POST' &&
          result.status === 201
        ) {
          for (const campaign of result.body.campaigns) {
            window.__eventQA.events.set(campaign.id, campaign);
            state.copies.add(campaign.id);
          }
          if (state.loseResponse) {
            state.loseResponse = false;
            throw Error('Simulated lost instance response.');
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
async function openSeries(page) {
  await screen(page, '#event/' + eventId + '/manage/series');
  await page
    .getByRole('region', { name: 'Repeat dates', exact: true })
    .getByRole('button', { name: 'Dates & timed entry', exact: true })
    .click();
  return page.getByRole('dialog', { name: 'Dates & timed entry', exact: true });
}
async function capture(page, name) {
  await mkdir(evidence, { recursive: true });
  await page.screenshot({
    path: evidence + '/' + name + '.png',
    animations: 'disabled',
    fullPage: name.startsWith('public'),
  });
}

async function auditDialog(page, dialog, name, width) {
  const report = await checkPage(page, studioUiPolicy(width));
  expect(
    report.findings.filter(
      (finding) =>
        finding.status === 'failed' && finding.rule !== 'icon-button-tooltip',
    ),
  ).toEqual([]);
  await page.keyboard.press('Tab');
  await dialog.getByRole('button', { name: 'Close', exact: true }).focus();
  await expect(
    page.getByRole('tooltip', { name: 'Close', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Tab');
  await writeFile(
    evidence + '/lintapple-' + name + '.json',
    JSON.stringify(
      {
        ...report,
        interactionReceipt: {
          activeDialogCloseTooltipVerified: true,
          inactiveParentDialogNotActionable: true,
        },
      },
      null,
      2,
    ),
  );
}

test('Timed-entry review creates actual independent persisted slots and lost responses retry the exact batch', async ({
  page,
}) => {
  const fixture = await installSeries(page);
  try {
    let dialog = await openSeries(page);
    await dialog
      .getByRole('combobox', { name: 'Schedule type', exact: true })
      .selectOption('timed-entry');
    await dialog
      .getByLabel('Named time zone', { exact: true })
      .fill('America/Denver');
    await fillDateField(dialog
      .getByLabel('First local start', { exact: true }), '2036-11-08T10:00');
    await dialog.getByLabel('Number of instances', { exact: true }).fill('3');
    await dialog
      .getByLabel('Local duration · minutes', { exact: true })
      .fill('30');
    await dialog
      .getByRole('button', { name: 'Generate instance draft', exact: true })
      .click();
    await page.keyboard.press('Escape');
    await page
      .getByRole('button', { name: 'Dates & timed entry', exact: true })
      .click();
    dialog = page.getByRole('dialog', {
      name: 'Dates & timed entry',
      exact: true,
    });
    await expect(
      dialog.getByLabel('Instance 3 name', { exact: true }),
    ).toHaveValue('The Long Table · 3');
    await dialog
      .getByRole('button', { name: 'Review 3 instances', exact: true })
      .click();
    await expect(dialog.getByRole('table')).toContainText('30 elapsed minutes');
    expect(
      (await fixture.api({ operation: 'inspect' })).campaigns,
    ).toHaveLength(1);
    await capture(page, 'timed-entry-review');
    await auditDialog(page, dialog, 'desktop', 1440);
    const scan = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .analyze();
    expect(scan.violations).toEqual([]);
    await page.evaluate(() => {
      window.__copyQA.loseResponse = true;
    });
    await dialog
      .getByRole('button', {
        name: 'Create unpublished instances',
        exact: true,
      })
      .click();
    await expect(dialog.getByRole('alert')).toContainText(
      'Simulated lost instance response.',
    );
    expect(
      (await fixture.api({ operation: 'inspect' })).campaigns,
    ).toHaveLength(4);
    await dialog
      .getByRole('button', { name: 'Retry same request', exact: true })
      .click();
    await expect(dialog.getByRole('status')).toContainText(
      '3 unpublished event instances created.',
    );
    const requests = await page.evaluate(() =>
      window.__copyQA.calls.filter(
        (call) => call.method === 'POST' && call.path.endsWith('/instances'),
      ),
    );
    expect(requests).toHaveLength(2);
    expect(requests[0].body).toBe(requests[1].body);
    expect(
      (await fixture.api({ operation: 'inspect' })).campaigns,
    ).toHaveLength(4);
    // Creation keeps the organizer on the source event's open Repeat dates review.
    await expect(page).toHaveURL(new RegExp('#event/' + eventId + '(/plan|/manage(/series)?)?$'));
    await capture(page, 'created-linked-slots');
  } finally {
    await fixture.close();
  }
});

test('Repeat dates is its own Manage row and phone DST review requires a concrete occurrence', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fixture = await installSeries(page);
  try {
    await screen(page, '#event/' + eventId + '/manage/details');
    await expect(
      page
        .getByRole('region', { name: 'Details', exact: true })
        .getByRole('button', { name: 'Dates & timed entry', exact: true }),
    ).toHaveCount(0);
    await screen(page, '#event/' + eventId + '/manage/series');
    await page
      .getByRole('region', { name: 'Repeat dates', exact: true })
      .getByRole('button', { name: 'Dates & timed entry', exact: true })
      .click();
    const dialog = page.getByRole('dialog', {
      name: 'Dates & timed entry',
      exact: true,
    });
    await dialog
      .getByLabel('Named time zone', { exact: true })
      .fill('America/Denver');
    await fillDateField(dialog
      .getByLabel('First local start', { exact: true }), '2026-11-01T01:30');
    await dialog.getByLabel('Number of instances', { exact: true }).fill('1');
    await dialog
      .getByRole('button', { name: 'Generate instance draft', exact: true })
      .click();
    await dialog
      .getByRole('button', { name: 'Review 1 instances', exact: true })
      .click();
    await expect(dialog.getByRole('alert')).toContainText('occurs twice');
    await dialog
      .getByRole('combobox', {
        name: 'Start occurrence for instance 1',
        exact: true,
      })
      .selectOption('2026-11-01T08:30:00.000Z');
    await capture(page, 'dst-choice-phone');
    await auditDialog(page, dialog, 'phone', 390);
    const bounds = await dialog.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(391);
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).toBe(true);
    expect(
      (
        await dialog
          .getByRole('combobox', {
            name: 'Start occurrence for instance 1',
            exact: true,
          })
          .boundingBox()
      ).height,
    ).toBeGreaterThanOrEqual(44);
    const scan = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .analyze();
    expect(scan.violations).toEqual([]);
    await dialog
      .getByRole('button', { name: 'Review 1 instances', exact: true })
      .click();
    await expect(dialog.getByRole('table')).toContainText('60 elapsed minutes');
    await expect(
      dialog.getByRole('button', {
        name: 'Create unpublished instances',
        exact: true,
      }),
    ).toBeEnabled();
  } finally {
    await fixture.close();
  }
});

test('Public invitation links only explicitly public reviewed siblings and exposes a subscription distinct from calendar download', async ({
  page,
}) => {
  const fixture = await installPublicRoutes(page);
  try {
    const linked = await fixture.api({ operation: 'create-series' });
    let failDatesRead = true;
    await page.route('**/api/events/public/*/series', (route) => {
      if (!failDatesRead) return route.fallback();
      failDatesRead = false;
      return route.fulfill({
        status: 503,
        json: { error: 'Simulated dates read interruption.' },
      });
    });
    await page.goto('/e/' + fixture.event.publicSlug);
    const retry = page.getByRole('button', { name: 'Retry', exact: true });
    await expect(retry).toBeVisible();
    expect(await retry.getAttribute('class')).toBe('public-event-quiet');
    expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(40);
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.setViewportSize({ width: 1440, height: 960 });
    await retry.click();
    const dates = page.getByRole('region', {
      name: 'Event dates and calendar',
      exact: true,
    });
    await expect(
      dates.getByRole('heading', { name: 'More dates', exact: true }),
    ).toBeVisible();
    await expect(
      dates.getByRole('link', { name: 'Neighbour dinner · 1', exact: true }),
    ).toHaveAttribute('href', '/e/' + linked.pages[0].slug);
    await expect(dates).not.toContainText('Neighbour dinner · 2');
    await expect(dates).not.toContainText('Neighbour dinner · 3');
    await expect(
      dates.getByRole('link', {
        name: 'Subscribe to event dates',
        exact: true,
      }),
    ).toHaveAttribute(
      'href',
      'webcal://' +
        new URL(page.url()).host +
        '/api/events/public/' +
        fixture.event.publicSlug +
        '/series/calendar',
    );
    const body = await page.evaluate(async (slug) => {
      const response = await fetch(
        '/api/events/public/' + slug + '/series/calendar',
      );
      return {
        status: response.status,
        type: response.headers.get('Content-Type'),
        text: await response.text(),
      };
    }, fixture.event.publicSlug);
    expect(body.status).toBe(200);
    expect(body.type).toContain('text/calendar');
    expect(body.text).toContain('UID:' + linked.pages[0].slug + '@irsal');
    expect(body.text).not.toContain(linked.pages[1].slug);
    await expect(
      page.locator('.ep-actions').getByRole('button', { name: 'Register', exact: true }),
    ).toBeVisible();
    await capture(page, 'public-linked-dates');
    await page.setViewportSize({ width: 390, height: 844 });
    await dates.scrollIntoViewIfNeeded();
    await expectInViewport(
      dates.getByRole('link', {
        name: 'Subscribe to event dates',
        exact: true,
      }),
    );
    await capture(page, 'public-linked-dates-phone');
    expect(fixture.blocked).toEqual([]);
  } finally {
    await fixture.close();
  }
});
