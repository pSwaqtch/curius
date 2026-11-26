/** Exercise native-extension rendering and workspace interactions with isolated fixture data. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { LINKS } from "./browser-fixture.mjs";
import { createBrowserHarness } from "./browser-harness.mjs";

const harness = createBrowserHarness();
const openPage = (options = {}, beforeNavigate) => harness.openPage({ openShelf: true, ...options }, beforeNavigate);

test("Recents shows five chronological rows with further saves buffered for scrolling", async () => {
  const page = await openPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.locator(".curius-native-center").waitFor();
  await page.locator(".workspace-bookshelf .shelf-item").first().waitFor();
  await page.waitForFunction(() => document.querySelectorAll(".recent-save").length === 10);
  assert.equal(await page.locator(".recent-person").getByText("Reader 1", { exact: true }).count(), 2);
  assert.equal(await page.locator(".recent-save").getByText("Unrelated public save", { exact: true }).count(), 0);
  await page.waitForFunction(() => document.querySelector(".workspace-recents").style.getPropertyValue("--recents-five-height") !== "");
  const visibleRows = await page.locator(".recents-list").evaluate((list) => {
    const viewport = list.getBoundingClientRect();
    return [...list.querySelectorAll(".recent-save")].filter((row) => {
      const box = row.getBoundingClientRect();
      return box.top >= viewport.top - 1 && box.bottom <= viewport.bottom + 1;
    }).length;
  });
  assert.equal(visibleRows, 5);
  assert.equal(await page.locator(".recents-more").isVisible(), false);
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

test("scrolling reveals older saves without a date cutoff or a More button", async () => {
  const page = await openPage();
  await page.waitForFunction(() => document.querySelectorAll(".recent-save").length === 10);
  const region = page.getByRole("region", { name: "Scrollable recent links", exact: true });
  await region.press("End");
  await page.waitForFunction(() => document.querySelectorAll(".recent-save").length === 14);
  assert.equal(await page.locator(".recent-save").count(), 14);
  assert.equal(await page.locator(".recent-person").getByText("Reader 1", { exact: true }).count(), 3);
  await page.locator(".recents-list").getByText("An older save from yesterday", { exact: true }).waitFor();
  assert.equal(await page.locator(".recents-more").isVisible(), false);
  await page.close();
});

test("desktop Recents scrolls independently without increasing page height", async () => {
  const page = await openPage();
  await page.waitForFunction(() => document.querySelectorAll(".recent-save").length === 10);
  const region = page.getByRole("region", { name: "Scrollable recent links", exact: true });
  const SCROLL_ROUNDING_PX = 1;
  for (const [width, height] of [[1512, 982], [1280, 720], [1024, 600]]) {
    await page.setViewportSize({ width, height });
    const layout = await page.evaluate(() => {
      const list = document.querySelector(".recents-list");
      return { pageHeight: document.documentElement.scrollHeight, viewportHeight: innerHeight,
        listHeight: list.clientHeight, listContent: list.scrollHeight };
    });
    assert.ok(layout.pageHeight <= layout.viewportHeight + SCROLL_ROUNDING_PX, `page scrolls at ${width}×${height}`);
    assert.ok(layout.listHeight > 0 && layout.listContent > layout.listHeight, "Recents has its own scrollable area");
    await region.focus();
    await region.press("End");
    await page.waitForFunction(() => document.querySelector(".recents-list").scrollTop > 0);
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    const readLater = await page.getByRole("link", { name: "Read later", exact: true }).boundingBox();
    assert.ok(readLater.y >= 0 && readLater.y + readLater.height <= height, "Read later stays in the viewport");
    const highlightsFit = await page.evaluate(() => {
      const feed = document.querySelector(".curius-native-feed").getBoundingClientRect();
      const highlights = [...document.querySelectorAll(".curius-native-feed [data-highlight]")];
      return highlights.length === 2 && highlights.every((node) => node.getBoundingClientRect().bottom <= feed.bottom);
    });
    assert.equal(highlightsFit, true, "Both native highlights remain inside the feed area");
  }
  const before = await page.evaluate(() => document.documentElement.scrollHeight);
  await region.press("End");
  await page.waitForFunction(() => document.querySelectorAll(".recent-save").length === 14);
  assert.equal(await page.locator(".recent-save").count(), 14);
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), before);
  assert.equal(await page.evaluate(() => window.scrollY), 0);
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

test("signed-out users keep the bookshelf hidden", async () => {
  const page = await openPage({ signedIn: false });
  assert.equal(await page.locator(".workspace-bookshelf").isVisible(), false);
  assert.equal(await page.locator(".shelf-item").count(), 0);
  await page.close();
});

test("RSS panel sits under the todo list, merges RSS and Atom feeds, and persists them", async () => {
  const now = Date.now();
  const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>Fixture Blog</title>
    <item><title>Older RSS post</title><link>https://feeds.example/rss/1</link><pubDate>${new Date(now - 3 * 3600e3).toUTCString()}</pubDate></item>
    <item><title>&lt;img src=x onerror=alert(1)&gt;</title><link>javascript:alert(1)</link></item></channel></rss>`;
  const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Fixture Atom</title>
    <entry><title>Newest Atom post</title><link href="/atom/1"/><updated>${new Date(now - 3600e3).toISOString()}</updated></entry></feed>`;
  const page = await openPage({}, async (page) => {
    await page.route("https://feeds.example/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/rss.xml") return route.fulfill({ body: rss, contentType: "application/rss+xml", headers: { "Access-Control-Allow-Origin": "*" } });
      if (path === "/atom.xml") return route.fulfill({ body: atom, contentType: "application/atom+xml", headers: { "Access-Control-Allow-Origin": "*" } });
      return route.fulfill({ status: 404, headers: { "Access-Control-Allow-Origin": "*" } });
    });
  });
  const todos = await page.locator(".workspace-todos").boundingBox();
  const feed = await page.locator(".workspace-rss").boundingBox();
  assert.ok(feed.y >= todos.y + todos.height - 1, "feed is below the todo list");
  assert.ok(Math.abs(feed.x - todos.x) <= 1 && Math.abs(feed.width - todos.width) <= 1);
  assert.ok(Math.abs(feed.height - todos.height) <= 1, "todo and feed split the column 50/50");
  await page.getByText("Add a feed to see its latest posts.", { exact: true }).waitFor();
  const input = page.getByRole("textbox", { name: "Feed URL", exact: true });
  for (const url of ["https://feeds.example/rss.xml", "https://feeds.example/atom.xml", "https://feeds.example/missing.xml"]) {
    await input.fill(url);
    await input.press("Enter");
  }
  await page.getByText("1 feed could not be loaded.", { exact: true }).waitFor();
  const titles = await page.locator(".rss-item .recent-title").allTextContents();
  assert.deepEqual(titles, ["Newest Atom post", "Older RSS post"]);
  assert.equal(await page.locator(".rss-item a").first().getAttribute("href"), "https://feeds.example/atom/1");
  assert.equal(await page.locator(".workspace-rss img").count(), 0);
  assert.deepEqual(await page.evaluate(() => new Promise((resolve) => chrome.storage.local.get("curiusRssFeeds", (data) => resolve(data.curiusRssFeeds)))),
    ["https://feeds.example/rss.xml", "https://feeds.example/atom.xml", "https://feeds.example/missing.xml"]);
  await page.getByRole("button", { name: "Remove https://feeds.example/missing.xml", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".rss-status").textContent === "");
  await page.close();
});

test("a single click on the To do or RSS title collapses it and gives the space to the other panel", async () => {
  const page = await openPage({ openShelf: false });
  const todoTitle = page.getByRole("button", { name: "To do", exact: true });
  const rssTitle = page.getByRole("button", { name: "RSS", exact: true });
  const side = await page.locator(".workspace-side").boundingBox();
  await todoTitle.click();
  assert.equal(await todoTitle.getAttribute("aria-expanded"), "false");
  assert.equal(await page.getByRole("textbox", { name: "New task", exact: true }).isVisible(), false);
  const rss = await page.locator(".workspace-rss").boundingBox();
  assert.ok(rss.height > side.height * 0.75, "RSS expands into the freed space");
  await rssTitle.click();
  assert.equal(await page.getByRole("textbox", { name: "Feed URL", exact: true }).isVisible(), false);
  await todoTitle.click();
  assert.equal(await page.getByRole("textbox", { name: "New task", exact: true }).isVisible(), true);
  const todos = await page.locator(".workspace-todos").boundingBox();
  assert.ok(todos.height > side.height * 0.75, "todos expand while RSS is collapsed");
  await rssTitle.click();
  const [a, b] = [await page.locator(".workspace-todos").boundingBox(), await page.locator(".workspace-rss").boundingBox()];
  assert.ok(Math.abs(a.height - b.height) <= 1, "both open restores the 50/50 split");
  await page.close();
});
