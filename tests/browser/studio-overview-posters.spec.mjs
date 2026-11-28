import { mkdir } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { checkPage } from 'lintapple';
import { installStudio, eventId, screen } from './fixture.mjs';
import { studioUiPolicy } from './studio-ui-policy.mjs';

const evidence = 'work/redesign-shots/a/home-posters';

for (const width of [320, 390, 768, 1440])
  for (const theme of ['light', 'dark']) {
    test(`Home shows each event's complete latest poster at ${width}px ${theme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 960 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await installStudio(page);
      const expected = await page.evaluate(async (firstId) => {
        const { imageDocument } = await import('/lib/image-design.ts');
        const { blankCampaign } = await import('/lib/document.ts');
        const qa = window.__eventQA;
        const template = structuredClone(qa.events.get(firstId));
        qa.events.clear();
        return [
          ['Community dinner', 'portrait', 1080, 1350, '#80513d'],
          ['Open-air cinema', 'landscape', 1920, 1080, '#314749'],
          ['Weekend market', 'square', 1080, 1080, '#576345'],
          ['Gallery opening', 'story', 1080, 1920, '#6a4a65'],
          ['New event draft', 'portrait', 1080, 1350, null],
        ].map(([name, format, w, h, color], i) => {
          const event = structuredClone(template);
          event.id =
            i === 0
              ? firstId
              : '10000000-0000-4000-8000-' + String(800 + i).padStart(12, '0');
          event.name = name;
          event.updatedAt = new Date(Date.now() - i * 1000).toISOString();
          event.document = color ? template.document : blankCampaign().document;
          event.activeCanvasId = 'older';
          event.generation = color
            ? {
                pipeline: 'image-chat-v1',
                timings: {},
                completedAt: '2026-10-13T12:00:00.000Z',
              }
            : undefined;
          let latest;
          if (color) {
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${color}"/><rect x="24" y="24" width="${w - 48}" height="${h - 48}" fill="none" stroke="#f5eade" stroke-width="8"/><circle cx="${w * 0.68}" cy="${h * 0.29}" r="${Math.min(w, h) * 0.22}" fill="#d8b889"/><text x="${w * 0.08}" y="${h * 0.64}" font-family="Georgia" font-size="${Math.min(w, h) * 0.075}" fill="#fff8ee">${name}</text><text x="${w * 0.08}" y="${h * 0.76}" font-family="Arial" font-size="${Math.min(w, h) * 0.025}" fill="#fff8ee">OCTOBER 24 · EDMONTON</text><text x="${w * 0.08}" y="${h * 0.9}" font-family="Arial" font-size="${Math.min(w, h) * 0.019}" fill="#fff8ee">SIMULATED PREVIEW FIXTURE</text></svg>`;
            latest = URL.createObjectURL(
              new Blob([svg], { type: 'image/svg+xml' }),
            );
          }
          event.canvases = [
            {
              id: 'older',
              name: 'Earlier poster',
              format: event.canvasFormat,
              document: event.document,
              generation: event.generation,
            },
            ...(latest
              ? [
                  {
                    id: 'latest',
                    name: 'Latest poster',
                    format,
                    document: imageDocument(latest, format),
                    generation: {
                      pipeline: 'image-chat-v1',
                      timings: {},
                      completedAt: '2026-10-13T13:00:00.000Z',
                    },
                  },
                ]
              : []),
            {
              id: 'empty',
              name: 'Unfinished poster',
              format: 'portrait',
              document: blankCampaign().document,
            },
          ];
          if (i === 0)
            [event.canvases[0], event.canvases[1]] = [
              event.canvases[1],
              event.canvases[0],
            ];
          if (!color) event.messages = [];
          qa.events.set(event.id, event);
          return { id: event.id, source: latest ?? null };
        });
      }, eventId);

      await screen(page, '#events');
      const cards = page.locator('.studio-home-row');
      await expect(cards).toHaveCount(5);
      for (const entry of expected) {
        const card = page.locator(`.studio-home-row[href$="/${entry.id}"]`);
        const preview = card.locator('.studio-home-thumb img');
        if (entry.source) {
          await expect(preview).toHaveAttribute('src', entry.source);
          await expect
            .poll(() =>
              preview.evaluate((img) => img.complete && img.naturalWidth > 0),
            )
            .toBe(true);
          await expect(preview).toHaveCSS('object-fit', 'contain');
        } else {
          await expect(preview).toHaveCount(0);
          await expect(card.locator('.studio-home-thumb')).toBeVisible();
        }
      }

      const geometry = await cards.evaluateAll((elements) =>
        elements.map((card) => {
          const frame = card
            .querySelector('.studio-home-thumb')
            .getBoundingClientRect();
          return {
            width: frame.width,
            height: frame.height,
            cardRight: card.getBoundingClientRect().right,
          };
        }),
      );
      for (const rect of geometry) {
        expect(rect.width).toBeCloseTo(56, 0);
        expect(rect.height).toBeCloseTo(70, 0);
        expect(rect.cardRight).toBeLessThanOrEqual(width);
      }
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        )
        .toBe(true);
      expect(
        await page.evaluate(
          (id) => window.__eventQA.events.get(id).activeCanvasId,
          eventId,
        ),
      ).toBe('older');

      const report = await checkPage(page, studioUiPolicy(width));
      const relevant = await page.evaluate(
        (findings) =>
          findings.filter((finding) =>
            document
              .querySelector(finding.selector)
              ?.closest('.studio-home-row'),
          ),
        report.findings,
      );
      const blocking = new Set([
        'font-size',
        'font-family',
        'control-size',
        'horizontal-overflow',
        'viewport-bounds',
        'accessible-name',
        'aria-reference',
      ]);
      expect(relevant.filter((finding) => blocking.has(finding.rule))).toEqual(
        [],
      );
      await mkdir(evidence, { recursive: true });
      await page.screenshot({
        path: `${evidence}/overview-${width}-${theme}.png`,
        fullPage: true,
      });
      await cards.last().scrollIntoViewIfNeeded();
      await page.screenshot({
        path: `${evidence}/overview-lower-${width}-${theme}.png`,
        fullPage: true,
      });
      const first = cards.first();
      await first.focus();
      await expect(first).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/#event\/[^/?]+$/);
    });
  }
