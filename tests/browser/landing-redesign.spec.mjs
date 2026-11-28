import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { checkPage } from 'lintapple';
import { mkdir, writeFile } from 'node:fs/promises';

const evidence = 'work/landing-cursor-20261025/verification';
const root = '[data-landing-refresh]';
const replica = '#try [data-studio-demo]';
const planDemo = '#journey-plan [data-studio-demo]';
const features = ['#assistant', '#journey-plan', '#work', '#results'];
const tiles = [
  '#journey-budget',
  '#journey-guests',
  '#journey-arrive',
  '#journey-door',
  '#journey-learn',
];

for (const width of [320, 390, 430, 768, 1440]) {
  test(`Every Share choice and its label stay visible during keyboard traversal at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ready(page);
    for (const scope of [page.locator('#results'), page.locator(replica)]) {
      if ((await scope.getAttribute('data-studio-demo')) !== null) {
        await openShare(scope);
      }
      const choices = scope
        .getByRole('list', { name: /Choose (example accounts|where to share)/ })
        .getByRole('button');
      await choices.first().focus();
      for (let i = 0; i < 8; i++) {
        if (i) await page.keyboard.press('Tab');
        const button = choices.nth(i);
        await expect(button).toBeFocused();
        await expect
          .poll(() =>
            button.evaluate((element) => {
              const row = element.closest('ul').getBoundingClientRect();
              const option = element.getBoundingClientRect();
              const tooltip = element
                .querySelector('[role="tooltip"]')
                .getBoundingClientRect();
              return [option, tooltip].every(
                (r) =>
                  r.left >= row.left - 0.5 &&
                  r.right <= row.right + 0.5 &&
                  r.top >= row.top - 0.5 &&
                  r.bottom <= row.bottom + 0.5,
              );
            }),
          )
          .toBe(true);
      }
    }
  });
}

test('Summary artwork stays centered and the full admission code stays uncovered', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  for (const id of tiles) {
    await expect(
      page.locator(`${id} [class*="tileMedia"] > picture img`),
    ).toHaveCount(1);
  }
  for (const width of [320, 390, 768, 1024, 1194, 1440, 1920]) {
    await page.setViewportSize({ width, height: 960 });
    await page.locator('#journey-door').scrollIntoViewIfNeeded();
    const geometry = await page.locator('#journey-door').evaluate((section) => {
      const panel = section
        .querySelector('[class*="tileMedia"]')
        .getBoundingClientRect();
      const ticket = section
        .querySelector('[class*="ticket_"]')
        .getBoundingClientRect();
      const result = section
        .querySelector('[class*="checkIn_"]')
        .getBoundingClientRect();
      return {
        covered:
          ticket.left < result.right &&
          ticket.right > result.left &&
          ticket.top < result.bottom &&
          ticket.bottom > result.top,
        inside: [ticket, result].every(
          (r) =>
            r.left >= panel.left &&
            r.right <= panel.right + 0.5 &&
            r.top >= panel.top &&
            r.bottom <= panel.bottom + 0.5,
        ),
        center:
          (Math.min(ticket.left, result.left) +
            Math.max(ticket.right, result.right) -
            panel.left -
            panel.right) /
          2,
      };
    });
    expect(geometry.covered, `${width}px ticket is covered`).toBe(false);
    expect(geometry.inside, `${width}px admission cards are clipped`).toBe(
      true,
    );
    expect(
      Math.abs(geometry.center),
      `${width}px admission cards are off-center`,
    ).toBeLessThan(1);
    const center = await page.locator('#journey-learn').evaluate((section) => {
      const panel = section
        .querySelector('[class*="tileMedia"]')
        .getBoundingClientRect();
      const card = section.querySelector('figure').getBoundingClientRect();
      return (card.left + card.right - panel.left - panel.right) / 2;
    });
    expect(
      Math.abs(center),
      `${width}px results card is off-center`,
    ).toBeLessThan(1);
  }
});

test('Share uses the centered account chooser and local logo selection', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  for (const chooser of [page.locator('#results'), page.locator(replica)]) {
    if ((await chooser.getAttribute('data-studio-demo')) !== null) {
      await openShare(chooser);
    }
    await expect(
      chooser.getByRole('heading', { name: 'Where should this go?' }),
    ).toBeVisible();
    const choices = chooser.getByRole('list', {
      name: /Choose (example accounts|where to share)/,
    });
    await expect(choices.getByRole('button')).toHaveCount(8);
    const x = choices.getByRole('button', { name: 'X', exact: true });
    const initial = await x.getAttribute('aria-pressed');
    const toggled = initial === 'true' ? 'false' : 'true';
    await x.click();
    await expect(x).toHaveAttribute('aria-pressed', toggled);
    await x.click();
    await expect(x).toHaveAttribute('aria-pressed', initial);
    await expect(
      chooser.locator(
        '[class*="sharePreview"], [class*="sendBar"], [class*="posts"]',
      ),
    ).toHaveCount(0);
  }
});

async function ready(page) {
  await page.goto('/');
  await expect(page.locator('#irsal-hero-title')).toBeVisible();
  await page
    .locator(`${replica} img`)
    .first()
    .evaluate((image) => image.decode());
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
}

/** The replica opens on today's event page; Home lists every event. */
async function openEvent(hero, title) {
  const row = hero.getByRole('button', { name: new RegExp(title) });
  const up = hero
    .getByRole('button', { name: /^(Home|Back)$/ })
    .locator('visible=true');
  for (let i = 0; i < 3 && !(await row.count()); i++) await up.first().click();
  await row.click();
}

async function openShare(hero) {
  await openEvent(hero, 'Championship Watch Party');
  await hero.getByRole('button', { name: 'Share', exact: true }).click();
}

/** Today's next run-of-show row opens Plan. */
/** The Next row opens Run of show, as in Studio; the board is its Checklist tab. */
async function openPlan(hero) {
  await hero.getByRole('button', { name: /Food trucks open/ }).click();
  await expect(hero.locator('[data-screen]')).toHaveAttribute(
    'data-screen',
    'plan',
  );
  await expect(
    hero.getByRole('button', { name: 'Run of show' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await hero.getByRole('button', { name: 'Checklist' }).click();
}

/** Phones show Studio's phone layout; wider screens the desktop one. */
async function expectReplicaLayout(page, demo) {
  const width = page.viewportSize().width;
  const box = await demo.boundingBox();
  if (width < 700) {
    // The whole phone replica fits under the 56px header on a 390×664 phone.
    if (width <= 390) expect(box.height).toBeLessThanOrEqual(664 - 56);
    expect(Math.abs(box.width - (box.height * 390) / 720)).toBeLessThan(1);
  } else {
    expect(Math.abs(box.width - box.height * 1.6)).toBeLessThan(1);
  }
  // The desktop top bar's New event, Inbox and profile give way to the phone
  // headers below 700px; neither layout has a screen switcher or tab bar.
  expect(
    await demo
      .locator('[class*="desktopOnly"]')
      .first()
      .evaluate((element) => getComputedStyle(element).display !== 'none'),
  ).toBe(width >= 700);
  await expect(demo.getByRole('navigation')).toHaveCount(0);
}

/** A Plan card's title button, which takes focus and the arrow-key moves. */
function taskTitle(scope, id) {
  return scope.locator(`[data-task="${id}"] button`).first();
}

function luminance(color) {
  const channels = color
    .match(/[\d.]+/g)
    .slice(0, 3)
    .map(Number)
    .map((value) => {
      const channel = value / 255;
      return channel <= 0.04045
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4;
    });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

for (const width of [320, 390, 768, 1440]) {
  for (const colorScheme of ['light', 'dark']) {
    test(`Landing reads clearly at ${width}px ${colorScheme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await ready(page);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      const hero = page.locator('#irsal-hero-title');
      const lines = await hero.evaluate(
        (heading) =>
          heading.getBoundingClientRect().height /
          parseFloat(getComputedStyle(heading).lineHeight),
      );
      expect(lines).toBeLessThan(3.05);
      const studio = page.locator(replica);
      await expectReplicaLayout(page, studio);
      await expect(
        studio.locator('[class*="switcher"], [class*="tabBar"]'),
      ).toHaveCount(0);
      await expect(page.locator('[data-studio-demo]')).toHaveCount(2);
      expect(
        await studio.evaluate(
          (element) =>
            getComputedStyle(element.firstElementChild).backgroundColor,
        ),
      ).toBe('rgb(244, 243, 239)');
      await expect(
        page
          .locator('header')
          .getByRole('link', { name: 'Talk to the team', exact: true }),
      ).toBeVisible();
      const axe = await new AxeBuilder({ page })
        .include(root)
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze();
      // The replica scales Studio's own layout to fit the panel; its rendered
      // targets are recorded in the report and checked outside it.
      expect(
        axe.violations.filter((violation) => violation.id !== 'target-size'),
      ).toEqual([]);
      const pageTargets = await new AxeBuilder({ page })
        .include(root)
        .exclude('[data-studio-demo]')
        .withRules(['target-size'])
        .analyze();
      expect(pageTargets.violations).toEqual([]);
      await mkdir(evidence, { recursive: true });
      await writeFile(
        `${evidence}/accessibility-${width}-${colorScheme}.json`,
        JSON.stringify(axe, null, 2),
      );
      await page.screenshot({
        path: `${evidence}/landing-${width}-${colorScheme}.png`,
        fullPage: true,
      });
      const contrast = await hero.evaluate((heading) => ({
        foreground: getComputedStyle(heading).color,
        background: getComputedStyle(heading.closest('[data-landing-refresh]'))
          .backgroundColor,
      }));
      const [light, dark] = [
        luminance(contrast.foreground),
        luminance(contrast.background),
      ].sort((a, b) => b - a);
      expect((light + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(4.5);
      const descriptions = await page
        .locator(
          '[class*="statement"] > :is(h2, p), [class*="tile_"] > :is(h3, p)',
        )
        .evaluateAll((items) =>
          items.map((item) => ({
            ink: getComputedStyle(item).color,
            card: getComputedStyle(item.closest('section')).backgroundColor,
          })),
        );
      expect(descriptions.length).toBe(18);
      for (const { ink, card } of descriptions) {
        const [high, low] = [luminance(ink), luminance(card)].sort(
          (a, b) => b - a,
        );
        expect((high + 0.05) / (low + 0.05)).toBeGreaterThanOrEqual(4.5);
      }
      if (width === 390 || width === 1440) {
        const phone = width < 700;
        const report = await checkPage(page, {
          // 'Irsal Landing Inter' is Inter's optical-size cut under the landing's own name (landing-font.css).
          fonts: [
            'Inter',
            'Inter Variable',
            'Irsal Landing Inter',
            'sans-serif',
          ],
          fontSizes: [12, 13, 14, 15, 16, 20, 22],
          typeRules: [
            { selector: '#irsal-hero-title', sizes: [phone ? 26 : 32] },
            {
              selector: '#irsal-summary-title',
              sizes: [phone ? 28 : Math.min(38, width * 0.026)],
            },
            {
              selector: '#irsal-contact-title',
              sizes: [phone ? 40 : Math.min(78, width * 0.054)],
            },
            {
              selector: '[class*="statement"] > *',
              sizes: [phone ? 20 : 22],
            },
          ],
          minControlSize: phone ? 44 : 40,
          minControlGap: 4,
          exceptions: [
            {
              selector:
                '[data-studio-demo] *, [class*="media"] *, [class*="tileMedia"] *',
              rules: [
                'control-size',
                'control-gap',
                'target-size',
                'font-size',
                'content-clipping',
              ],
              reason:
                'Product pictures reproduce Studio surfaces at their own operational sizes, cropped by their panels. The loop controls beside them remain 32px pointer targets, which Axe measures against WCAG 2.5.8.',
            },
            {
              selector:
                'figure figcaption, figure *, [class*="media"] *, [class*="tileMedia"] *',
              rules: ['text-contrast'],
              reason:
                'Lint Apple cannot resolve backgrounds inside figures and painted panels. Their text sits on opaque window surfaces, and axe color-contrast still measures it.',
            },
            {
              selector:
                '[data-landing-refresh] > a[href="#how-it-works"]:not(:focus)',
              rules: ['viewport-bounds'],
              reason:
                'The skip link sits outside the viewport until focused; its destination is tested separately.',
            },
            {
              selector:
                '[class*="statement"] > :is(h2, p), [class*="tile_"] > :is(h3, p)',
              rules: ['text-contrast'],
              reason:
                'Pictures and chat transcripts are clipped by their panels, and axe does not apply overflow clipping when it looks for overlapping elements, so a clipped phone frame or earlier message is reported as covering nearby text. Hit testing in the pictures-never-cover test confirms nothing covers it, and the companion assertion measures this text against its card in both themes.',
            },
            {
              selector: '[data-studio-demo] [class*="eventPage"] *',
              rules: ['text-contrast'],
              reason:
                'The host composer floats over the scrolled event page, as it does in Studio, so Lint Apple sees the text under it as overlapped. Axe color-contrast still measures this text.',
            },
            {
              selector: 'html',
              rules: ['root-background'],
              reason:
                'The unchanged app root inherits its body background; the landing paints its full height with the explicit theme background.',
            },
          ],
        });
        await writeFile(
          `${evidence}/lintapple-${width}-${colorScheme}.json`,
          JSON.stringify(report, null, 2),
        );
        expect(report.findings).toEqual([]);
      }
    });
  }
}

test('The replica keeps its layout and task state when resized', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  const hero = page.locator(replica);
  await openPlan(hero);
  await taskTitle(hero, 'cards').focus();
  await page.keyboard.press('ArrowRight');
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 320, height: 640 },
    { width: 844, height: 390 },
    { width: 768, height: 1024 },
    { width: 1920, height: 1080 },
  ]) {
    await page.setViewportSize(viewport);
    await expectReplicaLayout(page, hero);
    await expect(
      hero.locator('[data-column="doing"] [data-task="cards"]'),
    ).toHaveCount(1);
    const columns = await hero.locator('[data-column]').evaluateAll((items) =>
      items.map((column) => {
        const rect = column.getBoundingClientRect();
        return { top: rect.top, left: rect.left, right: rect.right };
      }),
    );
    expect(columns).toHaveLength(3);
    expect(columns.every((column) => column.top === columns[0].top)).toBe(true);
    expect(columns[0].right).toBeLessThan(columns[1].left);
    expect(columns[1].right).toBeLessThan(columns[2].left);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(viewport.width);
  }
});

