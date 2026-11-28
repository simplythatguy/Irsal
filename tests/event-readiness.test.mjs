import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.')) {
    const url = new URL(specifier, context.parentURL);
    if (!extname(url.pathname)) url.pathname += '.ts';
    if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
  }
  return next(specifier, context);
} });
const { blankCampaign } = await import('../lib/document.ts');
const { eventReadiness } = await import('../lib/event-readiness.ts');
const { eventChangeImpact } = await import('../lib/event-change-impact.ts');
const { eventDetailsValues } = await import('../lib/event-management.ts');
const { emptyEventPlan, eventPageDetails } = await import('../lib/event-operations.ts');
const { emptyTicketing } = await import('../lib/event-ticketing.ts');
const { publicEventDate } = await import('../lib/event-dates.ts');

function input() {
  const campaign = { ...blankCampaign('Gathering'), id: 'a0000000-0000-4000-8000-000000000001', revision: 3 };
  campaign.event = { ...campaign.event, title: 'A real dinner', date: '25 October 2036', venue: 'Community Hall' };
  campaign.lifecycle = { settlement: 'auto', startsAt: '2036-10-25T00:00:00.000Z', endsAt: null, timeZone: 'America/Edmonton' };
  const snapshot = { ...eventPageDetails(campaign), ...publicEventDate(campaign.lifecycle.startsAt, campaign.lifecycle.timeZone), ...campaign.lifecycle, coverAssetId: null };
  return { campaign, registration: { eventId: campaign.id, revision: 2, state: 'open', slug: 'dinner', capacity: 20, registered: 0, snapshot, designRevision: 3, updatedAt: null }, ticketing: { eventId: campaign.id, revision: 1, settings: emptyTicketing(), counts: {} }, plan: { eventId: campaign.id, revision: 1, updatedAt: null, plan: emptyEventPlan() }, payments: { available: false, mode: 'test' }, emailConfigured: false };
}

test('readiness distinguishes saved facts from unverified delivery and admission', () => {
  const value = eventReadiness(input());
  assert.equal(value.checks.find(c => c.id === 'page').status, 'ready');
  assert.equal(value.checks.find(c => c.id === 'email').status, 'unverified');
  assert.equal(value.checks.find(c => c.id === 'admission').status, 'unverified');
  assert.deepEqual(value.revisions, { event: 3, registration: 2, ticketing: 1, plan: 1 });
  assert.equal(value.publicSlug, 'dinner');
});
test('changed private venue requires reviewed publication without changing the public snapshot', () => {
  const value = input(); value.campaign.event.venue = 'New Hall';
  const report = eventReadiness(value);
  assert.equal(report.checks.find(c => c.id === 'page').status, 'attention');
  assert.match(report.checks.find(c => c.id === 'page').detail, /Private details differ/);
  assert.equal(value.registration.snapshot.venue, 'Community Hall');
});
test('paid checkout configuration is never presented as verified acceptance', () => {
  const value = input(); value.ticketing.settings.tickets = [{ price: 2500 }];
  assert.equal(eventReadiness(value).checks.find(c => c.id === 'payments').status, 'attention');
  value.payments = { available: true, mode: 'test' }; value.emailConfigured = true;
  const report = eventReadiness(value);
  assert.equal(report.checks.find(c => c.id === 'payments').status, 'unverified');
  assert.match(report.checks.find(c => c.id === 'payments').detail, /not real revenue/);
  assert.equal(report.checks.find(c => c.id === 'email').status, 'unverified');
});
test('legacy date and time changes require reviewed publication', () => {
  const value = input();
  value.campaign.lifecycle = { settlement: 'auto', startsAt: null, endsAt: null, timeZone: null };
  value.campaign.event.time = '6 PM';
  value.registration.snapshot = { ...eventPageDetails(value.campaign), startsAt: null, endsAt: null, timeZone: null, coverAssetId: null };
  assert.equal(eventReadiness(value).checks.find(c => c.id === 'page').status, 'ready');
  value.campaign.event.date = '26 October 2036';
  assert.equal(eventReadiness(value).checks.find(c => c.id === 'page').status, 'attention');
  value.campaign.event.date = '25 October 2036';
  value.campaign.event.time = '7 PM';
  assert.equal(eventReadiness(value).checks.find(c => c.id === 'page').status, 'attention');
});
test('draft pages do not expose a public guest link', () => {
  const value = input(); value.registration.state = 'draft';
  assert.equal(eventReadiness(value).publicSlug, null);
});
test('event change review shows the actual changed values including removed schedule', () => {
  const { campaign } = input();
  const edit = eventDetailsValues(campaign);
  edit.event.venue = 'New Hall'; edit.lifecycle.startsAt = null;
  assert.deepEqual(eventChangeImpact(campaign, edit), [
    { field: 'Venue', before: 'Community Hall', after: 'New Hall' },
    { field: 'Start', before: '2036-10-25T00:00:00.000Z', after: 'Not set' },
  ]);
  assert.deepEqual(eventChangeImpact(campaign, eventDetailsValues(campaign)), []);
});
