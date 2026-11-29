"""Verify snapshot isolation, lossless ownership, validation, and compatibility reads."""

from copy import deepcopy
from contextlib import closing
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from typing import Any, Callable
import unittest
from unittest.mock import patch

from owned.archive import Archive, ArchiveError, MAX_PAGE_SIZE, PAGE_SIZE, MAX_SAFE_INTEGER


def person(identity: int) -> dict[str, Any]:
    return {"id": identity, "firstName": f"Reader {identity}", "lastName": "", "userLink": f"reader-{identity}"}


def link(identity: int, **changes: object) -> dict[str, Any]:
    return {"id": identity, "title": f"Page {identity}", "link": f"https://example.com/{identity}",
            "createdDate": "2026-11-23T10:00:00Z", **changes}


def bookmark(**fields: object) -> dict[str, Any]:
    """A captured tRPC bookmark, as the exporter stores it under a link's `upstream` key."""
    return {"id": 50, "link": {"id": 5}, "notes": [], "highlights": [], **fields}


def snapshot() -> dict[str, Any]:
    return {"version": 1, "source": "https://curius.app", "capturedAt": "2026-11-23T12:00:00Z",
            "ownerId": 1, "users": [person(1), person(2), person(3)],
            "shelves": [{"userId": 1, "links": [link(1), link(2, favorite=True)]},
                        {"userId": 2, "links": [link(1, toRead=True), link(3)]}],
            "following": [{"userId": 1, "follows": [2]}], "coverage": {"shelves": "complete"}}