test('Task movement starts from the same visible position inside the scaled replica', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  const hero = page.locator(replica);
  await hero.scrollIntoViewIfNeeded();
  await openPlan(hero);
  await hero.evaluate(async (element) => {
    await Promise.all(
      element
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished),
    );
  });
  const card = hero.locator('[data-task="cards"]');
  await taskTitle(hero, 'cards').focus();
  const before = await card.boundingBox();
  await page.keyboard.press('ArrowRight');
  await expect(
    taskTitle(hero.locator('[data-column="doing"]'), 'cards'),
  ).toBeFocused();
  const start = await card.evaluate((element) => {
    const animation = element.getAnimations()[0];
    animation.pause();
    animation.currentTime = 0;
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y };
  });
  expect(Math.abs(start.x - before.x)).toBeLessThan(1);
  expect(Math.abs(start.y - before.y)).toBeLessThan(1);
  await card.evaluate((element) => {
    for (const animation of element.getAnimations()) animation.finish();
  });
});

test('Interactive Studio previews move locally and never call the API', async ({
  page,
}) => {
  const requests = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/'))
      requests.push(`${request.method()} ${request.url()}`);
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  const landingURL = new URL('/', page.url()).href;
  await expect(page.locator(`${root} form`)).toHaveCount(0);
  const plan = page.locator(planDemo);

  // Pointer drag moves a card into another column.
  const card = plan.locator('[data-task="reminder"]');
  const doing = plan.locator('[data-column="doing"]');
  await card.scrollIntoViewIfNeeded();
  const from = await card.boundingBox();
  const to = await doing.boundingBox();
  await page.mouse.move(from.x + 30, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + 50, from.y + 30, { steps: 3 });
  await page.mouse.move(to.x + 40, to.y + 60, { steps: 10 });
  await page.mouse.up();
  await expect(doing.locator('[data-task="reminder"]')).toHaveCount(1);

  // Arrow keys move the focused card and keep focus on it.
  await taskTitle(plan, 'cards').focus();
  await page.keyboard.press('ArrowRight');
  await expect(
    taskTitle(plan.locator('[data-column="doing"]'), 'cards'),
  ).toBeFocused();
  await expect(plan.locator('output')).toHaveText(
    'Moved Print club table signs to In progress.',
  );

  // Replica controls change only local state.
  const hero = page.locator(replica);
  const back = hero
    .getByRole('button', { name: /^(Back|Event page)$/ })
    .locator('visible=true');
  await hero.getByRole('button', { name: 'Open poster' }).click();
  await hero.getByRole('button', { name: 'Next poster' }).click();
  await expect(hero.getByText('2 / 3')).toBeVisible();
  await back.first().click();

  // Check in opens Scan with its camera on; a scanned ticket opens the
  // guest, who is let in.
  await hero.getByRole('button', { name: 'Check in', exact: true }).click();
  await hero.getByRole('button', { name: 'Hold up a ticket' }).click();
  const guest = hero.getByRole('dialog', { name: 'Maya Chen' });
  await guest.getByRole('button', { name: 'Check in', exact: true }).click();
  await expect(guest.getByText('Checked in · Now · By Sam')).toBeVisible();
  await expect(guest).toHaveCount(0);
  await expect(hero.getByText('4 of 8 in')).toBeVisible();
  await hero.getByRole('button', { name: 'List', exact: true }).click();
  await hero.getByRole('button', { name: /^Checked in ?4$/ }).click();
  await expect(hero.getByText('Maya Chen')).toBeVisible();
  await expect(hero.getByText('Samira Patel')).toHaveCount(0);
  // Reached from List, Scan starts its camera from Start camera.
  await hero.getByRole('button', { name: 'Scan', exact: true }).click();
  await hero.getByRole('button', { name: 'Start camera' }).click();
  await expect(
    hero.getByRole('button', { name: 'Hold up a ticket' }),
  ).toBeVisible();

  await openShare(hero);
  const linkedIn = hero.getByRole('button', { name: 'LinkedIn', exact: true });
  await expect(linkedIn).toHaveAttribute('aria-pressed', 'false');
  await linkedIn.click();
  await expect(linkedIn).toHaveAttribute('aria-pressed', 'true');
  await hero.getByRole('button', { name: 'Back to event' }).click();
  await expect(
    hero.getByRole('heading', { name: 'Championship Watch Party' }),
  ).toBeVisible();
  await expect(page).toHaveURL(landingURL);
  expect(requests).toEqual([]);
});

