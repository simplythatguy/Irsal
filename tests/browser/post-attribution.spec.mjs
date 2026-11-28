import { mkdir, readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { eventId, installStudio, screen } from "./fixture.mjs";
import { prepareShareMedia } from "./studio-share-fixture.mjs";

// Every API call is served by the in-memory fixtures; nothing reaches a
// database, social provider or image service.
const evidence = "work/post-attribution";
const alias = "long-table-dinner";
const publishedPostId = "00000000-0000-4000-8000-000000000003";
const widths = [1440, 390];
const shot = (name) => `${evidence}/${name}.png`;

async function install(page, { width = 1440, theme = "light" } = {}) {
  await mkdir(evidence, { recursive: true });
  await page.setViewportSize({ width, height: width < 640 ? 844 : 960 });
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await installStudio(page);
  await page.evaluate(
    await readFile(
      new URL("../fixtures/organizer-ui-browser.js", import.meta.url),
      "utf8",
    ),
  );
  await page.addStyleTag({
    content: "#studio-fixture-label{display:none!important}",
  });
}

async function publishPage(page, state = "open") {
  await page.evaluate(
    ({ id, state, alias }) => {
      const current = window.__operationsQA.registrations.get(id);
      Object.assign(current, {
        state,
        slug: "fixture-long-table",
        publicSlug: alias,
      });
    },
    { id: eventId, state, alias },
  );
}

async function openReview(page, accountLabel) {
  await prepareShareMedia(page);
  await screen(page, "#publish/" + eventId);
  await page
    .getByRole("button", {
      name: accountLabel,
      exact: true,
      includeHidden: true,
    })
    .click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  // Accounts with a single post type skip the Post types step.
  const review = page.locator(".share-current-review");
  const types = page.getByRole("region", { name: "Post types" });
  await expect(review.or(types)).toBeVisible();
  if (await types.isVisible())
    await types.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(review).toBeVisible();
  const caption = review.getByRole("textbox", { name: /caption$/ });
  await expect(caption).not.toHaveValue("");
  return { review, caption };
}

async function shareAndReadTarget(page) {
  const share = page.getByRole("button", { name: "Share this post" });
  await expect(share).toBeEnabled();
  await share.click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__eventQA.writes.filter(
            (w) => w.path === "/api/publish" && w.method === "POST",
          ).length,
      ),
    )
    .toBe(1);
  return page.evaluate(
    () =>
      window.__eventQA.writes.find((w) => w.path === "/api/publish").body
        .targets[0],
  );
}

// Scroll the nearest scrolling ancestor to its end, as an organizer would.
async function scrollToEnd(locator) {
  await locator.evaluate((element) => {
    for (let node = element; node; node = node.parentElement)
      if (
        node.scrollHeight > node.clientHeight + 1 &&
        /(auto|scroll)/.test(getComputedStyle(node).overflowY)
      ) {
        node.scrollTop = node.scrollHeight;
        return;
      }
  });
}

const X = "Select X (Twitter) account Northstar · x";
const LINKEDIN = "Select LinkedIn account Northstar · linkedin";
const INSTAGRAM = "Select Instagram account Northstar · Edmonton";

