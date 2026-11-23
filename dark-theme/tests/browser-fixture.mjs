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
export const NETWORK_GROUPS = [
  ...LINKS.map((link, index) => ({
    user: { ...USER, id: 100 + index, firstName: `Reader ${index + 1}`, userLink: `reader-${index + 1}` },
    links: index === 0 ? [link, ...HISTORY_LINKS] : [link],
  })),
  { user: { id: 999, firstName: "Unfollowed reader", userLink: "outsider" },
    links: [{ ...LINKS[0], id: 500, title: "Unrelated public save" }] },
];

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
      storage: { local: area(local), sync: area({ hasseennewtab: true }),
        onChanged: { addListener(listener) { storageListeners.push(listener); }, removeListener() {} } },
      runtime: {
        id: "curius-test", lastError: null,
        sendMessage: (_, callback) => { callback?.(user); return Promise.resolve(user); },
        getURL: (path) => new URL(path, location.href).href,
        openOptionsPage() {}, onMessage: { addListener() {} },
      },
      tabs: { update() {}, create() {}, query: (_, callback) => callback?.([]) },
      cookies: { get: (_, callback) => callback(signedIn ? { value: "fixture-session" } : null) },
    };
  }, { user: USER, links: LINKS, signedIn, theme });

  await page.route("https://curius.app/**", async (route) => {
    const url = new URL(route.request().url());
    let body = {};
    if (url.pathname === "/api/user") body = signedIn ? { user: USER } : { message: "Sign in" };
    else if (url.pathname.endsWith("/searchLinks")) body = { links: LINKS };
    else if (url.pathname === "/api/groupLinks") body = { users: NETWORK_GROUPS };
    else if (url.pathname.endsWith("/followingLinks")) body = { users: LINKS.map((link, index) => ({
      user: { ...USER, id: 100 + index, firstName: `Reader ${index + 1}`, userLink: `reader-${index + 1}` }, link,
    })) };
    else if (url.pathname.endsWith("/followingHighlights")) body = { users: LINKS.slice(0, 2).map((link, index) => ({
      user: { ...USER, id: 100 + index, firstName: `Reader ${index + 1}`, userLink: `reader-${index + 1}` },
      link, highlight: { id: index + 1, userId: 100 + index, createdDate: link.createdDate,
        highlight: "Ideas worth keeping", comment: "A useful way to think about the web." },
    })) };
    else if (url.pathname.endsWith("/links")) {
      let links = url.searchParams.get("page") === "0" ? LINKS : [];
      if (url.searchParams.get("favorited") === "1") links = links.filter((link) => link.favorite);
      if (url.searchParams.get("toRead") === "1") links = links.filter((link) => link.toRead);
      const query = url.searchParams.get("query")?.toLowerCase();
      if (query) links = links.filter((link) => `${link.title} ${link.link} ${link.snippet}`.toLowerCase().includes(query));
      body = { userSaved: links };
    } else if (url.pathname === "/api/activity") body = { activity: [] };
    else if (url.pathname.startsWith("/api/users/")) body = { user: USER, users: [] };
    await route.fulfill({ json: body, headers: {
      "Access-Control-Allow-Origin": route.request().headers().origin || "http://localhost",
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "authorization,content-type",
      "Access-Control-Allow-Methods": "GET,OPTIONS",
    } });
  });
  await page.route("https://fonts.googleapis.com/**", (route) => route.abort());
  await page.route("https://fonts.gstatic.com/**", (route) => route.abort());
}