for (const width of [320, 390, 768, 1024, 1280, 1440]) {
  test(`Sections fit without overlap at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ready(page);
    // All eight platforms stay in the same chooser at every width.
    const icons = page.locator('[aria-label="Choose example accounts"] img');
    await expect(icons).toHaveCount(8);
    await expect(icons.first()).toBeVisible();
    await expect(page.locator(features.join(','))).toHaveCount(4);
    await expect(page.locator(tiles.join(','))).toHaveCount(5);
    const geometry = await page
      .locator(features.join(','))
      .evaluateAll((sections) =>
        sections.map((section) => {
          const text = section
            .querySelector('[class*="featureText"]')
            .getBoundingClientRect();
          const media = section
            .querySelector('[class*="media"]')
            .getBoundingClientRect();
          return {
            id: section.id,
            overlap:
              text.left < media.right &&
              text.right > media.left &&
              text.top < media.bottom &&
              text.bottom > media.top,
            inside: media.left >= -1 && media.right <= innerWidth + 1,
          };
        }),
      );
    expect(geometry.filter((item) => item.overlap || !item.inside)).toEqual([]);
    const tileMedia = await page
      .locator(tiles.join(','))
      .evaluateAll((sections) =>
        sections.filter((section) => {
          const media = section
            .querySelector('[class*="tileMedia"]')
            .getBoundingClientRect();
          const box = section.getBoundingClientRect();
          return media.left < box.left - 1 || media.right > box.right + 1;
        }),
      );
    expect(tileMedia).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await expect(page.locator('#results').getByRole('button')).toHaveCount(8);
  });
}

for (const width of [390, 1440]) {
  test(`Product loops play only while visible and pause at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await ready(page);
    await expect(page.locator('header').getByRole('button')).toHaveCount(0);
    const assistant = page.locator('[data-assistant-demo]');
    await expect(assistant.locator('canvas')).toHaveCount(1);
    const create = page.locator('#work [data-step]');
    // Before it is near the screen, the scene rests on its complete state.
    await expect(create).toHaveAttribute('data-step', '4');
    await page.locator('#work').scrollIntoViewIfNeeded();
    await expect.poll(() => create.getAttribute('data-step')).not.toBe('4');
    // Pause while the poster is being made, so its spinner and shimmer run.
    await expect.poll(() => create.getAttribute('data-step')).toBe('1');
    const pause = page
      .locator('#work')
      .getByRole('button', { name: 'Pause animation' });
    await pause.click();
    const held = await create.getAttribute('data-step');
    // Steps still to come stay hidden: the story size is not made yet.
    await expect(create.getByText('Make a story version.')).toBeHidden();
    await expect(
      create.getByText('Your Move, a game night at The Common Room'),
    ).toBeVisible();
    // Step transitions settle within half a second; looping motion must stop.
    const moving = () =>
      create.evaluate((element) =>
        element
          .getAnimations({ subtree: true })
          .filter((animation) => animation instanceof CSSAnimation)
          .map((animation) => ({
            state: animation.playState,
            time: Math.round(Number(animation.currentTime)),
          })),
      );
    await page.waitForTimeout(600);
    const first = await moving();
    expect(first.length).toBeGreaterThan(0);
    expect(first.every((animation) => animation.state === 'paused')).toBe(true);
    await page.waitForTimeout(3_000);
    await expect(create).toHaveAttribute('data-step', held);
    expect(await moving()).toEqual(first);
    const play = page
      .locator('#work')
      .getByRole('button', { name: 'Play animation' });
    // The control stays legible on hover in both themes (WCAG 1.4.11).
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'no-preference' });
      await play.hover();
      await page.waitForTimeout(250);
      const colors = await play.evaluate((element) => ({
        ink: getComputedStyle(element).color,
        fill: getComputedStyle(element).backgroundColor,
      }));
      const [high, low] = [luminance(colors.ink), luminance(colors.fill)].sort(
        (a, b) => b - a,
      );
      expect((high + 0.05) / (low + 0.05)).toBeGreaterThanOrEqual(3);
    }
    await play.click();
    await expect.poll(() => create.getAttribute('data-step')).not.toBe(held);
    // The assistant's reply only appears once its tools have run.
    await page.locator('#assistant').scrollIntoViewIfNeeded();
    await expect
      .poll(() => assistant.getAttribute('data-step'), { timeout: 20_000 })
      .toMatch(/^[1-4]$/);
    await expect(assistant.getByText('Thinking')).toBeVisible();
    await expect(assistant.getByText(/Your poster is ready/)).toBeHidden();
    const animations = await page
      .locator(root)
      .evaluate((element) =>
        element
          .getAnimations({ subtree: true })
          .map((animation) => animation.effect?.getComputedTiming().iterations),
      );
    expect(animations.every((count) => Number.isFinite(count))).toBe(true);
  });
}

