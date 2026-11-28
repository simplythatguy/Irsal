import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

const eventHash = '#event/' + eventId;

// Nested corners are concentric: an element inside a rounded container has
// radius = container radius - inset, so a pill holds circles (docs/DESIGN-SYSTEM.md).
function installNesting() {
  window.__nesting = (container, children) => {
    const radius = (el) => {
      const box = el.getBoundingClientRect();
      const raw = getComputedStyle(el).borderTopLeftRadius;
      const r = raw.endsWith('%') ? (parseFloat(raw) / 100) * Math.min(box.width, box.height) : parseFloat(raw);
      return Math.min(r, box.width / 2, box.height / 2);
    };
    const outer = container.getBoundingClientRect();
    return children.map((child) => {
      const inner = child.getBoundingClientRect();
      return {
        name: child.getAttribute('aria-label') ?? child.textContent.trim().slice(0, 20),
        outer: radius(container),
        inner: radius(child),
        inset: Math.max(inner.top - outer.top, outer.bottom - inner.bottom),
        insetBottom: outer.bottom - inner.bottom,
        centre: inner.top + inner.height / 2,
      };
    });
  };
}

async function expectConcentric(rows) {
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    expect(Math.abs(row.inner - (row.outer - row.inset)), `${row.name}: inner ${row.inner} vs outer ${row.outer} - inset ${row.inset}`).toBeLessThanOrEqual(1);
  }
}

async function expectComposer(field) {
  await expect(field).toBeVisible();
  const rows = await field.evaluate((form) => {
    const measure = window.__nesting;
    const actions = [...form.querySelectorAll('button[data-slot]')].filter((button) => button.getBoundingClientRect().width && !button.closest('.image-chat-comment-strip, .queued-image-comments'));
    const text = form.querySelector('textarea').getBoundingClientRect();
    return { actions: measure(form, actions), text: text.top + text.height / 2, height: form.getBoundingClientRect().height };
  });
  await expectConcentric(rows.actions);
  expect(rows.height).toBe(52);
  for (const action of rows.actions) {
    expect(Math.abs(action.centre - rows.text), `${action.name} shares the placeholder's centre line`).toBeLessThanOrEqual(1);
    expect(action.insetBottom).toBeCloseTo(4, 0);
  }
}

for (const width of [1440, 390])
  test(`composers and the segmented control keep concentric corners at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width > 640 ? 900 : 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(installNesting);
    await installStudio(page);
    await screen(page, eventHash);
    await expectComposer(page.locator('.studio-composer-row .image-chat-composer'));

    await screen(page, eventHash + '?chat=open');
    await expectComposer(page.locator('.studio-chat-sheet-composer .image-chat-composer'));
    await page.keyboard.press('Escape');

    await screen(page, eventHash + '/plan?view=checklist');
    const tabs = page.locator('.ds-segmented').first();
    await expect(tabs).toBeVisible();
    await expectConcentric(await tabs.evaluate((list) => window.__nesting(list, [list.querySelector('[aria-selected="true"]')])));

    await page.evaluate(() => {
      location.hash = '#events?create=1';
    });
    await expectComposer(page.locator('.create-event-field'));
    // Create is a sheet: its composer spans the sheet's column, from the poster's left edge to the rows' chevrons.
    const [field, chevron] = await Promise.all([page.locator('.create-event-field').boundingBox(), page.locator('.create-event-rows .ds-value-row svg').last().boundingBox()]);
    expect(Math.abs(field.x + field.width - (chevron.x + chevron.width)), "Create's composer ends on the rows' chevrons").toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
  });

for (const colorScheme of ['light', 'dark'])
  test(`sheets and dialogs sit on the screen's surface in ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await installStudio(page);
    await screen(page, eventHash + '?chat=open');
    const surface = () =>
      page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.background = 'var(--ds-surface)';
        document.querySelector('.event-shell').append(probe);
        const value = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return value;
      });
    const fill = (locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor);
    const screenFill = await surface();
    expect(await fill(page.locator('.studio-workspace').first())).toBe(screenFill);
    expect(await fill(page.locator('.studio-chat-sheet'))).toBe(screenFill);
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      location.hash = '#events?create=1';
    });
    await expect(page.locator('.create-event-field')).toBeVisible();
    // Create is a sheet on the screen's own surface.
    expect(await fill(page.locator('.create-event'))).toBe(screenFill);
  });

