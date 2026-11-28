/** Remove the retired, optional skeleton hints without touching saved drafts. */
export function clearLegacyLoadingHints() {
  for (const key of [
    'irsal-loading-layout-v1',
    'irsal-loading-layout-v2',
    'irsal-loading-layout-v3',
    'irsal-auth-layout-step',
  ]) {
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Storage can be blocked; it never gates authentication or page entry.
    }
  }
  const root = document.documentElement;
  for (const attribute of [
    'data-loading-layout',
    'data-loading-sidebar',
    'data-studio-session-hint',
    'data-irsal-auth-step',
    'data-irsal-studio-view',
    'data-irsal-studio-subview',
    'data-irsal-studio-step',
  ])
    root.removeAttribute(attribute);
  root.style.removeProperty('--loading-layout-image');
}