test('Reduced motion holds every scene on its complete state', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  for (const id of ['#assistant', '#work', '#journey-door']) {
    await page.locator(id).scrollIntoViewIfNeeded();
    await expect(
      page.locator(id).getByRole('button', { name: /animation/ }),
    ).toHaveCount(0);
  }
  await page.waitForTimeout(2_500);
  await expect(page.locator('[data-assistant-demo]')).toHaveAttribute(
    'data-step',
    '6',
  );
  await expect(page.locator('#work [data-step]')).toHaveAttribute(
    'data-step',
    '4',
  );
  await expect(page.locator('#journey-door [data-step]')).toHaveAttribute(
    'data-step',
    '3',
  );
  await expect(
    page.locator('[data-assistant-demo]').getByText('Needs review'),
  ).toBeVisible();
  const animations = await page
    .locator(root)
    .evaluate((element) => element.getAnimations({ subtree: true }).length);
  expect(animations).toBe(0);
  const skip = page.getByRole('link', { name: 'Skip to content', exact: true });
  await skip.focus();
  await skip.click();
  await expect(page.locator('#how-it-works')).toBeFocused();
});

test('Contact keeps Back, Forward, scroll and focus', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ready(page);
  // The skip link is the page's own in-page link to #how-it-works.
  await page
    .getByRole('link', { name: 'Skip to content', exact: true })
    .press('Enter');
  await expect(page).toHaveURL(/\/#how-it-works$/);
  await expect
    .poll(async () => {
      const top = await page
        .locator('#how-it-works')
        .evaluate((element) => element.getBoundingClientRect().top);
      return top >= 60 && top <= 110;
    })
    .toBe(true);
  const before = await page.evaluate(() => scrollY);
  const opener = page
    .locator('header')
    .getByRole('link', { name: 'Talk to the team', exact: true });
  await opener.click();
  await expect(page.locator('.landing-contact-page')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/#how-it-works$/);
  await expect(opener).toBeFocused();
  await expect
    .poll(async () => Math.abs((await page.evaluate(() => scrollY)) - before))
    .toBeLessThan(4);
  await page.goForward();
  await expect(page.locator('.landing-contact-page')).toBeFocused();
  await page.goBack();
  await expect(opener).toBeFocused();
  await expect
    .poll(async () => Math.abs((await page.evaluate(() => scrollY)) - before))
    .toBeLessThan(4);
});

test('The header holds the logo, Explore events, GitHub and Talk to the team', async ({
  page,
}) => {
  for (const width of [1440, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await ready(page);
    const header = page.locator(`${root} > header`);
    await expect(header.getByRole('link')).toHaveText([
      'irsal.',
      ...(width >= 380 ? ['Explore events'] : []),
      ...(width >= 700 ? [''] : []),
      'Talk to the team',
    ]);
    if (width >= 700)
      await expect(
        header.getByRole('link', { name: 'Irsal on GitHub', exact: true }),
      ).toHaveAttribute('href', 'https://github.com/simplythatguy/Irsal');
    await expect(
      page.locator('footer').getByRole('link', { name: 'GitHub', exact: true }),
    ).toHaveAttribute('href', 'https://github.com/simplythatguy/Irsal');
    const boxes = await header
      .getByRole('link')
      .evaluateAll((links) =>
        links.map((link) => link.getBoundingClientRect().toJSON()),
      );
    for (const [a, b] of boxes.slice(1).map((box, i) => [boxes[i], box]))
      expect(b.left).toBeGreaterThanOrEqual(a.right);
    expect(boxes.at(-1).right).toBeLessThanOrEqual(width);
  }
});

test('In-page links and incoming hashes move focus to their section', async ({
  page,
}) => {
  await ready(page);
  // From the keyboard, focus lands on the section without a ring around it.
  await page
    .getByRole('link', { name: 'Skip to content', exact: true })
    .press('Enter');
  await expect(page.locator('#how-it-works')).toBeFocused();
  await expect(page.locator('#how-it-works')).toHaveCSS(
    'outline-style',
    'none',
  );
  await page.evaluate(() => {
    location.hash = 'assistant';
  });
  await expect(page.locator('#assistant')).toBeFocused();
  const before = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
});

test('Legacy anchors land on the relevant section', async ({ page }) => {
  for (const [hash, section] of [
    ['#assistant', '#assistant'],
    ['#feature-registrations', '#journey-guests'],
    ['#feature-publishing', '#results'],
    ['#feature-formats', '#work'],
    ['#journey-sizes', '#work'],
    ['#feature-creative', '#work'],
    ['#feature-captions', '#results'],
    ['#feature-insights', '#journey-learn'],
  ]) {
    await page.goto(`/${hash}`);
    await expect(page.locator(section)).toBeFocused();
    // The section is scrolled into view below the sticky header.
    await expect
      .poll(() =>
        page
          .locator(section)
          .evaluate((element) => element.getBoundingClientRect().top),
      )
      .toBeLessThan(200);
  }
});

test('Touch phone keeps native scroll and the phone replica usable', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await ready(page);
  await page.evaluate(() => window.scrollTo(0, 1200));
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(1200);
  const hero = page.locator(replica);
  await hero.scrollIntoViewIfNeeded();
  await hero.getByRole('button', { name: 'Check in', exact: true }).tap();
  await expect(hero.locator('[data-screen]')).toHaveAttribute(
    'data-screen',
    'guests',
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await context.close();
});

for (const hidden of [false, true]) {
  test(`Chat completes when reduced motion changes ${hidden ? 'before visibility' : 'during playback'}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ready(page);
    await page.waitForLoadState('networkidle');
    const hero = page.locator(replica);
    const chat = hero.getByRole('button', { name: 'Conversation' });
    if (!hidden) await hero.scrollIntoViewIfNeeded();
    await page.clock.install({ time: new Date('2026-10-17T10:00:00Z') });
    await page.clock.pauseAt(new Date('2026-10-17T10:00:01Z'));
    await chat.evaluate((element) => element.click());
    await expect(
      hero.getByRole('dialog', { name: 'Conversation' }),
    ).toBeVisible();
    await page.clock.runFor(300);
    const messages = hero.getByRole('list', {
      name: 'Welcome Back Night conversation',
    });
    const turns = messages.locator(':scope > li');
    await expect(turns).not.toHaveCount(4);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.runFor(16);
    await expect(turns).toHaveCount(4);
    await expect(
      messages.getByText(
        'Added a 1:1 version with the same wording and artwork.',
      ),
    ).toBeVisible();
    await page.clock.runFor(10_000);
    await expect(turns).toHaveCount(4);
    await expect(messages.getByLabel('Irsal is writing')).toHaveCount(0);
  });
}

for (const width of [320, 1440]) {
  test(`Share edge tooltips remain inside the scrolling row at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 960 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ready(page);
    const hero = page.locator(replica);
    await hero.scrollIntoViewIfNeeded();
    await openShare(hero);
    for (const name of ['Instagram', 'TikTok']) {
      const button = hero.getByRole('button', { name, exact: true });
      await button.evaluate((element) =>
        element.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
      );
      await button.hover();
      await expect(button.locator('[class*="tooltip"]')).toHaveCSS(
        'opacity',
        '1',
      );
      expect(
        await button.evaluate((element) => {
          const tip = element
            .querySelector('[class*="tooltip"]')
            .getBoundingClientRect();
          const row = element.closest('ul').getBoundingClientRect();
          return (
            tip.left >= row.left - 0.5 &&
            tip.right <= row.right + 0.5 &&
            tip.top >= row.top - 0.5 &&
            tip.bottom <= row.bottom + 0.5
          );
        }),
      ).toBe(true);
    }
  });
}

for (const width of [1440, 390]) {
  test(`Canvas sizes its poster from the space around it at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ready(page);
    const hero = page.locator(replica);
    await hero.getByRole('button', { name: 'Open poster' }).click();
    for (const step of [0, 1, 2]) {
      if (step) {
        await hero.getByRole('button', { name: 'Next poster' }).click();
        await expect(hero.getByText(`${step + 1} / 3`)).toBeVisible();
        await expect(hero.locator('[aria-busy="true"]')).toHaveCount(0);
      }
      const geometry = await hero.locator('figure').evaluate((figure) => {
        const art = figure.getBoundingClientRect();
        const image = figure.querySelector('img').getBoundingClientRect();
        const tools = figure.nextElementSibling.getBoundingClientRect();
        const canvas = figure.parentElement.getBoundingClientRect();
        const frame = figure
          .closest('[data-studio-demo]')
          .getBoundingClientRect();
        const composer = figure
          .closest('[data-studio-demo]')
          .querySelector(
            '[aria-label="Ask Irsal…"], button[class*="composerField"]',
          )
          ?.getBoundingClientRect();
        return {
          image: [image.width, image.height],
          art: [art.width, art.height],
          share: art.height / frame.height,
          gap: tools.top - art.bottom,
          above: tools.bottom <= art.top,
          clear: !composer || art.bottom <= composer.top,
          inside:
            art.left >= canvas.left &&
            art.right <= canvas.right &&
            tools.bottom <= canvas.bottom + 0.5,
        };
      });
      // The picture fills its frame exactly, whichever image file the browser
      // picked for this screen, and stays whole above the composer.
      expect(Math.abs(geometry.image[0] - geometry.art[0])).toBeLessThan(0.5);
      expect(Math.abs(geometry.image[1] - geometry.art[1])).toBeLessThan(0.5);
      expect(geometry.inside).toBe(true);
      expect(geometry.clear).toBe(true);
      if (width > 700) {
        // Poster's one job is the poster: 514 of the canvas's 750px, with
        // its tools in the header row above it.
        expect(geometry.share).toBeGreaterThan(0.68);
        expect(geometry.above).toBe(true);
      } else {
        expect(geometry.gap).toBeGreaterThan(0);
        expect(geometry.gap).toBeLessThan(30);
      }
    }
  });
}

test('Canvas preserves one complete poster while the next image loads', async ({
  page,
}) => {
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  let requested = false;
  await page.route(/\/landing\/.*welcome-back-square/, async (route) => {
    requested = true;
    await pending;
    await route.continue();
  });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ready(page);
    const hero = page.locator(replica);
    await hero.scrollIntoViewIfNeeded();
    await hero.getByRole('button', { name: 'Open poster' }).click();
    const poster = hero.locator('figure img');
    await poster.evaluate((image) => image.decode());
    await hero.getByRole('button', { name: 'Next poster' }).click();
    await expect.poll(() => requested).toBe(true);
    await expect(poster).toHaveCount(1);
    expect(await poster.evaluate((image) => image.naturalWidth > 0)).toBe(true);
    await expect(hero.locator('figure')).toHaveCSS('opacity', '1');
    release();
    await expect
      .poll(() =>
        poster.evaluate((image) =>
          image.currentSrc.includes('welcome-back-square'),
        ),
      )
      .toBe(true);
    await poster.evaluate((image) => image.decode());
    await expect(hero.getByText('2 / 3')).toBeVisible();
  } finally {
    release();
  }
});

test('The ticket code scans as an Irsal ticket', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  const code = page.locator('#journey-door svg[data-payload]');
  await code.scrollIntoViewIfNeeded();
  const { default: jsQR } = await import('jsqr');
  const { default: sharp } = await import('sharp');
  const { data, info } = await sharp(await code.screenshot())
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  expect(decoded?.data).toBe(await code.getAttribute('data-payload'));
  expect(decoded?.data).toMatch(/^irsal-ticket:[0-9a-f-]{36}$/);
});

for (const colorScheme of ['light', 'dark']) {
  test(`Overscroll and contact show the page color in ${colorScheme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await ready(page);
    const expected = 'rgb(247, 247, 244)';
    // A bounce past any edge reveals the root, so it must match the page.
    const colors = await page.evaluate(() => ({
      html: getComputedStyle(document.documentElement).backgroundColor,
      body: getComputedStyle(document.body).backgroundColor,
      page: getComputedStyle(document.querySelector('[data-landing-refresh]'))
        .backgroundColor,
    }));
    expect(colors).toEqual({ html: expected, body: expected, page: expected });
    await page
      .locator('header')
      .getByRole('link', { name: 'Talk to the team', exact: true })
      .click();
    await expect(page.locator('.landing-contact-page')).toHaveCSS(
      'background-color',
      expected,
    );
  });
}

for (const width of [390, 1440, 1920]) {
  test(`Header and footer align with the content column at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ready(page);
    const edges = await page.evaluate(() => {
      const box = (selector) =>
        document.querySelector(selector).getBoundingClientRect();
      const column = box('#try');
      return {
        column: [column.left, column.right],
        headerLogo: box('header [aria-label="Irsal home"]').left,
        headerAction: box('header [class*="headerActions"] a:last-child').right,
        footerLogo: box('footer [aria-label="Irsal home"]').left,
        footerLinks: [box('footer nav').left, box('footer nav').right],
        footerRule: [box('footer small').left, box('footer small').right],
      };
    });
    const [left, right] = edges.column;
    const near = (value, target) => Math.abs(value - target) <= 1;
    expect(near(edges.headerLogo, left)).toBe(true);
    expect(near(edges.headerAction, right)).toBe(true);
    expect(near(edges.footerLogo, left)).toBe(true);
    expect(
      near(edges.footerRule[0], left) && near(edges.footerRule[1], right),
    ).toBe(true);
    // Links sit at the right on wide screens and under the logo on phones.
    expect(
      near(
        width >= 700 ? edges.footerLinks[1] : edges.footerLinks[0],
        width >= 700 ? right : left,
      ),
    ).toBe(true);
  });
}

for (const width of [768, 1024, 1194, 1440]) {
  test(`Summary tiles keep even rows at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ready(page);
    // A taller tile would stretch its neighbour and leave an empty panel.
    // Pictures in a row share their top and bottom edges; descriptions take
    // the spare height.
    const boxes = await page.locator(tiles.join(',')).evaluateAll((sections) =>
      sections.map((section) => {
        const tile = section.getBoundingClientRect();
        const media = section
          .querySelector('[class*="tileMedia"]')
          .getBoundingClientRect();
        return {
          top: Math.round(tile.top),
          bottom: Math.round(tile.bottom),
          mediaTop: Math.round(media.top),
          media: Math.round(media.height),
        };
      }),
    );
    expect(boxes.every((box) => box.media >= 360 && box.media <= 440)).toBe(
      true,
    );
    for (const box of boxes) {
      const row = boxes.filter((other) => other.top === box.top);
      expect(row.every((other) => other.bottom === box.bottom)).toBe(true);
      expect(row.every((other) => other.mediaTop === box.mediaTop)).toBe(true);
    }
  });
}

