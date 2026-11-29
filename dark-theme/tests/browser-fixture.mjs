/** Supply isolated Chrome APIs and Curius responses for offline browser verification. */

export const USER = { id: 42, firstName: "Krupal", lastName: "", userLink: "krupal" };
const FIXTURE_HOUR_MS = 60 * 60 * 1000;
const FIXTURE_NOW_MS = Date.now();
export const LINKS = Array.from({ length: 12 }, (_, index) => ({
  id: index + 1,
  title: ["A small web is still possible", "Designing tools for thought", "The craft of useful software",
    "Working with the garage door open", "A better way to remember what you read", "Notes on building quietly",
    "The internet is a place", "Making time for deep work", "The value of a personal library",
    "Good software takes care", "Keeping the web curious", "A reading practice"][index],
  link: `https://example.com/reading/${index + 1}`,
  snippet: "Ideas worth keeping, revisiting, and sharing with other curious people.",
  favorite: index % 3 === 0,
  toRead: index % 2 === 0,
  createdBy: 42,
  createdDate: new Date(FIXTURE_NOW_MS - (index + 1) * FIXTURE_HOUR_MS).toISOString(),
  modifiedDate: new Date(FIXTURE_NOW_MS - (index + 1) * FIXTURE_HOUR_MS).toISOString(),
  readCount: 1,
  metadata: { full_text: "Ideas worth keeping and revisiting." },
  userReads: [],
  topics: index === 0 ? [{ topic: "Design" }] : [],
  comments: index === 0 ? [{ id: 1, userId: 42, text: "Keep the interface close to the reading." }] : [],
  highlights: index === 0 ? [{ id: 1, userId: 42, highlight: "A small web is still possible", comment: "Return to this idea." }] : [],
}));

export const HISTORY_LINKS = [
  { ...LINKS[0], id: 101, title: "Another save from the same reader", link: "https://example.com/history/101",
    createdDate: new Date(FIXTURE_NOW_MS - 1.5 * FIXTURE_HOUR_MS).toISOString() },
  { ...LINKS[0], id: 102, title: "An older save from yesterday", link: "https://example.com/history/102",
    createdDate: new Date(FIXTURE_NOW_MS - 30 * FIXTURE_HOUR_MS).toISOString() },
];
const reader = (index) => ({ id: String(100 + index), name: `Reader ${index + 1}`, handle: `reader-${index + 1}` });
const apiLink = (link) => ({ id: link.id, url: link.link, title: link.title, snippet: link.snippet });
/** Followed-user activity as `user.getFollowingActivity` returns it: several saves per person, server-scoped. */
export const ACTIVITY = [
  ...LINKS.map((link, index) => ({ user: reader(index), link: apiLink(link), createdAt: link.createdDate })),
  ...HISTORY_LINKS.map((link) => ({ user: reader(0), link: apiLink(link), createdAt: link.createdDate })),
].map((row) => ({ ...row, note: null, notes: [], activityAt: row.createdAt }));
/** A saved link as `bookmark.listByHandle` and `bookmark.list` return it. */
export const toBookmark = (link) => ({
  id: 1000 + link.id, note: null, isPinned: false, isFavorite: link.favorite, isToRead: link.toRead,
  createdAt: link.createdDate, link: apiLink(link),
  tags: link.topics.map((topic, index) => ({ id: index + 1, name: topic.topic, slug: topic.topic.toLowerCase() })),
  notes: link.comments.map((note) => ({ id: note.id, userId: String(note.userId), text: note.text })),
  highlights: link.highlights.map((item) => ({ id: item.id, text: item.highlight, linkId: link.id,
    comments: [{ userId: String(item.userId), text: item.comment }] })),
});
const API_USER = { id: String(USER.id), name: USER.firstName, handle: USER.userLink };

