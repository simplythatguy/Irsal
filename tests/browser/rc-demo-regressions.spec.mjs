import { mkdir, readFile, copyFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { campaignSchema } from '../../lib/validation.ts';
import { eventId, installStudio, screen } from './fixture.mjs';

const evidence = process.env.IRSAL_DEMO_EVIDENCE ?? 'work/rc-demo-audit/browser-evidence';
test.use({ video: { mode: 'on', size: { width: 1440, height: 900 } } });
const tasks = [
  'Confirm the library room and access', 'Recruit adult helpers',
  'Check RC cars and spare batteries', 'Prepare the coding devices',
  'Test the beginner challenge', 'Mark the driving area and boundaries',
  'Prepare check-in and supervision', 'Confirm food and allergy needs',
  'Buy pizza, drinks, plates and cups', 'Charge all equipment',
  'Print safety instructions', 'Arrange cleanup and equipment return',
];
const operation = {
  action: 'add_plan_items',
  tasks: tasks.map((title) => ({ title, phase: 'prepare' })),
  agenda: [
    { title: 'Welcome and safety', time: '16:00', duration: 15 },
    { title: 'Driving practice', time: '16:15', duration: 20 },
    { title: 'Coding introduction', time: '16:35', duration: 25 },
    { title: 'Break', time: '17:00', duration: 10 },
    { title: 'Team coding challenge', time: '17:10', duration: 60 },
    { title: 'Final runs', time: '18:10', duration: 30 },
    { title: 'Reflection and cleanup', time: '18:40', duration: 20 },
  ],
  expenses: [
    { title: 'RC cars, provisional estimate', quantity: 13, unitCost: 5000 },
    { title: 'Pizza', quantity: 15, unitCost: 2000 },
    { title: 'Drinks and table supplies', quantity: 1, unitCost: 10000 },
  ],
};

async function send(page, text, intent) {
  await page.evaluate((value) => { window.__eventQA.nextAgent = value; }, intent);
  const composer = page.getByRole('textbox', { name: 'Message Irsal' });
  await expect(composer).toBeEnabled();
  await composer.fill(text);
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
}

for (const width of [1440, 390]) {
  test(`RC workshop setup, concurrent poster facts, repeated edits and reviewed RSVP at ${width}px`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await mkdir(evidence, { recursive: true });
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await installStudio(page);
    await page.evaluate(await readFile(new URL('../fixtures/organizer-ui-browser.js', import.meta.url), 'utf8'));
    if (process.env.IRSAL_DEMO_POSTER) {
      const artwork = await readFile(process.env.IRSAL_DEMO_POSTER);
      await page.route('**/api/assets/90000000-0000-4000-8000-000000000001', (route) =>
        route.fulfill({ body: artwork, contentType: 'image/png' }));
    }
    await page.evaluate(async ({ eventId, artwork }) => {
      const { blankCampaign } = await import('/lib/document.ts');
      const { emptyEventPlan } = await import('/lib/event-operations.ts');
      const { imageDocument } = await import('/lib/image-design.ts');
      const qa = window.__eventQA;
      const event = qa.events.get(eventId);
      event.name = 'RC Cars & Code';
      event.event = { title: event.name, description: 'A hands-on coding workshop for 50 middle- and high-school students.',
        date: 'November 1, 2036', time: '4:00 PM', venue: 'Downtown Library, Calgary', organizer: '', website: '' };
      event.lifecycle = { startsAt: '2036-11-01T22:00:00.000Z', endsAt: '2036-11-02T01:00:00.000Z', timeZone: 'America/Edmonton', settlement: 'auto' };
      event.document = blankCampaign().document;
      event.canvases = [{ id: 'main', name: 'Workshop poster', format: 'portrait', document: event.document }];
      event.activeCanvasId = 'main'; event.canvasFormat = 'portrait';
      event.messages = []; event.carouselGroups = []; event.composerDraft = '';
      qa.messages.set(eventId, []);
      delete event.generation;
      qa.events.clear(); qa.events.set(eventId, event); qa.generationDelay = 100_000;
      if (artwork) qa.posters[0].document = imageDocument('/api/assets/90000000-0000-4000-8000-000000000001', 'portrait');
      window.__operationsQA.plans.set(eventId, { eventId, revision: 0, updatedAt: null,
        plan: { ...emptyEventPlan(), kind: 'workshop', target: 50, goal: 'Help students learn to program an RC car.' } });
      const settings = window.__organizerQA.ticketing.get(eventId).settings;
      settings.tickets = []; settings.faqs = []; settings.questions = []; settings.agenda = [];
      settings.closesAt = null; settings.startsAt = null; settings.endsAt = null;
    }, { eventId, artwork: !!process.env.IRSAL_DEMO_POSTER });

    await screen(page, '#chat/' + eventId);
    await send(page, 'Save the complete preparation checklist, run of show and planning budget.',
      { tool: 'manage_event_operations', args: { operation } });
    await expect.poll(() => page.evaluate((id) => window.__operationsQA.plans.get(id).plan.tasks.length, eventId)).toBe(12);
    const plan = await page.evaluate((id) => window.__operationsQA.plans.get(id), eventId);
    expect(plan.revision).toBe(1);
    expect(plan.plan.agenda).toHaveLength(7);
    expect(plan.plan.expenses.map((row) => row.estimated)).toEqual([65000, 30000, 10000]);
    await screen(page, '#event/' + eventId + '/plan');
    await page.getByRole('tab', { name: 'Checklist', exact: true }).click();
    await expect(page.getByText(tasks[0], { exact: true })).toBeVisible();
    await page.screenshot({ path: `${evidence}/checklist-${width}.png` });
    await page.getByRole('tab', { name: 'Run of show', exact: true }).click();
    await expect(page.getByText('Team coding challenge', { exact: true })).toBeVisible();
    await page.screenshot({ path: `${evidence}/agenda-${width}.png` });
    await page.getByRole('tab', { name: 'Budget', exact: true }).click();
    await expect(page.getByText('RC cars, provisional estimate', { exact: true })).toBeVisible();
    await page.screenshot({ path: `${evidence}/budget-${width}.png` });

    await screen(page, '#chat/' + eventId);
    await send(page, 'Generate a poster for the RC car workshop.', { tool: 'generate_poster',
      args: { mode: 'new', instruction: 'Generate a poster for the RC car workshop.', sourceCanvasId: null, format: null } });
    await expect.poll(() => page.evaluate(() => window.__eventQA.jobs.size)).toBe(1);
    await send(page, 'Rename the event to RC Cars & Code Workshop and retain the rest of the event.',
      { tool: 'update_event', args: { name: 'RC Cars & Code Workshop', details: { title: 'RC Cars & Code Workshop' } } });
    await expect.poll(() => page.evaluate((id) => window.__eventQA.events.get(id).event.title, eventId)).toBe('RC Cars & Code Workshop');
    await page.evaluate(() => { window.__eventQA.generationDelay = 0; });
    await expect.poll(() => page.evaluate(() => [...window.__eventQA.jobs.values()].every((job) => job.acknowledged))).toBe(true);
    let event = await page.evaluate((id) => window.__eventQA.events.get(id), eventId);
    expect(event.canvases).toHaveLength(1);
    expect(event.event.title).toBe('RC Cars & Code Workshop');
    expect(event.event.venue).toBe('Downtown Library, Calgary');
    expect(event.event.description).toContain('50 middle- and high-school');
    expect(await page.evaluate(() => window.__eventQA.events.size)).toBe(1);
    for (const text of ['Make the background faded red.', 'Make it a much lighter red, almost white.']) {
      await send(page, text, { tool: 'generate_poster', args: { mode: 'edit', instruction: text,
        sourceCanvasId: event.activeCanvasId, format: null } });
      await expect.poll(() => page.evaluate(() => [...window.__eventQA.jobs.values()].filter((job) => job.acknowledged).length)).toBe(event.canvases.length + 1);
      event = await page.evaluate((id) => window.__eventQA.events.get(id), eventId);
    }
    expect(event.canvases).toHaveLength(3);
    const requests = await page.evaluate(() => window.__eventQA.writes.filter((call) => call.path === '/api/generate').map((call) => call.body));
    expect(requests).toHaveLength(3);
    for (const request of requests.slice(1)) {
      const parsed = campaignSchema.safeParse(request.current);
      expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    }
    expect(event.event.title).toBe('RC Cars & Code Workshop');
    await screen(page, '#design/' + eventId);
    await expect(page.locator('.event-poster-image')).toBeVisible();
    await expect(page.locator('.event-poster-card')).toHaveCount(1);
    await page.screenshot({ path: `${evidence}/canvas-${width}.png` });
    await screen(page, '#chat/' + eventId);
    await send(page, 'Review opening RSVP for 50 students with the first poster as the cover.',
      { tool: 'manage_event_operations', args: { operation: { action: 'update_registration', state: 'open', capacity: 50, canvasId: 'main' } } });
    const review = page.getByRole('region', { name: 'Review assistant action' });
    await expect(review).toBeVisible();
    expect(await page.evaluate(() => window.__organizerQA.calls.filter((call) => call.path.endsWith('/registration') && call.method === 'PUT'))).toHaveLength(0);
    await review.getByRole('button', { name: 'Confirm', exact: true }).scrollIntoViewIfNeeded();
    await expect(review.getByRole('button', { name: 'Confirm', exact: true })).toBeInViewport({ ratio: 1 });
    const confirm = review.getByRole('button', { name: 'Confirm', exact: true });
    await expect(confirm).toHaveCSS('background-color', 'rgb(82, 102, 235)');
    await expect(confirm).toHaveCSS('color', 'rgb(255, 255, 255)');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--studio-brand').trim())).toBe('#5266eb');
    await confirm.hover();
    await expect(confirm).toHaveCSS('background-color', 'rgb(69, 88, 224)');
    await page.mouse.move(0, 0);
    await expect(confirm).toHaveCSS('background-color', 'rgb(82, 102, 235)');
    await page.screenshot({ path: `${evidence}/publication-review-${width}.png` });
    await review.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect.poll(() => page.evaluate((id) => window.__operationsQA.registrations.get(id).state, eventId)).toBe('open');
    const calls = await page.evaluate(() => window.__organizerQA.calls.filter((call) => call.path.endsWith('/registration') && call.method === 'PUT'));
    expect(calls).toHaveLength(1);
    expect(calls[0].body.canvasId).toBe('main');
    await screen(page, '#guests/' + eventId + '?view=form');
    await expect(page.getByText('Registration open', { exact: true })).toBeVisible();
    await page.screenshot({ path: `${evidence}/published-rsvp-${width}.png` });
    for (const place of ['', '?chat=open', '/poster', '/guests', '/plan', '/manage', '/manage/posts']) {
      await screen(page, '#event/' + eventId + place);
      await expect(page.locator('.event-shell')).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Message Irsal' })).toBeVisible();
    }
    for (const place of ['#events', '#inbox?view=activity', '#settings']) {
      await screen(page, place);
      await expect(page.getByRole('textbox', { name: 'Message Irsal' })).toHaveCount(0);
    }
    await screen(page, '#event/' + eventId);
    await expect(page.getByRole('heading', { level: 1, name: 'RC Cars & Code Workshop', exact: true })).toBeVisible();
    await page.screenshot({ path: `${evidence}/event-page-${width}.png` });
    testInfo.annotations.push({ type: 'evidence', description: 'Real local app, native client adapters and in-memory API/provider fixtures. No image provider or real publication.' });
    const video = page.video();
    await page.close();
    if (video) await copyFile(await video.path(), `${evidence}/workflow-${width}.webm`);
  });
}