class ArchiveTests(unittest.TestCase):
    def setUp(self) -> None:
        self.directory = TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = Path(self.directory.name) / "archive.sqlite3"
        self.archive = Archive(self.path)

    def assert_error(self, status: int, operation: Callable[[], object]) -> None:
        with self.assertRaises(ArchiveError) as caught:
            operation()
        self.assertEqual(status, caught.exception.status)
        self.assertTrue(str(caught.exception))

    def test_unimported_archive_reports_absence(self) -> None:
        for operation in (self.archive.users, self.archive.export_snapshot,
                          lambda: self.archive.shelf(1), lambda: self.archive.get_link(1, 1),
                          lambda: self.archive.following_activity(1, 50)):
            with self.subTest(operation=operation):
                self.assert_error(404, operation)

    def test_import_export_is_lossless_and_retry_is_idempotent(self) -> None:
        original = snapshot()
        original["shelves"][0]["links"][0].update({
            "title": "", "snippet": None, "metadata": {"full_text": "原文 'quoted'"},
            "highlights": [{"id": 42, "rawHighlight": "words", "position": {"boundingRect": {"x1": 1.2}},
                            "leftContext": "before", "rightContext": "after", "mentions": [person(2)]}],
            "comments": [{"id": 9, "text": "note", "userId": 1, "reply": {"text": "nested"}}]})
        first = self.archive.import_snapshot(original)
        retry = self.archive.import_snapshot(deepcopy(original))
        self.assertTrue(first["changed"])
        self.assertFalse(retry["changed"])
        self.assertEqual(first["snapshotId"], retry["snapshotId"])
        self.assertEqual({"users": 3, "shelves": 2, "links": 4, "following": 1}, first["counts"])
        self.assertEqual(original, self.archive.export_snapshot())
        self.assertEqual(original["shelves"][0]["links"][0], self.archive.get_link(1, 1))
        self.assertEqual(original, Archive(self.path).export_snapshot())

    def test_same_global_link_retains_separate_user_state(self) -> None:
        self.archive.import_snapshot(snapshot())
        self.assertNotIn("toRead", self.archive.get_link(1, 1))
        self.assertTrue(self.archive.get_link(2, 1)["toRead"])
        self.assertEqual([1], [row["id"] for row in self.archive.shelf(2, to_read=True)])
        self.assertEqual([2], [row["id"] for row in self.archive.shelf(1, favorited=True)])
        self.assertEqual([], self.archive.shelf(1, favorited=True, to_read=True))
        self.assertEqual([3], [row["id"] for row in self.archive.shelf(2, include_to_read=False)])
        self.assertEqual([3, 1], [row["id"] for row in self.archive.shelf(2)])

    def test_null_flags_are_preserved_and_excluded_by_positive_filters(self) -> None:
        original = snapshot()
        original["shelves"][0]["links"] = [link(1, favorite=None, toRead=None),
                                             link(2, favorite=False, toRead=None)]
        self.archive.import_snapshot(original)
        self.assertEqual(original, self.archive.export_snapshot())
        self.assertIsNone(self.archive.get_link(1, 1)["favorite"])
        self.assertIsNone(self.archive.get_link(1, 1)["toRead"])
        self.assertEqual([], self.archive.shelf(1, favorited=True))
        self.assertEqual([], self.archive.shelf(1, to_read=True))
        self.assertEqual(2, len(self.archive.shelf(1)))

    def test_new_complete_import_replaces_without_merging_or_retry_rollback(self) -> None:
        original = snapshot()
        first = self.archive.import_snapshot(original)
        replacement = snapshot()
        replacement["shelves"] = [{"userId": 1, "links": [link(8)]}]
        replacement["following"] = []
        second = self.archive.import_snapshot(replacement)
        self.assertNotEqual(first["snapshotId"], second["snapshotId"])
        self.assertEqual([8], [row["id"] for row in self.archive.shelf(1)])
        self.assertEqual([], self.archive.shelf(2))
        self.assertEqual([], self.archive.following_activity(1, 50))
        self.assertFalse(self.archive.import_snapshot(original)["changed"])
        self.assertEqual(replacement, self.archive.export_snapshot())
        with closing(sqlite3.connect(self.path)) as connection:
            self.assertEqual(2, connection.execute("SELECT count(*) FROM snapshots").fetchone()[0])

    def test_database_failure_rolls_back_snapshot_and_activation(self) -> None:
        original = snapshot()
        self.archive.import_snapshot(original)
        with closing(sqlite3.connect(self.path)) as connection:
            connection.execute("""CREATE TRIGGER fail_bookmark BEFORE INSERT ON bookmarks
                                WHEN NEW.id=99 BEGIN SELECT RAISE(ABORT,'injected failure'); END""")
            connection.commit()
        replacement = snapshot()
        replacement["shelves"][0]["links"].append(link(99))
        with self.assertRaisesRegex(sqlite3.IntegrityError, "injected failure"):
            self.archive.import_snapshot(replacement)
        self.assertEqual(original, self.archive.export_snapshot())
        with closing(sqlite3.connect(self.path)) as connection:
            self.assertEqual(1, connection.execute("SELECT count(*) FROM snapshots").fetchone()[0])
            self.assertEqual([], connection.execute("PRAGMA foreign_key_check").fetchall())

    def test_read_keeps_one_snapshot_when_another_connection_activates_import(self) -> None:
        self.archive.import_snapshot(snapshot())
        replacement = snapshot()
        replacement["shelves"] = [{"userId": 1, "links": [link(99)]}]
        read_user = self.archive._user

        def activate_then_read(connection: sqlite3.Connection, identity: str, user_id: int) -> dict[str, Any]:
            self.archive.import_snapshot(replacement)
            return read_user(connection, identity, user_id)

        with patch.object(self.archive, "_user", side_effect=activate_then_read):
            self.assertEqual([2, 1], [row["id"] for row in self.archive.shelf(1)])
        self.assertEqual([99], [row["id"] for row in self.archive.shelf(1)])

    def test_order_pagination_and_timezone_normalization(self) -> None:
        original = snapshot()
        records = [link(identity) for identity in range(1, PAGE_SIZE + 3)]
        records.extend([link(100, createdDate="2026-11-23T13:00:01+03:00"),
                        link(101, createdDate="2026-11-23T09:59:59Z"),
                        link(102, createdDate="unknown"), link(103, createdDate=None)])
        original["shelves"] = [{"userId": 1, "links": list(reversed(records))}]
        self.archive.import_snapshot(original)
        first = self.archive.shelf(1)
        second = self.archive.shelf(1, page=1)
        self.assertEqual(PAGE_SIZE, len(first))
        self.assertEqual([100, *range(PAGE_SIZE + 2, 3, -1)], [row["id"] for row in first])
        self.assertEqual([3, 2, 1, 101, 103, 102], [row["id"] for row in second])
        self.assertEqual([], self.archive.shelf(1, page=2))
        self.assertEqual([100, *range(PAGE_SIZE + 2, 0, -1), 101, 103, 102],
                         [row["id"] for row in self.archive.shelf(1, limit=MAX_PAGE_SIZE)])
        self.assertEqual([PAGE_SIZE], [row["id"] for row in self.archive.shelf(1, page=3, limit=1)])

    def test_search_is_literal_and_matches_title_url_snippet(self) -> None:
        original = snapshot()
        original["shelves"][0]["links"] = [link(1, title="100%_Guide's title", snippet="Custom SNIPPET"),
                                             link(2, title="Other")]
        self.archive.import_snapshot(original)
        for query in ("100%_", "guide'S", "  snippet  ", "EXAMPLE.COM/1"):
            with self.subTest(query=query):
                self.assertEqual([1], [row["id"] for row in self.archive.shelf(1, query=query)])
        self.assertEqual([], self.archive.shelf(1, query="100__"))
        self.assertEqual(2, len(self.archive.shelf(1, query="")))

    def test_notes_filter_selects_links_the_owner_annotated(self) -> None:
        original = snapshot()
        original["shelves"][0]["links"] = [
            link(1, comments=[{"userId": 1, "text": "mine"}]),
            link(2, comments=[{"userId": 2, "text": "someone else"}], highlights=[{"user": {"id": 2}}]),
            link(3, highlights=[{"user": {"id": 1}, "highlight": "mine"}]),
            link(4, comments=["not an object", 1], highlights={"userId": 1}),
            link(5, upstream=bookmark(notes=[{"userId": "1", "text": "mine"}])),
            link(6, upstream=bookmark(note="page note")),
            link(7, upstream=bookmark(highlights=[{"text": "mine"}])),
            link(8, upstream=bookmark()),
        ]
        self.archive.import_snapshot(original)
        self.assertEqual([7, 6, 5, 3, 1], sorted((row["id"] for row in self.archive.shelf(1, notes=True)), reverse=True))

    def test_users_lists_every_captured_profile(self) -> None:
        self.archive.import_snapshot(snapshot())
        self.assertEqual([person(1), person(2), person(3)], self.archive.users())

    def test_following_activity_is_explicit_scoped_and_newest_first(self) -> None:
        original = snapshot()
        original["shelves"].append({"userId": 3, "links": [link(300, createdDate="2027-01-01T00:00:00Z")]})
        self.archive.import_snapshot(original)
        self.assertEqual([{"user": person(2), "link": link(3)}, {"user": person(2), "link": link(1, toRead=True)}],
                         self.archive.following_activity(1, 50))
        self.assertEqual([], self.archive.following_activity(2, 50))
        self.assertEqual(1, len(self.archive.following_activity(1, 1)))
        original["following"] = [{"userId": 1, "follows": [3, 2]}]
        self.archive.import_snapshot(original)
        self.assertEqual([(3, 300), (2, 3), (2, 1)],
                         [(row["user"]["id"], row["link"]["id"]) for row in self.archive.following_activity(1, 50)])

    def test_empty_snapshot_is_valid(self) -> None:
        empty = {**snapshot(), "users": [], "shelves": [], "following": [], "coverage": {}}
        self.archive.import_snapshot(empty)
        self.assertEqual(empty, self.archive.export_snapshot())
        self.assertEqual([], self.archive.users())
        self.assert_error(404, lambda: self.archive.shelf(1))

    def test_missing_resources_and_bad_query_arguments(self) -> None:
        self.archive.import_snapshot(snapshot())
        for operation in (lambda: self.archive.shelf(9), lambda: self.archive.get_link(1, 9),
                          lambda: self.archive.get_link(9, 1), lambda: self.archive.following_activity(9, 50)):
            self.assert_error(404, operation)
        for operation in (lambda: self.archive.shelf(True), lambda: self.archive.get_link(1, True),
                          lambda: self.archive.following_activity(0, 50), lambda: self.archive.following_activity(1, 0),
                          lambda: self.archive.following_activity(1, True), lambda: self.archive.shelf(1, page=True),
                          lambda: self.archive.shelf(1, page=-1), lambda: self.archive.shelf(1, page=MAX_SAFE_INTEGER),
                          lambda: self.archive.shelf(1, query=None), lambda: self.archive.shelf(1, favorited=1),
                          lambda: self.archive.shelf(1, to_read="1"), lambda: self.archive.shelf(1, notes=1),
                          lambda: self.archive.shelf(1, limit=0), lambda: self.archive.shelf(1, limit=MAX_PAGE_SIZE + 1),
                          lambda: self.archive.shelf(1, limit=True)):
            self.assert_error(400, operation)

    def test_invalid_imports_leave_previous_active_state_intact(self) -> None:
        original = snapshot()
        self.archive.import_snapshot(original)
        cases = [None, [], {**original, "version": True}, {**original, "version": 2},
                 {**original, "source": "https://other.example"}, {**original, "capturedAt": "yesterday"},
                 {**original, "capturedAt": "2026-11-23T12:00:00"}, {**original, "ownerId": True},
                 {**original, "users": {}}, {**original, "shelves": None}, {**original, "following": {}},
                 {**original, "coverage": []}, {**original, "users": [person(1), person(1)]}]
        mutations = [
            lambda data: data["users"][0].update(id=True),
            lambda data: data["users"][0].update(id=MAX_SAFE_INTEGER + 1),
            lambda data: data["users"][0].update(firstName=None),
            lambda data: data["users"][0].update(userLink=42),
            lambda data: data["users"][0].update(lastName=[]),
            lambda data: data["shelves"].append(deepcopy(data["shelves"][0])),
            lambda data: data["shelves"][0].update(userId=9),
            lambda data: data["shelves"][0].update(links={}),
            lambda data: data["shelves"][0]["links"].append(link(1)),
            lambda data: data["shelves"][0]["links"][0].update(title=None),
            lambda data: data["shelves"][0]["links"][0].update(link="javascript:alert(1)"),
            lambda data: data["shelves"][0]["links"][0].update(link="http://[broken"),
            lambda data: data["shelves"][0]["links"][0].update(link=None),
            lambda data: data["shelves"][0]["links"][0].update(favorite=1),
            lambda data: data["shelves"][0]["links"][0].update(toRead="true"),
            lambda data: data["shelves"][0]["links"][0].update(snippet={}),
            lambda data: data["shelves"][0]["links"][0].update(createdDate=5),
            lambda data: data["shelves"][0]["links"][0].update(metadata={"score": float("nan")}),
            lambda data: data["following"].append(deepcopy(data["following"][0])),
            lambda data: data["following"][0].update(userId=9),
            lambda data: data["following"][0].update(follows=None),
            lambda data: data["following"][0].update(follows=[2, 2]),
            lambda data: data["following"][0].update(follows=[9]),
            lambda data: data["following"][0].update(follows=[True]),
        ]
        for mutate in mutations:
            malformed = deepcopy(original)
            mutate(malformed)
            cases.append(malformed)
        for index, malformed in enumerate(cases):
            with self.subTest(index=index):
                self.assert_error(400, lambda: self.archive.import_snapshot(malformed))
                self.assertEqual(original, self.archive.export_snapshot())

    def test_schema_version_is_enforced(self) -> None:
        with closing(sqlite3.connect(self.path)) as connection:
            connection.execute("PRAGMA user_version=99")
            connection.commit()
        with self.assertRaisesRegex(ArchiveError, "schema version: 99") as caught:
            Archive(self.path)
        self.assertEqual(400, caught.exception.status)


if __name__ == "__main__":
    unittest.main()