test.describe("Share review event link", () => {
  for (const width of widths)
    test(`X with a published page shows the link and sends it (${width}px)`, async ({
      page,
    }) => {
      await install(page, { width });
      await publishPage(page);
      const { review } = await openReview(page, X);
      const origin = new URL(page.url()).origin;
      const line = review.locator("p.share-post-link");
      await expect(line).toHaveText(`${new URL(origin).host}/e/${alias}?via=…`);
      await expect(line.locator("svg")).toHaveCount(1);
      // The ellipsised span must not push the line outside the review column.
      const fits = await line.evaluate((p) => {
        const r = p.getBoundingClientRect();
        const box = p.closest(".share-current-review").getBoundingClientRect();
        return r.left >= box.left - 0.5 && r.right <= box.right + 0.5;
      });
      expect(fits).toBe(true);
      await page.screenshot({ path: shot(`share-x-link-${width}`) });
      await review.screenshot({ path: shot(`share-x-link-${width}-review`) });
      await line.scrollIntoViewIfNeeded();
      await page.screenshot({ path: shot(`share-x-link-${width}-scrolled`) });
      await scrollToEnd(review);
      await page.screenshot({ path: shot(`share-x-link-${width}-end`) });
      const target = await shareAndReadTarget(page);
      expect(target.link).toBe(`${origin}/e/${alias}`);
    });

  test("the review's actions span its post, and the receipt's actions share one width", async ({
    page,
  }) => {
    await install(page);
    await publishPage(page);
    const { review } = await openReview(page, X);
    const box = (selector) =>
      review.locator(selector).first().evaluate((element) => {
        const r = element.getBoundingClientRect();
        return { left: r.left, right: r.right };
      });
    const card = await box(".share-review-card");
    const skip = await box(".share-skip");
    const share = await box(".share-publish");
    expect(Math.abs(skip.left - card.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(share.right - card.right)).toBeLessThanOrEqual(1);
    await shareAndReadTarget(page);
    const group = page.locator(".share-result-actions");
    await expect(group.getByRole("button", { name: "Done", exact: true })).toBeVisible();
    const widths = await group
      .locator(":scope > *")
      .evaluateAll((elements) => elements.map((e) => Math.round(e.getBoundingClientRect().width)));
    expect(new Set(widths).size).toBe(1);
  });

  test("LinkedIn counter includes the link and its code", async ({ page }) => {
    await install(page);
    await publishPage(page);
    const { review, caption } = await openReview(page, LINKEDIN);
    const origin = new URL(page.url()).origin;
    const text = await caption.inputValue();
    expect(text).not.toContain("/e/");
    const posted = `${text.trimEnd()}\n\n${origin}/e/${alias}?via=${"x".repeat(16)}`;
    await expect(review.locator(".share-caption-tools > span")).toHaveText(
      new RegExp(`^${Array.from(posted).length} / \\d`),
    );
    await expect(review.locator("p.share-post-link")).toContainText(
      `/e/${alias}?via=…`,
    );
    const target = await shareAndReadTarget(page);
    expect(target.link).toBe(`${origin}/e/${alias}`);
  });

  test("X in dark mode shows the link line", async ({ page }) => {
    await install(page, { theme: "dark" });
    await publishPage(page);
    const { review } = await openReview(page, X);
    await expect(review.locator("p.share-post-link")).toContainText(
      `/e/${alias}?via=…`,
    );
    await page.screenshot({ path: shot("share-x-link-1440-dark") });
    await review.screenshot({ path: shot("share-x-link-1440-dark-review") });
  });

  for (const width of widths)
    test(`Instagram with a published page shows the reason and sends no link (${width}px)`, async ({
      page,
    }) => {
      await install(page, { width });
      await publishPage(page);
      const { review, caption } = await openReview(page, INSTAGRAM);
      const line = review.locator("p.share-post-link");
      await expect(line).toHaveText(
        "Instagram captions can’t hold a clickable link.",
      );
      await expect(line.locator("svg")).toHaveCount(0);
      const text = await caption.inputValue();
      await expect(review.locator(".share-caption-tools > span")).toHaveText(
        new RegExp(`^${Array.from(text).length} / \\d`),
      );
      await page.screenshot({ path: shot(`share-instagram-reason-${width}`) });
      await line.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: shot(`share-instagram-reason-${width}-scrolled`),
      });
      await review.screenshot({
        path: shot(`share-instagram-reason-${width}-review`),
      });
      const target = await shareAndReadTarget(page);
      expect(target).not.toHaveProperty("link");
    });

  test("an unpublished page shows nothing and sends no link", async ({
    page,
  }) => {
    await install(page);
    const { review } = await openReview(page, X);
    await expect(review.locator("p.share-post-link")).toHaveCount(0);
    await review.screenshot({ path: shot("share-x-unpublished-1440-review") });
    const target = await shareAndReadTarget(page);
    expect(target).not.toHaveProperty("link");
  });
});

