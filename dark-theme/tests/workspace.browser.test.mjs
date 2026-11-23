/** Exercise native-extension rendering and workspace interactions with isolated fixture data. */

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, extname, sep } from "node:path";
import { installFixture, LINKS } from "./browser-fixture.mjs";

const { chromium } = await import(process.env.CURIUS_PLAYWRIGHT_MODULE || "playwright");
const ROOT = fileURLToPath(new URL("../fork/", import.meta.url));
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
let server;
let browser;
let baseUrl;

before(async () => {
  server = createServer(async (request, response) => {
    const filename = resolve(ROOT, `.${new URL(request.url, "http://localhost").pathname}`);
    if (!filename.startsWith(ROOT + (ROOT.endsWith(sep) ? "" : sep))) {
      response.writeHead(403).end();
      return;
    }
    try {
      const content = await readFile(filename);
      response.writeHead(200, { "Content-Type": MIME[extname(filename)] || "application/octet-stream" }).end(content);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => server?.close(resolve));
});

async function openPage(options = {}, beforeNavigate = async () => {}) {
  const page = await browser.newPage({ viewport: { width: 1512, height: 982 } });
  page.setDefaultTimeout(5_000);
  await installFixture(page, options);
  await beforeNavigate(page);
  await page.goto(`${baseUrl}/newtab.html`);
  await page.locator("#todo-title").waitFor();
  return page;
}

test("native center shows ten chronological recent saves, including multiple saves per person", async () => {
  const page = await openPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.locator(".curius-native-center").waitFor();
  await page.locator(".workspace-bookshelf .shelf-item").first().waitFor();
  await page.waitForFunction(() => document.querySelectorAll(".recent-save").length === 10);
  assert.equal(await page.locator(".recent-person").getByText("Reader 1", { exact: true }).count(), 2);
  assert.equal(await page.locator(".recent-save").getByText("Unrelated public save", { exact: true }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "More recents", exact: true }).isVisible(), true);
  assert.equal(await page.getByRole("tab").count(), 4);
  assert.equal(await page.locator(".shelf-item").count(), 12);
  const left = await page.locator(".workspace-todos").boundingBox();
  const center = await page.locator(".curius-native-center").boundingBox();
  const right = await page.locator(".workspace-bookshelf").boundingBox();
  assert.ok(left.x + left.width < center.x);
  assert.ok(center.x + center.width < right.x);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
  if (process.env.CURIUS_SCREENSHOT_PATH) {
    const task = page.getByRole("textbox", { name: "New task", exact: true });
    await task.fill("Read the saved essay");
    await task.press("Enter");
    await task.fill("Write a note on tools for thought");
    await task.press("Enter");
    await page.getByRole("checkbox", { name: "Complete Read the saved essay", exact: true }).check();
    await page.screenshot({ path: process.env.CURIUS_SCREENSHOT_PATH, fullPage: true });
  }
  await page.close();
});

test("More recents reveals older saves without a today-only filter", async () => {
  const page = await openPage();
  await page.getByRole("button", { name: "More recents", exact: true }).waitFor();
  await page.getByRole("button", { name: "More recents", exact: true }).click();
  assert.equal(await page.locator(".recent-save").count(), 14);
  assert.equal(await page.locator(".recent-person").getByText("Reader 1", { exact: true }).count(), 3);
  await page.locator(".recents-list").getByText("An older save from yesterday", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "More recents", exact: true }).isVisible(), false);
  await page.close();
});

test("history outages preserve latest saves and surface the degradation", async () => {
  const page = await openPage({}, async (page) => {
    await page.route("https://curius.app/api/groupLinks", (route) => route.fulfill({ status: 503, json: {}, headers: {
      "Access-Control-Allow-Origin": route.request().headers().origin,
      "Access-Control-Allow-Credentials": "true",
    } }));
  });
  await page.waitForFunction(() => document.querySelectorAll(".recent-save").length === 10);
  assert.match(await page.locator(".recents-status").textContent(), /Showing each person’s latest save/);
  assert.equal(await page.locator(".recent-person").getByText("Reader 1", { exact: true }).count(), 1);
  await page.close();
});

