/* Opt-in, local UI-only session. This grants no server access. All API calls
 * not handled by subsequent in-memory fixtures fail closed in this document.
 * Install before studio-ui-browser.js, then reload to remove every fixture. */
(() => {
  if (!['localhost', '127.0.0.1'].includes(location.hostname) || location.hash)
    throw Error('Install the UI-only session on the local public root.');
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const url = new URL(
      typeof input === 'string' ? input : input.url,
      location.origin,
    );
    const method =
      init.method ?? (input instanceof Request ? input.method : 'GET');
    if (url.origin !== location.origin)
      return Promise.reject(
        Error('External requests blocked by the UI fixture.'),
      );
    if (url.pathname === '/api/auth/session' && method === 'GET')
      return Promise.resolve(
        Response.json({
          user: {
            id: 'fixture-only',
            email: 'fixture@example.test',
            workosId: 'fixture-only',
          },
        }),
      );
    if (url.pathname === '/api/auth/profile' && method === 'GET')
      return Promise.resolve(
        Response.json({
          firstName: 'Taylor',
          email: 'fixture@example.test',
          mfaEnabled: false,
          avatarUrl: null,
        }),
      );
    if (url.pathname.startsWith('/api/'))
      return Promise.resolve(
        Response.json(
          { error: 'Unmocked API blocked by the UI fixture.' },
          { status: 503 },
        ),
      );
    return realFetch(input, init);
  };
})();
