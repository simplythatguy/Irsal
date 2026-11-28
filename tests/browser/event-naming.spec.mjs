import { test, expect } from '@playwright/test';
import { eventId, installStudio, screen } from './fixture.mjs';

const title = (page) => page.locator('.studio-header .event-current-title');

async function send(page, text) {
  const composer = page.getByRole('textbox', { name: 'Message Irsal' });
  await composer.fill(text);
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await expect(composer).toHaveValue('');
  await expect(
    page.getByRole('button', { name: 'Stop assistant', exact: true }),
  ).toHaveCount(0);
}

test('a new event waits through greetings, names later context, and keeps a manual rename', async ({
  page,
}) => {
  await installStudio(page);
  await screen(page, '#events');
  await page
    .locator('.studio-home')
    .getByRole('button', { name: 'New event', exact: true })
    .click();
  await expect(page).toHaveURL(/#events\?create=1/);
  const create = page.getByRole('dialog', { name: 'New event' });
  const field = create.getByRole('textbox', { name: 'Describe your event' });
  const name = create.locator('.create-event-name');
  await expect(field).toHaveValue('');
  async function describe(text) {
    await field.fill(text);
    await field.press('Enter');
    await expect(field).toHaveValue('');
    // The sentence moves into its sent bubble at once; Create is done once it stops filling in.
    await expect(create.getByText('Filling in')).toHaveCount(0);
  }

  await describe('hello');
  await expect(name).toHaveText('New event');
  await describe('Can you help me plan an event?');
  await expect(name).toHaveText('New event');

  await describe("We're planning a campus coding night on October 24.");
  await expect(name).toHaveText('Campus Coding Night');
  const savedId = await page.evaluate(
    () =>
      [...window.__eventQA.events.values()].find(
        (event) => event.name === 'Campus Coding Night',
      )?.id,
  );
  expect(savedId).toBeTruthy();

  await page.keyboard.press('Escape');
  await expect(create).toBeHidden();
  await expect(
    page.getByRole('link', { name: /Campus Coding Night/ }),
  ).toBeVisible();
  await page.getByRole('link', { name: /The Long Table/ }).click();
  await expect(title(page)).toHaveText('The Long Table');
  await screen(page, '#event/' + savedId);
  await expect(title(page)).toHaveText('Campus Coding Night');
  await title(page).dblclick();
  const rename = page.getByRole('textbox', {
    name: 'Rename event',
    exact: true,
  });
  await rename.fill('Code Together');
  await rename.press('Enter');
  await expect(title(page)).toHaveText('Code Together');
  await send(page, 'The event is called Campus Hackathon.');
  await expect(title(page)).toHaveText('Code Together');
  expect(
    await page.evaluate((id) => window.__eventQA.events.get(id).name, savedId),
  ).toBe('Code Together');
});

test('opening an existing untitled event recovers its name from a later saved user turn', async ({
  page,
}) => {
  await installStudio(page);
  await page.evaluate((id) => {
    const event = window.__eventQA.events.get(id);
    event.name = 'Untitled event';
    event.event.title = 'Untitled event';
    event.messages = [
      { id: crypto.randomUUID(), role: 'user', text: 'hello' },
      {
        id: crypto.randomUUID(),
        role: 'assistant',
        text: 'Maybe a Winter Gala?',
      },
      {
        id: crypto.randomUUID(),
        role: 'user',
        text: 'Our event is called Campus Coding Night.',
      },
    ];
    window.__eventQA.messages.set(id, event.messages);
  }, eventId);
  await screen(page, '#event/' + eventId);
  await expect(title(page)).toHaveText('Campus Coding Night');
  await screen(page, '#events');
  await expect(
    page.getByRole('link', { name: /Campus Coding Night/ }),
  ).toBeVisible();
  expect(
    await page.evaluate((id) => window.__eventQA.events.get(id).name, eventId),
  ).toBe('Campus Coding Night');
});
