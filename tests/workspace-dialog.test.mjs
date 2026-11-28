import assert from 'node:assert/strict';
import test from 'node:test';
import {
  button,
  deferred,
  hookHost,
  loadModule,
  nodes,
  textOf,
  ui,
} from './fixtures/read-state-harness.mjs';

function fixture(kind = 'delete-campaign') {
  const host = hookHost();
  const { WorkspaceDialog } = loadModule(
    'components/studio/workspace-dialog.tsx',
    { ...ui, react: host.hooks },
  );
  const f = {
    host,
    calls: [],
    closed: 0,
    render() {
      return host.render(() =>
        WorkspaceDialog({
          action: { kind, id: 'owned-target', name: 'Northstar' },
          onClose: () => f.closed++,
          onConfirm: (name) => {
            const call = { name, ...deferred() };
            f.calls.push(call);
            return call.promise;
          },
        }),
      );
    },
    submit() {
      nodes(f.render())
        .find((node) => node.type === 'form')
        .props.onSubmit({ preventDefault() {} });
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

test('failed deletion stays in its confirmation and retries only after explicit submission', async () => {
  const f = fixture();
  f.submit();
  assert.equal(
    button(f.host.output, 'Delete organization').props.disabled,
    true,
  );
  assert.equal(button(f.host.output, 'Cancel').props.disabled, true);
  f.submit();
  assert.equal(f.calls.length, 1);
  f.calls[0].reject(Error('Deletion unavailable. The organization remains.'));
  await f.host.flush();
  assert.deepEqual(f.alerts(), [
    'Deletion unavailable. The organization remains.',
  ]);
  assert.equal(f.host.output.props.open, true);
  assert.equal(f.closed, 0);
  assert.equal(
    button(f.host.output, 'Delete organization').props.disabled,
    false,
  );
  await f.host.flush();
  assert.equal(f.calls.length, 1);

  f.submit();
  assert.deepEqual(f.alerts(), []);
  assert.equal(f.calls.length, 2);
  f.calls[1].resolve();
  await f.host.flush();
  assert.equal(f.host.output.props.open, false);
  f.host.output.props.onOpenChangeComplete(false);
  assert.equal(f.closed, 1);
});

test('failed rename preserves entered text and Cancel does not submit it again', async () => {
  const f = fixture('rename');
  nodes(f.render())
    .find((node) => node.type === 'Input')
    .props.onChange({ target: { value: '  Community dinner  ' } });
  f.submit();
  assert.equal(f.calls[0].name, 'Community dinner');
  f.calls[0].reject(Error('The event changed. Reopen before saving.'));
  await f.host.flush();
  assert.deepEqual(f.alerts(), ['The event changed. Reopen before saving.']);
  assert.equal(
    nodes(f.render()).find((node) => node.type === 'Input').props.value,
    '  Community dinner  ',
  );
  button(f.host.output, 'Cancel').props.onClick();
  f.render();
  assert.equal(f.host.output.props.open, false);
  f.host.output.props.onOpenChangeComplete(false);
  assert.equal(f.closed, 1);
  assert.equal(f.calls.length, 1);
});
