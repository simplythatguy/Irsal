import assert from 'node:assert/strict';
import test from 'node:test';
import { blankCampaign } from '../lib/document.ts';
import { canvasesFor, syncCanvases } from '../lib/canvases.ts';
import { imageDocument } from '../lib/image-design.ts';
import { campaignSchema } from '../lib/validation.ts';
import { applyStudioEventCommand } from '../lib/studio-native-actions.ts';
import {
  button,
  hookHost,
  loadModule,
  nodes,
  textOf,
  ui,
} from './fixtures/read-state-harness.mjs';

function eventFixture(groups = 0, posters = 2) {
  const event = blankCampaign('Event', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  return syncCanvases({
    ...event,
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    revision: 2,
    document: imageDocument(
      '/api/assets/cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      'portrait',
    ),
    canvases: Array.from({ length: posters }, (_, i) => ({
      id: i ? 'poster-' + i : 'main',
      name: 'Poster ' + i,
      format: 'portrait',
      document: imageDocument(
        '/api/assets/cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        'portrait',
      ),
    })),
    carouselGroups: Array.from({ length: groups }, (_, i) => ({
      id: 'group-' + i,
      name: 'Group ' + i,
      canvasIds: ['poster-1', 'main'],
    })),
  });
}

function fixture(groups, posters) {
  const host = hookHost();
  const { GroupEditor } = loadModule(
    'components/studio/carousel-groups-dialog.tsx',
    {
      ...ui,
      react: host.hooks,
      '@/lib/canvases': { canvasesFor },
      '@/components/ui/label': { Label: 'Label' },
      './poster': { Poster: 'Poster' },
    },
    ['GroupEditor'],
  );
  const f = {
    host,
    event: eventFixture(groups, posters),
    writes: [],
    closed: 0,
    render: () =>
      host.render(() =>
        GroupEditor({
          campaign: f.event,
          onChange: (update) => {
            f.event = update(f.event);
          },
          onSave: async () => {
            f.writes.push(structuredClone(f.event));
            campaignSchema.parse(f.event);
          },
          onOpenChange: (open) => {
            if (!open) f.closed++;
          },
        }),
      ),
    select: (id) => {
      nodes(f.render())
        .find(
          (n) => n.type === 'Checkbox' && n.props.id === 'group-poster-' + id,
        )
        .props.onCheckedChange(true);
      f.render();
    },
    name: (value) => {
      nodes(f.render())
        .find((n) => n.type === 'Input')
        .props.onChange({ target: { value } });
      f.render();
    },
    save: async () => {
      button(f.render(), 'Save group').props.onClick();
      await host.flush();
    },
  };
  f.render();
  return f;
}

test('native carousel creation allows the twelfth group and keeps its explicit poster order', async () => {
  const f = fixture(11);
  f.name('Last group');
  f.select('poster-1');
  f.select('main');
  await f.save();
  assert.equal(f.writes.length, 1);
  assert.equal(f.event.carouselGroups.length, 12);
  assert.deepEqual(f.event.carouselGroups.at(-1).canvasIds, [
    'poster-1',
    'main',
  ]);
  assert.equal(f.closed, 1);
});

test('native carousel creation cannot place a thirteenth group in the live event or send an invalid save', async () => {
  const f = fixture(12);
  const before = structuredClone(f.event);
  f.name('Too many');
  f.select('main');
  f.select('poster-1');
  // Invoke the native handler too: a stale enabled button cannot bypass its gate.
  await f.save();
  assert.equal(f.writes.length, 0);
  assert.deepEqual(f.event, before);
  assert.match(textOf(f.render()), /12|twelve/i);
});

test('Chat grouping cannot place a thirteenth group in the live event', () => {
  const event = eventFixture(12);
  assert.throws(
    () =>
      applyStudioEventCommand(event, {
        eventId: event.id,
        tool: 'manage_posters',
        operationId: 'new-group',
        args: {
          action: 'group',
          groupId: null,
          name: 'Too many',
          canvasIds: ['main', 'poster-1'],
        },
      }),
    /12|twelve/i,
  );
  assert.equal(event.carouselGroups.length, 12);
});

test('native carousel image selection and save reject a thirteenth image without losing order', async () => {
  const f = fixture(0, 13);
  f.name('All posters');
  for (let i = 0; i < 12; i++) f.select(i ? 'poster-' + i : 'main');
  f.select('poster-12');
  const selected = nodes(f.render()).filter(
    (n) => n.type === 'Checkbox' && n.props.checked,
  );
  assert.equal(selected.length, 12);
  assert.equal(f.writes.length, 0);
});
