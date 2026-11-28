import { test, expect } from '@playwright/test';

async function expectFieldFocus(input) {
  await input.focus();
  const style = await input.evaluate(element => {
    const field = element.parentElement;
    return {
      innerOutline: getComputedStyle(element).outlineStyle,
      fieldOutline: getComputedStyle(field).outlineStyle,
      fieldOutlineWidth: parseFloat(getComputedStyle(field).outlineWidth),
      fieldRadius: parseFloat(getComputedStyle(field).borderTopLeftRadius),
    };
  });
  expect(style.innerOutline).toBe('none');
  expect(style.fieldOutline).toBe('solid');
  expect(style.fieldOutlineWidth).toBe(2);
  expect(style.fieldRadius).toBeGreaterThan(0);
}

for (const width of [390, 1440]) {
  test(`Public composite fields focus their rounded container at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/events');
    await expectFieldFocus(page.getByRole('textbox', { name: 'What are you looking for?', exact: true }));
    await page.getByRole('button', { name: /^Filters/ }).click();
    const panel = page.getByRole('dialog', { name: 'Filters', exact: true });
    await expectFieldFocus(panel.getByRole('textbox', { name: 'Location', exact: true }));
  });
}
