/** Mount side panels around the native Curius app and track its signed-in user. */

import { element } from "./dom.mjs";
import { createTodos } from "./todos.mjs";
import { createBookshelf } from "./bookshelf.mjs";
import { createShelfClient } from "./shelf-api.mjs";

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
  const shelf = createBookshelf(createShelfClient({ fetcher: window.fetch.bind(window), getToken }));
  app.before(layout);
  layout.append(createTodos(), app, shelf.panel);
  function syncUser() {
    const marker = appRoot.querySelector("[data-curius-user-id]");
    const id = Number(marker?.getAttribute("data-curius-user-id"));
    shelf.setUser(Number.isSafeInteger(id) && id > 0 ? id : null, marker?.getAttribute("data-curius-user-link") ?? "");
  }
  // The marker belongs to React; observing it avoids coupling the panels to React internals.
  const observer = new MutationObserver(syncUser);
  observer.observe(app, { childList: true, subtree: true, attributes: true,
    attributeFilter: ["data-curius-user-id", "data-curius-user-link"] });
  syncUser();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
else mount();
