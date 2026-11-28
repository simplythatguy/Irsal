import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { format, parseISO } from 'date-fns';
import {
  button,
  deferred,
  hookHost,
  loadModule,
  nodes,
  textOf,
} from './fixtures/read-state-harness.mjs';

const money = loadModule('lib/event-money.ts', { zod: { z } });
const answers = loadModule('lib/registration-answers.ts', { zod: { z } });
const dates = loadModule('lib/event-dates.ts', {
  './event-management.ts': loadModule('lib/event-management.ts', {}),
});
const ticketing = loadModule('lib/event-ticketing.ts', {
  zod: { z },
  './event-money': money,
  './registration-answers': answers,
  './event-dates': dates,
});
const postLinks = loadModule('lib/social-post-links.ts', {
  zod: { z },
  './social-platforms.ts': loadModule('lib/social-platforms.ts', { './count-label.ts': loadModule('lib/count-label.ts', {}) }),
});
const orders = loadModule('lib/event-orders.ts', {
  zod: { z },
  './registration-answers.ts': answers,
  './social-post-links.ts': postLinks,
  './event-money': money,
});
const registrationDraft = loadModule('lib/registration-draft.ts', {
  zod: { z },
});
const discounts = loadModule('lib/event-discounts.ts', { zod: { z }, './event-money': money });
const discovery = loadModule('lib/event-discovery.ts', { zod: { z } });
const navigation = loadModule('lib/event-discovery-navigation.ts', {
  zod: { z },
  './event-discovery': discovery,
});
const icons = Object.fromEntries(
  [
    'ArrowRight',
    'ArrowLeft',
    'ArrowUpRight',
    'Check',
    'Clock3',
    'Copy',
    'Users',
    'X',
    'Bookmark',
    'CalendarDays',
    'MapPin',
    'Search',
  ].map((name) => [name, name]),
);
const question = {
  id: 'a0000000-0000-4000-8000-000000000001',
  label: 'Dietary preferences',
  type: 'multiple',
  required: true,
  options: ['Vegetarian', 'Gluten-free'],
  ticketIds: [],
  condition: null,
};

