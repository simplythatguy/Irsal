import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { checkPage } from 'lintapple';
import AxeBuilder from '@axe-core/playwright';
import { eventId, installStudio, screen } from './fixture.mjs';
import { prepareShareMedia } from './studio-share-fixture.mjs';
import { measureStudioPlaceholders } from './studio-placeholder-contrast.mjs';
import { studioUiEvidence, studioUiPolicy } from './studio-ui-policy.mjs';

async function setup(page) {
  await installStudio(page);
  await prepareShareMedia(page);
  await page.evaluate(await readFile(new URL('../fixtures/organizer-ui-browser.js', import.meta.url), 'utf8'));
  await page.evaluate(() => {
    window.__eventQA.savedPins.push({
      id: '10000000-0000-4000-8000-000000000080',
      organizationId: '10000000-0000-4000-8000-000000000001',
      teamId: null, label: 'Garden Hall',
      address: { label: 'Garden Hall, Edmonton', lat: 53.54, lng: -113.49 },
      lat: 53.54, lng: -113.49, revision: 1, updatedAt: new Date().toISOString(),
    });
    const registration = window.__operationsQA.registrations.get('10000000-0000-4000-8000-000000000010');
    registration.slug = 'fixture-long-table';
  });
}

async function measurePhoneFormTargets(page) {
  // Lint Apple 0.1.20's own size loop only includes buttons. Measure native
  // fields and actual checkbox/radio labels separately, retaining hidden states.
  return page.locator('input:not([type="hidden"]):not([type="file"]):not([type="range"]):not([type="color"]):not([type="button"]):not([type="submit"]):not([type="reset"]), textarea, select, [role="combobox"], [role="checkbox"], [role="radio"]').evaluateAll((fields) => fields.map((field) => {
    const isCheck = field.matches('input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="radio"]');
    const labels = [...(field.labels ?? [])];
    if (field.id) for (const label of document.querySelectorAll('label[for]')) if (label.htmlFor === field.id && !labels.includes(label)) labels.push(label);
    // Base UI renders a visible span and its native labelled input as siblings.
    // The proxy is inactive itself, but its actual label activates this control.
    const nativeProxy = isCheck && field.matches('[role="checkbox"], [role="radio"]') ? [field.previousElementSibling, field.nextElementSibling].find((node) => node?.matches('input[type="checkbox"], input[type="radio"]')) : null;
    if (nativeProxy) for (const label of nativeProxy.labels ?? []) if (!labels.includes(label)) labels.push(label);
    const enclosingLabel = field.closest('label');
    if (enclosingLabel && !labels.includes(enclosingLabel)) labels.push(enclosingLabel);
    const visibleLabels = labels.filter((label) => label.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    const searchFrame = field.closest('label.event-search-field');
    const target = isCheck && visibleLabels.length ? visibleLabels.sort((a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height)[0] : searchFrame?.control === field ? searchFrame : field;
    const bounds = target.getBoundingClientRect();
    const sample = {
      id: field.id || null, tag: field.tagName.toLowerCase(), role: field.getAttribute('role'),
      label: field.getAttribute('aria-label') || labels.map((label) => label.textContent.trim()).join(' '),
      className: field.getAttribute('class'), width: bounds.width, height: bounds.height, minimum: 44,
      hitbox: { tag: target.tagName.toLowerCase(), className: target.getAttribute('class'), association: target === field ? 'control' : nativeProxy && target.control === nativeProxy ? 'native-proxy-label' : target.htmlFor === field.id ? 'associated-label' : 'enclosing-label', ...(nativeProxy ? { nativeProxyId: nativeProxy.id } : {}) },
    };
    if (field.closest('[aria-hidden="true"], [inert]') || target.closest('[aria-hidden="true"], [inert]')) return { ...sample, status: 'inactive', reason: 'Inactive modal background or aria-hidden native proxy.' };
    if (!target.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || bounds.bottom <= 0 || bounds.top >= innerHeight || bounds.right <= 0 || bounds.left >= innerWidth) return { ...sample, status: 'inactive', reason: 'Not visible in the current viewport.' };
    if (field.matches('.editable-title-input, .ep-title-edit > textarea')) return { ...sample, status: 'inactive', reason: 'The documented inline title editor preserves existing title geometry.' };
    return { ...sample, status: 'measured' };
  }));
}

async function audit(page, state, width, theme, reports) {
  await expect(page.locator('[data-loading-spinner]:visible'), `${state} must finish loading before it is counted or captured.`).toHaveCount(0);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const report = await checkPage(page, studioUiPolicy(width));
  const placeholderContrast = await measureStudioPlaceholders(page);
  const phoneFormTargets = width <= 640 ? await measurePhoneFormTargets(page) : [];
  const readOrganizationLayout = () => page.locator('.organization-manager-dialog > .event-management-body').evaluateAll((bodies) => bodies.map((body) => {
    const bounds = body.getBoundingClientRect();
    return {
      scrollLeft: body.scrollLeft, clientWidth: body.clientWidth, scrollWidth: body.scrollWidth,
      tabs: [...body.querySelectorAll('[data-slot="tabs-list"]')].map((tabs) => ({ scrollLeft: tabs.scrollLeft, clientWidth: tabs.clientWidth, scrollWidth: tabs.scrollWidth })),
      leftClippedSections: [...body.querySelectorAll('.event-management-toolbar, .event-management-form, .event-management-section')].filter((section) => section.checkVisibility() && section.getBoundingClientRect().left < bounds.left - 1).map((section) => ({ className: section.getAttribute('class'), left: section.getBoundingClientRect().left, bodyLeft: bounds.left })),
    };
  }));
  const organizationLayout = { before: await readOrganizationLayout() };
  const details = await page.evaluate((findings) => findings.map((finding) => {
    const element = document.querySelector(finding.selector);
    let measurementReview;
    let ellipsisReviewCandidate;
    if (element && finding.rule === 'content-clipping' && element.matches('.studio-date-popup .rdp-root [role="status"][aria-live="polite"]')) {
      const style = getComputedStyle(element);
      if (style.position === 'absolute' && style.width === '1px' && style.height === '1px' && style.overflow === 'hidden' && style.getPropertyValue('clip') === 'rect(0px, 0px, 0px, 0px)') measurementReview = {
        classification: 'verified-screen-reader-region',
        reason: 'React DayPicker intentionally clips this one-pixel live region so assistive technology announces the current month. The visible month/year controls and calendar cells retain all clipping checks.',
      };
    }
    if (element && finding.rule === 'content-clipping' && element.matches('[data-slot="select-value"]')) {
      const style = getComputedStyle(element);
      const trigger = element.closest('[role="combobox"]');
      if (style.overflowX === 'hidden' && style.textOverflow === 'ellipsis' && trigger?.id && trigger.getAttribute('aria-label')?.trim()) ellipsisReviewCandidate = { triggerId: trigger.id, value: element.textContent.trim() };
    }
    const portal = element?.closest('.event-poster-chooser, .studio-date-popup, .export-popover, .canvas-ratio-popover, [data-slot="popover-content"][aria-label="Delivery statuses"], .studio-saved-pins, [data-slot="tooltip-content"], [data-slot="dropdown-menu-content"], [data-slot="select-content"]');
    if (element && portal && finding.rule === 'content-clipping' && finding.relatedSelector === 'html > body:nth-of-type(1)') {
      const range = document.createRange();
      range.selectNodeContents(element);
      const rects = [...range.getClientRects()];
      const bounds = portal.getBoundingClientRect();
      let localScroll = false;
      for (let node = element; node && portal.contains(node); node = node.parentElement) {
        const style = getComputedStyle(node);
        if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) localScroll = true;
      }
      if (document.body.clientHeight === 0 && bounds.left >= -1 && bounds.top >= -1 && bounds.right <= innerWidth + 1 && bounds.bottom <= innerHeight + 1 && (localScroll || rects.length && rects.every((r) => r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1))) measurementReview = {
        classification: 'checker-limitation',
        reason: 'Lint Apple 0.1.20 treats the zero-height body as the clipping edge for this fixed-shell portal. Inspected screenshots show the portal inside the viewport. This classification requires the popup bounds to fit and its text to fit or use its own local scroller; all other clipping and viewport checks remain failures.',
      };
    }
    if (element && finding.status === 'unresolved' && finding.rule === 'control-state' && finding.sourceRule === 'aria-valid-attr-value' && element.getAttribute('aria-expanded') === 'true' && ['dialog', 'listbox'].includes(element.getAttribute('aria-haspopup'))) {
      const ids = (element.getAttribute('aria-controls') ?? '').split(/\s+/).filter(Boolean);
      if (ids.length && ids.every((id) => document.querySelectorAll('#' + CSS.escape(id)).length === 1 && document.getElementById(id).getAttribute('role') === element.getAttribute('aria-haspopup'))) measurementReview = {
        classification: 'checker-limitation',
        reason: 'The checker cannot resolve this expanded Base UI popup reference. The exact controlled ID is unique and its role matches the trigger; the separate ARIA-reference rule still rejects missing IDs.',
      };
    }
    if (element && finding.rule === 'control-gap' && Number.parseFloat(finding.actual) >= 0 && element.matches('.event-essentials > button, .event-cost-row, .event-post-row, .inbox-conversation, .create-event-row')) measurementReview = {
      classification: 'documented-layout',
      reason: 'The Studio contract uses contiguous operational list/table rows. Each row has a separate hitbox; negative overlaps remain failures.',
    };
    return {
      ...finding,
      ...(measurementReview ? { measurementReview } : {}),
      ...(ellipsisReviewCandidate ? { ellipsisReviewCandidate } : {}),
      element: element ? {
        tag: element.tagName.toLowerCase(),
        className: element.getAttribute('class'),
        role: element.getAttribute('role'),
        label: element.getAttribute('aria-label'),
        text: element.textContent.trim().slice(0, 160),
        html: element.outerHTML.slice(0, 700),
        slot: element.getAttribute('data-slot'),
        size: element.getAttribute('data-size'),
        blockedByModal: !!element.closest('[aria-hidden="true"]') && ![...document.querySelectorAll('[data-slot="dialog-content"][role="dialog"], [data-slot="alert-dialog-content"][role="alertdialog"], [data-slot="sheet-content"][role="dialog"]')].at(-1)?.contains(element),
      } : null,
    };
  }), report.findings);
  if (width === 390 || width === 1440) {
    await mkdir(studioUiEvidence + '/screenshots', { recursive: true });
    await page.screenshot({ path: `${studioUiEvidence}/screenshots/${state}-${width}-${theme}.png` });
  }
  for (const finding of details.filter((finding) => finding.ellipsisReviewCandidate)) {
    const candidate = finding.ellipsisReviewCandidate;
    const trigger = page.locator(`[role="combobox"][id=${JSON.stringify(candidate.triggerId)}]`);
    try {
      await expect(trigger).toHaveAccessibleName(/\S/);
      await trigger.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('option', { name: candidate.value, exact: true })).toBeVisible();
      finding.measurementReview = {
        classification: 'verified-select-ellipsis',
        reason: 'This exact select-value uses overflow:hidden and text-overflow:ellipsis. Its trigger is programmatically named, and keyboard opening exposes the complete selected value as a visible named option.',
      };
    } catch (error) {
      finding.ellipsisReview = { error: error.message };
    } finally {
      await page.keyboard.press('Escape');
    }
  }
  const originalFocus = await page.evaluateHandle(() => document.activeElement);
  try {
    const tooltipFindings = details.filter((finding) => finding.rule === 'icon-button-tooltip' && finding.status === 'failed');
    if (tooltipFindings.length) {
      await page.keyboard.press('Tab');
      // Let the modal focus guard complete its redirect before selecting a target.
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    }
    for (const finding of tooltipFindings) {
      if (finding.element?.blockedByModal) continue;
      const control = page.locator(finding.selector);
      if (!(await control.isVisible().catch(() => false))) continue;
      await control.focus();
      await expect(control).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.keyboard.press('Tab');
      await expect(control).toBeFocused();
      const readLinkedTooltip = () => control.evaluate((element) => {
        const ids = `${element.getAttribute('aria-describedby') ?? ''} ${element.getAttribute('data-ui-tooltip') ?? ''}`.trim().split(/\s+/).filter(Boolean);
        const tooltip = ids.map((id) => document.getElementById(id)).find((node) => {
          if (node?.getAttribute('role') !== 'tooltip' || !node.textContent.trim() || !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
          for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
            const style = getComputedStyle(ancestor);
            if (style.display === 'none' || ['hidden', 'collapse'].includes(style.visibility) || Number(style.opacity) <= 0) return false;
          }
          const bounds = node.getBoundingClientRect();
          return bounds.width > 0 && bounds.height > 0 && bounds.bottom > 0 && bounds.top < innerHeight && bounds.right > 0 && bounds.left < innerWidth;
        });
        return tooltip?.textContent.trim() ?? '';
      });
      let linked = '';
      try {
        await expect.poll(async () => {
          linked = await readLinkedTooltip();
          return linked;
        }, { timeout: 1500, intervals: [30, 80, 160] }).not.toBe('');
      } catch {
        finding.focusTooltipReview = { error: 'No visible linked tooltip after keyboard focus within 1500ms.' };
      }
      if (!linked) continue;
      await expect(control).toHaveAccessibleName(/\S/);
      finding.measurementReview = {
        classification: 'verified-focus-tooltip',
        reason: `The linked tooltip is mounted on keyboard focus and reads ${JSON.stringify(linked)}. The control has a nonempty accessible name. Lint Apple's resting-state check runs before this lazy tooltip exists.`,
      };
    }
  } finally {
    await originalFocus.evaluate((element) => element?.focus?.()).catch(() => {});
    await originalFocus.dispose();
  }
  let modalFocusVerified = false;
  let modalFocusCheck = null;
  const modal = page.locator('[data-slot="dialog-content"][role="dialog"], [data-slot="alert-dialog-content"][role="alertdialog"], [data-slot="sheet-content"][role="dialog"]').last();
  if (await modal.isVisible().catch(() => false)) {
    const originalFocus = await page.evaluateHandle(() => document.activeElement);
    try {
      modalFocusVerified = true;
      const targetCount = await modal.evaluate((element) => [...element.querySelectorAll('button:not(:disabled), input:not(:disabled):not([type="hidden"]), textarea:not(:disabled), select:not(:disabled), a[href], summary, [tabindex]')].filter((target) => target.tabIndex >= 0 && target.getClientRects().length && !target.closest('[aria-hidden="true"], [inert]')).length);
      const steps = Math.min(100, targetCount + 2);
      modalFocusCheck = { targetCount, stepsPerDirection: steps, firstEscape: null };
      for (const key of [...Array(steps).fill('Tab'), ...Array(steps).fill('Shift+Tab')]) {
        await page.keyboard.press(key);
        const containsFocus = () => modal.evaluate((element) => {
          if (element.contains(document.activeElement)) return true;
          return [...element.querySelectorAll('[aria-controls]')].some((trigger) => (trigger.getAttribute('aria-controls') ?? '').split(/\s+/).some((id) => document.getElementById(id)?.contains(document.activeElement)));
        });
        let contained = await containsFocus();
        if (!contained) {
          const transient = await page.evaluate((key) => ({ key, html: document.activeElement?.outerHTML.slice(0, 1000), label: document.activeElement?.getAttribute('aria-label') }), key);
          await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          contained = await containsFocus();
          transient.restoredAfterFrame = contained;
          if (!contained) {
            modalFocusVerified = false;
            if (!modalFocusCheck.firstEscape) modalFocusCheck.firstEscape = transient;
          } else if (!modalFocusCheck.firstTransient) modalFocusCheck.firstTransient = transient;
        }
      }
    } finally {
      await originalFocus.evaluate((element) => element?.focus?.()).catch(() => {});
      await originalFocus.dispose();
    }
  }
  if (modalFocusVerified) for (const finding of details) {
    if (finding.element?.blockedByModal && (finding.rule === 'icon-button-tooltip' || finding.rule === 'keyboard-operation' && finding.status === 'unresolved')) finding.measurementReview = {
      classification: 'verified-modal-background',
      reason: 'Base UI hides this actual aria-hidden background while a native modal is open. Forward and reverse Tab traversals covered the visible target count plus two wrap steps, bounded at 100, and stayed inside the modal or its exact controlled popup. Controls inside the modal and failed keyboard findings remain actionable.',
    };
  }
  organizationLayout.afterKeyboard = await readOrganizationLayout();
  if (state === 'team-deletion-confirmation') {
    await page.keyboard.press('Escape');
    await expect(page.locator('.event-settings')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Teams', exact: true })).toBeVisible();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    organizationLayout.afterNestedDismissal = await readOrganizationLayout();
  }
  const entry = { state, width, theme, url: page.url(), placeholderContrast, phoneFormTargets, organizationLayout, modalFocusVerified, modalFocusCheck, report: { ...report, findings: details } };
  reports.push(entry);
  await mkdir(studioUiEvidence + '/raw', { recursive: true });
  await writeFile(`${studioUiEvidence}/raw/${state}-${width}-${theme}.json`, JSON.stringify(entry, null, 2));
}

async function enter(page, hash, ready) {
  await screen(page, hash);
  await expect(page.locator(ready).first()).toBeVisible();
  await expect(page.locator('[role="dialog"], [role="alertdialog"]')).toHaveCount(0);
  await page.waitForTimeout(180);
}

async function summarize(reports, width, theme, prefix = '') {
  const findings = reports.flatMap(({ state, report }) => report.findings.map((finding) => ({ state, ...finding })));
  const byRule = {};
  const byState = {};
  const bySelector = {};
  for (const finding of findings) {
    byRule[finding.rule] = (byRule[finding.rule] ?? 0) + 1;
    byState[finding.state] ??= {};
    byState[finding.state][finding.rule] = (byState[finding.state][finding.rule] ?? 0) + 1;
    const key = `${finding.rule} | ${finding.selector}`;
    bySelector[key] ??= { rule: finding.rule, selector: finding.selector, count: 0, states: [], actual: finding.actual, text: finding.element?.text ?? null };
    bySelector[key].count++;
    if (!bySelector[key].states.includes(finding.state)) bySelector[key].states.push(finding.state);
  }
  const counts = {
    raw: findings.length,
    actionable: findings.filter(actionable).length,
    reviewed: findings.filter((finding) => finding.measurementReview).length,
    unresolvedContrast: findings.filter((finding) => finding.rule === 'text-contrast' && finding.status === 'unresolved').length,
    suppressed: reports.reduce((count, { report }) => count + report.suppressed.length, 0),
  };
  const placeholderSamples = reports.flatMap(({ state, placeholderContrast }) => placeholderContrast.map((sample) => ({ state, ...sample })));
  const measured = placeholderSamples.filter((sample) => sample.status === 'measured');
  const inactiveReasons = {};
  for (const sample of placeholderSamples.filter((sample) => sample.status === 'inactive')) inactiveReasons[sample.reason] = (inactiveReasons[sample.reason] ?? 0) + 1;
  const placeholderContrast = {
    total: placeholderSamples.length,
    measured: measured.length,
    inactive: placeholderSamples.filter((sample) => sample.status === 'inactive').length,
    unsupported: placeholderSamples.filter((sample) => sample.status === 'unsupported').length,
    belowRequiredRatio: measured.filter((sample) => sample.ratio < sample.requiredRatio).length,
    minimumRatio: measured.length ? Math.min(...measured.map((sample) => sample.ratio)) : null,
    inactiveReasons,
    samples: placeholderSamples,
  };
  const phoneFormTargets = reports.flatMap(({ state, phoneFormTargets }) => phoneFormTargets.map((sample) => ({ state, ...sample })));
  const modalFocusFailures = reports.filter((entry) => entry.modalFocusCheck && !entry.modalFocusVerified).map(({ state, modalFocusCheck }) => ({ state, ...modalFocusCheck }));
  const organizationLayoutFailures = reports.flatMap(({ state, organizationLayout }) => Object.entries(organizationLayout).flatMap(([phase, bodies]) => bodies.filter((body) => Math.abs(body.scrollLeft) > 1 || body.leftClippedSections.length).map((body) => ({ state, phase, ...body }))));
  const summary = { width, theme, states: reports.map((r) => r.state), counts, placeholderContrast, phoneFormTargets, modalFocusFailures, organizationLayoutFailures, byRule, byState, bySelector, findings };
  await writeFile(`${studioUiEvidence}/summary-${prefix}${width}-${theme}.json`, JSON.stringify(summary, null, 2));
  return summary;
}

function actionable(finding) {
  const knownPlaceholderLimitation = finding.status === 'unresolved' && finding.rule === 'text-contrast' && finding.actual === 'contrast could not be measured: placeholder background needs review';
  return !finding.measurementReview && !knownPlaceholderLimitation;
}

function placeholderFailures(reports) {
  return reports.flatMap(({ state, placeholderContrast }) => placeholderContrast.filter((sample) => sample.status === 'unsupported' || sample.status === 'measured' && sample.ratio < sample.requiredRatio).map((sample) => ({ state, ...sample })));
}

function assertInteractionMeasurements(reports, receipt) {
  const escapedModals = reports.filter((entry) => entry.modalFocusCheck && !entry.modalFocusVerified);
  expect(escapedModals.length, `Modal keyboard focus escaped. See ${receipt}`).toBe(0);
  const smallPhoneFields = reports.flatMap(({ phoneFormTargets }) => phoneFormTargets.filter((sample) => sample.status === 'measured' && (sample.width + 0.1 < sample.minimum || sample.height + 0.1 < sample.minimum)));
  expect(smallPhoneFields.length, `Phone form controls are smaller than 44px. See ${receipt}`).toBe(0);
  const shiftedOrganizationBodies = reports.flatMap(({ organizationLayout }) => Object.values(organizationLayout).flatMap((bodies) => bodies.filter((body) => Math.abs(body.scrollLeft) > 1 || body.leftClippedSections.length)));
  expect(shiftedOrganizationBodies.length, `Organization content shifted left when its tabs were focused. See ${receipt}`).toBe(0);
}

for (const width of [320, 390, 768, 1440]) for (const theme of ['light', 'dark']) {
  test(`Studio editors and dialogs rendered Lint Apple audit at ${width}px ${theme}`, async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height: 844 });
    page.setDefaultTimeout(5_000);
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await setup(page);
    await page.evaluate(async () => {
      const fallback = window.fetch.bind(window);
      const { organizerProfileSchema } = await import('/lib/event-discovery.ts');
      window.__lintappleQA = { authWrites: [] };
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === 'string' ? input : input.url, location.origin);
        if (url.pathname === '/api/maps/config') return Response.json({ available: true });
        if (url.pathname.startsWith('/api/auth/profile/') && init.method === 'POST') {
          const body = JSON.parse(init.body ?? '{}');
          window.__lintappleQA.authWrites.push({ path: url.pathname, body });
          if (url.pathname.endsWith('/mfa')) return Response.json({ qrCode: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="100" height="100"%3E%3Crect width="100" height="100" fill="black"/%3E%3C/svg%3E', secret: 'SYNTHETIC-TEST-SECRET' });
          return Response.json({});
        }
        if (/^\/api\/organizers\/[^/]+\/payments$/.test(url.pathname)) return Response.json({ organizationId: url.pathname.split('/')[3], configured: false, checkoutEnabled: false, mode: 'test', revision: 0, accountId: null, label: '', state: 'unconnected', chargesEnabled: false, payoutsEnabled: false, detailsSubmitted: false, country: '', currency: 'cad', checkedAt: null });
        if (/^\/api\/organizers\/[^/]+$/.test(url.pathname)) return Response.json({ organizationId: url.pathname.split('/')[3], revision: 0, slug: null, publicSlug: null, updatedAt: null, profile: organizerProfileSchema.parse({ name: 'Northstar', bio: 'A synthetic organizer for local UI audit.', slug: 'northstar-fixture' }) });
        if (/^\/api\/events\/[^/]+\/orders$/.test(url.pathname)) return Response.json({ orders: [], page: 1, hasMore: false });
        if (/^\/api\/campaigns\/[^/]+\/revisions$/.test(url.pathname)) {
          const campaign = window.__eventQA.events.get(url.pathname.split('/')[3]);
          if (!campaign) return Response.json({ error: 'Unknown synthetic event.' }, { status: 404 });
          return Response.json([{ revision: campaign.revision, created_at: campaign.updatedAt, campaign: structuredClone(campaign) }]);
        }
        return fallback(input, init);
      };
    });
    const reports = [];
    const gaps = [];
    const capture = (state) => audit(page, state, width, theme, reports);
    const close = async () => {
      for (let i = 0; i < 4; i++) {
        if (!(await page.locator('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]').count())) break;
        await page.keyboard.press('Escape');
        await page.waitForTimeout(180);
      }
    };
    const run = async (state, action) => {
      try {
        await action();
        await page.waitForTimeout(180);
        await capture(state);
      } catch (error) {
        gaps.push({ state, error: error.message });
      } finally {
        await close();
      }
    };
    const button = (name) => page.getByRole('button', { name, exact: true });
    // Phones show one More, in the header; the poster's options join it there.
    const posterOptions = () => button(width <= 640 ? 'More' : 'Poster options');
    const tab = (name) => page.getByRole('tab', { name, exact: true });
    const popup = () => page.getByRole('dialog').last();
    try {
      for (const [view, add, state] of [['Checklist', 'Add task', 'plan-task-editor'], ['Run of show', 'Add item', 'plan-agenda-editor'], ['Budget', 'Add cost', 'plan-cost-editor']]) {
        await run(state, async () => {
          await enter(page, '#event/' + eventId + '/plan', '.event-plan-page');
          await tab(view).click();
          await button(add).click();
          await expect(popup()).toBeVisible();
        });
      }
      await run('plan-template-editor', async () => {
        await enter(page, '#event/' + eventId + '/plan', '.event-plan-page');
        await tab('Checklist').click();
        // Phones carry Plan's items in the header's one More.
        await button(width <= 640 ? 'More' : 'Plan options').click();
        await page.getByRole('menuitem', { name: 'Add a checklist', exact: true }).click();
        await expect(popup()).toBeVisible();
      });
      await run('plan-task-removal-confirmation', async () => {
        await enter(page, '#event/' + eventId + '/plan', '.event-plan-page');
        await tab('Checklist').click();
        await button('Edit Book venue').click();
        await popup().getByRole('button', { name: 'Remove', exact: true }).click();
        await expect(page.getByRole('alertdialog')).toBeVisible();
      });
      for (const [row, label] of [['details', 'Details'], ['branding', 'Branding'], ['share-accounts', 'Share accounts']]) await run('event-details-' + row, async () => {
        await screen(page, '#event/' + eventId + '/manage/' + row);
        await expect(page.getByRole('region', { name: label, exact: true })).toBeVisible();
      });
      await run('canvas-options-menu', async () => {
        await enter(page, '#design/' + eventId, '.event-canvas-scene');
        await posterOptions().click();
        await expect(page.getByRole('menu')).toBeVisible();
      });
      await run('canvas-export-options', async () => {
        await enter(page, '#design/' + eventId, '.event-canvas-scene');
        await button('Download design').click();
        await expect(page.locator('.export-popover')).toBeVisible();
      });
      await run('event-revision-history', async () => {
        await enter(page, '#design/' + eventId, '.event-canvas-scene');
        await posterOptions().click();
        await page.getByRole('menuitem', { name: 'Version history', exact: true }).click();
        await expect(popup()).toBeVisible();
        await expect(popup().locator('.revision-list > button')).toHaveCount(1);
        await expect(popup().locator('.revision-list > button').first()).toContainText('Revision 1');
        await expect(popup().getByRole('button', { name: 'Refresh history', exact: true })).toBeVisible();
        await expect(popup().getByRole('alert')).toHaveCount(0);
      });
      await run('canvas-size-picker', async () => {
        await enter(page, '#design/' + eventId, '.event-canvas-scene');
        await button('New size').click();
        await expect(popup()).toBeVisible();
      });
      await run('canvas-carousel-groups', async () => {
        await enter(page, '#design/' + eventId, '.event-canvas-scene');
        await posterOptions().click();
        await page.getByRole('menuitem', { name: 'Carousel groups', exact: true }).click();
        await expect(popup()).toBeVisible();
      });
      await run('canvas-removal-confirmation', async () => {
        await enter(page, '#design/' + eventId, '.event-canvas-scene');
        await posterOptions().click();
        await page.getByRole('menuitem', { name: 'Remove poster', exact: true }).click();
        await expect(popup()).toBeVisible();
      });
      await run('canvas-fullscreen', async () => {
        await enter(page, '#design/' + eventId, '.event-canvas-scene');
        await button('View poster full screen').focus();
        await page.keyboard.press('Enter');
        await expect(popup()).toBeVisible();
      });
      await run('guest-editor', async () => {
        await enter(page, '#guests/' + eventId + '?view=guests', '.event-guests-page');
        await button('Add guest').click();
        await expect(popup()).toBeVisible();
      });
      await run('guest-detail-editor', async () => {
        await enter(page, '#guests/' + eventId + '?view=guests', '.event-guests-page');
        await page.getByRole('button', { name: /^Mina Example/ }).click();
        await expect(popup()).toBeVisible();
      });
      await run('event-public-link-editor', async () => {
        await enter(page, '#event/' + eventId + '/manage/page', '.event-manage-tool');
        await page.getByRole('button', { name: /^Short link/ }).click();
        await expect(popup()).toBeVisible();
      });
      await run('guests-orders', async () => {
        await enter(page, '#event/' + eventId + '/manage/orders', '.event-manage-tool');
        await expect(page.getByLabel('Search orders')).toBeVisible();
      });
      await run('ticket-editor', async () => {
        await enter(page, '#event/' + eventId + '/manage/tickets', '.event-manage-tool');
        await button('Add ticket').click();
        await expect(popup()).toBeVisible();
      });
      await run('registration-question-editor', async () => {
        await enter(page, '#event/' + eventId + '/manage/questions', '.event-manage-tool');
        await button('Add question').click();
        await expect(popup()).toBeVisible();
      });
      for (const [section, path] of [['Event page', 'page'], ['Registration', 'tickets?section=registration']]) await run('registration-' + section.toLowerCase().replaceAll(' ', '-'), async () => {
        await enter(page, '#event/' + eventId + '/manage/' + path, '.event-manage-tool');
      });
      await run('public-page-review', async () => {
        await enter(page, '#event/' + eventId + '/manage/page', '.event-manage-tool');
        await button('Review and publish').click();
        await expect(popup()).toBeVisible();
      });
      for (const section of ['Brand', 'Teams', 'Default accounts', 'Public page', 'Payments']) await run('organization-' + section.toLowerCase().replaceAll(' ', '-'), async () => {
        await enter(page, '#settings/organizations/10000000-0000-4000-8000-000000000001', '.event-settings');
        await page.getByRole('link', { name: section, exact: true }).click();
        await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        if (section === 'Public page') await expect(page.getByLabel('Public name', { exact: true })).toBeVisible();
      });
      await run('organization-create', async () => {
        await enter(page, '#settings/organizations', '.event-settings');
        await page.getByRole('button', { name: 'New organization', exact: true }).click();
      });
      await run('team-rename', async () => {
        await enter(page, '#settings/organizations/10000000-0000-4000-8000-000000000001/teams', '.event-settings');
        await page.getByRole('button', { name: 'Rename', exact: true }).first().click();
        await expect(page.getByLabel('Team name', { exact: true })).toBeVisible();
      });
      await run('team-deletion-confirmation', async () => {
        await enter(page, '#settings/organizations/10000000-0000-4000-8000-000000000001/teams', '.event-settings');
        await page.getByRole('button', { name: 'Delete Calgary', exact: true }).click();
        await expect(page.getByRole('dialog').last()).toContainText('Delete Calgary?');
      });
      await run('organization-saved-places', async () => {
        await enter(page, '#settings/organizations/10000000-0000-4000-8000-000000000001', '.event-settings');
        await page.getByRole('link', { name: 'Saved places', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Saved places', exact: true })).toBeVisible();
      });
      for (const deleting of [false, true]) await run(deleting ? 'saved-pin-deletion-confirmation' : 'saved-pin-editor', async () => {
        await enter(page, '#settings/organizations/10000000-0000-4000-8000-000000000001', '.event-settings');
        await page.getByRole('link', { name: 'Saved places', exact: true }).click();
        await button('Saved pins').click();
        await button('Edit saved pin Garden Hall').click();
        await expect(page.getByRole('dialog', { name: 'Edit saved pin', exact: true })).toBeVisible();
        if (deleting) await popup().getByRole('button', { name: 'Delete pin', exact: true }).click();
      });
      for (const [label, state] of [['Change email', 'security-email-intro'], ['Set up two-factor authentication', 'security-mfa-intro'], ['Delete account', 'security-deletion-intro']]) await run(state, async () => {
        await enter(page, '#settings/account', '.event-settings');
        await button(label).click();
        await expect(popup()).toBeVisible();
      });
      await run('security-email-verification', async () => {
        await enter(page, '#settings/account', '.event-settings');
        await button('Change email').click();
        await popup().getByLabel('New email address').fill('synthetic-new@example.test');
        await popup().getByRole('button', { name: 'Continue', exact: true }).click();
        await expect(popup().getByLabel('Email verification code')).toBeVisible();
      });
      await run('security-mfa-enrollment', async () => {
        await enter(page, '#settings/account', '.event-settings');
        await button('Set up two-factor authentication').click();
        await popup().getByRole('button', { name: 'Continue', exact: true }).click();
        await popup().getByLabel('Email verification code').fill('123456');
        await popup().getByRole('button', { name: 'Continue', exact: true }).click();
        await expect(popup().getByLabel('Authenticator code')).toBeVisible();
        await popup().getByText('Can’t scan the code?', { exact: true }).click();
      });
      await run('security-deletion-confirmation', async () => {
        await enter(page, '#settings/account', '.event-settings');
        await button('Delete account').click();
        await popup().getByRole('button', { name: 'Continue', exact: true }).click();
        await popup().getByLabel('Email verification code').fill('123456');
        await popup().getByRole('button', { name: 'Continue', exact: true }).click();
        await expect(popup().getByLabel('Type DELETE to confirm')).toBeVisible();
      });
      await run('profile-photo-crop', async () => {
        await enter(page, '#settings/account', '.event-settings');
        const photo = await page.evaluate(() => {
          const canvas = document.createElement('canvas');
          canvas.width = 300;
          canvas.height = 300;
          const context = canvas.getContext('2d');
          context.fillStyle = '#9c734d';
          context.fillRect(0, 0, 300, 300);
          return canvas.toDataURL('image/png').split(',')[1];
        });
        await page.getByLabel('Upload profile photo').setInputFiles({ name: 'synthetic-profile.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') });
        await expect(popup()).toBeVisible();
      });
      await run('monitoring-inbox-thread', async () => {
        await enter(page, '#inbox?view=messages', '.studio-inbox');
        await expect(page.locator('.inbox-conversation').first()).toBeVisible();
        await page.locator('.inbox-conversation').first().click();
        await expect(page.locator('.inbox-thread')).toBeVisible();
      });
      await run('monitoring-contact-editor', async () => {
        await enter(page, '#inbox?view=contacts', '.studio-inbox');
        await button('New contact').click();
        await expect(popup()).toBeVisible();
      });
      await enter(page, '#publish/' + eventId, '.share-review-page');
      // Share discovers exactly the eight platforms, with no ninth connect circle.
      await expect(button('Connect another account')).toHaveCount(0);
      await button('Select Instagram account Northstar · Edmonton').click();
      await button('Continue').click();
      await button('Continue').click();
      await expect(button('Schedule this post')).toBeEnabled();
      for (const [label, state] of [['Replace poster', 'share-poster-chooser'], ['Schedule this post', 'share-schedule']]) await run(state, async () => {
        await button(label).click();
        await expect(popup()).toBeVisible();
      });
      await run('share-schedule-calendar', async () => {
        await button('Schedule this post').click();
        await popup().getByRole('button', { name: 'Publish at', exact: true }).click();
        await expect(page.locator('.studio-date-popup')).toBeVisible();
      });
      await run('share-time-zone-options', async () => {
        await button('Schedule this post').click();
        await popup().getByRole('combobox', { name: 'Time zone', exact: true }).click();
        await expect(page.getByRole('listbox')).toBeVisible();
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        await writeFile(`${studioUiEvidence}/select-axe-${width}-${theme}.json`, JSON.stringify(axe, null, 2));
        const unnamed = axe.violations.filter((violation) => violation.id === 'aria-input-field-name');
        expect(unnamed).toEqual([]);
      });
      await run('share-audio-picker', async () => {
        // Above 640px Share's own Back returns one step. On phones the header's Back is the only
        // Back, and from a later step it returns Share to its first step.
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
        const back = width <= 640 ? page.getByRole('link', { name: 'Back', exact: true }) : button('Back');
        await expect(back).toBeVisible();
        await expect(back).toHaveCSS('min-height', '44px');
        await back.click();
        if (width > 640) await back.click();
        await expect(page.getByRole('heading', { name: 'Where should this go?' })).toBeVisible();
        if (width <= 640) await expect(button('Back to event')).toBeHidden();
        await button('Select Instagram account Northstar · Edmonton').click();
        await button('Select TikTok account Northstar · tiktok').click();
        await button('Continue').click();
        await button('Continue').click();
        await tab('Audio').click();
        await expect(page.getByLabel('Search music', { exact: true })).toBeVisible();
      });
    } finally {
      const summary = await summarize(reports, width, theme, 'dialogs-');
      summary.coverageGaps = gaps;
      await writeFile(`${studioUiEvidence}/summary-dialogs-${width}-${theme}.json`, JSON.stringify(summary, null, 2));
      await testInfo.attach('all-editor-findings', { body: JSON.stringify(summary, null, 2), contentType: 'application/json' });
    }
    expect(gaps, 'Every listed editor state must render before it is audited.').toEqual([]);
    const failures = reports.flatMap(({ report }) => report.findings.filter(actionable));
    expect(failures.length, `Resolved editor findings remain. See ${studioUiEvidence}/summary-dialogs-${width}-${theme}.json`).toBe(0);
    expect(placeholderFailures(reports).length, `Placeholder contrast is unsupported or below 4.5. See ${studioUiEvidence}/summary-dialogs-${width}-${theme}.json`).toBe(0);
    assertInteractionMeasurements(reports, `${studioUiEvidence}/summary-dialogs-${width}-${theme}.json`);
  });
}

