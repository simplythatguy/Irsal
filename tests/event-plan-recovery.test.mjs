import test from 'node:test';
import assert from 'node:assert/strict';
import * as eventDates from '../lib/event-dates.ts';
import { ReadCache } from '../lib/read-cache.ts';
import * as operations from '../lib/event-operations.ts';
import * as planning from '../lib/event-planning.ts';
import * as planEnhancements from '../lib/event-plan-enhancements.ts';
import * as navigation from '../lib/studio-navigation.ts';
import {
  deferred,
  hookHost,
  loadModule,
  ui,
} from './fixtures/read-state-harness.mjs';

// Run the production component and session cache. Only transport and DOM
// boundaries are substituted; no database or provider requests are possible.
const eventId = 'a0000000-0000-4000-8000-000000000001';
const url = '/api/events/' + eventId + '/plan';
const draftKey = 'event-plan-draft:' + eventId;
const initial = {
  eventId,
  revision: 0,
  updatedAt: null,
  plan: operations.emptyEventPlan(),
};
const nodes = (tree) =>
  Array.isArray(tree)
    ? tree.flatMap(nodes)
    : tree && typeof tree === 'object'
      ? [tree, ...nodes(tree.props?.children), ...nodes(tree.props?.action)]
      : [];
const text = (tree) =>
  Array.isArray(tree)
    ? tree.map(text).join(' ')
    : tree && typeof tree === 'object'
      ? text(tree.props?.children)
      : tree == null || typeof tree === 'boolean'
        ? ''
        : String(tree);
function button(f, label) {
  const node = nodes(f.host.output).find(
    (n) => n.type === 'Button' && text(n).trim() === label,
  );
  assert.ok(node, 'Button exists: ' + label);
  return node;
}
const notes = (f) =>
  nodes(f.host.output).find(
    (n) => n.props?.['aria-label'] === 'Event notes and reflection',
  );
function fixture(t, cache = new ReadCache()) {
  const host = hookHost();
  const requests = [];
  const components = (names) =>
    Object.fromEntries(names.map((name) => [name, name]));
  const { EventPlanContent } = loadModule(
    'components/studio/event-plan.tsx',
    {
      ...ui,
      './event-plan-cues': { EventPlanCues: 'EventPlanCues' },
      './event-budget-scenario': { EventBudgetScenario: 'EventBudgetScenario' },
      './event-plan-lessons': { EventPlanLessons: 'EventPlanLessons' },
      './date-field': { DateField: 'DateField' },
      './composer-proposal': { proposeInComposer() {} },
      '@/hooks/use-mobile': { useIsMobile: () => false },
      './screen-menu': { useScreenMenu() {} },
      './screen-menu-entries': { ScreenMenuEntries: 'ScreenMenuEntries' },
      'react-dom': { createPortal: (node) => node },
      './climbing-count': components(['ClimbingCount', 'DrawnTick', 'ProgressTrack']),
      './link-field': components(['LinkField']),
      '@/components/ui/tooltip': components(['Tooltip', 'TooltipTrigger', 'TooltipContent']),
      '@/lib/event-plan-enhancements': planEnhancements,
      '@/lib/event-dates': eventDates,
      '@/hooks/use-held-value': loadModule('hooks/use-held-value.ts', { react: host.hooks }),
      react: host.hooks,
      // Notes save themselves on blur; the note beside the title is outside this recovery test.
      '@/components/ui/save-state': {
        ...ui['@/components/ui/save-state'],
        useSaveState: () => ({
          state: { kind: 'idle' },
          run: (save) => save().then(() => true, () => false),
          retry() {},
        }),
      },
      './read-cache': { useReadCache: () => cache },
      '@/hooks/use-cached-read': {
        useCachedRead: () => ({ data: null, busy: false, error: '' }),
      },
      '@/hooks/use-studio-location': {
        useStudioLocation: () => ({
          hash: '',
          view: '',
          params: new URLSearchParams(),
          query: {},
        }),
        openStudioView: () => assert.fail('Plan recovery does not navigate'),
      },
      '@/lib/studio-navigation': navigation,
      '@/lib/client': {
        api: (path, options) => {
          const request = { path, options, ...deferred() };
          requests.push(request);
          return request.promise;
        },
      },
      '@/lib/canvases': { canvasesFor: () => [] },
      '@/lib/image-design': { posterImageSource: () => null },
      '@/lib/event-operations': operations,
      '@/lib/event-planning': planning,
      './organizer-tools.module.css': { default: {} },
      '@/components/ui/textarea': { Textarea: 'Textarea' },
      '@/components/ui/label': { Label: 'Label' },
      '@/components/ui/dropdown-menu': components([
        'DropdownMenu',
        'DropdownMenuTrigger',
        'DropdownMenuContent',
        'DropdownMenuItem',
      ]),
      './event-confirmation': { EventConfirmation: 'EventConfirmation' },
      './event-task-board': { EventTaskBoard: 'EventTaskBoard' },
      './event-product-ui': components([
        'EventPageHeader',
        'EventSection',
        'EventEmpty',
        'EventReadState',
        'EventRefresh',
        'downloadEventFile',
      ]),
    },
    ['EventPlanContent'],
  );
  const f = {
    host,
    cache,
    requests,
    tab: 'Notes',
    render() {
      host.render(() =>
        EventPlanContent({
          campaign: { id: eventId, event: {}, archived: false },
          initial: cache.peek(url) ?? initial,
          tab: f.tab,
          onNavigate() {},
        }),
      );
    },
    edit(value) {
      notes(f).props.onChange({ target: { value } });
      f.render();
    },
    async reload() {
      button(f, 'Reload saved plan').props.onClick();
      f.render();
      const confirmation = nodes(host.output).find(
        (n) => n.type === 'EventConfirmation' && n.props.open,
      );
      confirmation?.props.onConfirm();
      f.render();
      await host.flush();
    },
  };
  t.after(() => host.unmount());
  f.render();
  return f;
}
async function failedSave(f) {
  f.edit('Unsaved event notes');
  notes(f).props.onBlur();
  await f.host.flush();
  f.requests.at(-1).reject(Error('Offline'));
  await f.host.flush();
}

