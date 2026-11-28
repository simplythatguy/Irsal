import { mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import QRCode from 'qrcode';
import { installStudio, screen, eventId } from './fixture.mjs';

const shots = process.env.IRSAL_SHOTS ? 'work/redesign-shots/d' : '';
const ticket = 'a0000000-0000-4000-8000-000000000071';

async function seed(page) {
  await page.evaluate(({ eventId, ticket }) => {
    const now = Date.now();
    const at = (minutes) => new Date(now - minutes * 60_000).toISOString();
    const rows = [
      ['Priya Nair', 'going', 1, null, ticket],
      ['Alex Chen', 'going', 2, at(40)],
      ['Morgan Patel', 'going', 1, at(25)],
      ['Jordan Rivera', 'going', 3, null],
      ['Sam Okafor', 'going', 1, at(12)],
      ['Lee Moreau', 'going', 1, null],
      ['Casey Williams', 'waitlist', 2, null],
      ['Riley Thompson', 'cancelled', 1, null],
    ].map(([name, status, partySize, checkedInAt, code], i) => ({
      id: '30000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'),
      eventId, revision: 1, name, status, partySize, checkedInAt,
      email: name.toLowerCase().split(' ')[0] + '@example.test',
      checkedInCount: checkedInAt ? partySize : 0,
      source: 'rsvp', notes: '', ticketName: 'General admission',
      answers: i === 0 ? [{ id: 'q1', label: 'Year', value: 'Second year' }] : [],
      checkInCode: code ?? null, createdAt: '2026-10-14T18:00:00.000Z', updatedAt: at(60),
    }));
    window.__operationsQA.guests.set(eventId, rows);
    const state = window.__guestDoorQA = { checkIns: [], invitations: 0 };
    const fallback = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
      const url = new URL(typeof input === 'string' ? input : input.url, location.origin);
      const body = init.body ? JSON.parse(init.body) : {};
      if (url.pathname === `/api/events/${eventId}/invitations`) {
        state.invitations++;
        return Response.json({
          configuration: { provider: 'resend', configured: true, sending: 'enabled', deliveryVerified: false },
          invited: [
            { id: 'i1', email: 'dana@example.test', name: 'Dana Ruiz', status: 'pending', invitedAt: at(90), respondedAt: null, delivery: 'accepted' },
            { id: 'i2', email: 'kim@example.test', name: 'Kim Ito', status: 'pending', invitedAt: at(70), respondedAt: null, delivery: 'delivered' },
          ],
          candidates: [], items: [],
        });
      }
      if (url.pathname === `/api/events/${eventId}/check-in`) {
        state.checkIns.push(body);
        const row = rows.find((guest) => guest.checkInCode === body.code);
        if (!row) return Response.json({ error: 'No ticket matches that code.' }, { status: 404 });
        if ((body.checkIn || body.undo) && body.revision !== row.revision)
          return Response.json({ error: 'Guest changed.' }, { status: 409 });
        if (body.checkIn || body.undo) {
          row.checkedInAt = body.undo ? null : new Date().toISOString();
          row.checkedInCount = body.undo ? 0 : row.partySize;
          row.revision++;
        }
        return Response.json(row);
      }
      return fallback(input, init);
    };
  }, { eventId, ticket });
}

async function camera(page, payload) {
  const source = await QRCode.toDataURL(payload || 'irsal-ticket:' + ticket, { width: 600, margin: 4 });
  await page.evaluate(async (source) => {
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 720;
    const context = canvas.getContext('2d');
    const blank = () => {
      const gradient = context.createLinearGradient(0, 0, 720, 720);
      gradient.addColorStop(0, '#3b3a38');
      gradient.addColorStop(1, '#16110f');
      context.fillStyle = gradient;
      context.fillRect(0, 0, 720, 720);
    };
    let ticketImage = null;
    const paint = () => {
      blank();
      if (!ticketImage) return;
      context.fillStyle = '#fff';
      context.fillRect(150, 150, 420, 420);
      context.drawImage(ticketImage, 160, 160, 400, 400);
    };
    setInterval(paint, 100);
    const state = window.__cameraQA = { requests: 0, stops: 0, streams: [], hide: () => { ticketImage = null; } };
    const draw = async (value = source) => {
      if (!value) return;
      const image = new Image();
      image.src = value;
      await image.decode();
      ticketImage = image;
    };
    state.show = draw;
    void draw();
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
      getUserMedia: async () => {
        state.requests++;
        const stream = canvas.captureStream(10);
        for (const track of stream.getTracks()) {
          const stop = track.stop.bind(track);
          track.stop = () => { state.stops++; stop(); };
        }
        state.streams.push(stream);
        return stream;
      },
    } });
  }, payload ? source : null);
  return source;
}

