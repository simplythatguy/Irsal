import test from 'node:test';
import assert from 'node:assert/strict';
import { ReadCache } from '../lib/read-cache.ts';
import { initializeCachedRead } from '../lib/cached-read-state.ts';
import * as operations from '../lib/event-operations.ts';
import * as planning from '../lib/event-planning.ts';
import * as planEnhancements from '../lib/event-plan-enhancements.ts';
import * as navigation from '../lib/studio-navigation.ts';
import * as schedule from '../lib/event-schedule.ts';
import * as pageState from '../lib/event-page-state.ts';
import * as eventDates from '../lib/event-dates.ts';
import * as location from '../lib/event-location.ts';
import {
  hookHost,
  loadModule,
  deferred,
  ui,
} from './fixtures/read-state-harness.mjs';
const postLinks = await import('../lib/social-post-links.ts');
const nodes = (tree) =>
  Array.isArray(tree)
    ? tree.flatMap(nodes)
    : tree && typeof tree === 'object'
      ? [tree, ...nodes(tree.props?.children), ...nodes(tree.props?.action), ...nodes(tree.props?.control)]
      : [];
const text = (tree) =>
  Array.isArray(tree)
    ? tree.map(text).join(' ')
    : tree && typeof tree === 'object'
      ? (tree.type === 'ValueRow' ? text(tree.props.label) + ' ' + text(tree.props.value) + ' ' : '') + text(tree.props?.children)
      : tree == null || typeof tree === 'boolean'
        ? ''
        : String(tree);
const find = (f, predicate) => {
  const node = nodes(f.host.output).find(predicate);
  assert.ok(node, 'Control exists');
  return node;
};
const button = (f, label) =>
  find(
    f,
    (n) =>
      ['Button', 'button'].includes(n.type) &&
      text(n).trim().replace(/\s+/g, ' ') === label,
  );
const field = (f, id) => find(f, (n) => n.props?.id === id);
const eventId = 'a0000000-0000-4000-8000-000000000001';
const campaign = {
  id: eventId,
  revision: 1,
  name: 'Gathering',
  event: { title: 'Gathering', date: 'October 24', venue: 'Hall' },
};
const registration = {
  eventId,
  revision: 1,
  state: 'draft',
  capacity: null,
  slug: null,
  snapshot: null,
  registered: 0,
};
const ticketing = {
  eventId,
  revision: 0,
  settings: {
    tickets: [],
    startsAt: null,
    endsAt: null,
    timeZone: 'UTC',
    closesAt: null,
    waitlistEnabled: true,
  },
};
const components = (names) =>
  Object.fromEntries(names.map((name) => [name, name]));
