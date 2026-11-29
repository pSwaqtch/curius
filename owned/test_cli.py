"""Verify failure-safe backup publication and the CLI's structured error contract."""

from __future__ import annotations

from contextlib import redirect_stderr, redirect_stdout
from http.client import IncompleteRead
from io import StringIO
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from owned.__main__ import main
from owned.archive import Archive
from owned.files import write_snapshot
from owned.test_archive import snapshot
from owned.upstream import CuriusClient, UpstreamError


class CLITests(unittest.TestCase):
    def setUp(self) -> None:
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.db = self.root / "archive.sqlite3"
        self.output = self.root / "snapshot.json"

    def run_cli(self, *args: str) -> tuple[int, str, str]:
        out, err = StringIO(), StringIO()
        with patch("sys.argv", ["owned", "--db", str(self.db), *args]), redirect_stdout(out), redirect_stderr(err):
            status = main()
        return status, out.getvalue(), err.getvalue()

    def test_export_failure_does_not_poison_destination_and_retry_works(self) -> None:
        status, _, err = self.run_cli("export", "--output", str(self.output))
        self.assertEqual(1, status)
        self.assertEqual("command_failed", json.loads(err)["event"])
        self.assertFalse(self.output.exists())
        Archive(self.db).import_snapshot(snapshot())
        self.assertEqual(0, self.run_cli("export", "--output", str(self.output))[0])
        self.assertEqual(snapshot(), json.loads(self.output.read_text()))
        self.assertEqual(0o600, self.output.stat().st_mode & 0o777)
        self.assertEqual(1, self.run_cli("export", "--output", str(self.output))[0])
        self.assertEqual(snapshot(), json.loads(self.output.read_text()))
        self.assertEqual([], list(self.root.glob(".curius-export-*")))

    def test_import_and_retry_are_reported(self) -> None:
        write_snapshot(self.output, snapshot())
        first = self.run_cli("import", str(self.output))
        retry = self.run_cli("import", str(self.output))
        self.assertEqual(0, first[0])
        self.assertTrue(json.loads(first[1])["result"]["changed"])
        self.assertFalse(json.loads(retry[1])["result"]["changed"])

    def test_fetch_publishes_only_successful_snapshot(self) -> None:
        with patch("owned.__main__.export_snapshot", return_value=snapshot()):
            self.assertEqual(0, self.run_cli("fetch", "reader", "--output", str(self.output))[0])
        self.assertFalse(self.db.exists())
        self.assertEqual(snapshot(), json.loads(self.output.read_text()))
        with patch("owned.__main__.export_snapshot", side_effect=UpstreamError("HTTP failed")):
            self.assertEqual(1, self.run_cli("fetch", "reader", "--output", str(self.root / "failed.json"))[0])
        self.assertFalse((self.root / "failed.json").exists())

    def test_serialization_and_publish_failure_leave_no_partial_files(self) -> None:
        with self.assertRaises(ValueError):
            write_snapshot(self.output, {"bad": float("nan")})
        self.assertFalse(self.output.exists())
        with patch("owned.files.os.link", side_effect=OSError("disk failure")), self.assertRaises(OSError):
            write_snapshot(self.output, snapshot())
        self.assertFalse(self.output.exists())
        self.assertEqual([], list(self.root.glob(".curius-export-*")))

    def test_database_failures_are_structured(self) -> None:
        with patch("owned.__main__.Archive", side_effect=sqlite3.OperationalError("unavailable")):
            status, _, err = self.run_cli("export", "--output", str(self.output))
        self.assertEqual(1, status)
        self.assertEqual("unavailable", json.loads(err)["error"])

    def test_truncated_upstream_response_is_closed_and_sanitized(self) -> None:
        class BrokenResponse:
            status = 200
            closed = False

            def read(self, _: int) -> bytes:
                raise IncompleteRead(b"private-body", 100)

            def close(self) -> None:
                self.closed = True

        response = BrokenResponse()
        with self.assertRaises(UpstreamError) as caught:
            CuriusClient(token="private-token", open_url=lambda *args, **kwargs: response)("user.me")
        self.assertTrue(response.closed)
        self.assertNotIn("private", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
