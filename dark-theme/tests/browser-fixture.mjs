/** Supply isolated Chrome APIs and Curius responses for offline browser verification. */

export const USER = { id: 42, firstName: "Krupal", lastName: "", userLink: "krupal" };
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
  createdDate: "2026-11-23T08:00:00Z",
  modifiedDate: "2026-11-23T08:00:00Z",
  readCount: 1,
  metadata: { full_text: "Ideas worth keeping and revisiting." },
  userReads: [],
  topics: [],
  comments: index === 0 ? [{ id: 1, userId: 42, text: "Keep the interface close to the reading." }] : [],
  highlights: index === 0 ? [{ id: 1, userId: 42, highlight: "A small web is still possible", comment: "Return to this idea." }] : [],
}));

/** @param {import('playwright').Page} page @param {{signedIn?: boolean}} [options] */
export async function installFixture(page, { signedIn = true } = {}) {
  await page.addInitScript(({ user, links, signedIn }) => {
    const local = {
      user: signedIn ? user : null, jwt: signedIn ? "fixture-session" : null,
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
      set: (value, callback) => { Object.assign(data, value); callback?.(); return Promise.resolve(); },
      remove: (_, callback) => { callback?.(); return Promise.resolve(); },
    });
    window.chrome = {
      storage: { local: area(local), sync: area({ hasseennewtab: true }), onChanged: { addListener() {}, removeListener() {} } },
      runtime: {
        id: "curius-test", lastError: null,
        sendMessage: (_, callback) => { callback?.(user); return Promise.resolve(user); },
        getURL: (path) => new URL(path, location.href).href,
        openOptionsPage() {}, onMessage: { addListener() {} },
      },
      tabs: { update() {}, create() {}, query: (_, callback) => callback?.([]) },
      cookies: { get: (_, callback) => callback(signedIn ? { value: "fixture-session" } : null) },
    };
  }, { user: USER, links: LINKS, signedIn });

  await page.route("https://curius.app/**", async (route) => {
    const url = new URL(route.request().url());
    let body = {};
    if (url.pathname === "/api/user") body = signedIn ? { user: USER } : { message: "Sign in" };
    else if (url.pathname.endsWith("/searchLinks")) body = { links: LINKS };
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