test('saved-plan recovery locks editing until the read settles, with truthful status', async (t) => {
  const f = fixture(t);
  await failedSave(f);
  await f.reload();
  assert.equal(notes(f).props.disabled, true);
  assert.match(text(f.host.output), /Loading saved plan/);
  assert.doesNotMatch(text(f.host.output), /Saving your plan/);
  f.requests.at(-1).resolve(initial);
  await f.host.flush();
  assert.equal(notes(f).props.value, '');
  assert.equal(notes(f).props.disabled, false);
  assert.equal(f.cache.peekState(draftKey), undefined);
});

test('a reopened Plan follows the original save before accepting edits at its new revision', async (t) => {
  const f = fixture(t);
  f.edit('First version');
  notes(f).props.onBlur();
  await f.host.flush();
  f.host.unmount();
  const reopened = fixture(t, f.cache);
  assert.equal(notes(reopened).props.disabled, true);
  assert.match(text(reopened.host.output), /Saving your plan/);
  reopened.edit('Blocked while saving');
  assert.equal(notes(reopened).props.value, 'First version');
  notes(reopened).props.onBlur();
  await reopened.host.flush();
  assert.equal(reopened.requests.length, 0);
  f.requests[0].resolve({
    ...initial,
    revision: 1,
    plan: { ...initial.plan, reflection: 'First version' },
  });
  await reopened.host.flush();
  assert.equal(notes(reopened).props.disabled, false);
  reopened.edit('Newer notes after reopening');
  reopened.host.unmount();
  const again = fixture(t, f.cache);
  assert.equal(notes(again).props.value, 'Newer notes after reopening');
  notes(again).props.onBlur();
  await again.host.flush();
  assert.equal(JSON.parse(again.requests[0].options.body).revision, 1);
  again.requests[0].resolve({
    ...initial,
    revision: 2,
    plan: f.cache.peekState(draftKey).plan,
  });
  await again.host.flush();
  assert.equal(notes(again).props.value, 'Newer notes after reopening');
});

test('a reopened Plan follows the original reload and then retains its next draft', async (t) => {
  const f = fixture(t);
  await failedSave(f);
  await f.reload();
  f.host.unmount();
  const reopened = fixture(t, f.cache);
  assert.equal(notes(reopened).props.disabled, true);
  assert.match(text(reopened.host.output), /Loading saved plan/);
  f.requests.at(-1).resolve(initial);
  await reopened.host.flush();
  assert.equal(notes(reopened).props.disabled, false);
  assert.equal(notes(reopened).props.value, '');
  reopened.edit('Keep these new notes');
  assert.equal(
    f.cache.peekState(draftKey)?.plan.reflection,
    'Keep these new notes',
  );
});

test('failed recovery retains notes and permits an explicit retry', async (t) => {
  const f = fixture(t);
  await failedSave(f);
  await f.reload();
  f.requests.at(-1).reject(Error('Still offline'));
  await f.host.flush();
  assert.equal(notes(f).props.value, 'Unsaved event notes');
  assert.equal(notes(f).props.disabled, false);
  assert.match(text(f.host.output), /Still offline/);
  await f.reload();
  f.requests.at(-1).resolve(initial);
  await f.host.flush();
  assert.equal(notes(f).props.value, '');
});

test('cancelling recovery leaves the draft intact without making a read', async (t) => {
  const f = fixture(t);
  await failedSave(f);
  button(f, 'Reload saved plan').props.onClick();
  f.render();
  const confirmation = nodes(f.host.output).find(
    (n) => n.type === 'EventConfirmation' && n.props.open,
  );
  assert.ok(confirmation);
  confirmation.props.onClose();
  await f.host.flush();
  assert.equal(f.requests.length, 1);
  assert.equal(notes(f).props.value, 'Unsaved event notes');
  assert.equal(
    f.cache.peekState(draftKey).plan.reflection,
    'Unsaved event notes',
  );
});

