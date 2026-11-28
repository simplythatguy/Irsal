import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isStudioLocation,
  studioLoginPath,
  formatPageTitle,
  studioDocumentTitle,
  SITE_TITLE_DEFAULT,
  studioBootView,
  studioResumeHref,
} from '../lib/home-route.ts';

test('Studio deep links retain their editor and legacy destination aliases', () => {
  for (const [hash, page] of [
    ['#publish/design-id?view=activity', 'publish', 'activity'],
    ['#write/design-id?view=compose&step=3', 'publish', 'compose'],
    ['#inbox?account=owned&conversation=thread', 'inbox', 'thread'],
    ['#campaigns/project-id', 'campaigns', 'project'],
    ['#design/poster-id', 'editor', 'editor'],
    ['#design', 'new', 'new'],
    ['#analytics/calendar?day=2026-09-27', 'publishing', 'calendar'],
    ['#settings/security', 'settings', 'security'],
  ]) {
    assert.equal(studioBootView(hash), page, hash);
  }
});

test('public section anchors stay on the landing page while every existing studio deep link opens the authenticated entry', () => {
  for (const hash of [
    '',
    '#top',
    '#work',
    '#intro',
    '#about',
    '#contact',
    '#feature-creative',
    '#how-it-works',
    '#feature-formats',
    '#feature-captions',
    '#feature-publishing',
    '#feature-registrations',
    '#feature-insights',
    '#results',
    '#designs',
    '#studio-examples',
  ]) {
    assert.equal(isStudioLocation(hash), false, hash);
  }
  for (const hash of [
    '#studio',
    '#overview',
    '#publishing/activity?filter=attention&post=receipt',
    '#inbox?account=sandbox&conversation=test',
    '#audience/sequences?account=owned',
    '#design',
    '#design/saved-poster',
    '#write/saved-poster',
    '#publish/saved-poster',
    '#campaigns',
    '#campaigns/folder',
    '#accounts',
    '#settings',
    '#analytics',
  ]) {
    assert.equal(isStudioLocation(hash), true, hash);
  }
});

test('authentication returns, pending MFA and account-closure feedback reach StudioAccess', () => {
  for (const error of [undefined, 'access_denied', 'sign_in_failed']) {
    const redirect = new URL(
      studioLoginPath(error),
      'https://staging.irsal.ai',
    );
    assert.equal(redirect.origin, 'https://staging.irsal.ai');
    assert.equal(redirect.hash, '#studio');
    assert.equal(redirect.searchParams.get('auth_error'), error ?? null);
    assert.equal(isStudioLocation(redirect.hash, redirect.search), true);
  }
  assert.equal(isStudioLocation('', '?auth_error=access_denied'), true);
  assert.equal(isStudioLocation('', '?account=closed'), true);
  assert.equal(isStudioLocation('', '?utm_source=event'), false);
});

test('browser tab titles format stylishly with middle dots and no em dashes', () => {
  assert.equal(SITE_TITLE_DEFAULT, 'Irsal \u00b7 Event workspace');
  assert.equal(SITE_TITLE_DEFAULT.includes('\u2014'), false);
  assert.equal(SITE_TITLE_DEFAULT.includes('—'), false);

  assert.equal(formatPageTitle(), 'Irsal \u00b7 Event workspace');
  assert.equal(formatPageTitle(''), 'Irsal \u00b7 Event workspace');
  assert.equal(
    formatPageTitle('Start a Campaign'),
    'Start a Campaign \u00b7 Irsal',
  );
  assert.equal(formatPageTitle('Sign In'), 'Sign In \u00b7 Irsal');

  // Studio tabs
  assert.equal(studioDocumentTitle('chat'), 'Chat \u00b7 Irsal');
  assert.equal(
    studioDocumentTitle('design', 'Untitled event'),
    'Poster \u00b7 Irsal',
  );
  assert.equal(studioDocumentTitle('design'), 'Poster \u00b7 Irsal');
  assert.equal(
    studioDocumentTitle('design', 'Untitled design'),
    'Poster \u00b7 Irsal',
  );
  assert.equal(
    studioDocumentTitle('design', 'Summer Solstice'),
    'Summer Solstice \u00b7 Irsal',
  );
  assert.equal(studioDocumentTitle('publish'), 'Share \u00b7 Irsal');
  assert.equal(studioDocumentTitle('write'), 'Share \u00b7 Irsal');
  assert.equal(studioDocumentTitle('campaigns'), 'Organizations \u00b7 Irsal');
  assert.equal(
    studioDocumentTitle('accounts'),
    'Connected Accounts \u00b7 Irsal',
  );
  assert.equal(studioDocumentTitle('settings'), 'Settings \u00b7 Irsal');
  assert.equal(studioDocumentTitle('analytics'), 'Monitoring \u00b7 Irsal');
  assert.equal(studioDocumentTitle('unknown'), 'Studio \u00b7 Irsal');

  const allTitles = [
    SITE_TITLE_DEFAULT,
    formatPageTitle('Start a Campaign'),
    formatPageTitle('Sign In'),
    studioDocumentTitle('design'),
    studioDocumentTitle('design', 'Summer Solstice'),
    studioDocumentTitle('publish'),
    studioDocumentTitle('campaigns'),
    studioDocumentTitle('accounts'),
    studioDocumentTitle('settings'),
    studioDocumentTitle('analytics'),
  ];
  for (const title of allTitles) {
    assert.equal(
      title.includes('—'),
      false,
      `Title contains em dash: ${title}`,
    );
    assert.equal(
      title.includes('\u2014'),
      false,
      `Title contains unicode em dash: ${title}`,
    );
    assert.equal(
      title.includes('\u00b7'),
      true,
      `Title should contain stylish middle dot: ${title}`,
    );
  }
});

test('Studio resumes exact event/tab context and rejects deleted or archived destinations', () => {
  const events = [
    { id: 'active' },
    { id: 'settled' },
    { id: 'archived', archived: true },
  ];
  const current = { id: 'active', revision: 2 };
  for (const href of [
    '#design/active',
    '#publish/settled?step=review',
    '#analytics/comments?event=active&account=one&post=receipt',
    '#settings/appearance',
    '#event/active/manage/posts?post=receipt',
    '#inbox?view=contacts',
  ]) {
    assert.equal(studioResumeHref(href, events, current), href);
  }
  for (const href of [
    '#design/deleted',
    '#publish/archived',
    '#analytics/posts?event=archived',
    '#overview',
    '#studio',
    '#events',
    '#event/archived/guests',
    '#unknown',
    'https://example.com',
  ]) {
    assert.equal(studioResumeHref(href, events, current), '#event/active');
  }
  assert.equal(
    studioResumeHref('#event/draft-id', events, { id: 'draft-id', revision: 0 }),
    '#event/draft-id',
  );
  assert.equal(
    studioResumeHref('#design/deleted', events, { id: 'deleted', revision: 1 }),
    '#events',
  );
});
