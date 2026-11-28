import assert from 'node:assert/strict';
import test from 'node:test';
import {
  registrationDraftKey,
  readRegistrationSelection,
  saveRegistrationSelection,
  clearRegistrationSelection,
} from '../lib/registration-draft.ts';

const ticketId = 'd0000000-0000-4000-8000-000000000001';
const event = {
  slug: 'public-alias',
  registrationSlug: 'immutable-event',
  ticketing: {
    collectAttendees: true,
    currency: 'cad',
    tickets: [
      {
        id: ticketId,
        name: 'General',
        price: 1200,
        minPerOrder: 1,
        maxPerOrder: 5,
        hidden: false,
        available: true,
        remaining: 4,
      },
    ],
    questions: [
      { id: 'question', label: 'Consent', type: 'terms', required: true },
    ],
  },
};
const store = () => {
  const values = new Map();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
};
test('initial progress serializes only public selection and step, never attendee answers, consent or capability', () => {
  const storage = store(),
    key = registrationDraftKey(event);
  assert.equal(
    saveRegistrationSelection(
      storage,
      key,
      {
        step: 'details',
        name: 'Private Person',
        email: 'private@example.test',
        manageToken: 'secret',
        items: [
          {
            ticketId,
            quantity: 2,
            answers: { consent: true, health: 'private answer' },
            attendees: [{ name: 'Private guest' }],
          },
        ],
      },
      1000,
    ),
    true,
  );
  const saved = storage.getItem(key);
  assert.doesNotMatch(
    saved,
    /Private|private|consent|health|secret|answers|attendees/,
  );
  assert.deepEqual(readRegistrationSelection(storage, key, 1001), {
    savedAt: 1000,
    step: 'details',
    items: [{ ticketId, quantity: 2 }],
  });
  clearRegistrationSelection(storage, key);
  assert.equal(storage.getItem(key), null);
});
test('selection expires after 30 minutes and rejects malformed, future and over-limit progress', () => {
  const storage = store(),
    key = registrationDraftKey(event);
  saveRegistrationSelection(
    storage,
    key,
    { step: 'details', items: [{ ticketId, quantity: 1 }] },
    1000,
  );
  assert.equal(readRegistrationSelection(storage, key, 1801000), null);
  assert.equal(storage.getItem(key), null);
  for (const value of [
    'not json',
    JSON.stringify({ savedAt: 100000, step: 'details', items: [] }),
    JSON.stringify({
      savedAt: 1000,
      step: 'details',
      items: [{ ticketId, quantity: 11 }],
    }),
    JSON.stringify({
      savedAt: 1000,
      step: 'details',
      items: [],
      manageToken: 'private',
    }),
  ]) {
    storage.setItem(key, value);
    assert.equal(readRegistrationSelection(storage, key, 1001), null);
  }
});
test('the exact reviewed form definition scopes selections; alias and availability refresh preserve scope', () => {
  const key = registrationDraftKey(event);
  assert.equal(
    registrationDraftKey({
      ...event,
      slug: 'new-alias',
      ticketing: {
        ...event.ticketing,
        tickets: [
          { ...event.ticketing.tickets[0], remaining: 0, available: false },
        ],
      },
    }),
    key,
  );
  for (const changed of [
    { ...event, registrationSlug: 'different-event' },
    { ...event, ticketing: { ...event.ticketing, collectAttendees: false } },
    {
      ...event,
      ticketing: {
        ...event.ticketing,
        tickets: [{ ...event.ticketing.tickets[0], price: 1500 }],
      },
    },
    {
      ...event,
      ticketing: {
        ...event.ticketing,
        questions: [
          { ...event.ticketing.questions[0], label: 'Changed consent' },
        ],
      },
    },
  ])
    assert.notEqual(registrationDraftKey(changed), key);
});
test('storage unavailable and quota errors leave registration usable', () => {
  const storage = {
    getItem() {
      throw Error('Disabled');
    },
    setItem() {
      throw Error('Full');
    },
    removeItem() {
      throw Error('Disabled');
    },
  };
  for (const disabled of [null, storage]) {
    assert.equal(readRegistrationSelection(disabled, 'key'), null);
    assert.equal(
      saveRegistrationSelection(disabled, 'key', {
        step: 'details',
        items: [{ ticketId, quantity: 1 }],
      }),
      false,
    );
    assert.doesNotThrow(() => clearRegistrationSelection(disabled, 'key'));
  }
});
