/** Verify chronological multi-save merging, network scope, degradation, and request failures. */
import test from "node:test";
import assert from "node:assert/strict";
import { createRecentsClient, mergeRecentSaves } from "./recents-api.mjs";

const person = { id: 10, firstName: "Reader", userLink: "reader" };
const link = { id: 1, link: "https://example.com/1", title: "Latest", createdDate: "2026-11-23T10:00:00Z" };
const older = { ...link, id: 2, title: "Yesterday", createdDate: "2026-11-22T10:00:00Z" };
const latest = { users: [{ user: person, link }] };
const history = { users: [{ user: person, links: [older, link] },
  { user: { ...person, id: 99 }, links: [{ ...link, id: 3 }] }] };
const request = () => ({ userId: 42, signal: new AbortController().signal });

test("multiple saves from one person remain chronological and exclude unrelated users", () => {
  const result = mergeRecentSaves(latest, history);
  assert.deepEqual(result.map((save) => save.link.id), [1, 2]);
  assert.equal(result[1].link.title, "Yesterday");
  assert.ok(result.every((save) => save.user.id === person.id));
});

test("save identities include the person and retain one latest save when history is empty", () => {
  const twoPeople = { users: [...latest.users, { user: { ...person, id: 11 }, link }] };
  assert.equal(mergeRecentSaves(twoPeople, { users: [] }).length, 2);
  assert.deepEqual(mergeRecentSaves({ users: [] }, history), []);
});

test("malformed latest or history responses are rejected", () => {
  for (const value of [null, {}, { users: [null] }, { users: [{ user: {}, link: {} }] }]) {
    assert.throws(() => mergeRecentSaves(value, history), /unexpected recent-links/);
  }
  for (const value of [null, {}, { users: [null] }, { users: [{ user: person, links: [null] }] }]) {
    assert.throws(() => mergeRecentSaves(latest, value), /unexpected recent-history/);
  }
});

test("feed uses two bounded authenticated GET requests and keeps older saves", async () => {
  const paths = [];
  const client = createRecentsClient({ getToken: async () => "fixture-token", fetcher: async (address, options) => {
    const url = new URL(address);
    paths.push(url.pathname);
    assert.equal(options.method, "GET");
    assert.equal(options.headers.Authorization, "Bearer fixture-token");
    return Response.json(url.pathname.endsWith("followingLinks") ? latest : history);
  } });
  const result = await client.load(request());
  assert.deepEqual(paths.sort(), ["/api/groupLinks", "/api/users/42/followingLinks"]);
  assert.equal(result.saves.length, 2);
  assert.equal(result.notice, "");
});

test("unavailable or invalid history preserves latest saves and surfaces a notice", async () => {
  for (const historyResponse of [null, { error: "History unavailable" }]) {
    const client = createRecentsClient({ getToken: async () => null, fetcher: async (address) => {
      if (new URL(address).pathname.endsWith("followingLinks")) return Response.json(latest);
      return historyResponse ? new Response(null, { status: 503 }) : Response.json(null);
    } });
    const result = await client.load(request());
    assert.equal(result.saves.length, 1);
    assert.match(result.notice, /Showing each person’s latest save/);
  }
});

test("missing network scope, malformed latest data, invalid user, and cancellation fail explicitly", async () => {
  const unavailable = createRecentsClient({ getToken: async () => null,
    fetcher: async () => new Response(null, { status: 500 }) });
  await assert.rejects(unavailable.load(request()), /500/);
  await assert.rejects(unavailable.load({ ...request(), userId: -1 }), /Invalid recent-links/);
  const malformed = createRecentsClient({ getToken: async () => null, fetcher: async () => Response.json(null) });
  await assert.rejects(malformed.load(request()), /unexpected recent-links/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(unavailable.load({ ...request(), signal: controller.signal }), { name: "AbortError" });
});
