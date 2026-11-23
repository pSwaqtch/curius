/** Render the native-header sun/moon toggle and apply the saved theme without reloading the page. */

import { element } from "./dom.mjs";

/** @param {import('./theme-store.mjs').Theme} theme */
function themeIcon(theme) {
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [key, value] of Object.entries({ viewBox: "0 0 24 24", class: "curius-theme-icon", "aria-hidden": "true", focusable: "false" })) icon.setAttribute(key, value);
  if (theme === "light") {
    const path = document.createElementNS(icon.namespaceURI, "path");
    path.setAttribute("d", "M20.8 13.1A9 9 0 0 1 10.9 3.2 9 9 0 1 0 20.8 13.1Z");
    icon.append(path);
  } else {
    const circle = document.createElementNS(icon.namespaceURI, "circle");
    circle.setAttribute("cx", "12"); circle.setAttribute("cy", "12"); circle.setAttribute("r", "4");
    const rays = document.createElementNS(icon.namespaceURI, "path");
    rays.setAttribute("d", "M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4");
    icon.append(circle, rays);
  }
  return icon;
}

/** @param {{root: HTMLElement, store: ReturnType<typeof import('./theme-store.mjs').createThemeStore>}} dependencies */
export function createThemeToggle({ root, store }) {
  const documentRoot = root.ownerDocument.documentElement;
  const button = element("button", { type: "button", class: "curius-theme-toggle" });
  const status = element("span", { class: "curius-theme-status", role: "status", "aria-live": "polite" });
  /** @type {import('./theme-store.mjs').Theme} */
  let current = "dark";
  let version = 0;
  let pendingWrites = 0;
  let writes = Promise.resolve();

  /** @param {import('./theme-store.mjs').Theme} theme */
  function apply(theme) {
    current = theme;
    version += 1;
    documentRoot.dataset.curiusTheme = theme;
    const action = `Switch to ${theme === "dark" ? "light" : "dark"} theme`;
    button.setAttribute("aria-label", action);
    button.title = action;
    button.replaceChildren(themeIcon(theme));
  }
  apply("dark");
  const initialVersion = version;
  void store.read().then((saved) => {
    if (version === initialVersion) apply(saved ?? "dark");
  }).catch((error) => { status.textContent = error instanceof Error ? error.message : "Could not read your theme preference."; });
  store.subscribe((theme) => { if (pendingWrites === 0) apply(theme); });
  button.addEventListener("click", () => {
    const next = current === "dark" ? "light" : "dark";
    apply(next);
    status.textContent = "";
    pendingWrites += 1;
    writes = writes.then(() => store.write(next)).catch((error) => {
      status.textContent = error instanceof Error ? error.message : "Could not save your theme preference.";
    }).finally(() => { pendingWrites -= 1; });
  });
  return {
    syncNav() {
      const slot = root.querySelector(".curius-theme-slot");
      if (slot && slot.firstElementChild !== button) slot.replaceChildren(button, status);
    },
  };
}
