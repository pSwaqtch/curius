/** Verify URL safety and attribution of bookshelf annotations. */
import test from "node:test";
import assert from "node:assert/strict";
import { domain, isSavedLink, notesFor, relativeTime, safeUrl } from "./model.mjs";

test("only HTTP and HTTPS bookmark targets can become links", () => {
  for (const value of ["javascript:alert(1)", "data:text/html,test", "not a URL", "file:///tmp/local"]) {
    assert.equal(safeUrl(value), null);
  }
  assert.equal(safeUrl("https://example.com/page"), "https://example.com/page");
  assert.equal(domain("https://www.example.com/page"), "example.com");
  assert.equal(domain("bad URL"), "Invalid link");
});

test("notes include the signed-in user's comments and highlights, without duplicates", () => {
  const link = {
    comments: [{ userId: 42, text: "A note" }, { userId: 2, text: "Someone else's note" }],
    highlights: [
      { user: { id: 42 }, highlight: "A passage", comment: "A note" },
      { userId: 2, highlight: "Someone else's highlight" },
      { highlight: "Unattributed highlight" },
      { userId: 42, comment: "   " },
    ],
  };
  assert.deepEqual(notesFor(link, 42), ["A note", "A passage"]);
  assert.deepEqual(notesFor({}, 42), []);
});

test("bookmark validation rejects malformed records", () => {
  for (const value of [null, 1, {}, { id: "1", link: "https://example.com", title: "Example" }]) {
    assert.equal(isSavedLink(value), false);
  }
  assert.equal(isSavedLink({ id: 1, link: "https://example.com", title: "Example" }), true);
});

test("relative timestamps describe older and future saves without restricting their date", () => {
  const nowMs = Date.parse("2026-11-23T12:00:00Z");
  const examples = [["2026-11-23T11:59:30Z", "Just now"], ["2026-11-23T11:50:00Z", "10 minutes ago"],
    ["2026-11-23T10:00:00Z", "2 hours ago"], ["2026-11-22T12:00:00Z", "1 day ago"],
    ["2026-11-09T12:00:00Z", "2 weeks ago"], ["2026-11-23T13:00:00Z", "in 1 hour"]];
  for (const [date, expected] of examples) assert.equal(relativeTime(date, nowMs), expected);
  assert.equal(relativeTime("bad date", nowMs), "");
  assert.equal(relativeTime(undefined, nowMs), "");
});
