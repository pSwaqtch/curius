/** Verify read-only bookshelf requests, response errors, and cancellation. */
import test from "node:test";
import assert from "node:assert/strict";
import { createShelfClient } from "./shelf-api.mjs";

const link = { id: 1, title: "Example", link: "https://example.com" };
const request = (segment = "pages") => ({ userId: 42, page: 0, segment, signal: new AbortController().signal });

test("segments use GET with correct pagination and authentication", async () => {
  for (const segment of ["pages", "notes", "favorites", "to-read"]) {
    const client = createShelfClient({
      getToken: async () => "test-session",
      fetcher: async (address, options) => {
        const url = new URL(address);
        assert.equal(url.pathname, "/api/users/42/links");
        assert.equal(url.searchParams.get("page"), "0");
        assert.equal(url.searchParams.get("favorited"), segment === "favorites" ? "1" : null);
        assert.equal(url.searchParams.get("toRead"), segment === "to-read" ? "1" : null);
        assert.equal(options.method, "GET");
        assert.equal(options.headers.Authorization, "Bearer test-session");
        return Response.json({ userSaved: [link] });
      },
    });
    assert.deepEqual(await client.loadPage(request(segment)), [link]);
  }
});

test("public profile reads omit Authorization when no session is present", async () => {
  const client = createShelfClient({ getToken: async () => null, fetcher: async (_, options) => {
    assert.equal(options.headers.Authorization, undefined);
    return Response.json({ userSaved: [] });
  } });
  assert.deepEqual(await client.loadPage(request()), []);
});

test("bookshelf search passes a trimmed query to the paginated endpoint", async () => {
  const client = createShelfClient({ getToken: async () => null, fetcher: async (address) => {
    const url = new URL(address);
    assert.equal(url.searchParams.get("query"), "tools & thought");
    assert.equal(url.searchParams.get("page"), "2");
    return Response.json({ userSaved: [link] });
  } });
  assert.deepEqual(await client.loadPage({ ...request(), page: 2, query: "  tools & thought  " }), [link]);
});

test("authentication and server errors are surfaced", async () => {
  for (const [status, message] of [[401, /Sign in/], [403, /Sign in/], [500, /500/]]) {
    const client = createShelfClient({ getToken: async () => null,
      fetcher: async () => new Response(null, { status }) });
    await assert.rejects(client.loadPage(request()), message);
  }
});

test("malformed API responses are rejected", async () => {
  for (const data of [null, {}, { userSaved: [null] }, { userSaved: [{ id: 1 }] }]) {
    const client = createShelfClient({ getToken: async () => null, fetcher: async () => Response.json(data) });
    await assert.rejects(client.loadPage(request()), /unexpected bookshelf response/);
  }
});

test("bad input, network failures, session failures, and cancellation propagate", async () => {
  const client = createShelfClient({ getToken: async () => null,
    fetcher: async () => { throw new Error("Network offline"); } });
  await assert.rejects(client.loadPage({ ...request(), userId: -1 }), /Invalid bookshelf/);
  await assert.rejects(client.loadPage({ ...request(), page: -1 }), /Invalid bookshelf/);
  await assert.rejects(client.loadPage(request("unknown")), /Unknown bookshelf/);
  await assert.rejects(client.loadPage(request()), /Network offline/);
  const expired = createShelfClient({ getToken: async () => { throw new Error("Session unavailable"); }, fetcher: fetch });
  await assert.rejects(expired.loadPage(request()), /Session unavailable/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(client.loadPage({ ...request(), signal: controller.signal }), { name: "AbortError" });
});
