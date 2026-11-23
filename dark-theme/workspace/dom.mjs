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

/** @param {HTMLElement} target @param {string} message */
export function showMessage(target, message) {
  target.replaceChildren(element("p", { class: "workspace-message" }, message));
}
