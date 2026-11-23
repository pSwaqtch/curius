/** Keep the bookshelf hidden until requested while separating native single clicks from inline double clicks. */

import { element } from "./dom.mjs";

export const SINGLE_CLICK_DELAY_MS = 500;
const NAV_LINK = 'nav a[title="Your links"], nav a[data-curius-bookshelf-link]';

/** @param {{root: HTMLElement, shelf: ReturnType<typeof import('./bookshelf.mjs').createBookshelf>}} dependencies */
export function createBookshelfToggle({ root, shelf }) {
  let open = false;
  /** @type {number | null} */
  let userId = null;
  let userLink = "";
  /** @type {ReturnType<typeof setTimeout> | null} */
  let pendingNavigation = null;
  shelf.panel.id = "workspace-bookshelf";
  shelf.panel.hidden = true;
  shelf.panel.tabIndex = -1;
  root.dataset.bookshelfOpen = "false";

  const actions = element("div", { class: "shelf-heading-actions" });
  const heading = shelf.panel.querySelector(".workspace-heading");
  const profile = shelf.panel.querySelector(".shelf-profile");
  if (profile) actions.append(profile);
  const close = element("button", { type: "button", class: "shelf-close", "aria-label": "Close bookshelf", title: "Close bookshelf" }, "×");
  actions.append(close);
  heading?.append(actions);

  function cancelNavigation() {
    if (pendingNavigation !== null) clearTimeout(pendingNavigation);
    pendingNavigation = null;
  }

  function syncLink() {
    const link = root.querySelector(NAV_LINK);
    if (!link) return;
    link.setAttribute("data-curius-bookshelf-link", "");
    link.setAttribute("aria-controls", shelf.panel.id);
    link.setAttribute("aria-expanded", String(open));
    link.setAttribute("aria-keyshortcuts", "Alt+Enter");
    link.setAttribute("title", "Click to open your bookshelf; double-click or Alt+Enter to show it here");
  }

  /** @param {boolean} visible */
  function setOpen(visible) {
    cancelNavigation();
    if (open === visible) return;
    open = visible;
    shelf.panel.hidden = !open;
    root.dataset.bookshelfOpen = String(open);
    syncLink();
    if (open) {
      shelf.setUser(userId, userLink);
      const search = shelf.panel.querySelector("input");
      if (search && !search.disabled) search.focus({ preventScroll: true });
      else shelf.panel.focus({ preventScroll: true });
    } else {
      const link = /** @type {HTMLAnchorElement | null} */ (root.querySelector(NAV_LINK));
      link?.focus({ preventScroll: true });
    }
  }

  /** @param {EventTarget | null} target @returns {HTMLAnchorElement | null} */
  function navLink(target) {
    if (!(target instanceof Element)) return null;
    const anchor = target.closest("a");
    return anchor?.matches(NAV_LINK) ? anchor : null;
  }

  root.addEventListener("click", (event) => {
    const anchor = navLink(event.target);
    if (!anchor) return;
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.detail === 0) {
      cancelNavigation();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    cancelNavigation();
    if (event.detail > 1) setOpen(true);
    else {
      // Replay the original anchor action only after a second pointer click has had time to arrive.
      pendingNavigation = setTimeout(() => {
        pendingNavigation = null;
        anchor.click();
      }, SINGLE_CLICK_DELAY_MS);
    }
  }, true);
  root.addEventListener("dblclick", (event) => {
    if (!navLink(event.target) || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(true);
  }, true);
  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Enter" && navLink(event.target)) {
      cancelNavigation();
      if (event.altKey) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(true);
      }
    }
  }, true);
  close.addEventListener("click", () => setOpen(false));
  window.addEventListener("pagehide", cancelNavigation);

  return {
    syncLink,
    /** @param {number | null} id @param {string} handle */
    setUser(id, handle) {
      if (id === userId && handle === userLink) return;
      const changedUser = id !== userId;
      userId = id;
      userLink = handle;
      if (open) shelf.setUser(id, handle);
      else if (changedUser) shelf.setUser(null);
    },
  };
}
