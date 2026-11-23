/** Show a chronological followed-user feed with ten saves initially and incremental More controls. */

import { element, showMessage } from "./dom.mjs";
import { domain, relativeTime, safeUrl } from "./model.mjs";

export const RECENT_PAGE_SIZE = 10;

/** @param {ReturnType<typeof import('./recents-api.mjs').createRecentsClient>} client */
export function createRecents(client) {
  const panel = element("section", { class: "workspace-recents", "aria-label": "Recent saves from people you follow" });
  const hint = element("p", { class: "recents-hint" }, "Recent saves · all dates");
  const status = element("p", { class: "recents-status", role: "status", "aria-live": "polite" });
  const list = element("div", { class: "recents-list" });
  const more = element("button", { type: "button", class: "recents-more" }, "More recents");
  more.hidden = true;
  panel.append(hint, status, list, more);
  /** @type {import('./recents-api.mjs').RecentSave[]} */
  let saves = [];
  let visibleCount = RECENT_PAGE_SIZE;
  /** @type {number | null} */
  let userId = null;
  /** @type {AbortController | null} */
  let pending = null;
  let retry = false;

  function render() {
    list.replaceChildren(...saves.slice(0, visibleCount).map(({ user, link }) => {
      const row = element("article", { class: "recent-save" });
      const meta = element("div", { class: "recent-save-meta" });
      const name = `${user.firstName} ${user.lastName ?? ""}`.trim();
      const person = element("a", { href: `https://curius.app/${encodeURIComponent(user.userLink)}`,
        target: "_blank", rel: "noopener noreferrer", class: "recent-person" }, name);
      meta.append(person, element("span", { class: "recent-time" }, relativeTime(link.createdDate ?? link.modifiedDate)));
      const url = safeUrl(link.link);
      const title = url ? element("a", { href: url, target: "_blank", rel: "noopener noreferrer", class: "recent-title" }, link.title)
        : element("span", { class: "recent-title" }, link.title);
      row.append(meta, title, element("span", { class: "recent-domain" }, domain(link.link)));
      return row;
    }));
    if (!saves.length) showMessage(list, "No recent saves from people you follow yet.");
    more.hidden = visibleCount >= saves.length;
    more.textContent = "More recents";
    retry = false;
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
      retry = true;
    } finally {
      if (pending === controller) {
        pending = null;
        list.setAttribute("aria-busy", "false");
      }
    }
  }
  more.addEventListener("click", () => {
    if (retry) void load();
    else { visibleCount += RECENT_PAGE_SIZE; render(); }
  });
  return {
    panel,
    /** @param {number | null} id */
    setUser(id) {
      if (id === userId) return;
      pending?.abort();
      userId = id;
      saves = [];
      visibleCount = RECENT_PAGE_SIZE;
      list.replaceChildren();
      status.textContent = "";
      more.hidden = true;
      if (id !== null) void load();
    },
  };
}