test("a failed followed-user read exposes retry and never displays unscoped history", async () => {
  const pattern = "https://curius.app/api/users/42/followingLinks";
  const page = await openPage({}, async (page) => {
    await page.route(pattern, (route) => route.fulfill({ status: 500, json: {}, headers: {
      "Access-Control-Allow-Origin": route.request().headers().origin,
      "Access-Control-Allow-Credentials": "true",
    } }));
  });
  await page.getByRole("button", { name: "Retry recents", exact: true }).waitFor();
  assert.equal(await page.locator(".recent-save").count(), 0);
  await page.unroute(pattern);
  await page.getByRole("button", { name: "Retry recents", exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll(".recent-save").length === 10);
  assert.equal(await page.locator(".recents-status").textContent(), "");
  await page.close();
});

test("profile-style bookshelf rows show metadata and search bookmarks", async () => {
  const page = await openPage();
  await page.locator(".shelf-item").first().waitFor();
  assert.equal(await page.locator(".shelf-item time").count(), 12);
  assert.equal(await page.locator(".shelf-highlight-count").textContent(), "1 highlight");
  assert.equal(await page.locator(".shelf-tag").textContent(), "Design");
  assert.equal(await page.locator(".shelf-excerpt").count(), 0);
  const search = page.getByRole("searchbox", { name: "Search my bookshelf", exact: true });
  await search.fill("tools for thought");
  await page.waitForFunction(() => document.querySelectorAll(".shelf-item").length === 1);
  assert.equal(await page.locator(".shelf-item-title").textContent(), LINKS[1].title);
  await search.fill("no matching bookmark");
  await page.getByText("No bookmarks match your search.", { exact: true }).waitFor();
  await search.fill("");
  await page.waitForFunction(() => document.querySelectorAll(".shelf-item").length === 12);
  await page.close();
});

test("todo controls add, complete, reopen, and remove tasks without remote writes", async () => {
  const page = await openPage();
  const writes = [];
  page.on("request", (request) => { if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method())) writes.push(request.url()); });
  const input = page.getByRole("textbox", { name: "New task", exact: true });
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  assert.equal(await page.locator(".todo-status").textContent(), "Enter a task first.");
  await input.fill("Read the saved essay");
  await input.press("Enter");
  const checkbox = page.getByRole("checkbox", { name: "Complete Read the saved essay", exact: true });
  assert.equal(await page.getByLabel("Open tasks", { exact: true }).textContent(), "1");
  await checkbox.check();
  assert.equal(await page.getByLabel("Open tasks", { exact: true }).textContent(), "0");
  await checkbox.uncheck();
  assert.equal(await page.getByLabel("Open tasks", { exact: true }).textContent(), "1");
  await page.getByRole("button", { name: "Delete Read the saved essay", exact: true }).click();
  assert.equal(await page.locator(".todo-item").count(), 0);
  await input.fill("<img src=x onerror=alert(1)>");
  await input.press("Enter");
  assert.equal(await page.locator(".todo-list img").count(), 0);
  assert.deepEqual(writes, []);
  await page.reload();
  await page.locator("#todo-title").waitFor();
  assert.equal(await page.locator(".todo-item").count(), 0);
  await page.close();
});

test("bookshelf segments filter data, show notes, paginate, and support keyboard navigation", async () => {
  const page = await openPage();
  await page.locator(".shelf-item").first().waitFor();
  await page.getByRole("tab", { name: "Favorites", exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll(".shelf-item").length === 4);
  await page.getByRole("tab", { name: "To Read", exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll(".shelf-item").length === 6);
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await page.getByText("Keep the interface close to the reading.", { exact: true }).waitFor();
  assert.equal(await page.locator(".shelf-item").count(), 1);
  await page.getByRole("tab", { name: "Notes", exact: true }).press("Home");
  await page.locator(".shelf-item").first().waitFor();
  assert.equal(await page.getByRole("tab", { name: "Pages", exact: true }).getAttribute("aria-selected"), "true");
  await page.getByRole("button", { name: "Load more", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".shelf-more").hidden);
  assert.equal(await page.locator(".shelf-item").count(), 12);
  await page.close();
});

test("bookshelf failures can be retried without losing the selected segment", async () => {
  const page = await openPage();
  await page.locator(".shelf-item").first().waitFor();
  await page.route("https://curius.app/api/users/42/links?*", (route) => route.fulfill({ status: 500,
    json: { error: "Fixture failure" }, headers: {
      "Access-Control-Allow-Origin": route.request().headers().origin,
      "Access-Control-Allow-Credentials": "true",
    } }));
  await page.getByRole("tab", { name: "Favorites", exact: true }).click();
  await page.getByRole("button", { name: "Try again", exact: true }).waitFor();
  assert.match(await page.locator(".shelf-status").textContent(), /500/);
  await page.unroute("https://curius.app/api/users/42/links?*");
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll(".shelf-item").length === 4);
  assert.equal(await page.getByRole("tab", { name: "Favorites", exact: true }).getAttribute("aria-selected"), "true");
  await page.close();
});

test("layout remains expanded without horizontal overflow at laptop and mobile widths", async () => {
  const page = await openPage();
  await page.locator(".shelf-item").first().waitFor();
  for (const width of [1280, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.locator(".workspace-bookshelf").isVisible(), true);
    assert.equal(await page.locator(".workspace-todos").isVisible(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `overflow at ${width}px`);
    if (width === 390 && process.env.CURIUS_MOBILE_SCREENSHOT_PATH) {
      await page.screenshot({ path: process.env.CURIUS_MOBILE_SCREENSHOT_PATH, fullPage: true });
    }
  }
  await page.close();
});

test("signed-out users see a bookshelf login state", async () => {
  const page = await openPage({ signedIn: false });
  await page.getByText("Sign in to Curius to see your saved pages here.", { exact: true }).waitFor();
  assert.equal(await page.locator(".shelf-item").count(), 0);
  await page.close();
});
