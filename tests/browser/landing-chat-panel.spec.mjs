import { test, expect } from '@playwright/test';

async function eventLayout(demo) {
  return demo.locator('[data-screen="event"]').evaluate(content => {
    const poster = content.querySelector('button[aria-label="Open poster"]');
    const title = content.querySelector('h3');
    const actions = content.querySelector('[class*="actions_"]');
    const body = title.parentElement;
    return {
      poster: poster.getBoundingClientRect().toJSON(),
      title: title.getBoundingClientRect().toJSON(),
      body: body.getBoundingClientRect().toJSON(),
      controls: [...actions.children].filter(node => getComputedStyle(node).display !== 'none').map(node => node.getBoundingClientRect().toJSON()),
      overflow: content.firstElementChild.scrollWidth - content.firstElementChild.clientWidth,
    };
  });
}

async function expectStackedEvent(demo) {
  const layout = await eventLayout(demo);
  expect(layout.title.top).toBeGreaterThanOrEqual(layout.poster.bottom);
  expect(layout.overflow).toBe(0);
  for (const control of layout.controls) {
    expect(control.left).toBeGreaterThanOrEqual(layout.body.left - 1);
    expect(control.right).toBeLessThanOrEqual(layout.body.right + 1);
  }
}

for (const width of [700, 1024, 1279]) {
  test(`The landing event stacks when Conversation narrows its column at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const demo = page.locator('#try [data-studio-demo]');
    const initial = await eventLayout(demo);
    expect(initial.poster.right).toBeLessThanOrEqual(initial.title.left);
    await demo.getByRole('button', { name: 'Conversation', exact: true }).click();
    await expectStackedEvent(demo);
    await demo.getByRole('button', { name: 'Close conversation', exact: true }).click();
    const restored = await eventLayout(demo);
    expect(restored.poster.right).toBeLessThanOrEqual(restored.title.left);
  });
}

test('An open landing Conversation follows the available event width while resizing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const demo = page.locator('#try [data-studio-demo]');
  await demo.getByRole('button', { name: 'Conversation', exact: true }).click();
  const wide = await eventLayout(demo);
  expect(wide.poster.right).toBeLessThanOrEqual(wide.title.left);
  await page.setViewportSize({ width: 1024, height: 900 });
  await expectStackedEvent(demo);
  await page.setViewportSize({ width: 1440, height: 900 });
  const restored = await eventLayout(demo);
  expect(restored.poster.right).toBeLessThanOrEqual(restored.title.left);
});

for (const width of [390, 1440]) {
  test(`Landing Conversation follows Studio's panel and composer at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const demo = page.locator('#try [data-studio-demo]');
    await demo.getByRole('button', { name: 'Conversation', exact: true }).click();
    const panel = demo.getByRole('dialog', { name: 'Conversation', exact: true });
    await expect(panel).toBeVisible();
    const geometry = await panel.evaluate(element => {
      const composer = element.querySelector('[class*="composer_"]');
      const field = composer.querySelector('[class*="composerField_"]');
      const title = element.querySelector('h3');
      const content = element.closest('section').querySelector('[data-screen]');
      return {
        fieldSize: parseFloat(getComputedStyle(field).fontSize),
        height: parseFloat(getComputedStyle(composer).height),
        headerBorder: getComputedStyle(element.querySelector('header')).borderBottomWidth,
        titleLeft: title.getBoundingClientRect().left,
        composerLeft: composer.getBoundingClientRect().left,
        contentRight: content.getBoundingClientRect().right,
        panelLeft: element.getBoundingClientRect().left,
        contentInert: content.inert,
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    expect(geometry.fieldSize).toBe(16);
    expect(geometry.height).toBe(52);
    expect(geometry.headerBorder).toBe('0px');
    expect(Math.abs(geometry.titleLeft - geometry.composerLeft)).toBeLessThan(1);
    expect(geometry.overflow).toBe(0);
    if (width > 700) {
      expect(geometry.contentRight).toBeLessThan(geometry.panelLeft);
      expect(geometry.contentInert).toBe(false);
    } else expect(geometry.contentInert).toBe(true);
    const close = panel.getByRole('button', { name: 'Close conversation', exact: true });
    await close.focus();
    const tooltip = await close.getByRole('tooltip').boundingBox();
    const panelBox = await panel.boundingBox();
    expect(tooltip.x).toBeGreaterThanOrEqual(panelBox.x);
    expect(tooltip.x + tooltip.width).toBeLessThanOrEqual(panelBox.x + panelBox.width);
    await close.click();
    await expect(panel).not.toBeVisible();
  });
}

test('The desktop Conversation panel and event frame move together', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const demo = page.locator('#try [data-studio-demo]');
  await page.evaluate(() => {
    window.__landingChatFrames = new Promise(resolve => {
      const started = performance.now();
      const frames = [];
      function sample() {
        const root = document.querySelector('#try [data-studio-demo]');
        const panel = root.querySelector('[role="dialog"][aria-label="Conversation"]');
        const content = root.querySelector('[data-screen]');
        if (panel) frames.push({ at: performance.now() - started, panelLeft: panel.getBoundingClientRect().left, eventRight: content.getBoundingClientRect().right });
        if (performance.now() - started < 650) requestAnimationFrame(sample);
        else resolve(frames);
      }
      requestAnimationFrame(sample);
    });
  });
  await demo.getByRole('button', { name: 'Conversation', exact: true }).click();
  const frames = await page.evaluate(() => window.__landingChatFrames);
  await testInfo.attach('panel-motion', { body: JSON.stringify(frames), contentType: 'application/json' });
  const gaps = frames.map(frame => frame.panelLeft - frame.eventRight);
  expect(gaps.length).toBeGreaterThan(5);
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(-1);
  expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(2);
});

test('Narrow event actions stay inside their column while Conversation opens and closes', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const demo = page.locator('#try [data-studio-demo]');
  await page.evaluate(() => {
    window.__landingActionFrames = new Promise(resolve => {
      const started = performance.now();
      const frames = [];
      function sample() {
        const content = document.querySelector('#try [data-screen="event"]');
        const actions = content.querySelector('[class*="actions_"]');
        const body = actions.parentElement.getBoundingClientRect();
        const controls = [...actions.children].filter(node => getComputedStyle(node).display !== 'none');
        frames.push({ at: performance.now() - started, bodyRight: body.right, actionRight: Math.max(...controls.map(node => node.getBoundingClientRect().right)) });
        if (performance.now() - started < 1200) requestAnimationFrame(sample);
        else resolve(frames);
      }
      requestAnimationFrame(sample);
    });
  });
  await demo.getByRole('button', { name: 'Conversation', exact: true }).click();
  await page.waitForTimeout(400);
  await demo.getByRole('button', { name: 'Close conversation', exact: true }).click();
  const frames = await page.evaluate(() => window.__landingActionFrames);
  await testInfo.attach('event-action-motion', { body: JSON.stringify(frames), contentType: 'application/json' });
  expect(frames.length).toBeGreaterThan(10);
  expect(Math.max(...frames.map(frame => frame.actionRight - frame.bodyRight))).toBeLessThan(1);
});
