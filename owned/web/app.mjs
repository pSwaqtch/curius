/** Render an independent reading desk against the local archive's read-only API. */

import { element, showMessage } from "/workspace/dom.mjs";
import { createBookshelf } from "/workspace/bookshelf.mjs";
import { createShelfClient } from "/workspace/shelf-api.mjs";
import { createRecentsClient } from "/workspace/recents-api.mjs";
import { createRecents } from "/workspace/recents.mjs";
import { createBookmarkRow } from "/workspace/bookmark-row.mjs";
import { createTodos } from "/workspace/todos.mjs";

const THEME_KEY = "curiusOwnedTheme";
const REQUEST_TIMEOUT_MS = 10_000;
const SEARCH_DEBOUNCE_MS = 250;

/** @typedef {{id: number, firstName: string, lastName?: string | null, userLink: string}} Person */
/** @typedef {import('/workspace/model.mjs').SavedLink} SavedLink */
/** @typedef {{ownerId: number, capturedAt: string, coverage?: {complete?: boolean, bookshelf?: {complete?: boolean}, following?: string}}} Archive */

/** @param {unknown} value @returns {value is Person} */
function isPerson(value) {
  return typeof value === "object" && value !== null && "id" in value && typeof value.id === "number" && Number.isSafeInteger(value.id) && value.id > 0
    && "firstName" in value && typeof value.firstName === "string"
    && "userLink" in value && typeof value.userLink === "string"
    && (!("lastName" in value) || value.lastName === null || typeof value.lastName === "string");
}

