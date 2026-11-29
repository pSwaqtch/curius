/** Verify read-only tRPC bookshelf requests, normalization, response errors, and cancellation. */
import test from "node:test";
import assert from "node:assert/strict";
import { createShelfClient, PAGE_SIZE } from "./shelf-api.mjs";

const bookmark = { id: 9, note: null, notes: [], highlights: [], isFavorite: true, isToRead: false,
  createdAt: "2026-11-28T16:21:14.273Z", link: { id: 1, url: "https://example.com", title: "Example", snippet: "Text" },
  tags: [{ id: 3, name: "design", slug: "design" }] };
const link = { id: 1, link: "https://example.com", title: "Example", snippet: "Text", favorite: true, toRead: false,
  createdDate: "2026-11-28T16:21:14.273Z", topics: [{ topic: "design" }], comments: [], highlights: [] };
const trpc = (data) => Response.json({ result: { data } });
const request = (segment = "pages") => ({ userId: 42, page: 0, segment, signal: new AbortController().signal });
/** @param {string} address */
const inputOf = (address) => JSON.parse(new URL(address).searchParams.get("input") ?? "null");

test("segments map to server-side filters with pagination and authentication", async () => {
  const filters = { pages: undefined, notes: "notes", favorites: "favorites", "to-read": "toRead" };
  for (const [segment, filter] of Object.entries(filters)) {
    const client = createShelfClient({
      getToken: async () => "test-session",
      fetcher: async (address, options) => {
        assert.equal(new URL(address).pathname, "/trpc/bookmark.listByHandle");
        assert.deepEqual(inputOf(address), { userId: "42", page: 0, limit: PAGE_SIZE, ...(filter ? { filter } : {}) });
        assert.equal(options.method, "GET");
        assert.equal(options.headers.Authorization, "Bearer test-session");
        return trpc({ bookmarks: [bookmark], nextCursor: null });
      },
    });
    assert.deepEqual(await client.loadPage(request(/** @type {any} */ (segment))), [link]);
  }
});

test("public profile reads omit Authorization when no session is present", async () => {
  const client = createShelfClient({ getToken: async () => null, fetcher: async (_, options) => {
    assert.equal(options.headers.Authorization, undefined);
    return trpc({ bookmarks: [] });
  } });
  assert.deepEqual(await client.loadPage(request()), []);
});

test("bookshelf search passes a trimmed query and page", async () => {
  const client = createShelfClient({ getToken: async () => null, fetcher: async (address) => {
    const input = inputOf(address);
    assert.equal(input.query, "tools & thought");
    assert.equal(input.page, 2);
    return trpc({ bookmarks: [bookmark] });
  } });
  assert.deepEqual(await client.loadPage({ ...request(), page: 2, query: "  tools & thought  " }), [link]);
});

test("owner notes and highlights normalize into the notes model; untitled links use their URL", async () => {
  const annotated = { ...bookmark, note: "Top note", link: { id: 2, url: "https://example.com/2", title: null },
    notes: [{ userId: "42", text: "Keep this" }, { userId: "7", text: "Someone else" }],
    highlights: [{ id: 5, text: "A passage", comments: [{ userId: "42", text: "Why it matters" }] }] };
  const client = createShelfClient({ getToken: async () => null, fetcher: async () => trpc({ bookmarks: [annotated] }) });
  const [result] = await client.loadPage(request("notes"));
  assert.equal(result.title, "https://example.com/2");
  assert.deepEqual(result.comments, [{ userId: 42, text: "Top note" }, { userId: 42, text: "Keep this" }, { userId: 7, text: "Someone else" }]);
  assert.deepEqual(result.highlights, [{ userId: 42, highlight: "A passage", comment: "Why it matters" }]);
});

test("authentication and server errors are surfaced", async () => {
  for (const [status, message] of [[401, /Sign in/], [403, /Sign in/], [500, /500/]]) {
    const client = createShelfClient({ getToken: async () => null,
      fetcher: async () => new Response(null, { status }) });
    await assert.rejects(client.loadPage(request()), message);
  }
});

test("malformed API responses are rejected", async () => {
  for (const body of [null, {}, { result: {} }]) {
    const client = createShelfClient({ getToken: async () => null, fetcher: async () => Response.json(body) });
    await assert.rejects(client.loadPage(request()), /unexpected bookshelf response/);
  }
  for (const data of [null, {}, { bookmarks: [null] }, { bookmarks: [{ id: 1 }] }, { bookmarks: [{ link: { id: 1 } }] }]) {
    const client = createShelfClient({ getToken: async () => null, fetcher: async () => trpc(data) });
    await assert.rejects(client.loadPage(request()), /unexpected bookshelf response/);
  }
});

test("bad input, network failures, session failures, and cancellation propagate", async () => {
  const client = createShelfClient({ getToken: async () => null,
    fetcher: async () => { throw new Error("Network offline"); } });
  await assert.rejects(client.loadPage({ ...request(), userId: -1 }), /Invalid bookshelf/);
  await assert.rejects(client.loadPage({ ...request(), page: -1 }), /Invalid bookshelf/);
  await assert.rejects(client.loadPage(request(/** @type {any} */ ("unknown"))), /Unknown bookshelf/);
  await assert.rejects(client.loadPage(request()), /Network offline/);
  const expired = createShelfClient({ getToken: async () => { throw new Error("Session unavailable"); }, fetcher: fetch });
  await assert.rejects(expired.loadPage(request()), /Session unavailable/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(client.loadPage({ ...request(), signal: controller.signal }), { name: "AbortError" });
});