test('Cards keep their text apart on a 320px phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 658 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  const overflowing = await page
    .locator(
      '#journey-budget li, #journey-learn [class*="split"] > span, #journey-learn li',
    )
    .evaluateAll((items) =>
      items.flatMap((item) =>
        [...item.children]
          .filter((child) => child.textContent.trim())
          .filter((child) => child.scrollWidth > child.clientWidth + 1)
          .map((child) => child.textContent.trim()),
      ),
    );
  expect(overflowing).toEqual([]);
  const rows = await page.locator('#journey-budget li').evaluateAll((items) =>
    items.map((item) => {
      const boxes = [...item.children].map((child) =>
        child.getBoundingClientRect(),
      );
      return boxes.every((box, index) =>
        boxes
          .slice(index + 1)
          .every(
            (other) =>
              box.right <= other.left + 0.5 ||
              other.right <= box.left + 0.5 ||
              box.bottom <= other.top + 0.5 ||
              other.bottom <= box.top + 0.5,
          ),
      );
    }),
  );
  expect(rows.every(Boolean)).toBe(true);
});

/** Text and controls in a picture that another element covers. */
async function coveredInPictures(page) {
  return page.evaluate(async () => {
    const out = [];
    const clipOf = (el, stop) => {
      let rect = { left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 };
      for (let node = el.parentElement; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
          const r = node.getBoundingClientRect();
          rect = {
            left: Math.max(rect.left, r.left),
            top: Math.max(rect.top, r.top),
            right: Math.min(rect.right, r.right),
            bottom: Math.min(rect.bottom, r.bottom),
          };
        }
        if (node === stop) break;
      }
      return rect;
    };
    const panels = document.querySelectorAll(
      '[class*="media_"], [class*="tileMedia"]',
    );
    for (const panel of panels) {
      panel.scrollIntoView({ block: 'center' });
      await new Promise((resolve) => setTimeout(resolve, 100));
      const section = panel.closest('section').id;
      for (const el of panel.querySelectorAll('*')) {
        if (el.closest('[data-studio-demo]')) continue;
        if (el.closest('svg') && el.tagName !== 'svg') continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || Number(style.opacity) === 0)
          continue;
        const control = el.matches(
          'button, [class*="reserve"], [class*="admit"], [class*="sendButton"], [class*="scheduleButton"], [class*="recenter"]',
        );
        const texts = [...el.childNodes].filter(
          (node) => node.nodeType === 3 && node.textContent.trim(),
        );
        if (!control && !texts.length) continue;
        const rects = control
          ? [el.getBoundingClientRect()]
          : texts.flatMap((node) => {
              const range = document.createRange();
              range.selectNodeContents(node);
              return [...range.getClientRects()];
            });
        const clip = clipOf(el, panel);
        for (const rect of rects) {
          if (rect.width < 3 || rect.height < 3) continue;
          const y = (rect.top + rect.bottom) / 2;
          const covered = [
            rect.left + 2,
            (rect.left + rect.right) / 2,
            rect.right - 2,
          ]
            .filter(
              (x) =>
                x >= clip.left &&
                x <= clip.right &&
                y >= clip.top &&
                y <= clip.bottom,
            )
            .some((x) => {
              const hit = document.elementFromPoint(x, y);
              return (
                hit && !(el === hit || el.contains(hit) || hit.contains(el))
              );
            });
          if (covered) {
            out.push(`${section}: ${el.textContent.trim().slice(0, 30)}`);
            break;
          }
        }
      }
      for (const list of panel.querySelectorAll(
        '[class*="chatBody"], [class*="transcript"]',
      )) {
        const shown = [...list.children].filter(
          (child) => getComputedStyle(child).display !== 'none',
        );
        const outer = list.getBoundingClientRect();
        // The assistant keeps its request whole and lets the reply pass
        // under the fade above its voice controls when the panel is short;
        // Create ends on its newest message.
        if (list.closest('[data-assistant-demo]')) {
          if (shown[0].getBoundingClientRect().top < outer.top - 1)
            out.push(`${section}: request cut by the top edge`);
          continue;
        }
        const inner = shown.at(-1).getBoundingClientRect();
        if (inner.top < outer.top - 1 || inner.bottom > outer.bottom + 1)
          out.push(`${section}: newest message out of view`);
      }
    }
    return out;
  });
}

