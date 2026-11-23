/** Keep the user's bookshelf visible with accessible segments and retryable paginated reads. */

import { element, showMessage } from "./dom.mjs";
import { domain, notesFor, safeUrl } from "./model.mjs";

/** @typedef {import('./shelf-api.mjs').Segment} Segment */
/** @typedef {import('./model.mjs').SavedLink} SavedLink */
/** @type {Array<{id: Segment, label: string}>} */
const SEGMENTS = [
  { id: "pages", label: "Pages" }, { id: "notes", label: "Notes" },
  { id: "favorites", label: "Favorites" }, { id: "to-read", label: "To Read" },
];

/** @param {ReturnType<typeof import('./shelf-api.mjs').createShelfClient>} client */
export function createBookshelf(client) {
  const panel = element("aside", { class: "workspace-panel workspace-bookshelf", "aria-labelledby": "shelf-title" });
  const heading = element("div", { class: "workspace-heading" });
  const title = element("h2", { id: "shelf-title" }, "My bookshelf");
  const profile = element("a", { class: "shelf-profile", "aria-label": "Open my bookshelf on Curius", target: "_blank", rel: "noopener noreferrer" }, "↗");
  profile.hidden = true;
  heading.append(title, profile);
  const tabs = element("div", { class: "shelf-tabs", role: "tablist", "aria-label": "Bookshelf sections" });
  const content = element("div", { class: "shelf-content", role: "tabpanel", id: "shelf-content", tabindex: "0", "aria-labelledby": "shelf-tab-pages" });
  const list = element("div", { class: "shelf-list", "aria-label": "Saved pages" });
  const status = element("p", { class: "shelf-status", role: "status", "aria-live": "polite" });
  const more = element("button", { type: "button", class: "shelf-more" }, "Load more");
  more.hidden = true;
  content.append(list, more);
  panel.append(heading, tabs, status, content);

  /** @type {Segment} */
  let segment = "pages";
  /** @type {number | null} */
  let userId = null;
  let nextPage = 0;
  /** @type {SavedLink[]} */
  let links = [];
  /** @type {AbortController | null} */
  let pending = null;

  function renderLinks() {
    if (userId === null) return;
    const currentUserId = userId;
    const visible = segment === "notes" ? links.filter((link) => notesFor(link, currentUserId).length) : links;
    list.replaceChildren(...visible.map((link) => {
      const article = element("article", { class: "shelf-item" });
      const url = safeUrl(link.link);
      const name = url
        ? element("a", { class: "shelf-item-title", href: url, target: "_blank", rel: "noopener noreferrer" }, link.title || domain(link.link))
        : element("span", { class: "shelf-item-title" }, link.title || "Untitled page");
      const meta = element("div", { class: "shelf-item-meta" });
      meta.append(element("span", {}, domain(link.link)));
      if (link.favorite) meta.append(element("span", { class: "shelf-favorite", "aria-label": "Favorite" }, "★"));
      article.append(name, meta);
      if (segment === "notes") {
        for (const note of notesFor(link, currentUserId)) article.append(element("blockquote", { class: "shelf-note" }, note));
      } else if (link.snippet) {
        article.append(element("p", { class: "shelf-excerpt" }, link.snippet));
      }
      return article;
    }));
    if (!visible.length) {
      showMessage(list, segment === "notes" && links.length
        ? "No notes in the pages loaded. Load more to check older pages."
        : `No ${SEGMENTS.find((tab) => tab.id === segment)?.label.toLowerCase() ?? "pages"} here yet.`);
    }
  }

  async function load() {
    if (userId === null) return;
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    content.setAttribute("aria-busy", "true");
    status.textContent = "Loading bookshelf…";
    more.disabled = true;
    try {
      const page = await client.loadPage({ userId, segment, page: nextPage, signal: controller.signal });
      if (controller.signal.aborted) return;
      const byId = new Map(links.map((link) => [link.id, link]));
      for (const link of page) byId.set(link.id, link);
      links = [...byId.values()];
      nextPage += 1;
      renderLinks();
      more.hidden = page.length === 0;
      more.textContent = "Load more";
      status.textContent = "";
    } catch (error) {
      if (controller.signal.aborted) return;
      status.textContent = error instanceof Error ? error.message : "Could not load your bookshelf. Try again.";
      more.textContent = "Try again";
      more.hidden = false;
    } finally {
      if (pending === controller) {
        content.setAttribute("aria-busy", "false");
        more.disabled = false;
        pending = null;
      }
    }
  }

  const buttons = SEGMENTS.map((tab) => {
    const button = element("button", {
      type: "button", role: "tab", id: `shelf-tab-${tab.id}`, "aria-controls": "shelf-content",
      "aria-selected": String(tab.id === segment), tabindex: tab.id === segment ? "0" : "-1",
    }, tab.label);
    button.addEventListener("click", () => {
      if (segment === tab.id) return;
      segment = tab.id;
      nextPage = 0;
      links = [];
      list.replaceChildren();
      more.hidden = true;
      content.setAttribute("aria-labelledby", button.id);
      list.setAttribute("aria-label", `Saved ${tab.label.toLowerCase()}`);
      for (const item of buttons) {
        const selected = item === button;
        item.setAttribute("aria-selected", String(selected));
        item.tabIndex = selected ? 0 : -1;
      }
      void load();
    });
    return button;
  });
  tabs.append(...buttons);
  tabs.addEventListener("keydown", (event) => {
    const current = buttons.findIndex((button) => button === document.activeElement);
    if (current < 0 || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
      : (current + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
    buttons[next].click();
  });
  more.addEventListener("click", () => void load());
  showMessage(list, "Sign in to Curius to see your saved pages here.");

  return {
    panel,
    /** @param {number | null} id @param {string} [handle] */
    setUser(id, handle = "") {
      profile.hidden = !handle;
      if (handle) profile.href = `https://curius.app/${encodeURIComponent(handle)}`;
      if (id === userId) return;
      pending?.abort();
      userId = id;
      links = [];
      nextPage = 0;
      more.hidden = true;
      status.textContent = "";
      if (id === null) {
        content.setAttribute("aria-busy", "false");
        showMessage(list, "Sign in to Curius to see your saved pages here.");
      } else {
        list.replaceChildren();
        void load();
      }
    },
  };
}