function fixture(
  t,
  path,
  component,
  props,
  cache = new ReadCache(),
  liveRead = false,
) {
  const host = hookHost();
  const requests = [];
  const dependencies = {
    './event-plan-cues': { EventPlanCues: 'EventPlanCues' },
    './event-budget-scenario': { EventBudgetScenario: 'EventBudgetScenario' },
    './event-plan-lessons': { EventPlanLessons: 'EventPlanLessons' },
    '@/lib/event-plan-enhancements': planEnhancements,
    ...ui,
    react: {
      ...host.hooks,
      lazy: () => 'Lazy',
      Suspense: 'Suspense',
      useContext: () => null,
      useSyncExternalStore: (subscribe, snapshot) => snapshot(),
    },
    './read-cache': { useReadCache: () => cache },
    'react-dom': { createPortal: (node) => node },
    '@/components/auth/session-context': { SessionContext: {} },
    '@/hooks/use-mobile': { useIsMobile: () => false },
    './screen-menu': { useScreenMenu() {} },
    './screen-menu-entries': { ScreenMenuEntries: 'ScreenMenuEntries' },
    './composer-proposal': { proposeInComposer() {} },
    '@/components/ui/switch': { Switch: 'Switch' },
    './value-disclosure': { ValueDisclosure: 'ValueDisclosure' },
    './screen-modules': {
      loadEventOrders: { Screen: 'Lazy' },
      loadEventTicketing: { Screen: 'Lazy' },
      loadEventFinance: { Screen: 'Lazy' },
    },
    '@/components/studio/read-cache': { useReadCache: () => cache },
    '@/lib/client': {
      api: (url, options) => {
        const request = { url, options, ...deferred() };
        requests.push(request);
        return request.promise;
      },
    },
    '@/lib/cached-read-state': { initializeCachedRead },
    '@/lib/event-operations': operations,
    '@/lib/social-post-links': postLinks,
    '@/lib/event-planning': planning,
    '@/hooks/use-studio-location': {
      useStudioLocation: () => ({
        hash: '',
        view: '',
        params: new URLSearchParams(),
        query: {},
      }),
      openStudioView: () =>
        assert.fail('Organizer editor fixture does not navigate'),
    },
    '@/lib/studio-navigation': navigation,
    '@/lib/event-schedule': schedule,
    '@/lib/event-page-state': pageState,
    '@/lib/event-dates': eventDates,
    '@/lib/event-location': location,
    '@/lib/event-tabs': { eventTabKeyDown() {} },
    '@/lib/event-finance': { DEFAULT_FINANCE_FILTERS: {} },
    '@/lib/event-discovery': { EVENT_CATEGORIES: [] },
    '@/lib/event-money': {
      REFUND_POLICIES: [],
      TICKET_CURRENCIES: [],
      formatMoney: (amount, currency) =>
        currency + ' ' + (amount / 100).toFixed(2),
    },
    '@/lib/event-ticketing': {},
    '@/lib/event-manage-values': { detailsPlaceKey: (id) => 'details-open-place:' + id },
    '@/lib/canvases': { canvasesFor: () => [], eventPosterCanvas: () => undefined },
    '@/lib/image-design': { posterImageSource: () => null },
    '@/components/ui/label': { Label: 'Label' },
    '@/components/ui/tooltip': components(['Tooltip', 'TooltipContent', 'TooltipTrigger']),
    '@/components/ui/textarea': { Textarea: 'Textarea' },
    '@/components/ui/dropdown-menu': components([
      'DropdownMenu',
      'DropdownMenuTrigger',
      'DropdownMenuContent',
      'DropdownMenuItem',
    ]),
    '@/components/loading-indicator': { LoadingIndicator: 'LoadingIndicator' },
    './event-confirmation': { EventConfirmation: 'EventConfirmation' },
    './event-page-qr': { EventPageQr: 'EventPageQr' },
    './event-readiness': { EventReadinessDialog: 'EventReadinessDialog' },
    './event-communications': { EventCommunicationsDialog: 'EventCommunicationsDialog' },
    './event-discounts': { EventDiscounts: 'EventDiscounts' },
    './event-task-board': { EventTaskBoard: 'EventTaskBoard' },
    './date-field': { DateField: 'DateField' },
    './climbing-count': components(['ClimbingCount', 'ProgressTrack']),
    '@/components/ui/success-check': { SuccessCheck: 'SuccessCheck' },
    './organizer-tools.module.css': { default: {} },
    './event-guests.module.css': { default: {} },
    './publish-review': { RegistrationEditor: 'RegistrationEditor' },
    './publish-review.module.css': { default: {} },
    './link-field': { LinkField: 'LinkField', linkLabel: (url) => url },
    '@/components/ui/value-row': { ValueList: 'ValueList', ValueRow: 'ValueRow' },
    './event-product-ui': components([
      'EventPageHeader',
      'EventSection',
      'EventEmpty',
      'EventReadState',
      'EventArtwork',
      'EventFacts',
      'EventRefresh',
      'downloadEventFile',
    ]),
  };
  dependencies['@/hooks/use-held-value'] = loadModule('hooks/use-held-value.ts', { react: dependencies.react });
  dependencies['@/hooks/use-cached-read'] = liveRead
    ? loadModule('hooks/use-cached-read.ts', dependencies)
    : {
        useCachedRead: (url) => ({
          data: url.endsWith('/ticketing')
            ? ticketing
            : url.endsWith('/registration')
              ? registration
              : null,
          load: async () => {},
          busy: false,
          error: '',
        }),
      };
  const Component = loadModule(path, dependencies, [component])[component];
  const f = {
    host,
    cache,
    requests,
    props,
    render() {
      return host.render(() => Component(f.props));
    },
  };
  t.after(() => host.unmount());
  f.render();
  return f;
}
const task = (patch = {}) => ({
  id: crypto.randomUUID(),
  title: 'Task',
  phase: 'prepare',
  done: false,
  due: null,
  owner: '',
  notes: '',
  ...patch,
});
test('urgency uses overdue, today, soon, in progress and organizer override while legacy done wins', () => {
  const later = task({ due: '2026-12-20' }),
    progress = task({ status: 'in_progress' }),
    soon = task({ due: '2026-10-14' }),
    today = task({ due: '2026-10-12' }),
    overdue = task({ due: '2026-10-11' }),
    complete = task({ done: true, status: 'in_progress', due: '2020-01-01' });
  const tasks = [later, progress, soon, today, overdue, complete];
  assert.equal(planning.nextEventTask(tasks, '2026-10-12').task.id, overdue.id);
  assert.equal(
    planning.nextEventTask(tasks.slice(0, 4), '2026-10-12').task.id,
    today.id,
  );
  assert.equal(
    planning.nextEventTask(tasks.slice(0, 3), '2026-10-12').task.id,
    soon.id,
  );
  assert.equal(
    planning.nextEventTask(tasks, '2026-10-12', later.id).reason,
    'Chosen by you',
  );
  assert.notEqual(
    planning.nextEventTask(tasks, '2026-10-12', complete.id).task.id,
    complete.id,
  );
});
test('cross-midnight agenda sorts, exports end labels, detects allowed overlaps and preserves legacy day one', () => {
  const entry = (time, dayOffset, duration = 30) =>
    operations.eventAgendaSchema.parse({
      id: crypto.randomUUID(),
      title: 'Session',
      time,
      dayOffset,
      duration,
      done: false,
      owner: '',
      notes: '',
    });
  const wrap = entry('00:30', 1),
    evening = entry('23:00', undefined, 120),
    parallel = entry('23:30', 0);
  assert.deepEqual(
    planning
      .chronologicalAgenda([wrap, parallel, evening])
      .map((item) => item.id),
    [evening.id, parallel.id, wrap.id],
  );
  assert.equal(
    planning.agendaTimeLabel(planning.agendaStart(evening) + evening.duration),
    'Day 2 · 01:00',
  );
  assert.equal(planning.agendaOverlaps([evening, parallel, wrap]).size, 3);
});
test('task editor retains unfinished fields across close, navigation and a fresh new-task ID; discard is explicit', (t) => {
  const cache = new ReadCache(),
    props = {
      editor: { kind: 'task', value: task() },
      draftKey: 'event-task-editor:' + eventId + ':new',
      plan: operations.emptyEventPlan(),
      busy: false,
      error: '',
      onClose() {},
      async onCommit() {
        throw Error('No save expected');
      },
    };
  const f = fixture(
    t,
    'components/studio/event-plan.tsx',
    'PlanEditor',
    props,
    cache,
  );
  field(f, 'plan-item-title').props.onChange({
    target: { value: 'Book the room' },
  });
  f.render();
  find(f, (n) => n.type === 'Dialog').props.onOpenChange(false);
  f.host.unmount();
  const reopened = fixture(
    t,
    'components/studio/event-plan.tsx',
    'PlanEditor',
    { ...props, editor: { kind: 'task', value: task() } },
    cache,
  );
  assert.equal(field(reopened, 'plan-item-title').props.value, 'Book the room');
  button(reopened, 'Discard draft').props.onClick();
  assert.equal(cache.peekState(props.draftKey), undefined);
});
test('guest draft survives close and remains isolated by event', (t) => {
  const cache = new ReadCache(),
    props = {
      value: {
        id: crypto.randomUUID(),
        name: '',
        email: '',
        partySize: 1,
        status: 'going',
        notes: '',
      },
      draftKey: 'event-guest-editor:' + eventId + ':new',
      busy: false,
      error: '',
      onClose() {},
      onOrders() {},
      async onAdmission() {},
      async onDelete() {},
      async onSave() {
        throw Error('No save expected');
      },
    };
  const f = fixture(
    t,
    'components/studio/event-guests.tsx',
    'GuestEditor',
    props,
    cache,
  );
  field(f, 'guest-name').props.onChange({ target: { value: 'Mina' } });
  f.render();
  f.host.unmount();
  const reopened = fixture(
    t,
    'components/studio/event-guests.tsx',
    'GuestEditor',
    props,
    cache,
  );
  assert.equal(field(reopened, 'guest-name').props.value, 'Mina');
  const other = fixture(
    t,
    'components/studio/event-guests.tsx',
    'GuestEditor',
    { ...props, draftKey: 'event-guest-editor:other:new' },
    cache,
  );
  assert.equal(field(other, 'guest-name').props.value, '');
  button(reopened, 'Discard draft').props.onClick();
  assert.equal(cache.peekState(props.draftKey), undefined);
});
test('publication draft survives dismissal without retaining consent or publishing', (t) => {
  const cache = new ReadCache(),
    props = {
      campaign,
      value: registration,
      open: true,
      onClose() {},
      onDetails() {},
      onSaved() {
        throw Error('No publication expected');
      },
    };
  const f = fixture(
    t,
    'components/studio/publish-review.tsx',
    'RegistrationEditor',
    props,
    cache,
  );
  field(f, 'event-capacity').props.onChange({ target: { value: '42' } });
  f.render();
  find(f, (n) => n.props?.id === 'event-publish-consent').props.onCheckedChange(true);
  f.render();
  f.host.unmount();
  const reopened = fixture(
    t,
    'components/studio/publish-review.tsx',
    'RegistrationEditor',
    props,
    cache,
  );
  assert.equal(field(reopened, 'event-capacity').props.value, '42');
  assert.equal(
    find(reopened, (n) => n.props?.id === 'event-publish-consent').props.checked,
    false,
  );
  assert.equal(f.requests.length + reopened.requests.length, 0);
  button(reopened, 'Discard draft').props.onClick();
  assert.equal(
    cache.peekState('event-registration-editor:' + eventId),
    undefined,
  );
});
test('pending admission disables Next ticket, and the next code field receives focus', async (t) => {
  const f = fixture(
    t,
    'components/studio/event-ticketing.tsx',
    'TicketCheckIn',
    { eventId, archived: false },
  );
  field(f, 'checkin-code').props.onChange({
    target: { value: crypto.randomUUID() },
  });
  f.render();
  find(f, (n) => n.type === 'form').props.onSubmit({ preventDefault() {} });
  f.render();
  const guest = {
    id: crypto.randomUUID(),
    name: 'Mina',
    partySize: 4,
    status: 'going',
    revision: 1,
    checkedInAt: null,
  };
  f.requests[0].resolve(guest);
  await f.host.flush();
  button(f, 'Check in entire party').props.onClick();
  f.render();
  assert.equal(button(f, 'Next ticket').props.disabled, true);
  button(f, 'Next ticket').props.onClick();
  assert.equal(field(f, 'checkin-code').props.value.length > 0, true);
  f.requests[1].resolve({
    ...guest,
    revision: 2,
    checkedInAt: '2026-10-12T12:00:00Z',
  });
  await f.host.flush();
  let focused = 0;
  field(f, 'checkin-code').props.ref.current = {
    focus() {
      focused++;
    },
  };
  button(f, 'Next ticket').props.onClick();
  f.render();
  assert.equal(field(f, 'checkin-code').props.value, '');
  assert.equal(focused, 1);
  assert.equal(
    nodes(f.host.output).some(
      (n) => n.props?.className === 'event-ticket-result',
    ),
    false,
  );
});
test('rapid guest typing makes one settled search and restores its search context without accepting old responses', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const cache = new ReadCache();
  cache.remember('/api/events/' + eventId + '/registration', registration);
  const f = fixture(
    t,
    'components/studio/event-guests.tsx',
    'GuestDoor',
    { campaign, scan: false, onScan() {}, onView() {}, onDetails() {} },
    cache,
    true,
  );
  await f.host.flush();
  globalThis.requestAnimationFrame ??= (callback) => callback();
  find(
    f,
    (n) => n.props?.render?.props?.['aria-label'] === 'Search guests',
  ).props.render.props.onClick();
  f.render();
  for (const value of ['M', 'Mi', 'Mina']) {
    find(f, (n) => n.props?.['aria-label'] === 'Find a guest').props.onChange({
      target: { value },
    });
    f.render();
    t.mock.timers.tick(50);
  }
  assert.equal(f.requests.filter((r) => r.url.includes('search=')).length, 0);
  t.mock.timers.tick(250);
  await f.host.flush();
  const searches = f.requests.filter((r) => r.url.includes('search='));
  assert.equal(searches.length, 1);
  assert.ok(searches[0].url.includes('search=Mina&status=going'));
  searches[0].resolve({
    guests: [],
    summary: { going: 0, checkedIn: 0, total: 0 },
    nextCursor: null,
  });
  await f.host.flush();
  f.requests
    .find((r) => r.url.endsWith('/guests?status=going'))
    .resolve({
      guests: [
        {
          id: 'old',
          name: 'Old result',
          partySize: 1,
          status: 'going',
          source: 'import',
        },
      ],
      summary: { going: 1 },
      nextCursor: null,
    });
  await f.host.flush();
  assert.ok(!text(f.host.output).includes('Old result'));
  f.host.unmount();
  const reopened = fixture(
    t,
    'components/studio/event-guests.tsx',
    'GuestDoor',
    { campaign, scan: false, onScan() {}, onView() {}, onDetails() {} },
    cache,
    true,
  );
  assert.equal(
    find(reopened, (n) => n.props?.['aria-label'] === 'Find a guest').props.value,
    'Mina',
  );
  assert.equal(
    cache.peekState('event-guests-context:' + eventId).search,
    'Mina',
  );
});