async function openPost(page, edit) {
  await page.evaluate(
    ({ id, edit }) => {
      const post = window.__studioQA.posts.find((p) => p.id === id);
      const account = window.__eventQA.accounts.find(
        (a) => a.platform === edit.platform,
      );
      Object.assign(post, {
        account,
        link: edit.link,
        guests: edit.guests,
        caption: "Long Table dinner, Oct 24. Join us.",
      });
    },
    { id: publishedPostId, edit },
  );
  await screen(
    page,
    `#analytics/posts?event=${eventId}&post=${publishedPostId}`,
  );
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Performance", exact: true })
    .click();
  const metrics = dialog.locator(".event-post-metrics");
  await expect(metrics).toBeVisible();
  return { dialog, metrics };
}

const metric = (metrics, label) =>
  metrics.locator("div").filter({
    has: metrics.page().locator("dt", { hasText: new RegExp(`^${label}$`) }),
  });

test.describe("Monitoring post detail", () => {
  for (const width of widths)
    for (const theme of ["light", "dark"])
      test(`X post with guests shows Going and Checked in (${width}px, ${theme})`, async ({
        page,
      }) => {
        await install(page, { width, theme });
        const link = `http://localhost/e/${alias}?via=AbCdEfGh12345678`;
        const { dialog, metrics } = await openPost(page, {
          platform: "x",
          link,
          guests: { going: 31, checkedIn: 24 },
        });
        await expect(metric(metrics, "Going").locator("dd")).toHaveText("31");
        await expect(metric(metrics, "Checked in").locator("dd")).toHaveText(
          "24",
        );
        await expect(
          dialog.getByText(/can’t hold a clickable link/),
        ).toHaveCount(0);
        await page.screenshot({
          path: shot(`monitoring-x-guests-${width}-${theme}`),
        });
        await dialog.screenshot({
          path: shot(`monitoring-x-guests-${width}-${theme}-dialog`),
        });
        await dialog.getByRole("button", { name: "Post", exact: true }).click();
        await expect(dialog.locator(".social-delivery-caption")).toHaveText(
          `Long Table dinner, Oct 24. Join us.\n\n${link}`,
        );
        await dialog.screenshot({
          path: shot(`monitoring-x-receipt-${width}-${theme}-dialog`),
        });
      });

  for (const width of widths)
    test(`a post row reads the same at ${width}px: its state on the meta line, metrics under the caption`, async ({
      page,
    }) => {
      await install(page, { width });
      await screen(page, `#analytics/posts?event=${eventId}`);
      const row = page.locator(".event-post-row").filter({
        has: page.locator(".event-post-row-metrics"),
      }).first();
      await expect(row).toBeVisible();
      await expect(row.locator(".social-status")).toHaveCount(1);
      await expect(row.locator(".event-post-row-heading small .social-status")).toBeVisible();
      const top = (selector) =>
        row.locator(selector).evaluate((e) => e.getBoundingClientRect().top);
      const captionBottom = await row
        .locator(".event-post-caption")
        .evaluate((e) => e.getBoundingClientRect().bottom);
      expect(await top(".event-post-row-metrics")).toBeGreaterThanOrEqual(captionBottom);
      await expect(row.locator(".event-post-row-metrics dd").first()).not.toHaveText("0");
    });

  test("a post with only Going hides zero Checked in", async ({ page }) => {
    await install(page);
    const { dialog, metrics } = await openPost(page, {
      platform: "linkedin",
      link: `http://localhost/e/${alias}?via=AbCdEfGh12345679`,
      guests: { going: 3, checkedIn: 0 },
    });
    await expect(metric(metrics, "Going").locator("dd")).toHaveText("3");
    await expect(metric(metrics, "Checked in")).toHaveCount(0);
    await dialog.screenshot({
      path: shot("monitoring-going-only-1440-dialog"),
    });
  });

  for (const width of widths)
    for (const theme of ["light", "dark"])
      test(`Instagram post without a link shows no guest figures or reason (${width}px, ${theme})`, async ({
        page,
      }) => {
        await install(page, { width, theme });
        const { dialog, metrics } = await openPost(page, {
          platform: "instagram",
          link: null,
          guests: null,
        });
        await expect(metric(metrics, "Going")).toHaveCount(0);
        await expect(metric(metrics, "Checked in")).toHaveCount(0);
        await expect(
          dialog.getByText(/can’t hold a clickable link/),
        ).toHaveCount(0);
        await page.screenshot({
          path: shot(`monitoring-instagram-${width}-${theme}`),
        });
        await dialog.screenshot({
          path: shot(`monitoring-instagram-${width}-${theme}-dialog`),
        });
      });
});

