"""Verify the real loopback HTTP contract, security boundary, and lossless download."""

from __future__ import annotations

import http.client
import json
from pathlib import Path
from urllib.parse import quote
from tempfile import TemporaryDirectory
from threading import Thread
import unittest

from owned.archive import Archive
from owned.server import make_server
from owned.test_archive import bookmark, link, snapshot


def trpc(procedure: str, input: object = None) -> str:
    return f"/trpc/{procedure}" + ("" if input is None else "?input=" + quote(json.dumps(input)))


class ServerTests(unittest.TestCase):
    def setUp(self) -> None:
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.archive = Archive(Path(directory.name) / "archive.sqlite3")
        self.original = snapshot()
        self.archive.import_snapshot(self.original)
        self.server = make_server(self.archive, port=0)
        self.thread = Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.stop)

    def stop(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)
        self.assertFalse(self.thread.is_alive())

    def request(self, path: str, *, method: str = "GET", headers: dict[str, str] | None = None
                ) -> tuple[int, dict[str, str], bytes]:
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        try:
            connection.request(method, path, headers=headers or {})
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def data(self, path: str) -> object:
        status, _, body = self.request(path)
        self.assertEqual(200, status, body)
        return json.loads(body)["result"]["data"]

    def test_local_routes_and_download(self) -> None:
        expectations = {
            "/api/health": ("status", "ok"), "/api/archive": ("ownerId", 1),
            "/api/users/all": ("users", self.original["users"]),
        }
        for path, (key, expected) in expectations.items():
            with self.subTest(path=path):
                status, headers, body = self.request(path)
                self.assertEqual(200, status)
                self.assertEqual(expected, json.loads(body)[key])
                self.assertEqual("no-store", headers["Cache-Control"])
                self.assertIn("X-Trace-Id", headers)
                self.assertNotIn("Access-Control-Allow-Origin", headers)
        status, _, body = self.request("/api/archive/export")
        self.assertEqual(200, status)
        self.assertEqual(self.original, json.loads(body))

    def test_bookshelf_procedure_presents_legacy_links_as_trpc_bookmarks(self) -> None:
        favorites = self.data(trpc("bookmark.listByHandle", {"userId": "1", "filter": "favorites"}))
        self.assertEqual({"bookmarks": [{
            "id": 2, "note": None, "isPinned": False, "isFavorite": True, "isToRead": False,
            "createdAt": "2026-11-23T10:00:00Z",
            "link": {"id": 2, "url": "https://example.com/2", "title": "Page 2", "snippet": None},
            "tags": [], "notes": [], "highlights": []}]}, favorites)
        self.assertEqual(2, len(self.data(trpc("bookmark.listByHandle", {"userId": "1"}))["bookmarks"]))
        # As on Curius, to-read bookmarks appear only under the toRead filter.
        self.assertEqual([3], [row["id"] for row in self.data(trpc("bookmark.listByHandle", {"userId": "2"}))["bookmarks"]])
        self.assertEqual([1], [row["id"] for row in self.data(trpc(
            "bookmark.listByHandle", {"userId": "2", "filter": "toRead", "page": 0, "limit": 30}))["bookmarks"]])
        self.assertEqual(1, len(self.data(trpc("bookmark.listByHandle", {"userId": "1", "limit": 1}))["bookmarks"]))
        self.assertEqual([], self.data(trpc("bookmark.listByHandle", {"userId": "1", "page": 99}))["bookmarks"])
        self.assertEqual([1], [row["id"] for row in self.data(trpc(
            "bookmark.listByHandle", {"userId": "1", "query": "example.com/1"}))["bookmarks"]])

    def test_bookshelf_keeps_captured_bookmarks_and_owner_annotations(self) -> None:
        captured = bookmark(id=900, notes=[{"userId": "1", "text": "kept"}], unknown={"nested": [1]})
        replacement = snapshot()
        replacement["shelves"][0]["links"] = [
            link(1, upstream=captured),
            link(2, topics=[{"topic": "Design"}, {"topic": 7}],
                 comments=[{"userId": 1, "text": "mine"}, {"user": {"id": 2}, "text": "theirs"}, "junk"],
                 highlights=[{"userId": 1, "highlight": "my words", "comment": "why"},
                             {"userId": 2, "highlight": "their words"}]),
        ]
        self.archive.import_snapshot(replacement)
        rows = self.data(trpc("bookmark.listByHandle", {"userId": "1"}))["bookmarks"]
        self.assertEqual(captured, rows[1])
        self.assertEqual([{"name": "Design"}], rows[0]["tags"])
        self.assertEqual([{"userId": "1", "text": "mine"}, {"userId": "2", "text": "theirs"}], rows[0]["notes"])
        self.assertEqual([{"text": "my words", "comments": [{"userId": "1", "text": "why"}]}], rows[0]["highlights"])
        self.assertEqual(2, len(self.data(trpc("bookmark.listByHandle", {"userId": "1", "filter": "notes"}))["bookmarks"]))

    def test_following_activity_procedure(self) -> None:
        rows = self.data(trpc("user.getFollowingActivity", {"userId": "1", "limit": 50}))
        self.assertEqual({"user": {"id": "2", "name": "Reader 2", "handle": "reader-2"},
                          "link": {"id": 3, "title": "Page 3", "url": "https://example.com/3"},
                          "note": None, "notes": [], "createdAt": "2026-11-23T10:00:00Z",
                          "activityAt": "2026-11-23T10:00:00Z"}, rows[0])
        self.assertEqual(2, len(rows))
        self.assertEqual(1, len(self.data(trpc("user.getFollowingActivity", {"userId": "1", "limit": 1}))))
        self.assertEqual([], self.data(trpc("user.getFollowingActivity", {"userId": "2"})))

    def test_procedure_errors_use_the_trpc_envelope(self) -> None:
        shelf = "bookmark.listByHandle"
        for path, expected in [
            (trpc(shelf), 400), (f"/trpc/{shelf}?input=%7Bbad", 400), (trpc(shelf, [1]), 400),
            (f"/trpc/{shelf}?input=" + quote('{"userId":"1","page":NaN}'), 400),
            (trpc(shelf, {"userId": 1}), 400), (trpc(shelf, {"userId": "01"}), 400),
            (trpc(shelf, {"userId": "1", "page": -1}), 400), (trpc(shelf, {"userId": "1", "page": True}), 400),
            (trpc(shelf, {"userId": "1", "limit": 101}), 400), (trpc(shelf, {"userId": "1", "limit": 0}), 400),
            (trpc(shelf, {"userId": "1", "filter": "pinned"}), 400), (trpc(shelf, {"userId": "1", "query": 7}), 400),
            (trpc(shelf, {"userId": "1", "topicSlug": "design"}), 400), (trpc(shelf, {"userId": "1", "x": 1}), 400),
            (trpc(shelf, {"userId": "1"}) + "&batch=1", 400), (trpc(shelf, {"userId": "1"}) + "&input=%7B%7D", 400),
            (trpc("user.getFollowingActivity", {"userId": "1", "limit": 51}), 400),
            (trpc(shelf, {"userId": "999"}), 404), (trpc("user.getFollowingActivity", {"userId": "999"}), 404),
            (trpc("user.me"), 404), (trpc(f"{shelf},user.me", {"0": {}}), 404),
        ]:
            with self.subTest(path=path[:90]):
                status, _, body = self.request(path)
                self.assertEqual(expected, status)
                error = json.loads(body)["error"]
                self.assertEqual(expected, error["data"]["httpStatus"])
                self.assertTrue(error["message"])
        status, _, body = self.request(trpc(shelf, {"userId": "1"}), headers={"Origin": "https://evil.example"})
        self.assertEqual((403, "FORBIDDEN"), (status, json.loads(body)["error"]["data"]["code"]))

    def test_bad_inputs_missing_resources_and_cross_origin_are_explicit(self) -> None:
        for path, expected in [
            (trpc("bookmark.listByHandle", {"userId": "1", "query": "a" * 2001}), 400),
            # The REST-era Curius routes are gone upstream and locally.
            ("/api/users/1/links", 404), ("/api/users/1/followingLinks", 404), ("/api/groupLinks", 404),
            ("/api/links/1/favorite", 404), ("/.env.local", 404),
            ("/workspace/../../explorer/.env.local", 404), ("/workspace/main.mjs", 404),
            ("/workspace/%2e%2e/server.py", 404),
        ]:
            with self.subTest(path=path[:80]):
                status, _, body = self.request(path)
                self.assertEqual(expected, status)
                self.assertIn("error", json.loads(body))
        for headers in ({"Host": "evil.example"}, {"Origin": "https://evil.example"},
                        {"Sec-Fetch-Site": "cross-site"}, {"Origin": "null"}):
            self.assertEqual(403, self.request("/api/archive/export", headers=headers)[0])

    def test_mutations_cannot_change_snapshot(self) -> None:
        for method in ("POST", "PUT", "PATCH", "DELETE", "OPTIONS"):
            self.assertEqual(405, self.request("/api/archive", method=method)[0])
            status, _, body = self.request("/trpc/bookmark.listByHandle", method=method)
            self.assertEqual((405, "METHOD_NOT_SUPPORTED"), (status, json.loads(body)["error"]["data"]["code"]))
        self.assertEqual(self.original, self.archive.export_snapshot())

    def test_empty_archive_and_unexpected_database_failure(self) -> None:
        with TemporaryDirectory() as directory:
            self.server.RequestHandlerClass.keywords["archive"] = Archive(Path(directory) / "empty.sqlite3")
            self.assertEqual(404, self.request("/api/archive")[0])
        self.server.RequestHandlerClass.keywords["archive"] = self.archive
        with self.assertLogs("owned.server", level="ERROR"):
            self.archive.db = Path("/nonexistent-parent/archive.sqlite3")
            status, _, body = self.request("/api/archive")
            self.assertEqual(500, status)
            self.assertIn("traceId", json.loads(body))

    def test_static_assets_use_csp_and_allowlist(self) -> None:
        # These shared modules are our own source, not upstream compiled bundles.
        status, headers, body = self.request("/workspace/shelf-api.mjs")
        self.assertEqual(200, status)
        self.assertIn("script-src 'self'", headers["Content-Security-Policy"])
        self.assertIn(b"createShelfClient", body)
        self.assertEqual(404, self.request("/workspace/test_archive.py")[0])


if __name__ == "__main__":
    unittest.main()
