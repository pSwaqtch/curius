"""Verify the real loopback HTTP contract, security boundary, and lossless download."""

from __future__ import annotations

import http.client
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import unittest

from owned.archive import Archive
from owned.server import make_server
from owned.test_archive import snapshot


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

    def test_compatibility_routes_and_local_download(self) -> None:
        expectations = {
            "/api/health": ("status", "ok"), "/api/archive": ("ownerId", 1),
            "/api/users/all": ("users", self.original["users"]),
            "/api/users/1/links?favorited=1": ("userSaved", [self.original["shelves"][0]["links"][1]]),
            "/api/users/1/links?page=99": ("userSaved", []),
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
        self.assertEqual(2, len(json.loads(self.request("/api/users/1/links")[2])["userSaved"]))
        self.assertEqual(1, len(json.loads(self.request("/api/users/1/followingLinks")[2])["users"]))
        self.assertEqual(3, len(json.loads(self.request("/api/groupLinks")[2])["users"]))

    def test_bad_inputs_missing_resources_and_cross_origin_are_explicit(self) -> None:
        for path, expected in [
            ("/api/users/1/links?page=-1", 400), ("/api/users/1/links?page=true", 400),
            ("/api/users/1/links?page=99999999999999", 400),
            ("/api/users/1/links?favorited=true", 400), ("/api/users/1/links?toRead=2", 400),
            ("/api/users/1/links?page=0&page=1", 400), ("/api/users/1/links?unknown=1", 400),
            ("/api/users/1/links?query=" + "a" * 2001, 400),
            ("/api/users/999/links", 404), ("/api/groupLinks?user=1", 400),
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
            self.assertEqual(405, self.request("/api/users/1/links", method=method)[0])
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
