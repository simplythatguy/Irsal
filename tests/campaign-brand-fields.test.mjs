import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deferred,
  hookHost,
  loadModule,
  nodes,
  textOf,
  ui,
} from './fixtures/read-state-harness.mjs';

function fixture(t, kit = {}) {
  t.mock.method(globalThis, 'fetch', () => {
    throw Error('Unexpected network request in brand upload test');
  });
  const host = hookHost();
  const requests = [];
  const { CampaignBrandFields } = loadModule(
    'components/studio/campaign-brand-fields.tsx',
    {
      ...ui,
      react: host.hooks,
      'next/image': { default: 'Image' },
      '@/lib/client': {
        api: (url, options) => {
          assert.equal(url, '/api/assets');
          assert.equal(options.method, 'POST');
          const request = { url, options, ...deferred() };
          requests.push(request);
          return request.promise;
        },
      },
    },
  );
  const f = {
    host,
    requests,
    kit: { secondaryColors: [], sponsorLogos: [], ...kit },
    busy: [],
    render() {
      return host.render(() =>
        CampaignBrandFields({
          value: f.kit,
          disabled: false,
          onChange: (change) => {
            f.kit = change(f.kit);
          },
          onUploading: (value) => f.busy.push(value),
        }),
      );
    },
    select(name, files) {
      const input = nodes(f.render()).find(
        (node) => node.props?.['aria-label'] === name,
      );
      assert.ok(input, name);
      input.props.onChange({ target: { files, value: 'fixture.png' } });
      f.render();
    },
    alerts() {
      return nodes(f.render())
        .filter((node) => node.props?.role === 'alert')
        .map(textOf);
    },
  };
  f.render();
  return f;
}
const file = (name) =>
  new File(['synthetic image'], name, { type: 'image/png' });

test('upload failure remains in the form and clears only when a new upload starts', async (t) => {
  const icon = { name: 'Current icon', url: '/api/assets/current' };
  const f = fixture(t, { icon });
  f.select('Upload company icon', [file('replacement.png')]);
  assert.equal(f.host.output.props.disabled, true);
  f.requests[0].reject(Error('Upload unavailable. Try again.'));
  await f.host.flush();
  assert.deepEqual(f.alerts(), ['Upload unavailable. Try again.']);
  assert.equal(f.host.output.props.disabled, false);
  assert.equal(f.kit.icon, icon);
  assert.equal(f.requests.length, 1);
  assert.deepEqual(f.alerts(), ['Upload unavailable. Try again.']);

  f.select('Upload company icon', [file('replacement.png')]);
  assert.deepEqual(f.alerts(), []);
  assert.equal(f.requests.length, 2);
  assert.equal(f.requests[1].options.method, 'POST');
  f.requests[1].resolve({
    url: '/api/assets/replacement',
    name: 'replacement.png',
  });
  await f.host.flush();
  assert.equal(f.kit.icon.url, '/api/assets/replacement');
  assert.deepEqual(f.alerts(), []);
  assert.deepEqual(f.busy, [true, false, true, false]);
});

test('a failed batch retains successful assets without automatically resending', async (t) => {
  const existing = { name: 'Existing sponsor', url: '/api/assets/existing' };
  const f = fixture(t, { sponsorLogos: [existing] });
  f.select('Upload sponsor logos', [file('first.png'), file('second.png')]);
  f.requests[0].resolve({ url: '/api/assets/first', name: 'first.png' });
  await f.host.flush();
  assert.equal(f.requests.length, 2);
  f.requests[1].reject(Error('Second upload failed.'));
  await f.host.flush();
  assert.deepEqual(f.kit.sponsorLogos, [
    existing,
    { url: '/api/assets/first', name: 'first.png' },
  ]);
  assert.deepEqual(f.alerts(), ['Second upload failed.']);
  assert.equal(f.host.output.props.disabled, false);
  await f.host.flush();
  assert.equal(f.requests.length, 2);
});

test('the logo limit is explained in the form before any upload', (t) => {
  const variants = Array.from({ length: 12 }, (_, index) => ({
    name: 'Variant ' + index,
    url: '/api/assets/variant-' + index,
  }));
  const f = fixture(t, { logoVariants: variants });
  f.select('Add company logo variants', [file('extra.png')]);
  assert.deepEqual(f.alerts(), ['You can add up to 12 logo variants.']);
  assert.equal(f.requests.length, 0);
  assert.equal(f.kit.logoVariants, variants);
  assert.equal(f.host.output.props.disabled, false);
  assert.deepEqual(f.busy, []);
});
