import { api } from './client.ts';
import { analyticsQuery, analyticsRange } from './analytics-cache.ts';
import { prefetchDesign } from './design-cache.ts';
import { eventUpcomingPostsUrl } from './event-monitoring.ts';
import type { ReadCache } from './read-cache.ts';
import type { SocialDelivery } from './social-contract.ts';
import { DEFAULT_FINANCE_FILTERS, type FinanceFilters } from './event-finance.ts';
import { legacyStudioHash } from './studio-navigation.ts';
import { parseStudioRoute } from './studio-route.ts';

type ReadIntent = { key: string; url: string; result?: 'activity' | 'exists' };
export function isStudioPrefetchRead(url: string) {
  return /^\/api\/(publish(?:\/[^/?]+\/comments)?|campaigns\/[^/?]+\/revisions|social\/(?:inbox(?:\/templates)?|audience|destinations|analytics|insights))(\?|$)/.test(
    url,
  );
}
/** Native select menus cannot expose option hover reliably. Warm a bounded set. */
export async function prefetchStudioChoices(cache: ReadCache, urls: unknown) {
  if (!Array.isArray(urls)) return;
  const reads = [...new Set(urls)]
    .filter(
      (url): url is string =>
        typeof url === 'string' && isStudioPrefetchRead(url),
    )
    .slice(0, 8);
  await Promise.allSettled(reads.map((url) => cache.read(url, (sharedSignal) =>
    api(url, { signal: sharedSignal }),
  )));
}
/** The allowlist is deliberately read-only: hover never performs an action. */
export function studioReadIntents(hash: string, now = new Date()) {
  const route = parseStudioRoute(hash);
  if (route?.kind === 'settings' && route.path[0] === 'organizations' && route.path[1]) {
    const id = encodeURIComponent(route.path[1]);
    const read = (url: string): ReadIntent => ({ key: url, url });
    switch (route.path[2]) {
      case 'teams': return [read('/api/teams?organizationId=' + id)];
      case 'accounts': return [read('/api/organization-defaults?organizationId=' + id), read('/api/accounts')];
      case 'public': return [read('/api/organizers/' + id)];
      case 'payments': return [read('/api/organizers/' + id + '/payments')];
      case 'places': return [read('/api/maps/config'), read('/api/saved-pins?organizationId=' + id)];
      default: return [];
    }
  }
  return legacyReadIntents(legacyStudioHash(hash), now);
}

