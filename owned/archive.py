"""Atomically archive complete Curius snapshots and serve immutable compatibility reads."""

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
from typing import Any, Iterator, TypedDict
from urllib.parse import urlsplit

SCHEMA_VERSION = 1
SNAPSHOT_VERSION = 1
SOURCE = "https://curius.app"
PAGE_SIZE = 30
MAX_PAGE_SIZE = 100
MAX_SAFE_INTEGER = 9_007_199_254_740_991
DATABASE_TIMEOUT_SECONDS = 10


class Snapshot(TypedDict):
    version: int
    source: str
    capturedAt: str
    ownerId: int
    users: list[dict[str, Any]]
    shelves: list[dict[str, Any]]
    following: list[dict[str, Any]]
    coverage: dict[str, Any]


class ArchiveError(Exception):
    """Expose an expected validation or missing-resource error with its HTTP status."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


# A bookmark row has notes when its owner annotated it: a captured tRPC bookmark (`upstream`)
# carries only the owner's notes and highlights; a REST-era link carries everyone's, by userId.
_OWNER_ANNOTATED = """EXISTS(SELECT 1 FROM json_each(payload,'$.{key}') item WHERE CASE WHEN item.type='object'
    THEN coalesce(json_extract(item.value,'$.userId'),json_extract(item.value,'$.user.id')) END = user_id)"""
_HAS_OWNER_NOTES = " OR ".join([
    "json_type(payload,'$.upstream.note')='text'",
    "json_array_length(payload,'$.upstream.notes')>0",
    "json_array_length(payload,'$.upstream.highlights')>0",
    _OWNER_ANNOTATED.format(key="comments"),
    _OWNER_ANNOTATED.format(key="highlights"),
])


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ArchiveError(400, message)


def _id(value: Any) -> bool:
    return type(value) is int and 0 < value <= MAX_SAFE_INTEGER


def _timestamp(value: Any) -> float | None:
    if not isinstance(value, str):
        return None
    try:
        date = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return date.timestamp() if date.tzinfo is not None else None
    except (ValueError, OverflowError, OSError):
        return None


def _unique(items: list[Any], key: str, context: str) -> set[int]:
    result: set[int] = set()
    for item in items:
        _require(isinstance(item, dict) and _id(item.get(key)), f"Invalid {context} ID.")
        identity = item[key]
        _require(identity not in result, f"Duplicate {context} ID: {identity}.")
        result.add(identity)
    return result


def _validate(snapshot: Any) -> tuple[str, str]:
    _require(isinstance(snapshot, dict), "Snapshot must be an object.")
    _require(type(snapshot.get("version")) is int and snapshot["version"] == SNAPSHOT_VERSION,
             "Unsupported snapshot version.")
    _require(snapshot.get("source") == SOURCE, "Unsupported snapshot source.")
    _require(_timestamp(snapshot.get("capturedAt")) is not None, "capturedAt must be a timezone-aware ISO date.")
    _require(_id(snapshot.get("ownerId")), "Invalid snapshot owner ID.")
    for key in ("users", "shelves", "following"):
        _require(isinstance(snapshot.get(key), list), f"{key} must be an array.")
    _require(isinstance(snapshot.get("coverage"), dict), "coverage must be an object.")
    users = _unique(snapshot["users"], "id", "user")
    for user in snapshot["users"]:
        for key in ("firstName", "userLink"):
            _require(isinstance(user.get(key), str), f"User {key} must be a string.")
        _require(user.get("lastName") is None or isinstance(user["lastName"], str), "Invalid user lastName.")
    _unique(snapshot["shelves"], "userId", "shelf")
    for shelf in snapshot["shelves"]:
        _require(shelf["userId"] in users, "Shelf references an uncaptured user.")
        _require(isinstance(shelf.get("links"), list), "Shelf links must be an array.")
        _unique(shelf["links"], "id", "shelf link")
        for link in shelf["links"]:
            _require(isinstance(link.get("title"), str), "Link title must be a string.")
            try:
                url = urlsplit(link.get("link", ""))
                valid_url = url.scheme in ("http", "https") and bool(url.hostname)
            except (TypeError, ValueError, AttributeError):
                valid_url = False
            _require(valid_url, "Link URL must be HTTP(S) with a host.")
            for key in ("favorite", "toRead"):
                _require(link.get(key) is None or type(link[key]) is bool, f"Link {key} must be boolean or null.")
            for key in ("snippet", "createdDate"):
                _require(link.get(key) is None or isinstance(link[key], str), f"Invalid link {key}.")
    _unique(snapshot["following"], "userId", "following owner")
    for relation in snapshot["following"]:
        _require(relation["userId"] in users, "Following references an uncaptured user.")
        _require(isinstance(relation.get("follows"), list), "follows must be an array.")
        seen: set[int] = set()
        for identity in relation["follows"]:
            _require(_id(identity) and identity in users, "Follow references an uncaptured user.")
            _require(identity not in seen, "Duplicate follow relationship.")
            seen.add(identity)
    try:
        payload = json.dumps(snapshot, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        canonical = json.dumps(snapshot, sort_keys=True, ensure_ascii=False, allow_nan=False)
    except (TypeError, ValueError, RecursionError) as error:
        raise ArchiveError(400, "Snapshot must contain finite JSON values.") from error
    return payload, sha256(canonical.encode()).hexdigest()


class Archive:
    """Own a SQLite archive whose active snapshot is replaced only by complete imports."""

    def __init__(self, db: Path) -> None:
        self.db = Path(db)
        self.db.parent.mkdir(parents=True, exist_ok=True)
        with self._connection() as connection:
            connection.execute("PRAGMA journal_mode=WAL")
            connection.execute("BEGIN IMMEDIATE")
            version = connection.execute("PRAGMA user_version").fetchone()[0]
            if version not in (0, SCHEMA_VERSION):
                raise ArchiveError(400, f"Unsupported archive schema version: {version}.")
            statements = (
                "CREATE TABLE IF NOT EXISTS snapshots (id TEXT PRIMARY KEY, payload TEXT NOT NULL)",
                "CREATE TABLE IF NOT EXISTS users (snapshot TEXT REFERENCES snapshots(id), id INTEGER, payload TEXT NOT NULL, PRIMARY KEY(snapshot,id))",
                "CREATE TABLE IF NOT EXISTS bookmarks (snapshot TEXT, user_id INTEGER, id INTEGER, payload TEXT NOT NULL, saved_at REAL, favorite INTEGER NOT NULL, to_read INTEGER NOT NULL, PRIMARY KEY(snapshot,user_id,id), FOREIGN KEY(snapshot,user_id) REFERENCES users(snapshot,id))",
                "CREATE TABLE IF NOT EXISTS follows (snapshot TEXT, user_id INTEGER, follow_id INTEGER, PRIMARY KEY(snapshot,user_id,follow_id), FOREIGN KEY(snapshot,user_id) REFERENCES users(snapshot,id), FOREIGN KEY(snapshot,follow_id) REFERENCES users(snapshot,id))",
                "CREATE TABLE IF NOT EXISTS state (singleton INTEGER PRIMARY KEY CHECK(singleton=1), snapshot TEXT REFERENCES snapshots(id))",
                "CREATE INDEX IF NOT EXISTS bookmark_order ON bookmarks(snapshot,user_id,saved_at DESC,id DESC)",
            )
            for statement in statements:
                connection.execute(statement)
            connection.execute(f"PRAGMA user_version={SCHEMA_VERSION}")
            connection.commit()

    @contextmanager
    def _connection(self) -> Iterator[sqlite3.Connection]:
        connection = sqlite3.connect(self.db, timeout=DATABASE_TIMEOUT_SECONDS, isolation_level=None)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys=ON")
        try:
            yield connection
        finally:
            connection.close()

    @contextmanager
    def _read(self) -> Iterator[tuple[sqlite3.Connection, str]]:
        with self._connection() as connection:
            connection.execute("BEGIN")
            active = connection.execute("SELECT snapshot FROM state WHERE singleton=1").fetchone()
            if active is None:
                raise ArchiveError(404, "No snapshot has been imported.")
            yield connection, active["snapshot"]

    @staticmethod
    def _user(connection: sqlite3.Connection, snapshot: str, user_id: int) -> dict[str, Any]:
        _require(_id(user_id), "Invalid user ID.")
        row = connection.execute("SELECT payload FROM users WHERE snapshot=? AND id=?", (snapshot, user_id)).fetchone()
        if row is None:
            raise ArchiveError(404, "User is not captured in the active snapshot.")
        return json.loads(row["payload"])

    def import_snapshot(self, snapshot: Snapshot | dict[str, Any]) -> dict[str, Any]:
        """Import atomically; retrying a known payload never rolls active state backward."""
        payload, identity = _validate(snapshot)
        snapshot = json.loads(payload)
        counts = {"users": len(snapshot["users"]), "shelves": len(snapshot["shelves"]),
                  "links": sum(len(shelf["links"]) for shelf in snapshot["shelves"]),
                  "following": sum(len(row["follows"]) for row in snapshot["following"])}
        with self._connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            if connection.execute("SELECT 1 FROM snapshots WHERE id=?", (identity,)).fetchone():
                return {"snapshotId": identity, "changed": False, "counts": counts}
            connection.execute("INSERT INTO snapshots VALUES (?,?)", (identity, payload))
            for user in snapshot["users"]:
                connection.execute("INSERT INTO users VALUES (?,?,?)", (identity, user["id"], json.dumps(user)))
            for shelf in snapshot["shelves"]:
                for link in shelf["links"]:
                    connection.execute("INSERT INTO bookmarks VALUES (?,?,?,?,?,?,?)", (
                        identity, shelf["userId"], link["id"], json.dumps(link),
                        _timestamp(link.get("createdDate")), link.get("favorite") is True, link.get("toRead") is True))
            for row in snapshot["following"]:
                connection.executemany("INSERT INTO follows VALUES (?,?,?)",
                                       [(identity, row["userId"], follow) for follow in row["follows"]])
            connection.execute("INSERT INTO state VALUES (1,?) ON CONFLICT(singleton) DO UPDATE SET snapshot=excluded.snapshot", (identity,))
            connection.commit()
        return {"snapshotId": identity, "changed": True, "counts": counts}

    def export_snapshot(self) -> dict[str, Any]:
        with self._read() as (connection, snapshot):
            row = connection.execute("SELECT payload FROM snapshots WHERE id=?", (snapshot,)).fetchone()
            return json.loads(row["payload"])

    def users(self) -> list[dict[str, Any]]:
        with self._read() as (connection, snapshot):
            return [json.loads(row["payload"]) for row in connection.execute(
                "SELECT payload FROM users WHERE snapshot=? ORDER BY id", (snapshot,))]

    def shelf(self, user_id: int, page: int = 0, query: str = "", favorited: bool = False,
              to_read: bool = False, notes: bool = False, limit: int = PAGE_SIZE,
              include_to_read: bool = True) -> list[dict[str, Any]]:
        _require(type(limit) is int and 1 <= limit <= MAX_PAGE_SIZE, "Invalid page size.")
        _require(type(page) is int and 0 <= page <= MAX_SAFE_INTEGER // limit, "Invalid page.")
        _require(isinstance(query, str), "Search query must be a string.")
        _require(all(type(flag) is bool for flag in (favorited, to_read, notes, include_to_read)),
                 "Filters must be boolean.")
        with self._read() as (connection, snapshot):
            self._user(connection, snapshot, user_id)
            rows = connection.execute(f"""SELECT payload FROM bookmarks WHERE snapshot=? AND user_id=?
                AND (?=0 OR favorite=1) AND (?=0 OR to_read=1) AND (?=1 OR to_read=0)
                AND (?=0 OR {_HAS_OWNER_NOTES})
                AND instr(lower(coalesce(json_extract(payload,'$.title'),'') || ' ' ||
                    coalesce(json_extract(payload,'$.link'),'') || ' ' ||
                    coalesce(json_extract(payload,'$.snippet'),'')),lower(?))>0
                ORDER BY saved_at DESC,id DESC LIMIT ? OFFSET ?""",
                (snapshot, user_id, favorited, to_read, include_to_read, notes, query.strip(), limit, page * limit))
            return [json.loads(row["payload"]) for row in rows]

    def get_link(self, user_id: int, link_id: int) -> dict[str, Any]:
        _require(_id(link_id), "Invalid link ID.")
        with self._read() as (connection, snapshot):
            self._user(connection, snapshot, user_id)
            row = connection.execute("SELECT payload FROM bookmarks WHERE snapshot=? AND user_id=? AND id=?",
                                     (snapshot, user_id, link_id)).fetchone()
            if row is None:
                raise ArchiveError(404, "Link is not captured for this user.")
            return json.loads(row["payload"])

    def following_activity(self, user_id: int, limit: int) -> list[dict[str, Any]]:
        """Return the newest captured saves by people the user explicitly follows, several per person."""
        _require(type(limit) is int and 1 <= limit <= MAX_PAGE_SIZE, "Invalid activity limit.")
        with self._read() as (connection, snapshot):
            self._user(connection, snapshot, user_id)
            rows = connection.execute("""SELECT b.payload AS link,u.payload AS person FROM follows f
                JOIN bookmarks b ON b.snapshot=f.snapshot AND b.user_id=f.follow_id
                JOIN users u ON u.snapshot=f.snapshot AND u.id=f.follow_id
                WHERE f.snapshot=? AND f.user_id=?
                ORDER BY b.saved_at DESC,b.user_id,b.id DESC LIMIT ?""", (snapshot, user_id, limit))
            return [{"user": json.loads(row["person"]), "link": json.loads(row["link"])} for row in rows]
