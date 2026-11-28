import { mkdir, readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { publicOrderReceipt } from '../fixtures/public-attendee-browser.mjs';
import { capability, installPublic, openEvent } from './public-fixture.mjs';
import { eventId, installStudio, screen } from './fixture.mjs';

const admissionCode = 'a0000000-0000-4000-8000-000000000061';
const receipt = {
  status: 'going', name: 'Avery', partySize: 1, checkedIn: false,
  checkedInCount: 0, checkInCode: admissionCode,
  ticketName: 'General admission', confirmationMessage: '', onlineUrl: '',
  revision: 1,
};
const evidence = 'work/rsvp-audit/qr';

function decodedPng(bytes) {
  const png = PNG.sync.read(bytes);
  return jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data;
}

async function installHost(page) {
  await installStudio(page);
  await page.evaluate(await readFile(new URL('../fixtures/organizer-ui-browser.js', import.meta.url), 'utf8'));
  await screen(page, '#guests/' + eventId);
}

async function scan(page) {
  await page.getByRole('group', { name: 'Guests view' }).filter({ visible: true }).getByRole('button', { name: 'Scan', exact: true }).click();
  await expect(page.locator('section[aria-label="Scan tickets"]')).toBeVisible();
}

async function chooseTicketImage(page, files) {
  await page.getByLabel('Ticket image', { exact: true }).setInputFiles(files);
}

async function saveTicketImage(page) {
  await page.getByRole('button', { name: 'Ticket options', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save ticket image', exact: true }).click();
}

async function checkInCalls(page) {
  return page.evaluate(() => window.__organizerQA.calls.filter((call) => call.path.endsWith('/check-in')).map((call) => call.body));
}

for (const width of [390, 1440]) {
test(`Confirmed RSVP displays and downloads a decodable admission QR that the host can scan at ${width}px`, async ({ page, context }) => {
  await page.setViewportSize({ width, height: 960 });
  await mkdir(evidence, { recursive: true });
  const observed = await installPublic(page, { rsvpReceipt: receipt });
  await openEvent(page, '#confirmation=' + capability);
  const qr = page.getByRole('img', { name: 'Admission QR code', exact: true });
  await expect(qr).toBeVisible();
  const source = await qr.getAttribute('src');
  expect(decodedPng(Buffer.from(source.split(',')[1], 'base64'))).toBe('irsal-ticket:' + admissionCode);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: evidence + `/rsvp-qr-${width}.png`, fullPage: true });
  const downloadReady = page.waitForEvent('download');
  await saveTicketImage(page);
  const download = await downloadReady;
  expect(download.suggestedFilename()).toBe('irsal-ticket.png');
  const ticketPath = evidence + '/irsal-ticket.png';
  await download.saveAs(ticketPath);
  expect(decodedPng(await readFile(ticketPath))).toBe('irsal-ticket:' + admissionCode);
  expect(observed.blocked).toEqual([]);

  const host = await context.newPage();
  await installHost(host);
  await scan(host);
  await chooseTicketImage(host, ticketPath);
  const sheet = host.getByRole('dialog', { name: 'Mina Example' });
  await expect(sheet).toBeVisible();
  expect(await checkInCalls(host)).toEqual([{ code: admissionCode, checkIn: false, undo: false }]);
  await sheet.getByRole('button', { name: /^Check in party of \d+$/ }).click();
  await expect(sheet).toHaveCount(0);
  await expect(host.getByRole('status').filter({ hasText: 'Guest checked in.' })).toBeVisible();
  expect(await checkInCalls(host)).toEqual([
    { code: admissionCode, checkIn: false, undo: false },
    { code: admissionCode, checkIn: true, undo: false, revision: 1 },
  ]);
  await host.screenshot({ path: evidence + '/scanned-check-in.png', fullPage: true });
});
}

test('Each ticket in an order has its own decodable admission QR and download', async ({ page }) => {
  const order = publicOrderReceipt();
  order.items[0].quantity = 2;
  order.items[0].admissions.push({
    ...order.items[0].admissions[0],
    id: 'a0000000-0000-4000-8000-000000000062',
    name: 'Jordan',
  });
  await installPublic(page, { receipt: order });
  await openEvent(page, '#order=' + capability);
  for (const person of order.items[0].admissions) {
    await page.getByRole('combobox', { name: 'Choose admission ticket' }).selectOption(person.id);
    const qr = page.getByRole('img', { name: 'Admission QR code', exact: true });
    await expect(qr).toBeVisible();
    const source = await qr.getAttribute('src');
    expect(decodedPng(Buffer.from(source.split(',')[1], 'base64'))).toBe('irsal-ticket:' + person.id);
    const downloadReady = page.waitForEvent('download');
    await saveTicketImage(page);
    const download = await downloadReady;
    const path = evidence + '/order-' + person.name.toLowerCase() + '.png';
    await download.saveAs(path);
    expect(decodedPng(await readFile(path))).toBe('irsal-ticket:' + person.id);
  }
});

test('Scanner rejects unrelated QR data without navigation or admission and accepts a subsequent valid image', async ({ page }) => {
  await installHost(page);
  await scan(page);
  await chooseTicketImage(page, { name: 'manage-link.png', mimeType: 'image/png', buffer: await QRCode.toBuffer('https://example.test/e/private#confirmation=' + capability) });
  await expect(page.locator('section[aria-label="Scan tickets"]')).toContainText('No Irsal ticket code found.');
  expect(await checkInCalls(page)).toEqual([]);
  expect(new URL(page.url()).hostname).toBe('localhost');
  await chooseTicketImage(page, { name: 'ticket.png', mimeType: 'image/png', buffer: await QRCode.toBuffer('irsal-ticket:' + admissionCode) });
  await expect(page.getByRole('dialog', { name: 'Mina Example' })).toBeVisible();
  expect(await checkInCalls(page)).toEqual([{ code: admissionCode, checkIn: false, undo: false }]);
});

test('Camera starts explicitly, decodes video locally and stops its tracks on recognition', async ({ page }) => {
  await installHost(page);
  const source = await QRCode.toDataURL('irsal-ticket:' + admissionCode, { width: 600, margin: 4 });
  await page.evaluate(async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 600;
    canvas.getContext('2d').drawImage(image, 0, 0);
    const stream = canvas.captureStream(10);
    const state = window.__ticketCameraQA = { requests: 0, stops: 0, stream };
    for (const track of stream.getTracks()) {
      const stop = track.stop.bind(track);
      track.stop = () => { state.stops++; stop(); };
    }
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
      getUserMedia: async () => { state.requests++; return stream; },
    } });
  }, source);
  expect(await page.evaluate(() => window.__ticketCameraQA.requests)).toBe(0);
  await scan(page);
  await expect(page.getByRole('dialog', { name: 'Mina Example' })).toBeVisible();
  expect(await page.evaluate(() => ({ requests: window.__ticketCameraQA.requests, stops: window.__ticketCameraQA.stops, ended: window.__ticketCameraQA.stream.getTracks().every((track) => track.readyState === 'ended') }))).toEqual({ requests: 1, stops: 1, ended: true });
  expect(await checkInCalls(page)).toEqual([{ code: admissionCode, checkIn: false, undo: false }]);
});

test('Leaving Scan with camera permission pending stops the late camera stream', async ({ page }) => {
  await installHost(page);
  await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 200;
    const stream = canvas.captureStream(10);
    const state = window.__ticketCameraQA = { requests: 0, stream, release: null };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
      getUserMedia: () => { state.requests++; return new Promise((resolve) => { state.release = () => resolve(stream); }); },
    } });
  });
  await scan(page);
  await expect.poll(() => page.evaluate(() => window.__ticketCameraQA.requests)).toBe(1);
  await page.getByRole('group', { name: 'Guests view' }).filter({ visible: true }).getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.locator('section[aria-label="Scan tickets"]')).toHaveCount(0);
  await page.evaluate(() => window.__ticketCameraQA.release());
  await expect.poll(() => page.evaluate(() => window.__ticketCameraQA.stream.getTracks().every((track) => track.readyState === 'ended'))).toBe(true);
  expect(await checkInCalls(page)).toEqual([]);
});
