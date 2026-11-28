import { expect, test } from '@playwright/test';

// Run with the isolated harness server:
//   npx vite --config tests/browser/harness/vite.config.mjs
//   IRSAL_UI_TEST_URL=http://localhost:3113 npx playwright test create-chat-sheet
const harness = '/tests/browser/harness/create-chat.html';
const shots = process.env.IRSAL_SHOTS_DIR;
const widths = [
  { name: 'desktop', width: 1440, height: 960 },
  { name: 'phone', width: 390, height: 844 },
];

async function open(page, view, theme = 'light') {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return ['localhost', '127.0.0.1'].includes(url.hostname) ? route.continue() : route.abort();
  });
  await page.goto(`${harness}?view=${view}&theme=${theme}`);
}
const calls = (page, name) =>
  page.evaluate((name) => window.harnessCalls.filter((call) => call.name === name).map((call) => call.args), name);
const settled = (page) =>
  page.evaluate(() =>
    Promise.all(document.getAnimations().filter((animation) => animation.timeline instanceof DocumentTimeline && animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished)),
  );
async function shot(page, name, settle = true) {
  if (!shots) return;
  if (settle) await settled(page);
  await page.screenshot({ path: `${shots}/${name}.png` });
}

test('empty or whitespace input creates nothing and closing an untouched sheet creates nothing', async ({ page }) => {
  await open(page, 'create');
  const field = page.getByRole('textbox', { name: 'Describe your event' });
  await expect(field).toBeFocused();
  await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();
  await field.fill('   ');
  await field.press('Enter');
  await page.getByRole('button', { name: 'Make poster' }).click();
  await expect(field, 'the empty poster slot hands over to the field').toBeFocused();
  await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
  await field.fill('');
  await page.keyboard.press('Escape');
  expect(await calls(page, 'onCreateDraft')).toEqual([]);
  expect(await calls(page, 'onClose')).toHaveLength(1);
});

test('closing after typing keeps a draft with the typed text', async ({ page }) => {
  await open(page, 'create');
  await page.getByRole('textbox', { name: 'Describe your event' }).fill('Quiz night');
  await page.keyboard.press('Escape');
  await expect.poll(() => calls(page, 'onClose')).toHaveLength(1);
  const [[fields]] = await calls(page, 'onCreateDraft');
  expect(fields).toMatchObject({ name: 'Quiz night', text: 'Quiz night' });
});