/** @param {import('playwright').Page} page @param {{signedIn?: boolean, theme?: 'light' | 'dark'}} [options] */
export async function installFixture(page, { signedIn = true, theme = "dark" } = {}) {
  await page.addInitScript(({ user, links, signedIn, theme }) => {
    const storageListeners = [];
    const local = {
      user: signedIn ? user : null, jwt: signedIn ? "fixture-session" : null,
      curiusTheme: sessionStorage.getItem("fixture-curius-theme") || theme,
      bookmarks: JSON.stringify(links),
      followingLinks: JSON.stringify(links.map((link, index) => ({
        user: { ...user, id: 100 + index, firstName: `Reader ${index + 1}`, userLink: `reader-${index + 1}` }, link,
      }))),
      followingHighlights: "[]",
    };
    const area = (data) => ({
      get: (keys, callback) => {
        const requested = typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys ?? data);
        const value = Object.fromEntries(requested.map((key) => [key, data[key]]));
        if (callback) queueMicrotask(() => callback(value));
        return Promise.resolve(value);
      },
      set: (value, callback) => {
        Object.assign(data, value);
        if ("curiusTheme" in value) {
          sessionStorage.setItem("fixture-curius-theme", value.curiusTheme);
          for (const listener of storageListeners) listener({ curiusTheme: { newValue: value.curiusTheme } }, "local");
        }
        callback?.();
        return Promise.resolve();
      },
      remove: (_, callback) => { callback?.(); return Promise.resolve(); },
    });
    window.chrome = {
      storage: { local: area(local), sync: area({ hasseennewtab: true }), session: area({}),
        onChanged: { addListener(listener) { storageListeners.push(listener); }, removeListener() {} } },
      runtime: {
        id: "curius-test", lastError: null,
        sendMessage: (_, callback) => { callback?.(user); return Promise.resolve(user); },
        getURL: (path) => new URL(path, location.href).href,
        openOptionsPage() {}, onMessage: { addListener() {} },
      },
      tabs: { update() {}, create() {}, query: (_, callback) => callback?.([]) },
      cookies: {
        get: (_, callback) => callback(signedIn ? { value: "fixture-session" } : null),
        getAll: (_, callback) => callback(signedIn ? [{ name: "jwt", value: "fixture-session", domain: "curius.app", hostOnly: true }] : []),
      },
    };
  }, { user: USER, links: LINKS, signedIn, theme });

  /** @param {string} procedure @param {any} input @returns {{data?: unknown, status?: number}} */
  const answer = (procedure, input) => {
    switch (procedure) {
      case "user.me": return signedIn ? { data: API_USER } : { status: 401 };
      case "user.getFollowingActivity": return { data: ACTIVITY.slice(0, input?.limit ?? 50) };
      case "highlight.followingRecent": return { data: LINKS.slice(0, 2).map((link, index) => ({
        user: reader(index), link: apiLink(link), highlight: { id: index + 1, text: "Ideas worth keeping",
          contextBefore: "", createdAt: link.createdDate, userId: reader(index).id } })) };
      case "bookmark.list": return { data: { bookmarks: LINKS.filter((link) => link.toRead).map(toBookmark), nextCursor: null } };
      case "bookmark.listByHandle": {
        let links = input?.page === 0 ? LINKS : [];
        if (input?.filter === "favorites") links = links.filter((link) => link.favorite);
        if (input?.filter === "toRead") links = links.filter((link) => link.toRead);
        if (input?.filter === "notes") links = links.filter((link) => link.comments.length || link.highlights.length);
        const query = input?.query?.toLowerCase();
        if (query) links = links.filter((link) => `${link.title} ${link.link} ${link.snippet}`.toLowerCase().includes(query));
        return { data: { bookmarks: links.map(toBookmark), nextCursor: null } };
      }
      case "notification.list": return { data: { notifications: [] } };
      case "search.links": return { data: [] };
      case "system.extensionNotice": return { data: null };
      default: return { data: null };
    }
  };
  // tRPC over GET: `/trpc/a,b?batch=1&input={"0":…,"1":…}` answers an array; unbatched calls answer one envelope.
  await page.route("https://curius.app/**", async (route) => {
    const url = new URL(route.request().url());
    const procedures = url.pathname.replace(/^\/trpc\//, "").split(",");
    const batched = url.searchParams.get("batch") === "1";
    const rawInput = JSON.parse(url.searchParams.get("input") ?? "null");
    const results = procedures.map((procedure, index) => answer(procedure, batched ? rawInput?.[index] : rawInput));
    const envelope = (result) => result.status
      ? { error: { message: "UNAUTHORIZED", code: -32001, data: { code: "UNAUTHORIZED", httpStatus: result.status } } }
      : { result: { data: result.data } };
    const body = batched ? results.map(envelope) : envelope(results[0]);
    const status = batched ? 200 : results[0].status ?? 200;
    await route.fulfill({ status, json: body, headers: {
      "Access-Control-Allow-Origin": route.request().headers().origin || "http://localhost",
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "authorization,content-type",
      "Access-Control-Allow-Methods": "GET,OPTIONS",
    } });
  });
  await page.route("https://fonts.googleapis.com/**", (route) => route.abort());
  await page.route("https://fonts.gstatic.com/**", (route) => route.abort());
}