for (const width of [320, 390, 768, 1440]) for (const theme of ['light', 'dark']) {
  test(`complete Studio rendered Lint Apple audit at ${width}px ${theme}`, async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height: 844 });
    page.setDefaultTimeout(5_000);
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await setup(page);
    const reports = [];
    const capture = (state) => audit(page, state, width, theme, reports);
    try {
      await enter(page, '#events', '.studio-home');
      await capture('overview');
      await screen(page, '#events?create=1');
      const create = page.getByRole('dialog', { name: 'New event', exact: true });
      await expect(create).toBeVisible();
      await page.waitForTimeout(180);
      await capture('create');
      await page.keyboard.press('Escape');
      await expect(create).toHaveCount(0);
      await enter(page, '#event/' + eventId, '.ep-host-page');
      await capture('event-page');
      for (const [view, title] of [['message', 'Message'], ['invite', 'Invite']]) {
        await enter(page, '#event/' + eventId + '/' + view, '.event-product');
        await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
        await capture(view);
      }
      await enter(page, '#event/' + eventId + '/plan', '.event-plan-page');
      for (const tab of ['Checklist', 'Run of show', 'Budget', 'Notes']) {
        await page.getByRole('tab', { name: tab, exact: true }).click();
        await capture('plan-' + tab.toLowerCase().replaceAll(' ', '-'));
      }
      await enter(page, '#chat/' + eventId, '.studio-chat-sheet .event-chat-screen');
      await capture('chat-populated');
      await enter(page, '#chat/10000000-0000-4000-8000-000000000011', '.event-chat-screen');
      await capture('chat-empty');
      await enter(page, '#design/' + eventId, '.event-canvas-scene');
      await capture('canvas');
      await page.getByRole('button', { name: /^Choose poster,/ }).click();
      await expect(page.locator('.event-poster-chooser')).toBeVisible();
      await capture('canvas-chooser');
      await page.keyboard.press('Escape');
      await enter(page, '#publish/' + eventId, '.share-review-page');
      await capture('share-accounts');
      await page.getByRole('button', { name: 'Select Instagram account Northstar · Edmonton', exact: true }).click();
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await capture('share-post-types');
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Remove this account and post type' })).toBeVisible();
      await capture('share-review');
      for (const [view, path, ready, title] of [
        ['guests', '/guests', '.event-guests-page', 'Guests'],
        ['check-in', '/guests?mode=scan', '.event-guests-page', 'Guests'],
        ['manage', '/manage', '.event-manage', 'Manage'],
        ['tickets', '/manage/tickets', '.event-manage-tool', 'Tickets'],
        ['form', '/manage/page', '.event-manage-tool', 'Event page'],
        ['reports', '/manage/reports', '.event-manage-tool', 'Reports'],
      ]) {
        await enter(page, '#event/' + eventId + path, ready);
        await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
        if (view === 'tickets') await expect(page.getByRole('button', { name: 'Add ticket', exact: true })).toBeVisible();
        await capture('guests-' + view);
      }
      await enter(page, '#event/' + eventId + '/manage/posts', '.event-manage-tool');
      await capture('manage-posts');
      for (const view of ['messages', 'activity', 'contacts']) {
        await enter(page, '#inbox?view=' + view, '.studio-inbox');
        await page.waitForTimeout(350);
        await capture('inbox-' + view);
      }
      await enter(page, '#settings/account', '.event-settings');
      await expect(page.getByRole('button', { name: 'Change email', exact: true })).toBeVisible();
      await capture('settings-account');
      for (const section of ['appearance', 'keybinds', 'archived']) {
        await enter(page, '#settings/' + section, '.event-settings');
        await capture('settings-' + section);
      }
    } finally {
      const summary = await summarize(reports, width, theme);
      await testInfo.attach('all-rendered-findings', { body: JSON.stringify(summary, null, 2), contentType: 'application/json' });
    }
    const failures = reports.flatMap(({ report }) => report.findings.filter(actionable));
    expect(failures.length, `Resolved Lint Apple findings remain. See ${studioUiEvidence}/summary-${width}-${theme}.json`).toBe(0);
    expect(placeholderFailures(reports).length, `Placeholder contrast is unsupported or below 4.5. See ${studioUiEvidence}/summary-${width}-${theme}.json`).toBe(0);
    assertInteractionMeasurements(reports, `${studioUiEvidence}/summary-${width}-${theme}.json`);
  });
}