test('a response cannot repopulate a cleared authenticated session cache', async (t) => {
  const f = fixture(t);
  f.edit('Private notes');
  notes(f).props.onBlur();
  await f.host.flush();
  f.host.unmount();
  f.cache.clear();
  f.requests[0].resolve({
    ...initial,
    revision: 1,
    plan: { ...initial.plan, reflection: 'Private notes' },
  });
  await new Promise(setImmediate);
  assert.equal(f.cache.peek(url), undefined);
  assert.equal(f.cache.peekState(draftKey), undefined);
  assert.equal(f.cache.peekState('event-plan-operation:' + eventId), undefined);
});

test('a slow saved-plan response cannot replace a newer known server revision', async (t) => {
  const f = fixture(t);
  await failedSave(f);
  await f.reload();
  const newer = {
    ...initial,
    revision: 2,
    plan: { ...initial.plan, reflection: 'Latest saved notes' },
  };
  f.cache.remember(url, newer);
  f.requests.at(-1).resolve(initial);
  await f.host.flush();
  assert.equal(notes(f).props.value, 'Latest saved notes');
  assert.equal(f.cache.peek(url).revision, 2);
});

test('Kanban moves retain task details, block concurrent edits, and recover a failed save after navigation', async (t) => {
  const cache = new ReadCache();
  const plan = operations.eventPlanTemplate('workshop');
  plan.tasks[0] = {
    ...plan.tasks[0],
    owner: 'Sam',
    due: '2026-11-02',
    notes: 'Preserve these details.',
  };
  const original = { ...initial, revision: 3, plan };
  cache.remember(url, original);
  const f = fixture(t, cache);
  f.tab = 'Checklist';
  f.render();
  const board = (screen) =>
    nodes(screen.host.output).find((n) => n.type === 'EventTaskBoard');
  const task = board(f).props.tasks[0];
  const moving = board(f).props.onMove(task, 'in_progress');
  const duplicate = board(f).props.onMove(task, 'done');
  await f.host.flush();
  assert.equal(await duplicate, false);
  assert.equal(f.requests.length, 1);
  assert.equal(board(f).props.disabled, true);
  assert.equal(
    nodes(f.host.output).some(
      (n) => n.props?.className === 'event-plan-savebar',
    ),
    false,
  );
  const sent = JSON.parse(f.requests[0].options.body);
  assert.equal(sent.revision, 3);
  assert.deepEqual(sent.plan.tasks[0], {
    ...task,
    status: 'in_progress',
    done: false,
  });
  assert.deepEqual(sent.plan.tasks.slice(1), plan.tasks.slice(1));
  f.host.unmount();
  f.requests[0].reject(Error('Connection lost'));
  assert.equal(await moving, false);
  const reopened = fixture(t, cache);
  reopened.tab = 'Checklist';
  reopened.render();
  assert.equal(board(reopened).props.tasks[0].status, 'in_progress');
  assert.equal(board(reopened).props.disabled, false);
  button(reopened, 'Save changes').props.onClick();
  await reopened.host.flush();
  assert.deepEqual(JSON.parse(reopened.requests[0].options.body), sent);
  reopened.requests[0].resolve({ ...original, revision: 4, plan: sent.plan });
  await reopened.host.flush();
  assert.equal(cache.peek(url).revision, 4);
  assert.equal(cache.peekState(draftKey), undefined);
  assert.deepEqual(board(reopened).props.tasks[0], sent.plan.tasks[0]);
});

test('a reopened pending task move stays quiet and follows the original save', async (t) => {
  const cache = new ReadCache();
  const original = {
    ...initial,
    revision: 2,
    plan: operations.eventPlanTemplate('workshop'),
  };
  cache.remember(url, original);
  const f = fixture(t, cache);
  f.tab = 'Checklist';
  f.render();
  const board = (screen) =>
    nodes(screen.host.output).find((n) => n.type === 'EventTaskBoard');
  const moving = board(f).props.onMove(board(f).props.tasks[0], 'in_progress');
  await f.host.flush();
  f.host.unmount();
  const reopened = fixture(t, cache);
  reopened.tab = 'Checklist';
  reopened.render();
  assert.equal(board(reopened).props.disabled, true);
  assert.equal(board(reopened).props.tasks[0].status, 'in_progress');
  assert.equal(
    nodes(reopened.host.output).some(
      (n) => n.props?.className === 'event-plan-savebar',
    ),
    false,
  );
  const sent = JSON.parse(f.requests[0].options.body);
  f.requests[0].resolve({ ...original, revision: 3, plan: sent.plan });
  assert.equal(await moving, true);
  await reopened.host.flush();
  assert.equal(board(reopened).props.disabled, false);
  assert.equal(cache.peek(url).revision, 3);
  assert.equal(cache.peekState(draftKey), undefined);
  assert.equal(
    nodes(reopened.host.output).some(
      (n) => n.props?.className === 'event-plan-savebar',
    ),
    false,
  );
});
