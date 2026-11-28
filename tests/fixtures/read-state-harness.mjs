import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';
import ts from 'typescript';

export function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const jsx = (type, props, key) => ({ type, props, key });

/** Execute the real component/hook body with an explicit offline dependency map. */
export function loadModule(path, dependencies, expose = []) {
  const source = readFileSync(
    new URL('../../' + path, import.meta.url),
    'utf8',
  );
  const exports = {};
  const compiled = ts.transpileModule(
    source + (expose.length ? '\nexport { ' + expose.join(', ') + ' };' : ''),
    {
      fileName: path,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
      },
    },
  ).outputText;
  compileFunction(compiled, ['require', 'exports'])((name) => {
    if (name === 'react/jsx-runtime')
      return { jsx, jsxs: jsx, Fragment: 'Fragment' };
    if (!(name in dependencies)) throw Error('Unmocked dependency: ' + name);
    return dependencies[name];
  }, exports);
  return exports;
}

/** Minimal hook lifecycle, not a DOM renderer. Effects clean up before new scopes run. */
export function hookHost() {
  const slots = [];
  let cursor = 0,
    dirty = false,
    renderBody,
    output;
  const slot = () => (slots[cursor++] ??= {});
  const same = (a, b) =>
    a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const hooks = {
    useState(initial) {
      const entry = slot();
      if (!('value' in entry))
        entry.value = typeof initial === 'function' ? initial() : initial;
      entry.set ??= (value) => {
        const next = typeof value === 'function' ? value(entry.value) : value;
        if (!Object.is(next, entry.value)) {
          entry.value = next;
          dirty = true;
        }
      };
      return [entry.value, entry.set];
    },
    useRef(initial) {
      const entry = slot();
      return (entry.ref ??= { current: initial });
    },
    useMemo(factory, deps) {
      const entry = slot();
      if (!same(deps, entry.deps)) {
        entry.value = factory();
        entry.deps = deps;
      }
      return entry.value;
    },
    useCallback(fn, deps) {
      return hooks.useMemo(() => fn, deps);
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      hooks.useEffect(
        () =>
          subscribe(() => {
            dirty = true;
          }),
        [subscribe],
      );
      return getSnapshot();
    },
    useId() {
      return hooks.useMemo(() => 'fixture-id-' + cursor, []);
    },
    useEffect(effect, deps) {
      slot().nextEffect = { effect, deps };
    },
  };
  function render(body = renderBody) {
    renderBody = body;
    let count = 0;
    do {
      if (++count > 25) throw Error('Unbounded render updates');
      cursor = 0;
      dirty = false;
      output = renderBody();
    } while (dirty);
    const changed = slots.filter(
      (entry) => entry.nextEffect && !same(entry.deps, entry.nextEffect.deps),
    );
    for (const entry of changed) entry.cleanup?.();
    for (const entry of changed) {
      entry.deps = entry.nextEffect.deps;
      entry.cleanup = entry.nextEffect.effect();
    }
    return output;
  }
  return {
    hooks,
    render,
    get output() {
      return output;
    },
    invalidate() {
      dirty = true;
    },
    async flush() {
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setImmediate(resolve));
        if (dirty) render();
      }
      return output;
    },
    unmount() {
      for (const entry of slots) entry.cleanup?.();
    },
  };
}

export function nodes(node) {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!node || typeof node !== 'object') return [];
  if (typeof node.type === 'function') return nodes(node.type(node.props));
  return [node, ...nodes(node.props?.children)];
}

export function textOf(node) {
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (node === null || node === undefined || typeof node === 'boolean')
    return '';
  if (typeof node !== 'object') return String(node);
  if (typeof node.type === 'function') return textOf(node.type(node.props));
  return textOf(node.props?.children);
}

export function button(tree, name) {
  const result = nodes(tree).find(
    (node) =>
      ['Button', 'button'].includes(node.type) &&
      (node.props['aria-label'] === name || textOf(node).trim() === name),
  );
  if (!result) throw Error('Missing button: ' + name);
  return result;
}

export function readTransport() {
  const requests = [];
  return {
    requests,
    api: (url, options) => {
      if (options?.method && options.method !== 'GET')
        throw Error('Unexpected write: ' + url);
      const request = { url, signal: options?.signal, ...deferred() };
      requests.push(request);
      return request.promise;
    },
  };
}

export const ui = {
  'lucide-react': Object.fromEntries(
    [
      'History',
      'Heart',
      'LoaderCircle',
      'Pause',
      'Play',
      'Check',
      'ArrowDownToLine',
      'MoreHorizontal',
      'ChevronRight',
      'Plus',
      'RefreshCw',
      'Users',
      'X',
    ].map((name) => [name, name]),
  ),
  '@/components/ui/button': { Button: 'Button', buttonVariants: () => '' },
  '@/components/ui/input': { Input: 'Input' },
  '@/components/ui/checkbox': { Checkbox: 'Checkbox' },
  '@/components/ui/dialog': Object.fromEntries(
    [
      'Dialog',
      'DialogContent',
      'DialogHeader',
      'DialogTitle',
      'DialogDescription',
    ].map((name) => [name, name]),
  ),
  '@/components/ui/dropdown-menu': Object.fromEntries(
    ['DropdownMenu', 'DropdownMenuContent', 'DropdownMenuItem', 'DropdownMenuTrigger'].map((name) => [name, name]),
  ),
  '@/components/ui/tooltip': Object.fromEntries(
    ['Tooltip', 'TooltipContent', 'TooltipTrigger'].map((name) => [name, name]),
  ),
  './choice-select': { ChoiceSelect: 'ChoiceSelect', ValueChoice: 'ValueChoice' },
  '@/components/ui/save-state': { SaveButton: 'SaveButton', SaveNote: 'SaveNote' },
  '@/components/ui/value-row': { ValueList: 'ValueList', ValueRow: 'ValueRow' },
  '@/components/ui/date-text': { DateText: 'DateText' },
  './inbox-parts': {
    InboxAvatar: 'InboxAvatar',
    TipButton: ({ label, ...props }) =>
      jsx('Button', { ...props, 'aria-label': label }),
    inboxPlatform: (platform) => platform,
    platformName: (platform) => platform,
    accountLabel: (name) => name,
    groupByRecency: (items) => (items.length ? [{ label: 'Earlier', items }] : []),
  },
  './social-platform-icon': { SocialPlatformIcon: 'SocialPlatformIcon' },
  '@/lib/moment-label': await import('../../lib/moment-label.ts'),
};