test('legacy and unified schedules expose the actual earliest cutoff with its reason', () => {
  const calendar = {
    startsAt: '2036-10-24T18:00:00Z',
    endsAt: '2036-10-24T21:00:00Z',
    timeZone: 'America/Edmonton',
    closesAt: '2036-10-24T20:00:00Z',
  };
  const lifecycle = {
    endsAt: '2036-10-24T19:00:00Z',
    timeZone: 'America/Edmonton',
    settlement: 'auto',
  };
  assert.equal(
    schedule.eventSchedule({ lifecycle }, calendar).endsAt,
    lifecycle.endsAt,
  );
  assert.deepEqual(schedule.registrationCutoff(lifecycle, calendar), {
    at: lifecycle.endsAt,
    reason: 'Published event end',
  });
  assert.deepEqual(
    schedule.registrationCutoff({ endsAt: calendar.endsAt }, calendar),
    { at: calendar.closesAt, reason: 'Registration deadline' },
  );
  assert.equal(
    schedule.eventSchedule(
      { lifecycle: { ...lifecycle, startsAt: null } },
      calendar,
    ).startsAt,
    null,
  );
});

test('publication review names paid catalog prices and keeps publication in native review', async (t) => {
  const cache = new ReadCache();
  cache.remember('/api/events/' + eventId + '/ticketing', {
    ...ticketing,
    settings: {
      ...ticketing.settings,
      currency: 'CAD',
      tickets: [{ id: 'paid', name: 'Dinner', price: 2500, hidden: false }],
    },
  });
  const f = fixture(
    t,
    'components/studio/publish-review.tsx',
    'RegistrationEditor',
    {
      campaign,
      value: registration,
      open: true,
      onClose() {},
      onDetails() {},
      onSaved() {},
    },
    cache,
    true,
  );
  await f.host.flush();
  const copy = text(f.host.output);
  assert.match(copy, /Dinner.*CAD 25.00/);
  assert.ok(!copy.includes('RSVPs are free'));
  assert.equal(button(f, 'Publish').props.disabled, true);
  assert.equal(f.requests.length, 0);
});

