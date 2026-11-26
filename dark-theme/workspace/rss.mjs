/** Render saved RSS/Atom feeds as one merged, newest-first reading list. */

import { collapsibleTitle, element } from "./dom.mjs";
import { domain, relativeTime, safeUrl } from "./model.mjs";

export const RSS_STORAGE_KEY = "curiusRssFeeds";
const MAX_ITEMS = 15;

/** @typedef {{title: string, link: string, date: string, source: string}} FeedItem */

/** Parse RSS 2.0, RSS 1.0, or Atom text into items; throws when the text is not a feed.
 * @param {string} text @param {string} feedUrl @returns {FeedItem[]} */
export function parseFeed(text, feedUrl) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("not XML");
  const nodes = [...doc.querySelectorAll("item, entry")];
  if (!nodes.length && !doc.querySelector("rss, feed, RDF")) throw new Error("not a feed");
  const source = doc.querySelector("channel > title, feed > title")?.textContent?.trim() || domain(feedUrl);
  /** @param {Element} node @param {string} name */
  const child = (node, name) => [...node.children].find((el) => el.localName === name);
  return nodes.flatMap((node) => {
    const linkNode = child(node, "link");
    const href = linkNode?.getAttribute("href") || linkNode?.textContent?.trim() || "";
    const link = safeUrl(href ? new URL(href, feedUrl).href : "");
    if (!link) return [];
    const title = child(node, "title")?.textContent?.trim() || link;
    const date = (child(node, "pubDate") ?? child(node, "published") ?? child(node, "updated")
      ?? child(node, "date"))?.textContent?.trim() ?? "";
    return [{ title, link, date, source }];
  });
}

/** @param {{area: ChromeStorageArea, lastError: () => {message?: string} | undefined,
 * fetcher: typeof fetch}} dependencies @returns {HTMLElement} */
export function createRss({ area, lastError, fetcher }) {
  const panel = element("aside", { class: "workspace-panel workspace-rss", "aria-labelledby": "rss-title" });
  const heading = element("div", { class: "workspace-heading" });
  const manage = element("button", { type: "button", class: "rss-manage", "aria-expanded": "false" }, "Feeds");
  heading.append(collapsibleTitle(panel, "rss-title", "RSS"), manage);
  const form = element("form", { class: "todo-form rss-form", "aria-label": "Add a feed" });
  const input = element("input", { type: "url", placeholder: "Add a feed URL…", "aria-label": "Feed URL", autocomplete: "off" });
  form.append(input, element("button", { type: "submit", "aria-label": "Add feed", title: "Add feed" }, "+"));
  const feedList = element("ul", { class: "rss-feeds", "aria-label": "Feeds" });
  const settings = element("div", { class: "rss-settings" });
  settings.append(form, feedList);
  const status = element("p", { class: "rss-status", role: "status", "aria-live": "polite" });
  const list = element("ul", { class: "rss-items", "aria-label": "Feed items" });
  panel.append(heading, settings, status, list);

  /** @type {string[]} */
  let feeds = [];
  let generation = 0;
  const setOpen = (/** @type {boolean} */ open) => {
    settings.hidden = !open;
    manage.setAttribute("aria-expanded", String(open));
  };
  manage.addEventListener("click", () => setOpen(manage.getAttribute("aria-expanded") !== "true"));

  function save() {
    area.set({ [RSS_STORAGE_KEY]: feeds }, () => {
      if (lastError()) status.textContent = "Feeds changed for this tab, but could not be saved.";
    });
  }

  function renderFeeds() {
    feedList.replaceChildren(...feeds.map((url) => {
      const row = element("li", { class: "rss-feed" });
      const remove = element("button", { type: "button", class: "todo-remove", "aria-label": `Remove ${url}` }, "×");
      remove.addEventListener("click", () => {
        feeds = feeds.filter((feed) => feed !== url);
        save();
        renderFeeds();
        load();
      });
      row.append(element("span", { title: url }, domain(url)), remove);
      return row;
    }));
  }

  async function load() {
    const current = ++generation;
    if (!feeds.length) {
      list.replaceChildren();
      status.textContent = "Add a feed to see its latest posts.";
      setOpen(true);
      return;
    }
    status.textContent = "Loading…";
    const results = await Promise.allSettled(feeds.map(async (url) => {
      const response = await fetcher(url, { credentials: "omit" });
      if (!response.ok) throw new Error(String(response.status));
      return parseFeed(await response.text(), url);
    }));
    if (current !== generation) return;
    const items = results.flatMap((result) => result.status === "fulfilled" ? result.value : [])
      .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
      .slice(0, MAX_ITEMS);
    const failed = results.filter((result) => result.status === "rejected").length;
    status.textContent = failed ? `${failed} feed${failed > 1 ? "s" : ""} could not be loaded.` : "";
    if (!items.length && !failed) status.textContent = "No posts yet.";
    list.replaceChildren(...items.map((item) => {
      const row = element("li", { class: "rss-item" });
      const meta = element("div", { class: "recent-save-meta" });
      meta.append(element("span", { class: "recent-person" }, item.source),
        element("span", { class: "recent-time" }, relativeTime(item.date)));
      const link = element("a", { class: "recent-title", href: item.link, target: "_blank", rel: "noopener noreferrer" }, item.title);
      row.append(meta, link);
      return row;
    }));
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const url = safeUrl(input.value.trim());
    if (!url) { status.textContent = "Enter a valid http(s) feed URL."; input.focus(); return; }
    if (!feeds.includes(url)) feeds.push(url);
    input.value = "";
    save();
    renderFeeds();
    load();
  });

  setOpen(false);
  area.get(RSS_STORAGE_KEY, (data) => {
    const stored = lastError() ? [] : data[RSS_STORAGE_KEY];
    feeds = Array.isArray(stored) ? stored.filter((url) => typeof url === "string" && safeUrl(url)) : [];
    renderFeeds();
    load();
  });
  return panel;
}
