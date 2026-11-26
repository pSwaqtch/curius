/** Mount side panels around the native Curius app and track its signed-in user. */

import { element } from "./dom.mjs";
import { createTodos } from "./todos.mjs";
import { createRss } from "./rss.mjs";
import { createBookshelf } from "./bookshelf.mjs";
import { createShelfClient } from "./shelf-api.mjs";
import { createRecentsClient } from "./recents-api.mjs";
import { createRecents } from "./recents.mjs";
import { createBookshelfToggle } from "./bookshelf-toggle.mjs";
import { createThemeStore } from "./theme-store.mjs";
import { createThemeToggle } from "./theme-toggle.mjs";

/** @returns {Promise<string | null>} */
function getToken() {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get("jwt", (data) => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error("Could not read your Curius session. Reload this tab."));
      else resolve(typeof data.jwt === "string" ? data.jwt : null);
    });
  });
}

function mount() {
  const app = document.getElementById("app");
  if (!app || document.getElementById("curius-workspace")) return;
  const appRoot = app;
  const layout = element("div", { id: "curius-workspace" });
  const dependencies = { fetcher: window.fetch.bind(window), getToken };
  const shelf = createBookshelf(createShelfClient(dependencies));
  const recents = createRecents(createRecentsClient(dependencies));
  const bookshelfToggle = createBookshelfToggle({ root: layout, shelf });
  const theme = createThemeToggle({ root: layout, store: createThemeStore({
    area: chrome.storage.local, changes: chrome.storage.onChanged, lastError: () => chrome.runtime.lastError,
  }) });
  app.before(layout);
  const side = element("div", { class: "workspace-side" });
  side.append(createTodos(), createRss({
    area: chrome.storage.local, lastError: () => chrome.runtime.lastError, fetcher: dependencies.fetcher,
  }));
  layout.append(side, app, shelf.panel);
  function syncUser() {
    const marker = appRoot.querySelector("[data-curius-user-id]");
    const id = Number(marker?.getAttribute("data-curius-user-id"));
    const userId = Number.isSafeInteger(id) && id > 0 ? id : null;
    bookshelfToggle.setUser(userId, marker?.getAttribute("data-curius-user-link") ?? "");
    bookshelfToggle.syncLink();
    theme.syncNav();
    const slot = appRoot.querySelector(".curius-recents-slot");
    if (slot && slot.firstElementChild !== recents.panel) slot.replaceChildren(recents.panel);
    recents.setUser(slot ? userId : null);
  }
  // The marker belongs to React; observing it avoids coupling the panels to React internals.
  const observer = new MutationObserver(syncUser);
  observer.observe(app, { childList: true, subtree: true, attributes: true,
    attributeFilter: ["data-curius-user-id", "data-curius-user-link"] });
  syncUser();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
else mount();