for (const size of widths)
  test(`the Close control closes the sheet, keeping a draft only after input, ${size.name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page, 'create');
    const close = page.getByRole('button', { name: 'Close', exact: true });
    expect(await close.evaluate((element) => element.offsetWidth)).toBeGreaterThanOrEqual(size.width <= 640 ? 44 : 36);
    await expect(close).toBeInViewport({ ratio: 1 });
    await close.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await calls(page, 'onCreateDraft')).toEqual([]);
    expect(await calls(page, 'onClose')).toHaveLength(1);
    await shot(page, `create-closed-${size.name}-light`);

    await open(page, 'create');
    await page.getByRole('textbox', { name: 'Describe your event' }).fill('Quiz night');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const [[fields]] = await calls(page, 'onCreateDraft');
    expect(fields).toMatchObject({ name: 'Quiz night', text: 'Quiz night' });
  });

test('the send arrow stays neutral until there is input', async ({ page }) => {
  await open(page, 'create');
  const send = page.getByRole('button', { name: 'Send' });
  const fill = () => send.evaluate((element) => getComputedStyle(element).backgroundColor);
  const brand = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.background = 'var(--studio-brand-fill)';
    document.body.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  });
  expect(await fill()).not.toBe(brand);
  await page.getByRole('textbox', { name: 'Describe your event' }).fill('Quiz night');
  await expect.poll(fill).toBe(brand);
});

for (const theme of ['light', 'dark'])
  test(`a disabled Publish is a neutral well with muted ink, and solid blue once available, ${theme}`, async ({ page }) => {
    await open(page, 'create', theme);
    const publish = page.getByRole('button', { name: 'Publish', exact: true });
    const look = () =>
      publish.evaluate((element) => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--ds-ink-disabled)';
        probe.style.backgroundColor = 'var(--studio-brand-fill)';
        element.append(probe);
        const { color: muted, backgroundColor: brand } = getComputedStyle(probe);
        probe.remove();
        const style = getComputedStyle(element);
        return { disabled: element.disabled, color: style.color, muted, brand, background: style.backgroundColor, image: style.backgroundImage, opacity: style.opacity };
      });
    const disabled = await look();
    expect(disabled.disabled).toBe(true);
    expect(disabled.color).toBe(disabled.muted);
    expect(disabled.image, 'the neutral well covers the blue').not.toBe('none');
    expect(disabled.opacity).toBe('1');
    for (const step of [1, 2, 3]) await page.evaluate((step) => window.harnessFill(step), step);
    await expect(publish).toBeEnabled();
    const enabled = await look();
    expect(enabled.background).toBe(enabled.brand);
    expect(enabled.image).toBe('none');
  });

test('a short entry becomes the name and a sentence goes to the assistant', async ({ page }) => {
  await open(page, 'create');
  const field = page.getByRole('textbox', { name: 'Describe your event' });
  await field.fill('Welcome Back Night');
  await field.press('Enter');
  await expect(page.getByRole('heading', { name: 'Welcome Back Night' })).toBeVisible();
  await expect(field, 'a named event no longer asks for a name').toHaveAttribute('placeholder', 'Describe a change…');
  expect(await calls(page, 'onSentence')).toEqual([]);
  const sentence = 'Welcome back night for new students on Friday at 8pm in the courtyard, with a poster.';
  await field.fill(sentence);
  await field.press('Enter');
  expect(await calls(page, 'onSentence')).toEqual([[sentence]]);
  expect(await calls(page, 'onCreateDraft')).toHaveLength(1);
});

for (const theme of ['light', 'dark'])
  for (const size of widths)
    test(`Create fill sequence and success card, ${size.name} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await open(page, 'create', theme);
      await expect(page.getByText('Free · Unlimited')).toBeVisible();
      await expect(page.getByText('Add plan')).toBeVisible();
      await expect(page.getByText('Unlisted')).toBeVisible();
      await expect(page.getByText('Northgate Student Union')).toBeVisible();
      await expect(page.getByText('Name, date, place, poster and tickets go on a public page.')).toHaveCount(0);
      await expect(page.locator('[data-slot="dialog-overlay"]'), 'Create is a sheet over a dim').toBeVisible();
      await expect(page.getByRole('button', { name: 'Save draft' }), 'a typed draft keeps itself, so there is no Save draft').toHaveCount(0);
      const box = (locator) => locator.boundingBox();
      await settled(page);
      const [title, close, publish, field, rows] = await Promise.all([
        box(page.locator('.create-event-name')),
        box(page.getByRole('button', { name: 'Close', exact: true })),
        box(page.getByRole('button', { name: 'Publish', exact: true })),
        box(page.locator('.create-event-field')),
        box(page.locator('.create-event-rows')),
      ]);
      const chevron = await box(page.locator('.create-event-rows .ds-value-row svg').last());
      const edge = chevron.x + chevron.width;
      const centre = (b) => b.y + b.height / 2;
      expect(Math.abs(centre(close) - centre(title)), 'the × centres on the title line').toBeLessThanOrEqual(1);
      expect(Math.abs(publish.x + publish.width - edge), "Publish ends on the rows' chevrons").toBeLessThanOrEqual(1);
      expect(publish.y, 'Publish sits under the rows').toBeGreaterThan(rows.y + rows.height);
      expect(field.y, 'the composer follows the action row').toBeGreaterThan(publish.y + publish.height);
      expect(Math.abs(field.x + field.width - edge), "the composer ends on the rows' chevrons").toBeLessThanOrEqual(1);
      if (size.width > 640) {
        const poster = await box(page.locator('.create-event-cover'));
        expect(Math.abs(poster.y + poster.height - (rows.y + rows.height)), 'the poster slot and the rows end on one line').toBeLessThanOrEqual(1);
        expect(Math.abs(poster.width / poster.height - 0.8), 'the poster slot is 4:5').toBeLessThanOrEqual(0.01);
        expect(Math.abs(field.x - poster.x), "the composer starts on the poster's left edge").toBeLessThanOrEqual(1);
        const sheet = await box(page.locator('.create-event'));
        expect(sheet.width, 'a 760px sheet').toBeCloseTo(760, 0);
        expect(Math.abs(sheet.x + sheet.width / 2 - size.width / 2), 'centred').toBeLessThanOrEqual(1);
        expect(size.height - (sheet.y + sheet.height), 'the sheet hugs its content').toBeGreaterThan(100);
      } else {
        expect(size.height - (field.y + field.height), 'the phone composer sits at the bottom').toBeLessThanOrEqual(40);
        expect((await box(page.locator('.create-event'))).width, 'the phone sheet spans the screen').toBeCloseTo(size.width, 0);
        // One group, one width: Publish spans the column the composer spans.
        expect(Math.abs(publish.x - field.x), "Publish starts on the composer's left edge").toBeLessThanOrEqual(1);
        expect(Math.abs(publish.width - field.width), 'Publish is as wide as the composer').toBeLessThanOrEqual(1);
      }
      await expect(page.locator('.create-event-name'), 'the title names the sheet until a name is saved').toHaveText('New event');
      await expect(page.locator('.create-event-cover-name'), 'the empty poster lays out an untitled name').toHaveText('Untitled event');
      await shot(page, `create-empty-${size.name}-${theme}`);
      await page.getByRole('textbox', { name: 'Describe your event' }).fill('Rooftop Jazz Night');
      await expect(page.locator('.create-event-cover-name'), 'a typed name echoes in the poster, before Send').toHaveText('Rooftop Jazz Night');
      await expect(page.locator('.create-event-name'), 'the title waits for the saved name').toHaveText('New event');
      await page.getByRole('textbox', { name: 'Describe your event' }).fill(
        'Welcome back night for new students on Friday at 8pm in the Student Union Courtyard.',
      );
      await expect(page.getByRole('button', { name: 'Make poster' })).toBeEnabled();
      await shot(page, `create-typed-${size.name}-${theme}`);
      await settled(page);
      const top = (await page.locator('.create-event').boundingBox()).y;
      for (const step of [1, 2, 3]) await page.evaluate((step) => window.harnessFill(step), step);
      await expect(page.locator('[data-fresh]').first()).toBeVisible();
      await shot(page, `create-fresh-${size.name}-${theme}`, false);
      await expect(page.getByRole('button', { name: 'Publish' })).toBeEnabled();
      await page.evaluate(() => {
        window.harnessFill(4);
        window.harnessFill(5);
        window.harnessFill(6);
      });
      await expect(page.getByText('Making poster')).toBeVisible();
      await expect(page.getByText('Free · 150 spots')).toBeVisible();
      await expect(page.getByText('4\u00a0tasks')).toBeVisible();
      await shot(page, `create-filling-${size.name}-${theme}`);
      await page.evaluate(() => window.harnessFill(7));
      await expect(page.getByRole('img', { name: 'Welcome Back Night poster' })).toBeVisible();
      await settled(page);
      expect((await page.locator('.create-event').boundingBox()).y, 'the sheet keeps its top while it fills').toBeCloseTo(top, 0);
      // The filled rows and the poster are the reward; no line narrates what is already on screen.
      await expect(page.locator('.create-event').getByText(/^Filled /)).toHaveCount(0);
      await shot(page, `create-filled-${size.name}-${theme}`);
      await page.getByRole('button', { name: 'Publish' }).click();
      expect(await calls(page, 'onPublish')).toHaveLength(1);
      await page.evaluate(() => window.harnessFill(8));
      await expect(page.getByRole('heading', { name: 'Event published.' })).toBeVisible();
      await expect(page.getByText('Welcome Back Night is live.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'View page' })).toBeVisible();
      // One group, one width: the link field spans the button row with the buttons' height and radius.
      const [link, view, share] = await Promise.all([
        box(page.locator('.ds-link-field')),
        box(page.getByRole('button', { name: 'View page' })),
        box(page.getByRole('button', { name: 'Share', exact: true })),
      ]);
      expect(Math.abs(link.x - view.x), 'the link starts on the buttons\' left edge').toBeLessThanOrEqual(1);
      expect(Math.abs(link.x + link.width - (share.x + share.width)), 'the link ends on the buttons\' right edge').toBeLessThanOrEqual(1);
      expect(link.height, 'the link is as tall as the buttons').toBeCloseTo(view.height, 0);
      expect(await page.locator('.ds-link-field').evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe('10px');
      await shot(page, `create-success-${size.name}-${theme}`);
      await page.getByRole('button', { name: 'Share' }).click();
      expect(await calls(page, 'onShare')).toEqual([['draft-1']]);
    });

for (const [width, height] of [[1440, 900], [1440, 800], [1280, 800], [1024, 768], [390, 844]])
  test(`a typed name prints once outside the field and Publish shares the composer's group, ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, 'create');
    const field = page.getByRole('textbox', { name: 'Describe your event' });
    await expect(page.locator('.create-event-cover-name')).toHaveText('Untitled event');
    await field.fill('Rooftop Jazz Night');
    await expect(page.locator('.create-event-cover-name')).toHaveText('Rooftop Jazz Night');
    const visible = await page.locator('.create-event').evaluate((sheet) => {
      const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
      let count = 0;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!node.textContent.includes('Rooftop Jazz Night') || parent.closest('.sr-only, [aria-hidden="true"], textarea')) continue;
        if (parent.getBoundingClientRect().width > 0) count++;
      }
      return count;
    });
    expect(visible, 'the unsent name echoes only in the poster slot').toBe(1);
    const [publish, composer] = await Promise.all([
      page.getByRole('button', { name: 'Publish', exact: true }).boundingBox(),
      page.locator('.create-event-field').boundingBox(),
    ]);
    if (width <= 640) {
      expect(Math.abs(publish.x - composer.x), 'phone Publish starts with the composer').toBeLessThanOrEqual(1);
      expect(Math.abs(publish.width - composer.width), 'phone Publish spans the composer').toBeLessThanOrEqual(1);
    }
    expect(Math.abs(publish.x + publish.width - (composer.x + composer.width)), 'Publish ends on the composer').toBeLessThanOrEqual(1);
  });

test('Create offers Expand after its portal remounts without another keystroke', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'create');
  await page.evaluate(() => [1, 2, 3].forEach(window.harnessFill));
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toBeEnabled();
  const message = 'Make the poster warmer and put the date underneath the title.';
  const field = page.getByRole('textbox', { name: 'Describe your event' });
  await field.fill(message);
  await expect(page.getByRole('button', { name: 'Expand message' })).toBeHidden();
  // Publish review hides Create's portal while retaining the component and unsent draft.
  await page.evaluate(() => window.harnessSetCreateOpen(false));
  await expect(field).toHaveCount(0);
  await page.evaluate(() => window.harnessSetCreateOpen(true));
  await expect(field).toHaveValue(message);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Expand message' })).toBeVisible();
  await page.getByRole('button', { name: 'Expand message' }).click();
  await expect(page.getByRole('button', { name: 'Collapse message' })).toBeVisible();
  await expect(field).toHaveValue(message);
});

test('with no active organization Create first asks for one name', async ({ page }) => {
  await open(page, 'no-org');
  await expect(page.getByRole('heading', { name: 'Name your organization' })).toBeVisible();
  await shot(page, 'create-organization-desktop-light');
  await page.getByRole('textbox', { name: 'Organization name' }).fill('Northgate');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('textbox', { name: 'Describe your event' })).toBeVisible();
  expect(await calls(page, 'onCreateOrganization')).toEqual([['Northgate']]);
});

for (const theme of ['light', 'dark'])
  for (const size of widths)
    test(`Chat sheet opens over the screen and closes back to it, ${size.name} ${theme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await open(page, 'composer', theme);
      const scrolled = await page.locator('#screen').evaluate((screen) => {
        screen.scrollTop = 400;
        return screen.scrollTop;
      });
      expect(scrolled).toBeGreaterThan(0);
      await expect(page.getByRole('textbox', { name: 'Message Irsal' })).toHaveAttribute('placeholder', 'Ask Irsal…');
      await shot(page, `composer-${size.name}-${theme}`);
      const conversation = page.getByRole('button', { name: 'Conversation, new reply' });
      await conversation.click();
      const sheet = page.getByRole('complementary', { name: 'Conversation' });
      await expect(sheet).toBeVisible();
      await sheet.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
      const box = await sheet.boundingBox();
      // The docked panel is clamp(360px, 30vw, 420px) wide at the window's edge; phones take the full width.
      if (size.width > 640) {
        expect(Math.round(box.width)).toBe(Math.round(Math.min(420, Math.max(360, size.width * 0.3))));
        expect(Math.round(box.x + box.width)).toBe(size.width);
      } else expect(Math.round(box.width)).toBe(size.width);
      await shot(page, `chat-sheet-${size.name}-${theme}`);
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
      await expect(conversation).toBeFocused();
      expect(await page.locator('#screen').evaluate((screen) => screen.scrollTop)).toBe(scrolled);
      await conversation.click();
      await page.getByRole('button', { name: 'Close conversation' }).click();
      await expect(sheet).toBeHidden();
    });

test('reduced motion removes the sheet animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'sheet');
  const animation = await page
    .getByRole('complementary', { name: 'Conversation' })
    .evaluate((sheet) => getComputedStyle(sheet).animationName);
  expect(animation).toBe('none');
});