const reportPosts = [
  {
    id: "p1",
    event: "The Long Table",
    platform: "x",
    account: "Northstar · x",
    post_type: "post",
    posted_at: "2026-10-14T16:00:00.000Z",
    going: 12,
    checked_in: 0,
  },
  {
    id: "p2",
    event: "The Long Table",
    platform: "linkedin",
    account: "Northstar · linkedin",
    post_type: "post",
    posted_at: "2026-10-15T16:00:00.000Z",
    going: 5,
    checked_in: 3,
  },
  {
    id: "p3",
    event: "The Long Table",
    platform: "whatsapp",
    account: "Northstar · whatsapp",
    post_type: "message",
    posted_at: "2026-10-16T16:00:00.000Z",
    going: 0,
    checked_in: 2,
  },
];

async function openReports(page, posts) {
  await page.evaluate(
    ({ id, posts }) => {
      const report = window.__organizerQA.reports.get(id);
      report.posts = posts;
      report.sources = [{ label: "Direct link", registrations: 3, people: 8 }];
    },
    { id: eventId, posts },
  );
  await screen(page, `#guests/${eventId}?view=reports`);
  const section = page.locator(".event-registration-reports");
  await expect(section.getByText("Direct link", { exact: true })).toBeVisible();
  return section.locator("table").filter({
    has: page.locator("thead th", { hasText: /^Post$/ }),
  });
}

test.describe("Guests reports posts table", () => {
  for (const width of widths)
    test(`rows label each post and blank zero cells (${width}px)`, async ({
      page,
    }) => {
      await install(page, { width });
      const table = await openReports(page, reportPosts);
      await expect(table).toHaveCount(1);
      await expect(table.locator("thead th")).toHaveText([
        "Post",
        "Going",
        "Checked in",
      ]);
      const rows = table.locator("tbody tr");
      await expect(rows).toHaveCount(3);
      const cells = await rows.evaluateAll((trs) =>
        trs.map((tr) => [
          tr.querySelector("th").firstChild.textContent,
          ...[...tr.querySelectorAll("td")].map((td) => td.textContent),
        ]),
      );
      expect(cells).toEqual([
        ["X post", "12", ""],
        ["LinkedIn post", "5", "3"],
        ["WhatsApp message", "", "2"],
      ]);
      await expect(rows.first().locator("small")).toContainText(
        "Northstar · x ·",
      );
      const overflow = await table.evaluate(
        (t) => t.parentElement.scrollWidth - t.parentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
      await table.scrollIntoViewIfNeeded();
      await page.screenshot({ path: shot(`reports-posts-${width}`) });
      await table.screenshot({ path: shot(`reports-posts-${width}-table`) });
    });

  test("no posts means no posts table", async ({ page }) => {
    await install(page);
    const table = await openReports(page, []);
    await expect(table).toHaveCount(0);
    await page
      .locator(".event-registration-reports")
      .getByText("Direct link", { exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: shot("reports-no-posts-1440") });
  });
});
