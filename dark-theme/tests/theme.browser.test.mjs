/** Verify native-header theme switching, full-page colors, persistence, and storage errors. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createBrowserHarness } from "./browser-harness.mjs";

const { openPage } = createBrowserHarness();

test("sun/moon sits after the bell and switches the native UI and panels without losing state", async () => {
  const errors = [];
  const page = await openPage({ openShelf: true }, async (page) => {
    page.on("pageerror", (error) => errors.push(error.message));
  });
  await page.locator(".shelf-item").first().waitFor();
  await page.waitForFunction(() => document.querySelectorAll(".recent-save").length === 10);
  assert.equal(await page.locator(".curius-theme-slot").evaluate((slot) => Boolean(slot.previousElementSibling.querySelector("svg"))), true);
  assert.equal(await page.locator("nav .navbar-nav > .dropdown").isVisible(), false, "notification bell is hidden");
  assert.equal(await page.locator(".curius-theme-slot").evaluate((slot) => {
    const gear = document.createElement("button");
    slot.after(gear);
    const hidden = getComputedStyle(gear).display === "none";
    gear.remove();
    return hidden;
  }), true, "the Chrome-only settings gear after the theme toggle is hidden");
  await page.getByRole("textbox", { name: "New task", exact: true }).fill("Keep this task while switching themes");
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  const originalUrl = page.url();
  await page.getByRole("button", { name: "Switch to light theme", exact: true }).click();
  const light = await page.evaluate(() => ({
    theme: document.documentElement.dataset.curiusTheme,
    background: getComputedStyle(document.body).backgroundColor,
    recent: getComputedStyle(document.querySelector(".recent-title")).color,
    shelf: getComputedStyle(document.querySelector(".shelf-item-title")).color,
    search: getComputedStyle(document.querySelector(".curius-native-center input")).backgroundColor,
    header: getComputedStyle(document.querySelector("nav")).backgroundImage,
  }));
  assert.equal(light.theme, "light");
  assert.equal(light.background, "rgb(255, 255, 255)");
  assert.equal(light.recent, "rgb(33, 37, 41)");
  assert.equal(light.shelf, "rgb(33, 37, 41)");
  assert.equal(light.search, "rgb(248, 248, 248)");
  assert.equal(light.header, "none", "the header bar is hidden; only its controls remain");
  assert.equal(await page.locator(".todo-item").count(), 1);
  assert.equal(await page.locator(".workspace-bookshelf").isVisible(), true);
  assert.equal(page.url(), originalUrl);
  if (process.env.CURIUS_LIGHT_SCREENSHOT_PATH) await page.screenshot({ path: process.env.CURIUS_LIGHT_SCREENSHOT_PATH, fullPage: true });
  await page.getByRole("button", { name: "Switch to dark theme", exact: true }).click();
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), "rgb(26, 27, 30)");
  assert.equal(await page.locator(".todo-item").count(), 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test("theme preference survives a reload and a saved light preference is applied", async () => {
  const page = await openPage();
  await page.getByRole("button", { name: "Switch to light theme", exact: true }).click();
  await page.waitForFunction(() => new Promise((resolve) => chrome.storage.local.get("curiusTheme", (data) => resolve(data.curiusTheme === "light"))));
  await page.reload();
  await page.getByRole("button", { name: "Switch to dark theme", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), "rgb(255, 255, 255)");
  await page.close();
  const saved = await openPage({ theme: "light" });
  await saved.getByRole("button", { name: "Switch to dark theme", exact: true }).waitFor();
  assert.equal(await saved.evaluate(() => document.documentElement.dataset.curiusTheme), "light");
  await saved.close();
});

test("rapid toggles preserve the final choice and external preference updates are applied", async () => {
  const page = await openPage();
  await page.getByRole("button", { name: "Switch to light theme", exact: true }).dblclick();
  await page.waitForFunction(() => new Promise((resolve) => chrome.storage.local.get("curiusTheme", (data) => resolve(data.curiusTheme === "dark"))));
  assert.equal(await page.evaluate(() => document.documentElement.dataset.curiusTheme), "dark");
  await page.evaluate(() => chrome.storage.local.set({ curiusTheme: "light" }));
  await page.getByRole("button", { name: "Switch to dark theme", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.curiusTheme), "light");
  await page.close();
});

test("storage write failure keeps the theme usable and exposes the persistence error", async () => {
  const page = await openPage({}, async (page) => {
    await page.addInitScript(() => {
      const originalSet = chrome.storage.local.set;
      chrome.storage.local.set = (data, callback) => {
        if (!("curiusTheme" in data)) return originalSet(data, callback);
        chrome.runtime.lastError = { message: "Fixture storage failure" };
        callback?.();
        chrome.runtime.lastError = null;
        return Promise.resolve();
      };
    });
  });
  await page.getByRole("button", { name: "Switch to light theme", exact: true }).click();
  await page.getByText("Theme changed for this tab, but the preference could not be saved.", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.curiusTheme), "light");
  await page.getByRole("button", { name: "Switch to dark theme", exact: true }).click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.curiusTheme), "dark");
  await page.close();
});