for (const width of [320, 1024, 1440]) {
  test(`Pictures never cover their own text or buttons at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ready(page);
    expect(await coveredInPictures(page)).toEqual([]);
  });
}

test('Chat windows keep their newest message or request in view when the window resizes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 650, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  await page.locator('#work').scrollIntoViewIfNeeded();
  await page.setViewportSize({ width: 560, height: 900 });
  await page.locator('#work').scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      page
        .locator('#work [class*="chatBody"]')
        .evaluate(
          (list) => list.scrollHeight - list.clientHeight - list.scrollTop,
        ),
    )
    .toBeLessThan(1);
  // The assistant keeps its request whole at the top instead.
  await expect
    .poll(() =>
      page
        .locator('#assistant [class*="transcript"]')
        .evaluate(
          (list) =>
            list.getBoundingClientRect().top -
            list.firstElementChild.getBoundingClientRect().top,
        ),
    )
    .toBeLessThan(1);
});

test('Loops hold while the contact screen covers the landing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await ready(page);
  const assistant = page.locator('[data-assistant-demo]');
  await page.locator('#assistant').scrollIntoViewIfNeeded();
  await expect
    .poll(() => assistant.getAttribute('data-step'), { timeout: 10_000 })
    .not.toBe('6');
  await page
    .locator('header')
    .getByRole('link', { name: 'Talk to the team', exact: true })
    .click();
  await expect(page.locator('.landing-contact-page')).toBeFocused();
  await expect(assistant).toHaveAttribute('data-paused', 'true');
  const held = await assistant.getAttribute('data-step');
  await page.waitForTimeout(3_000);
  await expect(assistant).toHaveAttribute('data-step', held);
  await page.keyboard.press('Escape');
  await expect(assistant).not.toHaveAttribute('data-paused', 'true');
  await expect
    .poll(() => assistant.getAttribute('data-step'), { timeout: 10_000 })
    .not.toBe(held);
});

/** Every task card's box stays inside its column, before and after a move. */
async function cardsInsideColumns(scope) {
  return scope.evaluate((root) =>
    [...root.querySelectorAll('[data-column] [data-task]')]
      .map((card) => {
        const column = card.closest('[data-column]').getBoundingClientRect();
        const box = card.getBoundingClientRect();
        const spill = Math.max(
          column.top - box.top,
          box.bottom - column.bottom,
          column.left - box.left,
          box.right - column.right,
        );
        return spill > 0.5
          ? `${card.dataset.task} by ${Math.round(spill)}px`
          : '';
      })
      .filter(Boolean),
  );
}

for (const width of [1440, 1280, 1024, 834, 768, 430, 390, 360]) {
  test(`Task cards stay inside their columns at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ready(page);
    const board = page.locator(planDemo);
    await board.scrollIntoViewIfNeeded();
    expect(await cardsInsideColumns(board)).toEqual([]);
    await taskTitle(board, 'cards').focus();
    await page.keyboard.press('ArrowRight');
    await expect(
      taskTitle(board.locator('[data-column="doing"]'), 'cards'),
    ).toBeFocused();
    expect(await cardsInsideColumns(board)).toEqual([]);

    const hero = page.locator(replica);
    await hero.scrollIntoViewIfNeeded();
    await openPlan(hero);
    expect(await cardsInsideColumns(hero)).toEqual([]);
    await taskTitle(hero, 'cards').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(
      taskTitle(hero.locator('[data-column="done"]'), 'cards'),
    ).toBeFocused();
    expect(await cardsInsideColumns(hero)).toEqual([]);
  });
}