// A glow cut by a container's edge reads as a bug: every poster glow keeps its
// whole blur (two blur radii past its image) inside every clipping ancestor and
// above the divider that closes its section.
for (const width of [1440, 390])
  test(`poster glows are never clipped at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width > 640 ? 900 : 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installStudio(page);
    await page.evaluate(async (id) => {
      const { imageDocument } = await import('/lib/image-design.ts');
      const event = window.__eventQA.events.get(id);
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="1080" height="1350" fill="#c2412d"/><circle cx="700" cy="420" r="260" fill="#f2c14e"/></svg>';
      const poster = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      const generation = { pipeline: 'image-chat-v1', timings: {}, completedAt: '2026-10-13T13:00:00.000Z' };
      event.document = imageDocument(poster, 'portrait');
      event.generation = generation;
      event.activeCanvasId = 'poster';
      event.canvases = [{ id: 'poster', name: 'Poster', format: 'portrait', document: event.document, generation }];
      event.lifecycle = { ...event.lifecycle, startsAt: new Date(Date.now() + 5 * 86400000).toISOString(), endsAt: null, settlement: 'auto' };
    }, eventId);
    for (const hash of ['#events', eventHash]) {
      await page.evaluate((value) => {
        location.hash = value;
      }, hash);
      await expect(page.locator('.ds-poster-glow-light').first()).toBeAttached();
      await page.waitForTimeout(300);
      const clipped = await page.evaluate(() => {
        const faults = [];
        for (const glow of document.querySelectorAll('.ds-poster-glow-light')) {
          const blur = parseFloat(/blur\(([\d.]+)px\)/.exec(getComputedStyle(glow).filter)?.[1] ?? '0');
          const box = glow.getBoundingClientRect();
          if (!box.width) continue;
          const reach = { top: box.top - 2 * blur, right: box.right + 2 * blur, bottom: box.bottom + 2 * blur, left: box.left - 2 * blur };
          for (let node = glow.parentElement; node && node !== document.body; node = node.parentElement) {
            const style = getComputedStyle(node);
            const edge = node.getBoundingClientRect();
            const clips = style.overflowX !== 'visible' || style.overflowY !== 'visible' || style.clipPath !== 'none';
            if (clips && (reach.top < edge.top - 1 || reach.left < edge.left - 1 || reach.right > edge.right + 1 || reach.bottom > edge.bottom + 1))
              faults.push(`${node.className} clips ${glow.parentElement.className}`);
            if (parseFloat(style.borderBottomWidth) > 0 && reach.bottom > edge.bottom + 1 && reach.top < edge.bottom)
              faults.push(`${node.className} divider cuts ${glow.parentElement.className}`);
          }
          // Nothing opaque outside the glow's own frame may paint over its reach either: a sticky
          // heading with a surface fill cuts the light into a flat line as surely as an overflow.
          const frame = glow.parentElement;
          const opaque = (element) => {
            const { backgroundColor, backgroundImage } = getComputedStyle(element);
            const parts = backgroundColor.match(/[\d.]+%?/g) ?? [];
            const alpha = backgroundColor.includes('/') || parts.length > 3 ? parseFloat(parts.at(-1)) : 1;
            return backgroundImage !== 'none' || alpha > 0;
          };
          const xs = [reach.left + 1, box.left, (box.left + box.right) / 2, box.right, reach.right - 1];
          const ys = [reach.top + 1, box.top, (box.top + box.bottom) / 2, box.bottom, reach.bottom - 1];
          const points = [
            ...xs.flatMap((x) => [ys[0], ys[4]].map((y) => [x, y])),
            ...ys.flatMap((y) => [xs[0], xs[4]].map((x) => [x, y])),
            ...xs.flatMap((x) => Array.from({ length: 8 }, (_, i) => [x, box.bottom + ((i + 1) * (reach.bottom - box.bottom)) / 9])),
          ].filter(([x, y]) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight);
          for (const [x, y] of points)
            for (const element of document.elementsFromPoint(x, y)) {
              if (element === frame || element.contains(frame) || frame.contains(element)) break;
              if (opaque(element)) {
                faults.push(`${element.tagName.toLowerCase()}.${element.className} paints over ${frame.className}`);
                break;
              }
            }
        }
        return [...new Set(faults)];
      });
      expect(clipped, hash).toEqual([]);
    }
  });

// Under any modal, Home's one filled action steps out: a dialog's edge can land beside it, and a
// dimmed blue shape would show next to the dialog.
test('Home hides New event behind every modal', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installStudio(page);
  await screen(page, '#events');
  const action = page.locator('.studio-home-new');
  await expect(action).toBeVisible();
  await page.locator('.studio-search-field').click();
  await expect(page.locator('[data-slot="dialog-content"]')).toBeVisible();
  await expect(action).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(action).toBeVisible();
});

// Beside the list the month is the calendar: there is no layout switch, a chosen day filters the
// list, choosing it again shows every day, and ··· keeps one place throughout.
test('Activity on desktop has no layout toggle and keeps its controls still', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installStudio(page);
  const more = page.getByRole('button', { name: 'More filters' });
  const place = async () => (await more.boundingBox()).x;
  await screen(page, '#inbox?view=activity');
  await expect(page.locator('.ibx-activity-month')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Show (calendar|as list)$/ })).toHaveCount(0);
  const listX = await place();
  const first = page.locator('.ibx-activity-month .social-calendar-grid > button:not([data-outside])').first();
  await first.click();
  await expect(page).toHaveURL(/[?&]day=/);
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  expect(Math.abs((await place()) - listX), '··· stays put when a day filters the list').toBeLessThanOrEqual(1);
  await expect(page.getByRole('link', { name: /^Show (calendar|as list)$/ })).toHaveCount(0);
  await first.click();
  await expect(page).not.toHaveURL(/[?&]day=/);
  await expect(first).toHaveAttribute('aria-pressed', 'false');
});

// Every Inbox view spans the column its header spans: one left edge and one right edge, so
// switching views never moves an edge and no view leaves an empty band beside its content.
test('Inbox views share the header edges at 1440px', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installStudio(page);
  for (const [view, content] of [
    ['messages', '.inbox-layout'],
    ['activity', '.ibx-toolbar'],
    ['contacts', '.audience-page > .account-insights-toolbar'],
  ]) {
    await screen(page, '#inbox?view=' + view);
    await expect(page.locator(content).first()).toBeVisible();
    const edges = await page.evaluate((content) => {
      const box = (selector) => {
        const { left, right } = document.querySelector(selector).getBoundingClientRect();
        return { left, right };
      };
      return { title: box('.studio-inbox-heading > h1').left, views: box('.studio-inbox-heading > .studio-segmented').right, body: box(content) };
    }, content);
    expect(Math.abs(edges.body.right - edges.views), `${view} ends on the views' right edge`).toBeLessThanOrEqual(1);
    if (view !== 'activity') expect(Math.abs(edges.body.left - edges.title), `${view} starts on the title's edge`).toBeLessThanOrEqual(1);
  }
});

