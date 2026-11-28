let studioModule: Promise<typeof import('@/components/studio/main')> | undefined;

/** Share the complete code/CSS preload, including its pending or failed result. */
export function loadStudioModule() {
  studioModule ??= import('@/components/studio/main');
  return studioModule;
}