for (const width of [1440, 390]) {
  test(`Every chat composer is the same pill at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await ready(page);
    const shapes = await page.locator(root).evaluate((element) =>
      [
        ...element.querySelectorAll(
          '[class*="composer_"]:not([class*="composerA"]):not([class*="composerF"]), [class*="chatComposer"]',
        ),
      ].map((bar) => {
        const box = bar.getBoundingClientRect();
        const scale = box.width / bar.offsetWidth;
        const style = getComputedStyle(bar);
        const actions = [...bar.children].filter(
          (child) => child.getBoundingClientRect().width < box.height,
        );
        return {
          height: Math.round(bar.offsetHeight),
          pill:
            parseFloat(style.borderTopLeftRadius) * scale >= box.height / 2 - 1,
          inset: Math.round(
            (actions[0].getBoundingClientRect().left - box.left) / scale,
          ),
          circles: actions.every(
            (action) =>
              Math.round(action.offsetWidth) === 44 &&
              getComputedStyle(action).borderRadius === '50%',
          ),
        };
      }),
    );
    expect(shapes.length).toBeGreaterThanOrEqual(2);
    for (const shape of shapes)
      expect(shape).toEqual({
        height: 52,
        pill: true,
        inset: 5,
        circles: true,
      });
  });
}

for (const width of [1440, 1024, 768, 390, 360]) {
  test(`Pause never sits on a window or card at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await ready(page);
    for (const id of ['#assistant', '#work', '#journey-door']) {
      const section = page.locator(id);
      await section.scrollIntoViewIfNeeded();
      const toggle = section.getByRole('button', { name: /animation/ });
      await expect(toggle).toBeVisible();
      const overlap = await toggle.evaluate((button) => {
        const a = button.getBoundingClientRect();
        return Math.max(
          0,
          ...[
            ...button.parentElement.querySelectorAll(
              'figure, [class*="window"]',
            ),
          ].map((card) => {
            const b = card.getBoundingClientRect();
            return (
              Math.max(
                0,
                Math.min(a.right, b.right) - Math.max(a.left, b.left),
              ) *
              Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
            );
          }),
        );
      });
      expect(overlap, `${id} Pause overlap`).toBe(0);
    }
  });
}
