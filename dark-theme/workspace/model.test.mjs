/** Verify URL safety and attribution of bookshelf annotations. */
import test from "node:test";
import assert from "node:assert/strict";
import { domain, notesFor, safeUrl } from "./model.mjs";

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
