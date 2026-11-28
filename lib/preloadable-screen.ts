import {
  createElement,
  lazy,
  useRef,
  type ComponentProps,
  type ComponentType,
} from 'react';

/** Hover and rendering share both the import and its resolved component. */
// oxlint-disable-next-line typescript/no-explicit-any -- Match React lazy's component constraint while retaining each screen's exact props through T.
export function preloadableScreen<T extends ComponentType<any>>(
  importScreen: () => Promise<{ default: T }>,
) {
  let component: T | undefined;
  let pending: Promise<{ default: T }> | undefined;
  const load = () => {
    if (!pending) {
      pending = importScreen().then(
        (module) => {
          component = module.default;
          return module;
        },
        (error: unknown) => {
          pending = undefined;
          throw error;
        },
      );
    }
    return pending;
  };
  const Lazy = lazy(load);
  return Object.assign(load, {
    Screen: (props: ComponentProps<T>) => {
      const renderer = useRef(component ?? Lazy);
      return createElement(renderer.current, props);
    },
  });
}