test('a message time starts on its bubble text edge', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installStudio(page);
  await screen(page, '#inbox?view=messages');
  const time = page.locator('.inbox-message.incoming > small').first();
  await expect(time).toBeVisible();
  const edges = await time.evaluate((small) => {
    const text = small.parentElement.querySelector('.inbox-bubble p');
    const range = document.createRange();
    range.selectNodeContents(text);
    return { text: range.getBoundingClientRect().left, time: small.querySelector('time').getBoundingClientRect().left };
  });
  expect(Math.abs(edges.time - edges.text), 'the time and the message share one left edge').toBeLessThanOrEqual(1);
});

// A screen's header text button keeps the 40px default on every tool, so moving between Plan and
// Manage never moves its top edge or changes its height.
test('screen-head text buttons share the 40px default', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installStudio(page);
  const tops = [];
  for (const [hash, name] of [
    ['/plan?view=checklist', 'Add task'],
    ['/manage/reports', 'Export CSV'],
  ]) {
    await screen(page, eventHash + hash);
    const button = page.getByRole('button', { name, exact: true }).first();
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box.height, `${name} is 40px`).toBe(40);
    tops.push(box.y);
  }
  expect(Math.abs(tops[0] - tops[1]), 'both sit on one top edge').toBeLessThanOrEqual(1);
});