test('current-event reports show attendance totals and chronological daily data without exporting', async (t) => {
  const cache = new ReadCache();
  cache.remember(
    '/api/events/' + eventId + '/reports?scope=event&from=&to=&version=0',
    {
      events: [
        {
          id: eventId,
          label: 'Gathering',
          registrations: 3,
          people: 8,
          checked_in: 4,
        },
      ],
      tickets: [],
      sources: [],
      daily: [
        { date: '2026-10-12', registrations: 2, people: 5 },
        { date: '2026-10-11', registrations: 1, people: 3 },
      ],
      timeZone: 'Pacific/Kiritimati',
      generatedAt: '2026-10-12T12:00:00Z',
    },
  );
  const f = fixture(
    t,
    'components/studio/event-ticketing.tsx',
    'RegistrationReports',
    { eventId, slug: null },
    cache,
    true,
  );
  await f.host.flush();
  // One number leads: who came, over everyone going, with the registration count beneath.
  const counts = nodes(f.host.output).filter((node) => node.type === 'ClimbingCount');
  assert.deepEqual(
    counts.map((node) => [node.props.value, node.props.phrase]),
    [[4, '4 of 8 checked in']],
  );
  assert.match(text(f.host.output), /3 registrations/);
  const daily = find(f, (node) => node.type === 'details' && text(node).includes('2026-10-11'));
  assert.ok(
    text(daily).indexOf('2026-10-11') < text(daily).indexOf('2026-10-12'),
  );
  // Days are the event's own: the labels name its zone (UTC+14 here, never the viewer's), not UTC.
  assert.match(text(f.host.output), /Date · Pacific\/Kiritimati/);
  assert.doesNotMatch(text(f.host.output), /UTC/);
  assert.equal(f.requests.length, 0);
});

