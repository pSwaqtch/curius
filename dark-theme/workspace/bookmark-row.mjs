/** Render compact bookmark rows using the profile page's title, domain, date, tags, and annotations. */

import { element } from "./dom.mjs";
import { domain, notesFor, relativeTime, safeUrl } from "./model.mjs";

/** @param {import('./model.mjs').SavedLink} link
 * @param {{userId: number, showNotes: boolean, showExcerpt: boolean}} options */
export function createBookmarkRow(link, { userId, showNotes, showExcerpt }) {
  const row = element("article", { class: "shelf-item" });
  row.append(element("span", { class: "shelf-type-icon", "aria-hidden": "true" }, "◇"));
  const body = element("div", { class: "shelf-item-body" });
  const headline = element("div", { class: "shelf-item-headline" });
  const url = safeUrl(link.link);
  const title = url ? element("a", { class: "shelf-item-title", href: url, target: "_blank", rel: "noopener noreferrer",
    title: link.title }, link.title || domain(link.link)) : element("span", { class: "shelf-item-title" }, link.title || "Untitled page");
  headline.append(title, element("span", { class: "shelf-item-domain" }, domain(link.link)));
  if (link.favorite) headline.append(element("span", { class: "shelf-favorite", "aria-label": "Favorite" }, "★"));
  body.append(headline);
  if (link.topics?.length) {
    const tags = element("div", { class: "shelf-tags" });
    for (const topic of link.topics) tags.append(element("span", { class: "shelf-tag" }, topic.topic));
    body.append(tags);
  }
  const meta = element("div", { class: "shelf-item-meta" });
  const date = link.createdDate ?? link.modifiedDate;
  const timestamp = relativeTime(date);
  if (date && timestamp) meta.append(element("time", { datetime: date, title: new Date(date).toLocaleString() }, timestamp));
  const highlights = (link.highlights ?? []).filter((highlight) => (highlight.userId ?? highlight.user?.id) === userId).length;
  if (highlights) meta.append(element("mark", { class: "shelf-highlight-count" }, `${highlights} ${highlights === 1 ? "highlight" : "highlights"}`));
  body.append(meta);
  if (showNotes) {
    for (const note of notesFor(link, userId)) body.append(element("blockquote", { class: "shelf-note" }, note));
  } else if (showExcerpt && link.snippet) {
    body.append(element("p", { class: "shelf-excerpt" }, link.snippet));
  }
  row.append(body);
  return row;
}
