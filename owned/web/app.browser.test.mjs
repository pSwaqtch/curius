/** Verify the owned reading desk against isolated local API fixtures and real workspace modules. */

import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, extname } from "node:path";

const { chromium } = await import(process.env.CURIUS_PLAYWRIGHT_MODULE || "playwright");
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const MIME = { ".html": "text/html", ".mjs": "text/javascript", ".css": "text/css" };
const OWNER = Object.freeze({ id: 7, firstName: "Ada", lastName: "Reader", userLink: "ada" });
const FRIEND = Object.freeze({ id: 3, firstName: "Sam", lastName: "Reader", userLink: "sam" });

function fixtureLinks() {
  return Array.from({ length: 3 }, (_, index) => ({
    id: index + 1, title: `Archived page ${index + 1}`, link: `https://example.com/${index + 1}`,
    snippet: "An archived passage about reading", createdDate: "2026-11-22T10:00:00Z",
    favorite: index === 0, toRead: index === 1, topics: [{ topic: "Reading" }],
    comments: [{ userId: 7, text: "My archived note" }, { userId: 3, text: "Someone else’s note" }],
    highlights: [{ userId: 7, highlight: "My highlight", comment: "My highlight note" }],
  }));
}

function createHarness() {
  let browser;
  let server;
  let baseUrl;
  before(async () => {
    server = createServer(async (request, response) => {
      const path = new URL(request.url, "http://localhost").pathname;
      const file = path.startsWith("/workspace/") ? resolve(ROOT, `../dark-theme${path}`)
        : resolve(ROOT, "web", path === "/" ? "index.html" : path.slice(1));
      try {
        const bytes = await readFile(file);
        response.writeHead(200, { "Content-Type": MIME[extname(file)] || "application/octet-stream",
          "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'" }).end(bytes);
      } catch { response.writeHead(404).end(); }
    });
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ headless: true });
  });
  after(async () => { await browser?.close(); await new Promise((resolve) => server?.close(resolve)); });
  return {
    async open(options = {}, context = null) {
      const activeContext = context || await browser.newContext({ viewport: { width: 1512, height: 982 } });
      const page = await activeContext.newPage();
      page.setDefaultTimeout(5_000);
      const requests = [];
      const failures = [];
      page.on("request", (request) => requests.push({ url: request.url(), method: request.method() }));
      page.on("pageerror", (error) => failures.push(error.message));
      let failedShelf = false;
      await page.route("**/api/**", async (route) => {
        const url = new URL(route.request().url());
        let data = {};
        let status = 200;
        if (options.empty && url.pathname === "/api/archive") { status = 404; }
        else if (url.pathname === "/api/archive") data = options.invalidMetadata ? {} : { ownerId: 7, capturedAt: "2026-11-23T10:00:00Z", coverage: { complete: false, following: options.noFollowing ? "not-exported" : "captured" } };
        else if (url.pathname === "/api/users/all") data = { users: [OWNER, FRIEND] };
        else if (/\/users\/\d+\/links$/.test(url.pathname)) {
          if (options.failShelfOnce && !failedShelf) { failedShelf = true; status = 503; }
          let links = fixtureLinks();
          if (url.searchParams.get("favorited") === "1") links = links.filter((link) => link.favorite);
          if (url.searchParams.get("toRead") === "1") links = links.filter((link) => link.toRead);
          const query = url.searchParams.get("query");
          if (query) links = links.filter((link) => link.title.toLowerCase().includes(query.toLowerCase()));
          const start = Number(url.searchParams.get("page")) * 2;
          data = { userSaved: links.slice(start, start + 2) };
        } else if (url.pathname.endsWith("/followingLinks")) data = { users: options.noFollowing ? [] : [{ user: FRIEND, link: fixtureLinks()[0] }] };
        else if (url.pathname === "/api/groupLinks") data = { users: options.noFollowing ? [] : [{ user: FRIEND, links: fixtureLinks() }] };
        else { status = 404; }
        await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });
      });
      await page.goto(baseUrl);
      if (!options.empty && !options.invalidMetadata) await page.locator("#curius-workspace:not([hidden])").waitFor();
      return { page, requests, failures };
    },
  };
}