function browser(t, search = '') {
  const original = Object.fromEntries(
    [
      'location',
      'window',
      'history',
      'localStorage',
      'sessionStorage',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'IntersectionObserver',
    ].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
  );
  const storage = () => {
    const data = new Map();
    return {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    };
  };
  const listeners = new Map(),
    scrolls = [],
    historyEntries = [],
    observers = [];
  const location = {
    pathname: '/events',
    search,
    hash: '',
    href: 'https://irsal.test/events' + search,
    origin: 'https://irsal.test',
  };
  function change(url) {
    const next = new URL(url, location.origin);
    Object.assign(location, {
      pathname: next.pathname,
      search: next.search,
      hash: next.hash,
      href: next.href,
    });
  }
  const history = {
    state: { __NA: true },
    pushState(state, _unused, url) {
      this.state = state;
      change(url);
      historyEntries.push({ kind: 'push', state, url });
    },
    replaceState(state, _unused, url) {
      this.state = state;
      change(url);
      historyEntries.push({ kind: 'replace', state, url });
    },
  };
  const window = {
    location,
    scrollY: 730,
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name) => listeners.delete(name),
    scrollTo: (value) => scrolls.push(value.top),
  };
  const values = {
    location,
    window,
    history,
    localStorage: storage(),
    sessionStorage: storage(),
    requestAnimationFrame: (callback) => {
      queueMicrotask(callback);
      return 1;
    },
    cancelAnimationFrame: () => {},
    IntersectionObserver: class {
      constructor(callback, options) {
        this.callback = callback;
        this.options = options;
        this.observed = [];
        observers.push(this);
      }
      observe(node) {
        this.observed.push(node);
      }
      disconnect() {
        this.observed = [];
      }
    },
  };
  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, {
      value,
      writable: true,
      configurable: true,
    });
  t.after(() => {
    for (const [key, descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  return { ...values, listeners, scrolls, historyEntries, observers, change };
}

test('required checkbox groups use one native validity gate, announce the question and accept any valid choice', () => {
  const host = hookHost();
  const { MultipleRegistrationQuestion } = loadModule(
    'components/events/registration-questions.tsx',
    {
      react: host.hooks,
      '@/lib/event-ticketing': ticketing,
    },
  );
  let value = [],
    validity = '',
    requests = 0;
  const render = () =>
    host.render(() =>
      MultipleRegistrationQuestion({
        question,
        id: 'diet',
        value,
        disabled: false,
        onChange: (next) => {
          value = next;
        },
      }),
    );
  const inputs = () => nodes(render()).filter((node) => node.type === 'input');
  inputs()[0].props.ref({
    setCustomValidity: (message) => {
      validity = message;
    },
  });
  assert.match(validity, /Choose at least one option for Dietary preferences/);
  const submit = () => {
    if (validity) inputs()[0].props.onInvalid();
    else requests++;
  };
  submit();
  assert.equal(requests, 0);
  const error = nodes(render()).find((node) => node.props.role === 'alert');
  assert.equal(
    textOf(error),
    'Choose at least one option for Dietary preferences.',
  );
  assert.equal(inputs()[0].props['aria-describedby'], error.props.id);
  assert.equal(inputs()[0].props['aria-invalid'], true);
  assert.ok(inputs().every((input) => !input.props.required));
  inputs()[1].props.onChange({ target: { checked: true } });
  inputs()[0].props.ref({
    setCustomValidity: (message) => {
      validity = message;
    },
  });
  assert.equal(validity, '');
  assert.deepEqual(value, ['Gluten-free']);
  submit();
  assert.equal(requests, 1);
  assert.equal(
    nodes(render()).find((node) => node.props.role === 'alert'),
    undefined,
  );
});

test('optional checkbox groups remain optional and invalid saved options cannot satisfy a required group', () => {
  const host = hookHost();
  const { MultipleRegistrationQuestion } = loadModule(
    'components/events/registration-questions.tsx',
    {
      react: host.hooks,
      '@/lib/event-ticketing': ticketing,
    },
  );
  let required = false,
    value = [],
    validity;
  const render = () =>
    host.render(() =>
      MultipleRegistrationQuestion({
        question: { ...question, required },
        id: 'diet',
        value,
        disabled: false,
        onChange: () => {},
      }),
    );
  const setValidity = () =>
    nodes(render())
      .find((node) => node.type === 'input')
      .props.ref({
        setCustomValidity: (message) => {
          validity = message;
        },
      });
  setValidity();
  assert.equal(validity, '');
  required = true;
  value = ['Removed option'];
  setValidity();
  assert.match(validity, /Dietary preferences/);
});

for (const [status, paymentState, expected] of [
  ['going', null, 'Your tickets are ready.'],
  ['waitlist', null, 'You’re on the waitlist.'],
  ['pending', 'open', 'Complete your payment.'],
  ['pending', 'processing', 'Checking your payment.'],
  ['pending', 'expired', 'Your payment reservation expired.'],
]) {
  test(
    'accepted ' +
      status +
      (paymentState ? '/' + paymentState : '') +
      ' outcome focuses and announces its receipt heading',
    async (t) => {
      browser(t);
      location.pathname = '/e/dinner';
      location.search = '';
      const host = hookHost(),
        accepted = deferred(),
        writes = [],
        focuses = [];
      const { OrderCheckout } = loadModule(
        'components/events/order-checkout.tsx',
        {
          react: { ...host.hooks, lazy: () => 'Lazy', Suspense: 'Suspense' },
          'lucide-react': icons,
          '@/lib/client': {
            api: async (url, init) => {
              if (url.endsWith('/quote')) return {
                id: crypto.randomUUID(), subtotal: 0, discount: 0, total: 0,
                currency: 'cad', offerId: null, label: '', code: '',
                ticketingRevision: 0, discountRevision: 0,
                expiresAt: new Date(Date.now() + 600000).toISOString(),
              };
              writes.push({ url, body: JSON.parse(init.body) });
              return accepted.promise;
            },
          },
          '@/lib/event-orders': orders,
          '@/lib/social-post-links': postLinks,
          '@/lib/registration-draft': registrationDraft,
          '@/lib/event-money': money,
          '@/lib/event-discounts': discounts,
          '@/lib/event-ticketing': ticketing,
          '@/components/event-page/event-more-menu': { EventMoreMenu: 'EventMoreMenu' },
          './order-price': { OrderPriceSummary: 'OrderPriceSummary' },
          './registration-questions': {
            RegistrationQuestions: 'RegistrationQuestions',
          },
          './attendee-ticket': { AttendeeTicket: 'AttendeeTicket' },
          '@/components/loading-indicator': {
            LoadingIndicator: 'LoadingIndicator',
          },
          './order-payment': { OrderPaymentStatus: 'OrderPaymentStatus' },
        },
      );
      const event = {
        slug: 'dinner',
        open: true,
        full: false,
        ticketing: null,
      };
      const render = () => {
        const tree = host.render(() =>
          OrderCheckout({ event, onEvent: () => {} }),
        );
        const heading = nodes(tree).find(
          (node) => node.type === 'h2' && node.props.ref,
        );
        if (heading)
          heading.props.ref.current = {
            focus: () => {
              const current = nodes(host.output).find(
                (node) => node.type === 'h2' && node.props.ref,
              );
              focuses.push(textOf(current));
            },
          };
        return tree;
      };
      render();
      await host.flush();
      render();
      await host.flush();
      render();
      assert.equal(
        nodes(render()).some((node) => node.type === 'select'),
        false,
        'a single free ticket opens straight on the details step',
      );
      const inputs = nodes(render()).filter((node) => node.type === 'input');
      inputs
        .find((node) => node.props.autoComplete === 'name')
        .props.onChange({ target: { value: 'Avery' } });
      inputs
        .find((node) => node.props.type === 'email')
        .props.onChange({ target: { value: 'avery@example.test' } });
      focuses.length = 0;
      nodes(render())
        .find((node) => node.type === 'form')
        .props.onSubmit({ preventDefault() {} });
      await host.flush();
      assert.equal(writes.length, 1);
      assert.equal(
        focuses.length,
        0,
        'pending network work must not claim a receipt',
      );
      accepted.resolve({
        id: 'order',
        revision: 1,
        status,
        name: 'Avery',
        email: 'avery@example.test',
        items: [],
        questions: [],
        collectAttendees: false,
        allowEdits: false,
        canCancel: false,
        confirmationMessage: '',
        onlineUrl: '',
        createdAt: '2036-10-25T00:00:00Z',
        ...(paymentState ? { payment: { state: paymentState } } : {}),
      });
      await host.flush();
      assert.deepEqual(focuses, [expected]);
      const heading = nodes(render()).find((node) => node.type === 'h2');
      assert.equal(textOf(heading), expected);
      assert.equal(heading.props.tabIndex, -1);
      assert.equal(heading.props['aria-live'], 'polite');
      host.unmount();
    },
  );
}

test('server payment deadline stays visible after local time passes and never changes payment authority', (t) => {
  browser(t);
  const { OrderPaymentStatus } = loadModule(
    'components/events/order-payment.tsx',
    {
      '@/lib/event-money': money,
      './refund-request': { AttendeeRefundRequest: 'AttendeeRefundRequest' },
      './order-price': { OrderPriceSummary: 'OrderPriceSummary' },
    },
  );
  const payment = {
    state: 'open',
    mode: 'test',
    items: [],
    amount: 1200,
    currency: 'cad',
    refunded: 0,
    refundPending: 0,
    fulfilled: false,
    expiresAt: '2020-01-02T03:04:00Z',
    checkoutUrl: 'https://checkout.stripe.test/session',
    refundPolicy: 'none',
    attention: '',
    requests: [],
  };
  let refreshes = 0,
    restarts = 0;
  const tree = OrderPaymentStatus({
    payment,
    busy: false,
    contactEmail: '',
    separateWindow: false,
    onRefresh: () => refreshes++,
    onRestart: () => restarts++,
    onRequest: async () => {},
  });
  const time = nodes(tree).find((node) => node.type === 'time');
  assert.equal(time.props.dateTime, payment.expiresAt);
  assert.match(textOf(time), /2020.*UTC/);
  assert.equal(payment.state, 'open');
  assert.match(textOf(tree), /Continue to Stripe/);
  assert.doesNotMatch(textOf(tree), /places were released|checkout expired/);
  button(tree, 'Check payment status').props.onClick();
  assert.equal(refreshes, 1);
  assert.equal(restarts, 0);
});

const eventA = {
  slug: 'a0000000-0000-4000-8000-000000000011',
  title: 'Dinner with neighbours',
  date: '24 October 2036',
  time: '6 PM',
  venue: 'Garden Hall',
  organizer: 'Northstar',
  organizerSlug: null,
  cover: null,
  category: 'Food & drink',
  tags: [],
  description: 'A shared table.',
  startsAt: null,
  endsAt: null,
  timeZone: 'America/Edmonton',
  full: false,
  open: true,
  priceFrom: 0,
  priceTo: 0,
};
const eventB = {
  ...eventA,
  slug: 'a0000000-0000-4000-8000-000000000012',
  title: 'Music in the garden',
};

function discoveryFixture(
  initial = null,
  initialView = navigation.readDiscoveryLocation(location.search),
) {
  const host = hookHost(),
    reads = [],
    focused = [];
  const { EventDiscovery } = loadModule(
    'components/events/event-discovery.tsx',
    {
      react: host.hooks,
      '@base-ui/react/dialog': { Dialog: {} },
      '@base-ui/react/radio': { Radio: {} },
      '@base-ui/react/radio-group': { RadioGroup: 'RadioGroup' },
      'date-fns': { format, parseISO },
      '@/components/ui/calendar': { Calendar: 'Calendar' },
      'lucide-react': icons,
      'next/link': { default: 'Link' },
      'next/image': { default: 'Image' },
      '@/lib/event-discovery': discovery,
      '@/lib/event-discovery-navigation': navigation,
      '@/lib/event-money': money,
      '@/components/loading-indicator': {
        LoadingIndicator: 'LoadingIndicator',
      },
      '@/lib/client': {
        api: (url, options) => {
          assert.ok(
            !options?.method || options.method === 'GET',
            'discovery remains read-only',
          );
          const pending = deferred();
          reads.push({ url, options, ...pending });
          return pending.promise;
        },
      },
    },
  );
  const render = () => {
    const tree = host.render(() => EventDiscovery({ initial, initialView }));
    const section = nodes(tree).find(
      (node) => node.props.className === 'discovery-results',
    );
    section.props.ref.current = {
      offsetTop: 300,
      scrollIntoView() {},
      querySelectorAll: () =>
        Array.from({ length: 50 }, (_, index) => ({
          focus: () => focused.push(index),
        })),
    };
    return tree;
  };
  render();
  return { host, reads, render, focused };
}

test('discovery URL names the search without a page, and listings append only new events', () => {
  const view = navigation.readDiscoveryLocation(
    '?q=dinner&location=Edmonton&category=Food%20%26%20drink&price=free&from=2036-10-01&to=2036-11-01&page=2&view=saved&saved=none',
  );
  assert.equal('page' in view, false, 'old page links load from the start');
  assert.equal(view.onlySaved, true);
  const search = navigation.discoveryLocationSearch(view);
  assert.deepEqual(navigation.readDiscoveryLocation(search), view);
  assert.ok(!search.includes('saved='));
  assert.ok(!search.includes('page='));
  const first = new URLSearchParams(
    navigation.discoveryRequestSearch(view, [eventA.slug]),
  );
  assert.equal(first.get('page'), '1');
  assert.equal(first.get('after'), null);
  assert.equal(first.get('saved'), eventA.slug);
  assert.equal(first.get('view'), null);
  const later = new URLSearchParams(
    navigation.discoveryRequestSearch(view, [], { page: 3, cursor: 'seek' }),
  );
  assert.equal(later.get('page'), '3');
  assert.equal(later.get('after'), 'seek');
  assert.equal(later.get('saved'), 'none');
  const listing = navigation.startListing(
    search,
    { events: [eventA], nextPage: 2, nextCursor: 'two' },
    1000,
  );
  assert.deepEqual(listing.next, { page: 2, cursor: 'two' });
  const extended = navigation.extendListing(listing, listing.next, {
    events: [eventA, eventB],
    nextPage: 3,
    nextCursor: null,
  });
  assert.equal(extended.added, 1);
  assert.deepEqual(
    extended.listing.events.map((event) => event.slug),
    [eventA.slug, eventB.slug],
  );
  assert.deepEqual(extended.listing.next, { page: 3, cursor: null });
  assert.equal(
    navigation.extendListing(extended.listing, { page: 3, cursor: null }, {
      events: [],
      nextPage: 3,
    }).listing.next,
    null,
    'a page that does not advance ends the list',
  );
  assert.deepEqual(
    navigation.readDiscoveryListing(extended.listing, search, 1000, 10),
    extended.listing,
  );
  assert.equal(
    navigation.readDiscoveryListing(extended.listing, search, 2000, 10),
    null,
  );
  assert.equal(
    navigation.readDiscoveryListing(extended.listing, 'q=other', 1000, 10),
    null,
  );
  assert.equal(
    navigation.readDiscoveryListing(
      { scope: search, events: 'x' },
      search,
      1000,
      10,
    ),
    null,
  );
  assert.equal(
    navigation.readDiscoveryReturnPosition({ search, scrollY: 800 }, search),
    800,
  );
  assert.equal(
    navigation.readDiscoveryReturnPosition({ search, scrollY: -1 }, search),
    null,
  );
  assert.equal(
    navigation.readDiscoveryReturnPosition(
      { search, scrollY: 800 },
      'q=another',
    ),
    null,
  );
});

function reachEnd(b, tree) {
  const end = nodes(tree).find(
    (node) =>
      node.props.className === 'discovery-more' &&
      typeof node.props.ref === 'function',
  );
  assert.ok(end, 'the end of the list is observed');
  end.props.ref({});
  const observer = b.observers.at(-1);
  assert.match(observer.options.rootMargin, /px/);
  observer.callback([{ isIntersecting: true }]);
}
const cardLinks = (tree, title) =>
  nodes(tree).filter(
    (node) =>
      node.type === 'Link' && node.props['aria-label'] === 'View ' + title,
  );

test('reaching the end appends the next cursor page, event return restores the loaded list and scroll without refetching, and Back/Forward discard delayed reads', async (t) => {
  const b = browser(t, '?q=dinner&price=free&page=2');
  const f = discoveryFixture();
  await f.host.flush();
  const first = new URL(f.reads[0].url, location.origin).searchParams;
  assert.equal(first.get('q'), 'dinner');
  assert.equal(first.get('page'), '1');
  assert.equal(location.search, '?q=dinner&price=free');
  assert.equal(
    b.history.state.__NA,
    true,
    'router history metadata is retained',
  );
  f.reads[0].resolve({ events: [eventA], nextPage: 2, nextCursor: 'two' });
  await f.host.flush();
  assert.doesNotMatch(textOf(f.render()), /Previous|Next|Page\s+\d/);
  reachEnd(b, f.render());
  await f.host.flush();
  const second = new URL(f.reads[1].url, location.origin).searchParams;
  assert.equal(second.get('page'), '2');
  assert.equal(second.get('after'), 'two');
  assert.equal(second.get('q'), 'dinner');
  assert.ok(
    nodes(f.render()).some(
      (node) =>
        node.type === 'LoadingIndicator' &&
        node.props.label === 'Loading more events',
    ),
  );
  f.reads[1].resolve({ events: [eventA, eventB], nextPage: null });
  await f.host.flush();
  let tree = f.render();
  assert.equal(cardLinks(tree, eventA.title).length, 1, 'no duplicate cards');
  assert.equal(cardLinks(tree, eventB.title).length, 1);
  assert.match(textOf(tree), /1 more event/);
  assert.equal(
    nodes(tree).some((node) => node.props.className === 'discovery-more'),
    false,
    'nothing shows at the end',
  );
  assert.equal(location.search, '?q=dinner&price=free');
  b.window.scrollY = 870;
  cardLinks(tree, eventB.title)[0].props.onClick();
  f.host.unmount();
  const returned = discoveryFixture();
  await returned.host.flush();
  assert.equal(returned.reads.length, 0, 'loaded pages are not refetched');
  tree = returned.render();
  assert.equal(cardLinks(tree, eventA.title).length, 1);
  assert.equal(cardLinks(tree, eventB.title).length, 1);
  assert.equal(b.scrolls.at(-1), 870);
  b.change('/events?q=music');
  b.history.state = {
    __NA: true,
    irsalDiscoveryReturn: { search: 'q=music', scrollY: 450 },
  };
  b.listeners.get('popstate')({});
  await returned.host.flush();
  const earlier = returned.reads.at(-1);
  assert.equal(
    new URL(earlier.url, location.origin).searchParams.get('q'),
    'music',
  );
  b.change('/events?q=dinner&price=free');
  b.history.state = {
    __NA: true,
    irsalDiscoveryReturn: { search: 'q=dinner&price=free', scrollY: 870 },
  };
  b.listeners.get('popstate')({});
  await returned.host.flush();
  assert.equal(earlier.options.signal.aborted, true);
  earlier.resolve({ events: [], nextPage: null });
  await returned.host.flush();
  tree = returned.render();
  assert.equal(cardLinks(tree, eventB.title).length, 1);
  assert.equal(cardLinks(tree, eventA.title).length, 1);
  assert.equal(
    nodes(tree).find((node) => node.props.id === 'discovery-search').props
      .value,
    'dinner',
  );
  assert.equal(b.scrolls.at(-1), 870);
  returned.host.unmount();
});

test('a queued end-of-list entry from the earlier list cannot cancel a new search, and resubmitting the same search keeps the list', async (t) => {
  const b = browser(t, '?q=dinner');
  const f = discoveryFixture();
  await f.host.flush();
  f.reads[0].resolve({ events: [eventA], nextPage: 2, nextCursor: 'two' });
  await f.host.flush();
  const end = nodes(f.render()).find(
    (node) =>
      node.props.className === 'discovery-more' &&
      typeof node.props.ref === 'function',
  );
  end.props.ref({});
  const stale = b.observers.at(-1);
  const search = () =>
    nodes(f.render()).find(
      (node) =>
        node.type === 'form' && node.props.className === 'discovery-search',
    );
  const pushes = () =>
    b.historyEntries.filter((entry) => entry.kind === 'push').length;
  search().props.onSubmit({ preventDefault() {} });
  await f.host.flush();
  assert.equal(f.reads.length, 1, 'the same search is not refetched');
  assert.equal(pushes(), 0, 'the same search adds no history entry');
  nodes(f.render())
    .find((node) => node.props.id === 'discovery-search')
    .props.onChange({ target: { value: 'music' } });
  search().props.onSubmit({ preventDefault() {} });
  await f.host.flush();
  assert.equal(f.reads.length, 2);
  stale.callback([{ isIntersecting: true }]);
  await f.host.flush();
  assert.equal(f.reads.length, 2, 'the earlier list cannot load more');
  assert.equal(f.reads[1].options.signal.aborted, false);
  f.reads[1].resolve({ events: [eventB], nextPage: null });
  await f.host.flush();
  stale.callback([{ isIntersecting: true }]);
  await f.host.flush();
  assert.equal(f.reads.length, 2);
  const tree = f.render();
  assert.equal(cardLinks(tree, eventB.title).length, 1);
  assert.equal(cardLinks(tree, eventA.title).length, 0);
  assert.doesNotMatch(textOf(tree), /Updating events/);
  f.host.unmount();
});

test('each loaded page is announced again even when page sizes repeat', async (t) => {
  const b = browser(t);
  const f = discoveryFixture();
  await f.host.flush();
  f.reads[0].resolve({ events: [eventA], nextPage: 2, nextCursor: 'two' });
  await f.host.flush();
  reachEnd(b, f.render());
  await f.host.flush();
  f.reads[1].resolve({ events: [eventB], nextPage: 3, nextCursor: 'three' });
  await f.host.flush();
  assert.match(textOf(f.render()), /1 more event/);
  reachEnd(b, f.render());
  await f.host.flush();
  assert.doesNotMatch(
    textOf(f.render()),
    /1 more event/,
    'the announcement clears while the next page loads',
  );
  f.reads[2].resolve({
    events: [{ ...eventB, slug: 'a0000000-0000-4000-8000-000000000013' }],
    nextPage: null,
  });
  await f.host.flush();
  assert.match(textOf(f.render()), /1 more event/);
  f.host.unmount();
});

test('a failed next page keeps loaded events and offers a quiet Try again', async (t) => {
  const b = browser(t);
  const f = discoveryFixture();
  await f.host.flush();
  f.reads[0].resolve({ events: [eventA], nextPage: 2, nextCursor: 'two' });
  await f.host.flush();
  reachEnd(b, f.render());
  await f.host.flush();
  f.reads[1].reject(new Error('offline'));
  await f.host.flush();
  let tree = f.render();
  assert.equal(cardLinks(tree, eventA.title).length, 1);
  assert.match(textOf(tree), /More events could not load\./);
  assert.equal(
    nodes(tree).some((node) => node.props.role === 'alert'),
    false,
    'the page-level error stays for first-page failures',
  );
  button(tree, 'Try again').props.onClick();
  await f.host.flush();
  assert.equal(
    new URL(f.reads[2].url, location.origin).searchParams.get('after'),
    'two',
  );
  f.reads[2].resolve({ events: [eventB], nextPage: null });
  await f.host.flush();
  tree = f.render();
  assert.equal(cardLinks(tree, eventB.title).length, 1);
  assert.doesNotMatch(textOf(tree), /Try again/);
  assert.deepEqual(f.focused, [1], 'focus moves to the first new card');
  f.host.unmount();
});

test('unsaving hides saved-only cards at once, and later pages use the remaining bookmarks', async (t) => {
  const b = browser(t, '?view=saved');
  b.localStorage.setItem(
    'irsal-saved-public-events-v1',
    JSON.stringify([eventA.slug, eventB.slug]),
  );
  const f = discoveryFixture();
  await f.host.flush();
  f.reads[0].resolve({ events: [eventA], nextPage: 2, nextCursor: 'two' });
  await f.host.flush();
  button(f.render(), 'Unsave ' + eventA.title).props.onClick();
  assert.doesNotMatch(textOf(f.render()), /Dinner with neighbours/);
  await f.host.flush();
  assert.equal(f.reads.length, 1, 'loaded saved pages are not reset');
  reachEnd(b, f.render());
  await f.host.flush();
  const next = new URL(f.reads.at(-1).url, location.origin).searchParams;
  assert.equal(next.get('saved'), eventB.slug);
  assert.equal(next.get('after'), 'two');
  f.reads.at(-1).resolve({ events: [eventB], nextPage: null });
  await f.host.flush();
  assert.match(textOf(f.render()), /Music in the garden/);
  button(f.render(), 'Unsave ' + eventB.title).props.onClick();
  assert.match(textOf(f.render()), /A little space for future plans/);
  assert.doesNotMatch(textOf(f.render()), /Music in the garden/);
  f.host.unmount();
});

test('an event saved in another tab refreshes the saved view from the first page', async (t) => {
  const b = browser(t, '?view=saved');
  b.localStorage.setItem(
    'irsal-saved-public-events-v1',
    JSON.stringify([eventA.slug]),
  );
  const f = discoveryFixture();
  await f.host.flush();
  f.reads[0].resolve({ events: [eventA], nextPage: null });
  await f.host.flush();
  b.localStorage.setItem(
    'irsal-saved-public-events-v1',
    JSON.stringify([eventA.slug, eventB.slug]),
  );
  b.listeners.get('storage')();
  await f.host.flush();
  assert.equal(f.reads.length, 2);
  const refreshed = new URL(f.reads[1].url, location.origin).searchParams;
  assert.equal(refreshed.get('saved'), eventA.slug + ',' + eventB.slug);
  assert.equal(refreshed.get('page'), '1');
  assert.equal(refreshed.get('after'), null);
  f.reads[1].resolve({ events: [eventA, eventB], nextPage: null });
  await f.host.flush();
  assert.equal(cardLinks(f.render(), eventB.title).length, 1);
  f.host.unmount();
});

test('Back to the saved view rereads it when the bookmarks changed meanwhile', async (t) => {
  const b = browser(t, '?view=saved');
  const key = 'irsal-saved-public-events-v1';
  b.localStorage.setItem(key, JSON.stringify([eventA.slug]));
  const f = discoveryFixture();
  await f.host.flush();
  f.reads[0].resolve({ events: [eventA], nextPage: null });
  await f.host.flush();
  cardLinks(f.render(), eventA.title)[0].props.onClick();
  f.host.unmount();
  const same = discoveryFixture();
  await same.host.flush();
  assert.equal(same.reads.length, 0, 'unchanged bookmarks reuse the list');
  same.host.unmount();
  b.localStorage.setItem(key, JSON.stringify([eventA.slug, eventB.slug]));
  const changed = discoveryFixture();
  await changed.host.flush();
  assert.equal(changed.reads.length, 1);
  assert.equal(
    new URL(changed.reads[0].url, location.origin).searchParams.get('saved'),
    eventA.slug + ',' + eventB.slug,
  );
  changed.host.unmount();
});

test('unsaving in general discovery keeps the visible card and does not refetch unrelated results', async (t) => {
  const b = browser(t);
  b.localStorage.setItem(
    'irsal-saved-public-events-v1',
    JSON.stringify([eventA.slug]),
  );
  const f = discoveryFixture();
  await f.host.flush();
  f.reads[0].resolve({ events: [eventA], nextPage: null });
  await f.host.flush();
  button(f.render(), 'Unsave ' + eventA.title).props.onClick();
  await f.host.flush();
  assert.match(textOf(f.render()), /Dinner with neighbours/);
  assert.equal(f.reads.length, 1);
  f.host.unmount();
});

test('a failed visibility revalidation never retains an old public listing', async (t) => {
  browser(t);
  const f = discoveryFixture({ events: [eventA], nextPage: null });
  await f.host.flush();
  f.reads[0].reject(new Error('Events unavailable'));
  await f.host.flush();
  assert.doesNotMatch(textOf(f.render()), /Dinner with neighbours/);
  assert.match(textOf(f.render()), /Events unavailable/);
  f.host.unmount();
});

test('contact Copy email uses the native clipboard and reports an actionable failure without changing access', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let fail = false;
  const copied = [];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: async (value) => {
          if (fail) throw Error('Unavailable');
          copied.push(value);
        },
      },
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  });
  const host = hookHost();
  const { ContactScreen } = loadModule(
    'components/landing/contact-screen.tsx',
    {
      react: host.hooks,
      'lucide-react': icons,
      'next/link': { default: 'Link' },
      './landing-link': { LandingLink: 'LandingLink' },
      './rebuild/painting': { Painting: 'Painting' },
      './contact-screen.module.css': { default: {} },
    },
  );
  const render = () =>
    host.render(() => ContactScreen({ ref: null, open: true }));
  await button(render(), 'Copy email').props.onClick();
  assert.deepEqual(copied, ['team@irsal.ai']);
  assert.match(textOf(render()), /Email address copied/);
  assert.equal(
    nodes(render()).find((node) => node.type === 'output').props['aria-live'],
    'polite',
  );
  assert.match(textOf(render()), /ask about access to Irsal/);
  fail = true;
  await button(render(), 'Copy email').props.onClick();
  assert.match(textOf(render()), /Could not copy.*Select team@irsal.ai/);
  assert.equal(
    nodes(render()).filter((node) => node.type === 'form').length,
    0,
  );
});
