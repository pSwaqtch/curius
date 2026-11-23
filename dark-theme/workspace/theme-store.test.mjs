/** Verify preference validation, persistence, synchronization, and surfaced storage errors. */

import test from "node:test";
import assert from "node:assert/strict";
import { createThemeStore, isTheme, THEME_STORAGE_KEY } from "./theme-store.mjs";

test("only light and dark preferences are accepted", () => {
  assert.equal(isTheme("light"), true);
  assert.equal(isTheme("dark"), true);
  for (const value of [null, undefined, "other", 1]) assert.equal(isTheme(value), false);
});

test("preference reads validate values and writes store an absolute selection", async () => {
  for (const value of ["light", "dark", "invalid", null]) {
    const data = { [THEME_STORAGE_KEY]: value };
    const store = createThemeStore({ area: {
      get: (_, callback) => callback(data),
      set: (update, callback) => { Object.assign(data, update); callback(); },
    }, changes: { addListener() {} }, lastError: () => undefined });
    assert.equal(await store.read(), isTheme(value) ? value : null);
    await store.write("light");
    await store.write("light");
    assert.equal(await store.read(), "light");
  }
});

test("storage errors reject reads and writes", async () => {
  const store = createThemeStore({ area: {
    get: (_, callback) => callback({}), set: (_, callback) => callback(),
  }, changes: { addListener() {} }, lastError: () => ({ message: "Unavailable" }) });
  await assert.rejects(store.read(), /Could not read/);
  await assert.rejects(store.write("light"), /could not be saved/);
});

test("only local theme changes reach subscribers", () => {
  let publish;
  const store = createThemeStore({ area: {}, changes: { addListener(callback) { publish = callback; } }, lastError: () => undefined });
  const values = [];
  store.subscribe((theme) => values.push(theme));
  publish({ other: { newValue: "light" } }, "local");
  publish({ [THEME_STORAGE_KEY]: { newValue: "light" } }, "sync");
  publish({ [THEME_STORAGE_KEY]: { newValue: "light" } }, "local");
  publish({ [THEME_STORAGE_KEY]: { newValue: null } }, "local");
  assert.deepEqual(values, ["light", "dark"]);
});
