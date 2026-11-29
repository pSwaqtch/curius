/** Verify bookshelf disclosure, native navigation, and stable symmetric layout. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createBrowserHarness } from "./browser-harness.mjs";
import { SINGLE_CLICK_DELAY_MS } from "../workspace/bookshelf-toggle.mjs";

const { openPage } = createBrowserHarness();
const GEOMETRY_TOLERANCE_PX = 1;

test("bookshelf is hidden and unfetched by default; equal side columns keep the center fixed", async () => {
  const reads = [];
  const page = await openPage({}, async (page) => {
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/trpc/bookmark.listByHandle") reads.push(request.url());
    });
  });
  await page.waitForFunction(() => document.querySelectorAll(".recent-save").length === 10);
  assert.equal(await page.locator(".workspace-bookshelf").isVisible(), false);
  assert.equal(reads.length, 0);
  const nav = page.getByRole("link", { name: "My bookshelf", exact: true });
  for (const [width, height] of [[1512, 982], [1280, 720], [1024, 600]]) {
    await page.setViewportSize({ width, height });
    const before = await page.locator(".curius-native-center").boundingBox();
    assert.ok(Math.abs(before.x + before.width / 2 - width / 2) <= GEOMETRY_TOLERANCE_PX, "center is in the viewport's middle");
    await nav.dblclick();
    await page.locator(".shelf-item").first().waitFor();
    const left = await page.locator(".workspace-todos").boundingBox();
    const right = await page.locator(".workspace-bookshelf").boundingBox();
    const after = await page.locator(".curius-native-center").boundingBox();
    assert.ok(Math.abs(left.width - right.width) <= GEOMETRY_TOLERANCE_PX, "todo and bookshelf widths match");
    assert.ok(Math.abs(before.x - after.x) <= GEOMETRY_TOLERANCE_PX, "opening does not shift the center");
    assert.ok(Math.abs(before.width - after.width) <= GEOMETRY_TOLERANCE_PX, "opening does not resize the center");
    assert.equal(await nav.getAttribute("aria-expanded"), "true");
    assert.equal(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1), true);
    await page.getByRole("button", { name: "Close bookshelf", exact: true }).click();
    assert.equal(await page.locator(".workspace-bookshelf").isVisible(), false);
    assert.equal(await nav.getAttribute("aria-expanded"), "false");
  }
  assert.equal(reads.length, 1, "reopening uses the existing tab's bookshelf state");
  if (process.env.CURIUS_HIDDEN_SCREENSHOT_PATH) {
    await page.setViewportSize({ width: 1512, height: 982 });
    await page.screenshot({ path: process.env.CURIUS_HIDDEN_SCREENSHOT_PATH, fullPage: true });
  }
  await page.close();
});

test("a normal single click retains the native bookshelf destination", async () => {
  const page = await openPage();
  const nav = page.getByRole("link", { name: "My bookshelf", exact: true });
  const destination = await nav.getAttribute("href");
  await nav.click();
  await page.waitForURL(destination);
  assert.equal(page.url(), destination);
  await page.close();
});

test("double click opens inline and cancels the pending single-click navigation", async () => {
  const page = await openPage({}, async (page) => { await page.clock.install(); });
  const originalUrl = page.url();
  await page.getByRole("link", { name: "My bookshelf", exact: true }).dblclick();
  await page.locator(".workspace-bookshelf").waitFor();
  await page.clock.fastForward(SINGLE_CLICK_DELAY_MS * 2);
  assert.equal(page.url(), originalUrl);
  assert.equal(await page.locator(".workspace-bookshelf").isVisible(), true);
  await page.close();
});

test("Alt+Enter opens inline and Escape closes with focus returned to the top link", async () => {
  const page = await openPage();
  const nav = page.getByRole("link", { name: "My bookshelf", exact: true });
  await nav.focus();
  await nav.press("Alt+Enter");
  await page.locator(".workspace-bookshelf").waitFor();
  await page.getByRole("searchbox", { name: "Search my bookshelf", exact: true }).press("Escape");
  assert.equal(await page.locator(".workspace-bookshelf").isVisible(), false);
  assert.equal(await nav.evaluate((node) => node === document.activeElement), true);
  await page.close();
});

test("keyboard Enter keeps native navigation", async () => {
  const page = await openPage();
  const nav = page.getByRole("link", { name: "My bookshelf", exact: true });
  const destination = await nav.getAttribute("href");
  await nav.press("Enter");
  await page.waitForURL(destination);
  assert.equal(page.url(), destination);
  await page.close();
});

test("closing preserves search state and reloading starts hidden again", async () => {
  const page = await openPage({ openShelf: true });
  const search = page.getByRole("searchbox", { name: "Search my bookshelf", exact: true });
  await search.fill("tools for thought");
  await page.waitForFunction(() => document.querySelectorAll(".shelf-item").length === 1);
  await page.getByRole("button", { name: "Close bookshelf", exact: true }).click();
  await page.getByRole("link", { name: "My bookshelf", exact: true }).dblclick();
  assert.equal(await search.inputValue(), "tools for thought");
  assert.equal(await page.locator(".shelf-item").count(), 1);
  await page.reload();
  await page.locator("#todo-title").waitFor();
  assert.equal(await page.locator(".workspace-bookshelf").isVisible(), false);
  await page.close();
});