/** @param {string} id @returns {HTMLElement} */
function required(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing reading desk element: ${id}`);
  return node;
}

/** @returns {void} */
function mount() {
  const root = required("curius-workspace");
  const preferenceStatus = required("preference-status");
  const themeButton = required("theme");
  const chooser = /** @type {HTMLSelectElement} */ (required("profile"));
  const toggle = /** @type {HTMLButtonElement} */ (required("bookshelf-toggle"));
  const boot = required("boot");
  const bootStatus = required("boot-status");
  const bootRetry = /** @type {HTMLButtonElement} */ (required("boot-retry"));
  const dependencies = { fetcher: window.fetch.bind(window), getToken: async () => null, baseUrl: location.origin };
  const shelfClient = createShelfClient(dependencies);
  const bookshelf = createBookshelf(shelfClient);
  const recents = createRecents(createRecentsClient(dependencies));
  const center = element("section", { id: "reading-desk", class: "reading-desk", tabindex: "-1" });
  const title = element("h1", {}, "Your reading desk");
  const archiveStatus = element("p", { class: "archive-status" });
  const searchForm = element("form", { class: "desk-search", role: "search", "aria-label": "Search archived pages" });
  const search = element("input", { type: "search", placeholder: "Find something you saved…", "aria-label": "Search archived pages", autocomplete: "off" });
  const searchButton = element("button", { type: "submit" }, "Search");
  searchForm.append(search, searchButton);
  const resultSection = element("section", { class: "search-results", "aria-label": "Search results" });
  resultSection.hidden = true;
  const results = element("div", { class: "results-list" });
  const searchStatus = element("p", { class: "search-status", role: "status", "aria-live": "polite" });
  const more = element("button", { type: "button", class: "shelf-more" }, "Load more results");
  more.hidden = true;
  resultSection.append(searchStatus, results, more);
  const recentSection = element("section", { class: "desk-recents", "aria-labelledby": "recent-title" });
  const historyNotice = element("p", { class: "archive-history-notice" });
  recentSection.append(element("h2", { id: "recent-title" }, "Recent saves"), historyNotice, recents.panel);
  center.append(title, archiveStatus, searchForm, resultSection, recentSection);
  bookshelf.panel.id = "owned-bookshelf";
  bookshelf.panel.hidden = true;
  const shelfTitle = bookshelf.panel.querySelector("#shelf-title");
  const shelfHeading = bookshelf.panel.querySelector(".workspace-heading");
  if (!shelfTitle || !shelfHeading) throw new Error("The bookshelf component is missing its heading.");
  shelfTitle.textContent = "Bookshelf";
  const closeShelf = element("button", { type: "button", class: "shelf-close", "aria-label": "Close bookshelf" }, "×");
  shelfHeading.append(closeShelf);
  root.append(createTodos(), center, bookshelf.panel);

  /** @type {Person[]} */
  let users = [];
  /** @type {number | null} */
  let userId = null;
  /** @type {AbortController | null} */
  let pending = null;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let searchTimer;
  /** @type {SavedLink[]} */
  let loaded = [];
  let nextPage = 0;

  /** @param {'light' | 'dark'} theme @param {boolean} persist */
  function applyTheme(theme, persist) {
    document.documentElement.dataset.curiusTheme = theme;
    themeButton.textContent = theme === "dark" ? "Light" : "Dark";
    themeButton.setAttribute("aria-label", `Switch to ${theme === "dark" ? "light" : "dark"} theme`);
    if (persist) {
      try { localStorage.setItem(THEME_KEY, theme); preferenceStatus.textContent = ""; }
      catch { preferenceStatus.textContent = "Theme changed for this tab; the preference could not be saved."; }
    }
  }
  try { applyTheme(localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark", false); }
  catch { preferenceStatus.textContent = "Your theme preference could not be read."; }
  themeButton.addEventListener("click", () => applyTheme(document.documentElement.dataset.curiusTheme === "dark" ? "light" : "dark", true));
  window.addEventListener("storage", (event) => {
    if (event.key === THEME_KEY) applyTheme(event.newValue === "light" ? "light" : "dark", false);
  });

  /** @param {boolean} visible */
  function showBookshelf(visible) {
    bookshelf.panel.hidden = !visible;
    toggle.setAttribute("aria-expanded", String(visible));
    if (visible && userId !== null) bookshelf.setUser(userId);
    if (!visible && bookshelf.panel.contains(document.activeElement)) toggle.focus();
  }
  toggle.addEventListener("click", () => showBookshelf(bookshelf.panel.hidden));
  closeShelf.addEventListener("click", () => showBookshelf(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !bookshelf.panel.hidden) showBookshelf(false);
  });

  function resetSearch() {
    clearTimeout(searchTimer);
    pending?.abort();
    pending = null;
    nextPage = 0;
    loaded = [];
    results.replaceChildren();
    more.hidden = true;
    searchStatus.textContent = "";
    const searching = Boolean(search.value.trim());
    resultSection.hidden = !searching;
    recentSection.hidden = searching;
  }

  async function loadResults() {
    if (userId === null || !search.value.trim()) return;
    const selectedUserId = userId;
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    results.setAttribute("aria-busy", "true");
    searchStatus.textContent = "Searching archived pages…";
    more.disabled = true;
    try {
      const page = await shelfClient.loadPage({ userId: selectedUserId, segment: "pages", page: nextPage, query: search.value.trim(), signal: controller.signal });
      if (controller.signal.aborted) return;
      loaded = [...new Map([...loaded, ...page].map((link) => [link.id, link])).values()];
      results.replaceChildren(...loaded.map((link) => createBookmarkRow(link, { userId: selectedUserId, showNotes: false, showExcerpt: true })));
      if (!loaded.length) showMessage(results, "No archived pages match this search.");
      nextPage += 1;
      more.hidden = page.length === 0;
      more.textContent = "Load more results";
      searchStatus.textContent = `${loaded.length} ${loaded.length === 1 ? "page" : "pages"} loaded`;
    } catch (error) {
      if (controller.signal.aborted) return;
      searchStatus.textContent = error instanceof Error ? error.message : "Archived pages could not be loaded.";
      more.textContent = "Retry search";
      more.hidden = false;
    } finally {
      if (pending === controller) {
        pending = null;
        results.setAttribute("aria-busy", "false");
        more.disabled = false;
      }
    }
  }
  search.addEventListener("input", () => { resetSearch(); searchTimer = setTimeout(() => void loadResults(), SEARCH_DEBOUNCE_MS); });
  searchForm.addEventListener("submit", (event) => { event.preventDefault(); resetSearch(); void loadResults(); });
  more.addEventListener("click", () => void loadResults());
  chooser.addEventListener("change", () => {
    userId = Number(chooser.value);
    const selected = users.find((user) => user.id === userId);
    title.textContent = `${selected?.firstName || "Your"}${selected?.firstName ? "’s" : ""} reading desk`;
    search.value = "";
    resetSearch();
    bookshelf.setUser(bookshelf.panel.hidden ? null : userId);
    recents.setUser(userId);
  });

  /** @param {string} path @returns {Promise<unknown>} */
  async function read(path) {
    const response = await fetch(path, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (response.status === 404) throw new Error("No archive imported yet. Import a Curius export to begin.");
    if (!response.ok) throw new Error(`The local archive is unavailable (${response.status}). Try again.`);
    return response.json();
  }

  async function start() {
    bootRetry.hidden = true;
    bootStatus.textContent = "Opening your reading desk…";
    try {
      const [metadata, people] = await Promise.all([read("/api/archive"), read("/api/users/all")]);
      const archive = /** @type {Archive | null} */ (metadata);
      const profiles = /** @type {{users?: unknown} | null} */ (people);
      if (!archive || !Number.isSafeInteger(archive.ownerId) || typeof archive.capturedAt !== "string") throw new Error("The local archive returned invalid metadata.");
      if (!profiles || !Array.isArray(profiles.users) || !profiles.users.every(isPerson)) throw new Error("The local archive returned invalid profiles.");
      if (!profiles.users.length) throw new Error("This archive has no captured profiles yet.");
      users = profiles.users;
      chooser.replaceChildren(...users.map((user) => element("option", { value: String(user.id) }, `${user.firstName} ${user.lastName ?? ""}`.trim() || user.userLink)));
      chooser.value = String(users.some((user) => user.id === archive.ownerId) ? archive.ownerId : users[0].id);
      const captured = new Date(archive.capturedAt);
      const date = Number.isFinite(captured.getTime()) ? captured.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "Capture date unavailable";
      const complete = archive.coverage?.bookshelf?.complete ?? archive.coverage?.complete;
      archiveStatus.textContent = `Imported bookshelf · ${date} · ${complete === true ? "Capture complete" : complete === false ? "Partial capture" : "Coverage unverified"}`;
      historyNotice.textContent = archive.coverage?.following === "not-exported" ? "This snapshot has no followed-user history." : "";
      chooser.disabled = false;
      toggle.disabled = false;
      required("export").hidden = false;
      root.hidden = false;
      boot.hidden = true;
      chooser.dispatchEvent(new Event("change"));
    } catch (error) {
      bootStatus.textContent = error instanceof Error ? error.message : "The local archive could not be opened.";
      bootRetry.hidden = false;
    }
  }
  bootRetry.addEventListener("click", () => void start());
  void start();
}

mount();