const live = (page) => page.evaluate(() => window.__cameraQA.streams.filter((s) => s.getTracks().some((t) => t.readyState === 'live')).length);
const scanner = (page) => page.locator('section[aria-label="Scan tickets"]');
const filter = (page, name) => page.getByRole('group', { name: 'Filter guests' }).getByRole('button', { name: new RegExp('^' + name + ' \\d+$') });

async function open(page, { width, theme = 'light', hash = '#guests/' + eventId }) {
  await page.setViewportSize({ width, height: width > 640 ? 900 : 844 });
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  await installStudio(page);
  await seed(page);
  await screen(page, hash);
  await expect(page.getByRole('heading', { name: 'Guests', level: 1 })).toBeVisible();
}

for (const width of [390, 1440])
  test(`Guests list shows nonzero filters, one trailing state and the shared guest sheet at ${width}px`, async ({ page }) => {
    const warnings = [];
    page.on('console', (message) => {
      if (/nativeButton/.test(message.text())) warnings.push(message.text());
    });
    await open(page, { width });
    const filters = page.getByRole('group', { name: 'Filter guests' });
    await expect(filter(page, 'Going')).toHaveAttribute('aria-pressed', 'true');
    await expect(filter(page, 'Going')).toHaveText('Going 9');
    await expect(filter(page, 'Checked in')).toHaveText('Checked in 4');
    await expect(filter(page, 'Not yet')).toHaveText('Not yet 5');
    await expect(filter(page, 'Waitlist')).toHaveText('Waitlist 2');
    await expect(filter(page, 'Invited')).toHaveText('Invited 2');
    await expect(filters.getByRole('button', { name: /Cancelled/ })).toHaveCount(0);
    await expect(page.getByRole('tab')).toHaveCount(0);
    const priya = page.getByRole('button', { name: /^Priya Nair/ });
    await expect(priya).toContainText('Going');
    await expect(page.getByRole('button', { name: /^Alex Chen/ })).toContainText('Checked in');
    expect((await new AxeBuilder({ page }).include('.event-guests-page').analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    if (shots) {
      await mkdir(shots, { recursive: true });
      await page.screenshot({ path: `${shots}/guests-list-${width}-light.png` });
    }

    await priya.click();
    const sheet = page.getByRole('dialog', { name: 'Priya Nair' });
    await expect(sheet).toContainText('General admission · Registered 14 October');
    await expect(sheet).toContainText('Second year');
    await sheet.getByRole('button', { name: 'Check in', exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Guest checked in.' })).toBeAttached();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Guests');
    await expect(filter(page, 'Checked in')).toHaveText('Checked in 5');
    await expect(filter(page, 'Not yet')).toHaveText('Not yet 4');
    await expect(priya).toContainText('Checked in · Now');
    await priya.click();
    await expect(sheet).toContainText('Checked in · Now');
    await expect(sheet).not.toContainText('By ');
    await sheet.getByRole('button', { name: 'Undo check in', exact: true }).click();
    await expect(sheet.getByRole('button', { name: 'Check in', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(filter(page, 'Checked in')).toHaveText('Checked in 4');

    await filter(page, 'Waitlist').click();
    await page.getByRole('button', { name: /^Casey Williams/ }).click();
    const waitlisted = page.getByRole('dialog', { name: 'Casey Williams' });
    await expect(waitlisted.getByRole('button', { name: 'Check in', exact: true })).toHaveCount(0);
    await waitlisted.getByRole('button', { name: 'Promote to going', exact: true }).click();
    await expect(waitlisted.getByRole('button', { name: 'Check in party of 2', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(filter(page, 'Going')).toHaveText('Going 11');

    await filter(page, 'Invited').click();
    await expect(page.getByRole('list', { name: 'Invited' })).toContainText('Dana Ruiz');

    await page.getByRole('button', { name: 'Search guests', exact: true }).click();
    await page.getByLabel('Find a guest', { exact: true }).fill('kim');
    await expect(page.getByRole('list', { name: 'Invited' }).getByRole('listitem')).toHaveCount(1);
    expect(warnings).toEqual([]);
  });

for (const width of [390, 1440])
  test(`Scan starts the camera only from its choice, stops on recognition and leave, and the count climbs at ${width}px`, async ({ page }) => {
    await open(page, { width });
    const qr = await camera(page, '');
    expect(await page.evaluate(() => window.__cameraQA.requests)).toBe(0);
    const modes = page.getByRole('group', { name: 'Guests view' }).filter({ visible: true });
    await expect(modes).toHaveCount(1);
    await modes.getByRole('button', { name: 'Scan', exact: true }).click();
    await expect(scanner(page)).toContainText('4 of 9 checked in');
    await expect(scanner(page)).toContainText('Point at a ticket');
    await page.evaluate((value) => window.__cameraQA.show(value), qr);
    const sheet = page.getByRole('dialog', { name: 'Priya Nair' });
    await expect(sheet).toBeVisible();
    expect(await page.evaluate(() => window.__cameraQA.requests)).toBe(1);
    await expect.poll(() => live(page)).toBe(0);
    expect(await page.evaluate(() => window.__guestDoorQA.checkIns)).toEqual([{ code: ticket, checkIn: false, undo: false }]);
    await expect(scanner(page)).toContainText('Ticket found');
    await page.evaluate(() => window.__cameraQA.hide());
    await sheet.getByRole('button', { name: 'Check in', exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(scanner(page)).toContainText('5 of 9 checked in');
    await expect(page.getByRole('status').filter({ hasText: 'Guest checked in.' })).toBeVisible();
    expect(await page.evaluate(() => window.__guestDoorQA.checkIns.at(-1))).toEqual({ code: ticket, checkIn: true, undo: false, revision: 1 });
    await expect.poll(() => page.evaluate(() => window.__cameraQA.requests)).toBe(2);
    await expect(scanner(page)).toContainText('Point at a ticket');
    await modes.getByRole('button', { name: 'List', exact: true }).click();
    await expect(scanner(page)).toHaveCount(0);
    await expect.poll(() => live(page)).toBe(0);
    expect(await page.evaluate(() => window.__cameraQA.requests)).toBe(2);
  });

for (const width of [390, 1440])
  test(`List and Scan keep one header with the same controls at ${width}px`, async ({ page }) => {
    await open(page, { width });
    const head = page.locator('.event-guests-page > .ds-screen-head');
    const controls = () => head.getByRole('button').filter({ visible: true }).evaluateAll((buttons) =>
      buttons.map((button) => [button.getAttribute('aria-label') ?? button.textContent.trim(), Math.round(button.getBoundingClientRect().x)]),
    );
    await expect(head.getByRole('button', { name: 'Add guest', exact: true })).toBeVisible();
    const list = await controls();
    await head.getByRole('button', { name: 'Scan', exact: true }).click();
    await expect(scanner(page)).toBeVisible();
    expect(await controls()).toEqual(list);
  });

test('On phones the Guests list keeps the host composer below List and Scan', async ({ page }) => {
  await open(page, { width: 390 });
  const composer = page.getByRole('textbox', { name: 'Message Irsal' });
  const modes = page.getByRole('button', { name: 'Scan', exact: true });
  await expect(composer).toBeVisible();
  await expect(modes).toBeVisible();
  const [field, control] = await Promise.all([composer.boundingBox(), modes.boundingBox()]);
  expect(control.y + control.height).toBeLessThanOrEqual(field.y);
  expect(field.y + field.height).toBeLessThanOrEqual(844);
});

test('Opening Scan from a link waits for Start camera, keeps admission explicit and leaving the screen stops the camera', async ({ page }) => {
  await open(page, { width: 1440, hash: '#guests/' + eventId + '?view=check-in' });
  await camera(page, 'irsal-ticket:' + ticket);
  await page.evaluate(() => { location.hash = '#guests/' + '10000000-0000-4000-8000-000000000010' + '?view=guests'; });
  await page.evaluate(() => { location.hash = '#guests/' + '10000000-0000-4000-8000-000000000010' + '?view=check-in'; });
  const start = scanner(page).getByRole('button', { name: 'Start camera', exact: true });
  await expect(start).toBeVisible();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__cameraQA.requests)).toBe(0);
  await expect(page.getByLabel('Ticket code', { exact: true })).toBeEnabled();
  await start.click();
  await expect(page.getByRole('dialog', { name: 'Priya Nair' })).toBeVisible();
  expect(await page.evaluate(() => window.__guestDoorQA.checkIns.filter((call) => call.checkIn))).toEqual([]);
  await page.evaluate(() => window.__cameraQA.hide());
  await page.keyboard.press('Escape');
  await expect.poll(() => live(page)).toBe(1);
  await page.evaluate(() => { location.hash = '#plan/10000000-0000-4000-8000-000000000010'; });
  await expect.poll(() => live(page)).toBe(0);
});

for (const hash of ['#event/' + eventId + '/guests?mode=scan', '#guests/' + eventId + '?view=check-in'])
  test(`Arriving at Scan by ${hash.startsWith('#event') ? 'link or voice' : 'legacy redirect'} shows Start camera and opens no camera`, async ({ page }) => {
    await open(page, { width: 390, hash });
    await camera(page, '');
    await expect(scanner(page).getByRole('button', { name: 'Start camera', exact: true })).toBeVisible();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__cameraQA.requests)).toBe(0);
    expect(await live(page)).toBe(0);
  });

test('A typed ticket code pauses the live camera until the found guest is handled', async ({ page }) => {
  await open(page, { width: 1440 });
  await camera(page, '');
  await page.getByRole('group', { name: 'Guests view' }).filter({ visible: true }).getByRole('button', { name: 'Scan', exact: true }).click();
  await expect.poll(() => live(page)).toBe(1);
  await page.getByLabel('Ticket code', { exact: true }).fill(ticket);
  await page.getByRole('button', { name: 'Find ticket', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Priya Nair' });
  await expect(sheet).toBeVisible();
  await expect.poll(() => live(page)).toBe(0);
  await page.keyboard.press('Escape');
  await expect.poll(() => live(page)).toBe(1);
  expect(await page.evaluate(() => window.__guestDoorQA.checkIns.filter((call) => call.checkIn))).toEqual([]);
});

const successLook = (page) =>
  page.getByRole('dialog', { name: 'Priya Nair' }).locator('[data-slot="success-check"]').evaluate((check) => {
    const disc = getComputedStyle(check.querySelector('circle'));
    const mark = getComputedStyle(check.querySelector('path'));
    return {
      fill: disc.fill,
      stroke: mark.stroke,
      animating: check.getAnimations({ subtree: true }).length > 0,
      discOpacity: disc.opacity,
      markOffset: mark.strokeDashoffset,
    };
  });

async function admitTyped(page, { theme, reducedMotion, appSetting = false }) {
  await open(page, { width: 1440, theme });
  await page.emulateMedia({ colorScheme: theme, reducedMotion });
  if (appSetting) await page.evaluate(() => document.documentElement.setAttribute('data-reduce-motion', 'true'));
  await camera(page, '');
  await page.getByRole('group', { name: 'Guests view' }).filter({ visible: true }).getByRole('button', { name: 'Scan', exact: true }).click();
  await page.getByLabel('Ticket code', { exact: true }).fill(ticket);
  await page.getByRole('button', { name: 'Find ticket', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Priya Nair' });
  await sheet.getByRole('button', { name: 'Check in', exact: true }).click();
  await expect(sheet.locator('[data-slot="success-check"]')).toBeAttached();
  return successLook(page);
}

for (const theme of ['light', 'dark']) {
  test(`The admitted guest's success check is an Irsal blue disc with a white check that springs in (${theme})`, async ({ page }) => {
    const look = await admitTyped(page, { theme, reducedMotion: 'no-preference' });
    expect(look.fill, 'the disc is --studio-brand-fill, never green').toBe('rgb(82, 102, 235)');
    expect(look.stroke, 'the check is white').toBe('rgb(255, 255, 255)');
    expect(look.animating, 'the disc and check animate in').toBe(true);
  });
  for (const { how, reducedMotion, appSetting } of [
    { how: 'the reduced-motion media query', reducedMotion: 'reduce', appSetting: false },
    { how: "the app's reduce motion setting", reducedMotion: 'no-preference', appSetting: true },
  ])
    test(`With ${how} the success check shows its final state at once (${theme})`, async ({ page }) => {
      const look = await admitTyped(page, { theme, reducedMotion, appSetting });
      expect(look.fill).toBe('rgb(82, 102, 235)');
      expect(look.stroke).toBe('rgb(255, 255, 255)');
      expect(look.animating, 'nothing animates').toBe(false);
      expect(look.discOpacity, 'the disc is fully there').toBe('1');
      expect(look.markOffset, 'the check is fully drawn').toBe('0px');
    });
}

for (const theme of ['light', 'dark'])
  for (const width of [390, 1440])
    test(`Guests screenshots at ${width}px ${theme}`, async ({ page }) => {
      test.skip(!shots, 'Set IRSAL_SHOTS=1 to capture screenshots.');
      await mkdir(shots, { recursive: true });
      await open(page, { width, theme });
      await page.screenshot({ path: `${shots}/guests-list-${width}-${theme}.png` });
      const qr = await camera(page, '');
      await page.getByRole('group', { name: 'Guests view' }).filter({ visible: true }).getByRole('button', { name: 'Scan', exact: true }).click();
      await expect(scanner(page)).toContainText('Point at a ticket');
      await page.screenshot({ path: `${shots}/guests-scan-${width}-${theme}.png` });
      await page.evaluate((value) => window.__cameraQA.show(value), qr);
      const sheet = page.getByRole('dialog', { name: 'Priya Nair' });
      await expect(sheet).toBeVisible();
      await page.screenshot({ path: `${shots}/guests-scan-sheet-${width}-${theme}.png` });
      await page.evaluate(() => window.__cameraQA.hide());
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'no-preference' });
      await sheet.getByRole('button', { name: 'Check in', exact: true }).click();
      await expect(scanner(page)).toContainText('5 of 9 checked in');
      await page.waitForTimeout(150);
      await page.screenshot({ path: `${shots}/guests-scan-checked-${width}-${theme}.png` });
    });
