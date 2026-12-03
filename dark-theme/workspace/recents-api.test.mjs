/** Verify the followed-activity request, chronological normalization, and failures. */
import test from "node:test";
import assert from "node:assert/strict";
import { ACTIVITY_LIMIT, createRecentsClient, toRecentSaves } from "./recents-api.mjs";

const user = { id: "10", name: "Ada Love Lace", handle: "ada", updatedAt: "2021-10-20T17:52:48.707Z" };
const row = (id, createdAt, who = user) => ({ user: who, link: { id, title: `Link ${id}`, url: `https://example.com/${id}` },
  note: null, notes: [], createdAt, activityAt: createdAt });
const activity = [row(2, "2026-11-22T10:00:00Z"), row(1, "2026-11-23T10:00:00Z"), row(3, "2026-11-23T09:00:00Z", { ...user, id: "11" })];
const request = () => ({ userId: 42, signal: new AbortController().signal });

test("several saves from one person stay, newest first, with split names", () => {
  const result = toRecentSaves(activity);
  assert.deepEqual(result.map((save) => save.link.id), [1, 3, 2]);
  assert.deepEqual(result[0].user, { id: "10", firstName: "Ada", lastName: "Love Lace", userLink: "ada" });
  assert.deepEqual(result[0].link, { id: 1, link: "https://example.com/1", title: "Link 1", createdDate: "2026-11-23T10:00:00Z" });
});

test("newer accounts with opaque string IDs are accepted", () => {
  const opaque = { ...user, id: "pvJzPL1cOMrA9MpiiV42uyaHrucj4GTI", handle: "pavan", name: "pavan" };
  const result = toRecentSaves([...activity, row(4, "2026-11-24T10:00:00Z", opaque)]);
  assert.deepEqual(result[0].user, { id: opaque.id, firstName: "pavan", lastName: "", userLink: "pavan" });
});

test("malformed activity responses are rejected", () => {
  for (const value of [null, {}, [null], [{ user, link: {} }], [{ user: { ...user, id: "" }, link: row(1).link }], [{ user: { ...user, id: 10 }, link: row(1).link }]]) {
    assert.throws(() => toRecentSaves(value), /unexpected recent-links/);
  }
});

test("feed uses one bounded authenticated tRPC request", async () => {
  let calls = 0;
  const client = createRecentsClient({ getToken: async () => "fixture-token", fetcher: async (address, options) => {
    calls += 1;
    const url = new URL(address);
    assert.equal(url.pathname, "/trpc/user.getFollowingActivity");
    assert.deepEqual(JSON.parse(url.searchParams.get("input") ?? ""), { userId: "42", limit: ACTIVITY_LIMIT });
    assert.equal(options.method, "GET");
    assert.equal(options.headers.Authorization, "Bearer fixture-token");
    return Response.json({ result: { data: activity } });
  } });
  const result = await client.load(request());
  assert.equal(calls, 1);
  assert.equal(result.saves.length, 3);
  assert.equal(result.notice, "");
});

test("server errors, malformed data, invalid user, and cancellation fail explicitly", async () => {
  const unavailable = createRecentsClient({ getToken: async () => null,
    fetcher: async () => new Response(null, { status: 500 }) });
  await assert.rejects(unavailable.load(request()), /500/);
  await assert.rejects(unavailable.load({ ...request(), userId: -1 }), /Invalid recent-links/);
  const malformed = createRecentsClient({ getToken: async () => null, fetcher: async () => Response.json({ result: { data: null } }) });
  await assert.rejects(malformed.load(request()), /unexpected recent-links/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(unavailable.load({ ...request(), signal: controller.signal }), { name: "AbortError" });
});