test('retained task notes merge with a newer board status rather than reverting it', async (t) => {
  const cache = new ReadCache(),
    original = task({ status: 'todo' }),
    plan = { ...operations.emptyEventPlan(), tasks: [original] };
  let saved;
  const props = {
    editor: { kind: 'task', value: original },
    draftKey: 'event-task-editor:' + eventId + ':' + original.id,
    plan,
    busy: false,
    error: '',
    onClose() {},
    async onCommit(value) {
      saved = value;
    },
  };
  const f = fixture(
    t,
    'components/studio/event-plan.tsx',
    'PlanEditor',
    props,
    cache,
  );
  const notes = find(f, (n) => n.type === 'Textarea' && n.props.value === '');
  notes.props.onChange({ target: { value: 'Call the venue' } });
  f.render();
  f.host.unmount();
  const done = { ...original, done: true, status: 'done', owner: 'Avery' };
  const reopened = fixture(
    t,
    'components/studio/event-plan.tsx',
    'PlanEditor',
    {
      ...props,
      editor: { kind: 'task', value: done },
      plan: { ...plan, tasks: [done] },
    },
    cache,
  );
  assert.equal(field(reopened, 'task-status').props.value, 'done');
  assert.equal(field(reopened, 'plan-owner').props.value, 'Avery');
  find(reopened, (n) => n.type === 'form').props.onSubmit({
    preventDefault() {},
  });
  await reopened.host.flush();
  assert.equal(saved.tasks[0].notes, 'Call the venue');
  assert.equal(saved.tasks[0].done, true);
  assert.equal(saved.tasks[0].status, 'done');
  assert.equal(saved.tasks[0].owner, 'Avery');
});
