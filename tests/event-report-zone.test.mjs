import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { testDatabase } from './fixtures/postgres.mjs';
import { state } from './fixtures/event-workspace-transport.mjs';

registerHooks({
  resolve(specifier, context, next) {
    const url = specifier.startsWith('@/')
      ? new URL('../' + specifier.slice(2), import.meta.url)
      : specifier.startsWith('.')
        ? new URL(specifier, context.parentURL)
        : null;
    if (url) {
      if (!extname(url.pathname)) url.pathname += '.ts';
      if (['server', 'auth'].some((name) => url.pathname.endsWith('/lib/' + name + '.ts')))
        return { url: new URL('./fixtures/event-workspace-transport.mjs', import.meta.url).href, shortCircuit: true };
      if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { runAsUser } = await import('../lib/request-user.ts');
const { eventRegistrationReport } = await import('../lib/event-ticketing-store.ts');
const { registrationStall } = await import('../lib/event-stage.ts');

const owner = { id: 'owner', email: 'owner@example.test', workosId: 'workos_owner' };
// 10:50 PM on Sunday 1 November in Chicago (CST, UTC-6) is already 2 November in UTC.
const LATE_EVENING = '2026-11-02T04:50:00Z';

async function eventWithGuest(t, timeZone) {
  const { pg, db } = await testDatabase();
  state.db = db;
  t.after(() => void (state.db = null));
  const eventId = crypto.randomUUID();
  const lifecycle = timeZone ? { startsAt: '2026-11-14T20:00:00-06:00', timeZone } : {};
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,payload,revision,updated_at) VALUES($1,'owner','Rooftop Jazz Night',$2,1,now())",
    [eventId, { name: 'Rooftop Jazz Night', lifecycle }],
  );
  await pg.query(
    "INSERT INTO event_registrations(event_id,owner_id,slug,revision,state,snapshot) VALUES($1,'owner',$2,1,'open',$3)",
    [eventId, crypto.randomUUID(), { title: 'Rooftop Jazz Night' }],
  );
  await pg.query(
    "INSERT INTO event_guests(id,event_id,owner_id,name,email,party_size,status,source,created_at) VALUES($1,$2,'owner','Sam','sam@example.test',1,'going','manual',$3)",
    [crypto.randomUUID(), eventId, LATE_EVENING],
  );
  return (input) => runAsUser(owner, () => eventRegistrationReport(eventId, input));
}

test("a late-evening registration counts on the event's own day, not UTC's", async (t) => {
  const report = await eventWithGuest(t, 'America/Chicago');
  const all = await report({ scope: 'event' });
  assert.equal(all.timeZone, 'America/Chicago');
  assert.deepEqual(all.daily, [{ date: '2026-11-01', registrations: 1, people: 1 }]);
  const onFirst = await report({ scope: 'event', from: '2026-11-01', to: '2026-11-01' });
  assert.equal(onFirst.daily.length, 1, 'the 1 November filter includes it');
  const onSecond = await report({ scope: 'event', from: '2026-11-02', to: '2026-11-02' });
  assert.deepEqual(onSecond.daily, [], 'the 2 November filter excludes it');
});

test('an event without a saved zone counts in UTC', async (t) => {
  const report = await eventWithGuest(t, null);
  const all = await report({ scope: 'event' });
  assert.equal(all.timeZone, 'UTC');
  assert.deepEqual(all.daily.map((day) => day.date), ['2026-11-02']);
});

test("the stall check counts quiet days in the event's zone", () => {
  // 10:50 PM on 4 November in Chicago: three whole local days after a registration on 1 November.
  const now = Date.parse('2026-11-05T04:50:00Z');
  const input = { now, startsAt: '2026-11-14T20:00:00-06:00', going: 1, capacity: null, daily: [{ date: '2026-11-01', registrations: 1 }] };
  assert.equal(registrationStall({ ...input, timeZone: 'America/Chicago' }), '2026-11-01');
  // A day earlier locally is only two quiet days, though UTC has already reached 4 November.
  assert.equal(registrationStall({ ...input, now: now - 86_400_000, timeZone: 'America/Chicago' }), null);
});