/** Read intents for an old-form hash; screens still read their subview in that form. */
function legacyReadIntents(hash: string, now: Date): ReadIntent[] {
  const [path, query = ''] = hash.replace(/^#/, '').split('?');
  const [rawPage, id = '', screen = '', row = ''] = path.split('/');
  const page =
    rawPage === 'studio'
      ? 'overview'
      : rawPage === 'analytics' && ['activity', 'calendar'].includes(id)
        ? 'publishing'
        : rawPage;
  const params = new URLSearchParams(query);
  const read = (url: string, key = url): ReadIntent => ({ key, url });
  const activity = (design = '', filter = 'all'): ReadIntent => ({
    key: 'activity:' + (design || 'all') + (design ? '' : ':' + filter),
    url:
      '/api/publish?' + new URLSearchParams(design ? { design } : { filter }),
    result: 'activity',
  });
  switch (page) {
    case 'event':
      // Manage's list shows each tool's live value from these reads.
      return screen === 'manage' && !row && /^[a-f0-9-]{36}$/i.test(id)
        ? ['registration', 'ticketing', 'plan', 'guests'].map((part) => read('/api/events/' + id + '/' + part))
        : [];
    case 'plan':
      return /^[a-f0-9-]{36}$/i.test(id)
        ? [
            read('/api/events/' + id + '/plan'),
            read('/api/events/' + id + '/registration'),
            ...(params.get('view') === 'notes' ? [read('/api/events/' + id + '/guests')] : []),
          ]
        : [];
    case 'guests':
      return /^[a-f0-9-]{36}$/i.test(id)
        ? [
            read('/api/events/' + id + '/guests'),
            read('/api/events/' + id + '/registration'),
            ...(['tickets', 'form', 'check-in', 'reports'].includes(params.get('view') ?? '')
              ? [read('/api/events/' + id + '/ticketing')]
              : []),
          ]
        : [];
    case 'settings':
      return [read('/api/auth/profile', 'profile')];
    case 'accounts':
      return [read('/api/accounts')];
    case 'overview':
      return [
        read('/api/publish?filter=attention&limit=5'),
        read('/api/publish?filter=scheduled&limit=5'),
        read('/api/accounts'),
        read('/api/social/inbox'),
        read(analyticsQuery(analyticsRange(30))),
      ];
    case 'publish':
    case 'write':
      return id
        ? [
            {
              key: 'has-activity:' + id,
              url: '/api/publish?design=' + encodeURIComponent(id) + '&limit=1',
              result: 'exists',
            },
            ...(params.get('view') === 'compose' ? [] : [activity(id)]),
          ]
        : [];
    case 'publishing': {
      if (id === 'calendar') {
        const selected = new Date((params.get('day') ?? '') + 'T12:00:00');
        const date = Number.isFinite(selected.getTime()) ? selected : now;
        return [
          read(
            '/api/publish?' +
              new URLSearchParams({
                fromDate: new Date(
                  date.getFullYear(),
                  date.getMonth(),
                  1,
                ).toISOString(),
                toDate: new Date(
                  date.getFullYear(),
                  date.getMonth() + 1,
                  1,
                ).toISOString(),
                limit: '100',
              }),
          ),
        ];
      }
      const filter = params.get('filter') ?? 'all';
      const intents = [
        activity(
          '',
          ['all', 'attention', 'scheduled', 'published', 'deleted'].includes(
            filter,
          )
            ? filter
            : 'all',
        ),
      ];
      if (params.get('post')) {
        intents.push(
          read('/api/publish/' + encodeURIComponent(params.get('post')!)),
        );
        if (params.get('section') === 'comments')
          intents.push(
            read(
              '/api/publish/' +
                encodeURIComponent(params.get('post')!) +
                '/comments?page=1',
              'comments:' + params.get('post'),
            ),
          );
      }
      return intents;
    }
    case 'audience': {
      const kind = [
        'contacts',
        'broadcasts',
        'sequences',
        'comment-automations',
        'workflows',
      ].includes(id)
        ? id
        : 'contacts';
      const q = new URLSearchParams({ kind, skip: '0' });
      if (params.get('account')) q.set('account', params.get('account')!);
      return [read('/api/social/audience?' + q)];
    }
    case 'inbox': {
      const q = new URLSearchParams({
        status: params.get('status') === 'archived' ? 'archived' : 'active',
      });
      const account = params.get('account'),
        conversation = params.get('conversation');
      if (account) q.set('account', account);
      const intents = [read('/api/social/inbox?' + q)];
      if (account && conversation)
        intents.push(
          read(
            '/api/social/inbox?' +
              new URLSearchParams({ account, conversation }),
            `inbox-thread:${account}:${conversation}`,
          ),
        );
      return intents;
    }
    case 'analytics':
      if (id === 'inbox') return legacyReadIntents('#inbox?' + params, now);
      if (id === 'contacts') return legacyReadIntents('#audience/contacts?' + params, now);
      return [
        read(
          id === 'accounts'
            ? '/api/social/insights?days=30'
            : analyticsQuery(analyticsRange(30), '', '', undefined, {
                eventId: params.get('event') ?? undefined,
              }),
        ),
      ];
    default:
      return [];
  }
}

export async function prefetchStudioReads(cache: ReadCache, hash: string, signal?: AbortSignal) {
  const [page, id] = hash.replace(/^#/, '').split('?')[0].split('/');
  if (
    ['plan', 'guests', 'chat', 'design', 'publish', 'write'].includes(page) &&
    id
  )
    prefetchDesign(cache, decodeURIComponent(id));
  const intents = studioReadIntents(hash);
  const params = new URLSearchParams(hash.split('?')[1] ?? '');
  if (page === 'guests' && /^[a-f0-9-]{36}$/i.test(id)) {
    const context = cache.peekState<{ committedSearch: string; filter: string; cursor: string }>('event-guests-context:' + id);
    if (context) {
      const query = new URLSearchParams({
        ...(context.committedSearch ? { search: context.committedSearch } : {}),
        ...(context.filter !== 'all' ? { status: context.filter } : {}),
        ...(context.cursor ? { cursor: context.cursor } : {}),
      }).toString();
      const url = '/api/events/' + id + '/guests' + (query ? '?' + query : '');
      intents.splice(0, 1, { key: url, url });
    }
    const version = String(cache.peekState<number>('event-reports-version') ?? 0);
    if (params.get('view') === 'orders') {
      const url = '/api/events/' + id + '/orders?' + new URLSearchParams({ scope: 'event', search: '', page: '1', refundRequests: 'all', version });
      intents.push({ key: url, url });
    }
    if (params.get('view') === 'reports') {
      const payments = params.get('section') === 'payments' || !params.has('section') && cache.peekState<string>('event-report-view:' + id) === 'payments';
      const filters = payments
        ? cache.peekState<FinanceFilters>('event-finance-filters:' + id) ?? DEFAULT_FINANCE_FILTERS
        : cache.peekState<{ scope: string; from: string; to: string }>('event-report-filters:' + id) ?? { scope: 'event', from: '', to: '' };
      const url = '/api/events/' + id + (payments ? '/finance?' : '/reports?') + new URLSearchParams({ ...filters, ...(payments ? { page: '1' } : {}), version });
      intents.push({ key: url, url });
    }
  }
  if (page === 'audience' && (!id || id === 'contacts') || page === 'analytics' && id === 'contacts') {
    const account =
      new URLSearchParams(hash.split('?')[1]).get('account') ?? '';
    const search =
      cache.peekState<string>('view:audience-search:contacts:' + account) ?? '';
    if (search) {
      const q = new URLSearchParams({ kind: 'contacts', skip: '0' });
      if (account) q.set('account', account);
      q.set('search', search);
      const url = '/api/social/audience?' + q;
      intents.splice(0, 1, { key: url, url });
    }
  }
  const monitoringEvent = new URLSearchParams(hash.split('?')[1] ?? '').get(
    'event',
  );
  if (
    page === 'analytics' &&
    monitoringEvent &&
    (!id || ['posts', 'performance'].includes(id))
  ) {
    const remembered = Number(
      cache.peekState<string>('view:monitoring-period') ?? 30,
    );
    const days = [7, 30, 90, 365].includes(remembered) ? remembered : 30;
    const url = analyticsQuery(analyticsRange(days), '', '', undefined, {
      eventId: monitoringEvent,
      accountId: cache.peekState<string>(
        'view:monitoring-account:' + monitoringEvent,
      ),
      search: cache.peekState<string>(
        'view:monitoring-search:' + monitoringEvent,
      ),
    });
    const upcoming = eventUpcomingPostsUrl(monitoringEvent);
    intents.splice(0, intents.length, { key: url, url }, { key: upcoming, url: upcoming });
  } else if (page === 'analytics' && (!id || id === 'performance')) {
    // This view restores session filters on return, so prepare that exact read.
    const range =
      cache.peekState<ReturnType<typeof analyticsRange>>(
        'view:analytics-range',
      ) ?? analyticsRange(30);
    const url = analyticsQuery(
      range,
      cache.peekState<string>('view:analytics-platform') ?? '',
      cache.peekState<string>('view:analytics-format') ?? '',
    );
    intents.splice(0, intents.length, { key: url, url });
  }
  if (page === 'analytics' && id === 'accounts') {
    const account = cache.peekState<string>('view:insights-account') ?? '';
    const url =
      '/api/social/insights?' +
      new URLSearchParams({
        days: String(cache.peekState<number>('view:insights-days') ?? 30),
        ...(account ? { account } : {}),
      });
    intents.splice(0, intents.length, { key: url, url });
  }
  await Promise.allSettled(
    intents.map((intent) =>
      cache.read(intent.key, async (sharedSignal) => {
        const result = await api<{
          deliveries: SocialDelivery[];
          nextCursor: string | null;
        }>(intent.url, { signal: sharedSignal });
        return intent.result === 'activity'
          ? { items: result.deliveries, cursor: result.nextCursor }
          : intent.result === 'exists'
            ? result.deliveries.length > 0
            : result;
      }, false, signal),
    ),
  );
}