const harness = createHarness();

test("local shell reserves the bookshelf column and never contacts upstream", async () => {
  const { page, requests, failures } = await harness.open();
  try {
    assert.equal(await page.locator("#owned-bookshelf").isVisible(), false);
    assert.match(await page.locator(".archive-status").innerText(), /Imported bookshelf.*Partial capture/);
    const before = await page.locator(".reading-desk").boundingBox();
    await page.getByRole("button", { name: "Bookshelf", exact: true }).click();
    await page.locator(".workspace-bookshelf .shelf-item").first().waitFor();
    const after = await page.locator(".reading-desk").boundingBox();
    assert.equal(after.x, before.x);
    assert.equal(after.width, before.width);
    assert.equal(await page.getByRole("button", { name: "Bookshelf", exact: true }).getAttribute("aria-expanded"), "true");
    assert.equal(await page.locator(".workspace-bookshelf .shelf-item").count(), 2);
    await page.getByRole("button", { name: "Load more", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll(".workspace-bookshelf .shelf-item").length === 3);
    assert.ok(requests.every((request) => request.url.startsWith(new URL(page.url()).origin)));
    assert.ok(requests.every((request) => request.method === "GET"));
    assert.deepEqual(failures, []);
    if (process.env.CURIUS_OWNED_SCREENSHOT_PATH) await page.screenshot({ path: process.env.CURIUS_OWNED_SCREENSHOT_PATH, fullPage: true });
  } finally { await page.close(); }
});

test("bookshelf segments, notes ownership, search, keyboard tabs, and Escape work", async () => {
  const { page } = await harness.open();
  try {
    await page.getByRole("button", { name: "Bookshelf", exact: true }).click();
    await page.getByRole("tab", { name: "Notes", exact: true }).click();
    await page.getByText("My archived note", { exact: true }).first().waitFor();
    assert.equal(await page.getByText("Someone else’s note", { exact: true }).count(), 0);
    await page.getByRole("tab", { name: "Favorites", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll(".workspace-bookshelf .shelf-item").length === 1);
    assert.match(await page.locator(".workspace-bookshelf").innerText(), /Archived page 1/);
    await page.getByRole("tab", { name: "To Read", exact: true }).click();
    await page.locator(".workspace-bookshelf").getByRole("link", { name: "Archived page 2", exact: true }).waitFor();
    await page.getByRole("tab", { name: "To Read", exact: true }).press("Home");
    assert.equal(await page.getByRole("tab", { name: "Pages", exact: true }).getAttribute("aria-selected"), "true");
    await page.getByRole("searchbox", { name: "Search my bookshelf" }).fill("page 3");
    await page.locator(".workspace-bookshelf").getByRole("link", { name: "Archived page 3", exact: true }).waitFor();
    assert.equal(await page.locator(".workspace-bookshelf .shelf-item").count(), 1);
    await page.getByRole("searchbox", { name: "Search my bookshelf" }).press("Escape");
    assert.equal(await page.locator("#owned-bookshelf").isVisible(), false);
    assert.equal(await page.getByRole("button", { name: "Bookshelf", exact: true }).evaluate((node) => node === document.activeElement), true);
  } finally { await page.close(); }
});

test("center search is paginated, clears to recents, and changes profile locally", async () => {
  const { page, requests } = await harness.open();
  try {
    const search = page.getByRole("searchbox", { name: "Search archived pages" });
    await search.fill("archived");
    await page.locator(".results-list .shelf-item").first().waitFor();
    assert.equal(await page.locator(".results-list .shelf-item").count(), 2);
    await page.getByRole("button", { name: "Load more results" }).click();
    await page.waitForFunction(() => document.querySelectorAll(".results-list .shelf-item").length === 3);
    await search.fill("");
    await page.locator(".desk-recents:not([hidden])").waitFor();
    await page.getByRole("combobox", { name: "Bookshelf owner" }).selectOption("3");
    assert.equal(await page.locator("h1").innerText(), "Sam’s reading desk");
    await search.fill("absent title");
    await page.getByText("No archived pages match this search.").waitFor();
    assert.ok(requests.some((request) => request.url.includes("/users/3/links?")));
  } finally { await page.close(); }
});

test("todos remain interactive across theme changes and themes persist across pages", async () => {
  const { page } = await harness.open();
  try {
    await page.getByRole("textbox", { name: "New task" }).fill("Read the archive");
    await page.getByRole("button", { name: "Add task", exact: true }).click();
    await page.getByRole("checkbox", { name: "Complete Read the archive" }).check();
    await page.getByRole("button", { name: "Switch to light theme" }).click();
    assert.equal(await page.locator("html").getAttribute("data-curius-theme"), "light");
    assert.equal(await page.getByRole("checkbox", { name: "Complete Read the archive" }).isChecked(), true);
    const second = await harness.open({}, page.context());
    try {
      assert.equal(await second.page.locator("html").getAttribute("data-curius-theme"), "light");
      await second.page.getByRole("button", { name: "Switch to dark theme" }).click();
      await page.waitForFunction(() => document.documentElement.dataset.curiusTheme === "dark");
    } finally { await second.page.close(); }
    await page.getByRole("checkbox", { name: "Complete Read the archive" }).uncheck();
    assert.equal(await page.getByLabel("Open tasks").innerText(), "1");
    await page.getByRole("button", { name: "Delete Read the archive" }).click();
    assert.equal(await page.getByLabel("Open tasks").innerText(), "0");
  } finally { await page.close(); }
});

test("empty archive and retryable API failures are surfaced", async () => {
  const empty = await harness.open({ empty: true });
  try {
    await empty.page.getByText("No archive imported yet. Import a Curius export to begin.").waitFor();
    assert.equal(await empty.page.getByRole("button", { name: "Try again", exact: true }).isVisible(), true);
  } finally { await empty.page.close(); }
  const { page } = await harness.open({ failShelfOnce: true });
  try {
    await page.getByRole("button", { name: "Bookshelf", exact: true }).click();
    await page.getByText("Bookshelf request failed (503). Try again.").waitFor();
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await page.locator(".workspace-bookshelf .shelf-item").first().waitFor();
  } finally { await page.close(); }
});

test("mobile layout stacks the workspace without horizontal overflow", async () => {
  const { page, failures } = await harness.open();
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Bookshelf", exact: true }).click();
    await page.locator(".workspace-bookshelf .shelf-item").first().waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const center = await page.locator(".reading-desk").boundingBox();
    const shelf = await page.locator(".workspace-bookshelf").boundingBox();
    assert.ok(shelf.y > center.y);
    assert.deepEqual(failures, []);
    if (process.env.CURIUS_OWNED_MOBILE_SCREENSHOT_PATH) await page.screenshot({ path: process.env.CURIUS_OWNED_MOBILE_SCREENSHOT_PATH, fullPage: true });
  } finally { await page.close(); }
});

test("metadata errors, absent followed history, and center search retries remain explicit", async () => {
  const invalid = await harness.open({ invalidMetadata: true });
  try { await invalid.page.getByText("The local archive returned invalid metadata.").waitFor(); }
  finally { await invalid.page.close(); }
  const empty = await harness.open({ noFollowing: true });
  try { await empty.page.getByText("This snapshot has no followed-user history.").waitFor(); }
  finally { await empty.page.close(); }
  const { page } = await harness.open({ failShelfOnce: true });
  try {
    await page.getByRole("searchbox", { name: "Search archived pages" }).fill("archived");
    await page.getByText("Bookshelf request failed (503). Try again.").waitFor();
    await page.getByRole("button", { name: "Retry search", exact: true }).click();
    await page.locator(".results-list .shelf-item").first().waitFor();
  } finally { await page.close(); }
});
