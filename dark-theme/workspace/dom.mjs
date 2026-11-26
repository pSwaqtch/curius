/** Small DOM helpers for the Curius workspace; text is never interpreted as HTML. */

/** @template {keyof HTMLElementTagNameMap} T
 * @param {T} tag
 * @param {Record<string, string>} [attributes]
 * @param {string} [text]
 * @returns {HTMLElementTagNameMap[T]}
 */
export function element(tag, attributes = {}, text = "") {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.textContent = text;
  return node;
}

/** Build a panel title whose click collapses the panel down to its heading.
 * @param {HTMLElement} panel @param {string} id @param {string} text @returns {HTMLHeadingElement} */
export function collapsibleTitle(panel, id, text) {
  const toggle = element("button", { type: "button", class: "workspace-collapse", "aria-expanded": "true" }, text);
  toggle.addEventListener("click", () => {
    const open = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(open));
    panel.classList.toggle("is-collapsed", !open);
  });
  toggle.append(element("span", { class: "workspace-chevron", "aria-hidden": "true" }, "▾"));
  const title = element("h2", { id });
  title.append(toggle);
  return title;
}

/** @param {HTMLElement} target @param {string} message */
export function showMessage(target, message) {
  target.replaceChildren(element("p", { class: "workspace-message" }, message));
}
