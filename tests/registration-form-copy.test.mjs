import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
registerHooks({
  resolve(specifier, context, next) {
    const url = specifier.startsWith('@/')
      ? new URL('../' + specifier.slice(2), import.meta.url)
      : specifier.startsWith('.')
        ? new URL(specifier, context.parentURL)
        : null;
    if (url) {
      if (!extname(url.pathname)) url.pathname += '.ts';
      if (
        ['server', 'auth'].some((name) =>
          url.pathname.endsWith('/lib/' + name + '.ts'),
        )
      )
        return {
          url: new URL(
            './fixtures/event-workspace-transport.mjs',
            import.meta.url,
          ).href,
          shortCircuit: true,
        };
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { copyRegistrationQuestions } =
  await import('../lib/registration-form-copy.ts');
const { emptyTicketing } = await import('../lib/event-ticketing.ts');
const ticket = () => ({
  id: crypto.randomUUID(),
  name: 'Admission',
  description: '',
  capacity: null,
  minPerOrder: 1,
  maxPerOrder: 10,
  opensAt: null,
  closesAt: null,
  hidden: false,
  accessCode: '',
  checkInOpensAt: null,
  checkInClosesAt: null,
});
const question = (patch = {}) => ({
  id: crypto.randomUUID(),
  label: 'Meal',
  type: 'single',
  required: true,
  options: ['Standard', 'Vegetarian'],
  ticketIds: [],
  condition: null,
  ...patch,
});

test('Copied forms remap conditions and ticket scopes without changing source definitions or target content', () => {
  const sourceTicket = ticket(),
    targetTicket = ticket();
  const primary = question({ ticketIds: [sourceTicket.id] });
  const follow = question({
    label: 'Allergies',
    type: 'text',
    options: [],
    ticketIds: [sourceTicket.id],
    condition: { questionId: primary.id, equals: 'Vegetarian' },
  });
  const source = {
    ...emptyTicketing(),
    tickets: [sourceTicket],
    questions: [primary, follow],
  };
  const target = {
    ...emptyTicketing(),
    tickets: [targetTicket],
    questions: [question({ label: 'Company' })],
  };
  const before = JSON.stringify({ source, target });
  const copied = copyRegistrationQuestions(
    source,
    target,
    { [sourceTicket.id]: targetTicket.id },
    'append',
  );
  assert.equal(copied.length, 3);
  assert.deepEqual(copied[0], target.questions[0]);
  assert.notEqual(copied[1].id, primary.id);
  assert.equal(copied[2].condition.questionId, copied[1].id);
  assert.deepEqual(copied[1].ticketIds, [targetTicket.id]);
  assert.deepEqual(copied[2].ticketIds, [targetTicket.id]);
  assert.equal(JSON.stringify({ source, target }), before);
  const all = copyRegistrationQuestions(
    source,
    target,
    { [sourceTicket.id]: null },
    'replace',
  );
  assert.equal(all.length, 2);
  assert.deepEqual(all[0].ticketIds, []);
  assert.deepEqual(all[1].ticketIds, []);
  assert.equal(all[1].condition.questionId, all[0].id);
});

test('Form copying requires explicit valid mapping and respects the question limit', () => {
  const a = ticket(),
    b = ticket(),
    source = {
      ...emptyTicketing(),
      tickets: [a],
      questions: [question({ ticketIds: [a.id] })],
    },
    target = { ...emptyTicketing(), tickets: [b] };
  assert.throws(
    () => copyRegistrationQuestions(source, target, {}, 'append'),
    /Choose where/,
  );
  assert.throws(
    () =>
      copyRegistrationQuestions(
        source,
        target,
        { [a.id]: crypto.randomUUID() },
        'append',
      ),
    /no longer available/,
  );
  const full = {
    ...target,
    questions: Array.from({ length: 20 }, () => question()),
  };
  assert.throws(() =>
    copyRegistrationQuestions(source, full, { [a.id]: b.id }, 'append'),
  );
  assert.equal(
    copyRegistrationQuestions(source, full, { [a.id]: b.id }, 'replace').length,
    1,
  );
  assert.throws(
    () => copyRegistrationQuestions(emptyTicketing(), target, {}, 'append'),
    /no registration questions/,
  );
});
