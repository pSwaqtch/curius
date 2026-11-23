/** Show five recent-save rows at a time, progressively revealing further saves through independent scrolling. */

import { element, showMessage } from "./dom.mjs";
import { relativeTime, safeUrl } from "./model.mjs";

export const RECENT_PAGE_SIZE = 5;
const INITIAL_RENDER_COUNT = RECENT_PAGE_SIZE * 2;
const SCROLL_LOAD_THRESHOLD_PX = 24;

/** @param {ReturnType<typeof import('./recents-api.mjs').createRecentsClient>} client */
export function createRecents(client) {
  const panel = element("section", { class: "workspace-recents", "aria-label": "Recent saves from people you follow" });
  const status = element("p", { class: "recents-status", role: "status", "aria-live": "polite" });
  const list = element("div", { class: "recents-list", role: "region",
    "aria-label": "Scrollable recent links", tabindex: "0" });
  const more = element("button", { type: "button", class: "recents-more" }, "Retry recents");
  more.hidden = true;
  panel.append(status, list, more);
  /** @type {import('./recents-api.mjs').RecentSave[]} */
  let saves = [];
  let visibleCount = INITIAL_RENDER_COUNT;
  /** @type {number | null} */
  let userId = null;
  /** @type {AbortController | null} */
  let pending = null;
  function sizeViewport() {
    const rows = Array.from(list.querySelectorAll(".recent-save")).slice(0, RECENT_PAGE_SIZE);
    const height = rows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0);
    if (height > 0) {
      const value = `${height}px`;
      if (panel.style.getPropertyValue("--recents-five-height") !== value) panel.style.setProperty("--recents-five-height", value);
    }
  }
  const rowResize = new ResizeObserver(sizeViewport);

  /** @param {boolean} [append] */
  function render(append = false) {
    const start = append ? list.querySelectorAll(".recent-save").length : 0;
    const rows = saves.slice(start, visibleCount).map(({ user, link }) => {
      const row = element("article", { class: "recent-save" });
      const meta = element("div", { class: "recent-save-meta" });
      const name = `${user.firstName} ${user.lastName ?? ""}`.trim();
      const person = element("a", { href: `https://curius.app/${encodeURIComponent(user.userLink)}`,
        target: "_blank", rel: "noopener noreferrer", class: "recent-person" }, name);
      meta.append(person, element("span", { class: "recent-time" }, relativeTime(link.createdDate ?? link.modifiedDate)));
      const url = safeUrl(link.link);
      const title = url ? element("a", { href: url, target: "_blank", rel: "noopener noreferrer", class: "recent-title" }, link.title)
        : element("span", { class: "recent-title" }, link.title);
      row.append(meta, title);
      return row;
    });
    if (append) list.append(...rows);
    else {
      list.replaceChildren(...rows);
      rowResize.disconnect();
      for (const row of rows.slice(0, RECENT_PAGE_SIZE)) rowResize.observe(row);
    }
    sizeViewport();
    if (!saves.length) showMessage(list, "No recent saves from people you follow yet.");
    more.hidden = true;
  }

  async function load() {
    if (userId === null) return;
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    list.setAttribute("aria-busy", "true");
    status.textContent = "Loading recent saves…";
    more.hidden = true;
    try {
      const result = await client.load({ userId, signal: controller.signal });
      if (controller.signal.aborted) return;
      saves = result.saves;
      status.textContent = result.notice;
      render();
    } catch (error) {
      if (controller.signal.aborted) return;
      status.textContent = error instanceof Error ? error.message : "Could not load recent saves.";
      more.hidden = false;
      more.textContent = "Retry recents";
    } finally {
      if (pending === controller) {
        pending = null;
        list.setAttribute("aria-busy", "false");
      }
    }
  }
  more.addEventListener("click", () => void load());
  list.addEventListener("scroll", () => {
    const remaining = list.scrollHeight - list.scrollTop - list.clientHeight;
    if (remaining <= SCROLL_LOAD_THRESHOLD_PX && visibleCount < saves.length) {
      visibleCount += RECENT_PAGE_SIZE;
      render(true);
    }
  });
  return {
    panel,
    /** @param {number | null} id */
    setUser(id) {
      if (id === userId) return;
      pending?.abort();
      userId = id;
      saves = [];
      visibleCount = INITIAL_RENDER_COUNT;
      rowResize.disconnect();
      panel.style.removeProperty("--recents-five-height");
      list.replaceChildren();
      status.textContent = "";
      more.hidden = true;
      if (id !== null) void load();
    },
  };
}
