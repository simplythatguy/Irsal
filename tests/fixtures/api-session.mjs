import { readFileSync } from 'node:fs';

// Real WorkOS sessions, supplied only to an isolated test server. Never place
// credentials in tracked files or add an authentication bypass to the app.
export const testCookie = process.env.IRSAL_TEST_COOKIE_FILE
  ? readFileSync(process.env.IRSAL_TEST_COOKIE_FILE, 'utf8').trim()
  : (process.env.IRSAL_TEST_COOKIE ?? '');
export const teamCookie = process.env.IRSAL_TEST_TEAM_COOKIE_FILE
  ? readFileSync(process.env.IRSAL_TEST_TEAM_COOKIE_FILE, 'utf8').trim()
  : (process.env.IRSAL_TEST_TEAM_COOKIE ?? '');
export const ownerEmail = process.env.IRSAL_TEST_OWNER_EMAIL ?? '';
