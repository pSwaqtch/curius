"""Answer the read-only tRPC queries the shared workspace clients make, from the local archive."""

from __future__ import annotations

import json
from typing import Any, Callable

from .archive import Archive, ArchiveError, MAX_SAFE_INTEGER

DEFAULT_LIMIT = 50  # Curius's default page size for bookmark.listByHandle.
MAX_SHELF_LIMIT = 100  # Curius rejects larger bookmark.listByHandle limits.
MAX_ACTIVITY_LIMIT = 50  # Curius rejects larger user.getFollowingActivity limits.
FILTERS = {"favorites", "toRead", "notes"}
ERROR_CODES = {400: ("BAD_REQUEST", -32600), 403: ("FORBIDDEN", -32003), 404: ("NOT_FOUND", -32004),
               405: ("METHOD_NOT_SUPPORTED", -32005), 500: ("INTERNAL_SERVER_ERROR", -32603)}


def error_envelope(status: int, message: str, procedure: str, trace: str) -> dict[str, Any]:
    """Shape an error the way Curius's tRPC server does, so clients read `httpStatus` consistently."""
    name, code = ERROR_CODES.get(status, ERROR_CODES[500])
    return {"error": {"message": message, "code": code,
                      "data": {"code": name, "httpStatus": status, "path": procedure, "requestId": trace}}}


def _fail(message: str) -> ArchiveError:
    return ArchiveError(400, message)


def _reject_constant(value: str) -> None:
    raise ValueError(f"Non-finite JSON number: {value}")


def _records(link: dict[str, Any], key: str) -> list[dict[str, Any]]:
    value = link.get(key)
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def _input(raw: str | None, allowed: set[str], required: set[str]) -> dict[str, Any]:
    if raw is None:
        raise _fail("This procedure requires an input object.")
    try:
        value = json.loads(raw, parse_constant=_reject_constant)
    except (ValueError, RecursionError) as error:
        raise _fail("Input must be JSON.") from error
    if not isinstance(value, dict):
        raise _fail("Input must be a JSON object.")
    if set(value) - allowed:
        raise _fail("Unsupported input field: " + ", ".join(sorted(set(value) - allowed)) + ".")
    if required - set(value):
        raise _fail("Missing input field: " + ", ".join(sorted(required - set(value))) + ".")
    return value


def _user_id(value: Any) -> int:
    # Curius user IDs are decimal strings; a number is rejected upstream too.
    if not isinstance(value, str) or not value.isascii() or not value.isdigit() or value.startswith("0"):
        raise _fail("userId must be a decimal string.")
    identity = int(value)
    if identity > MAX_SAFE_INTEGER:
        raise _fail("userId is out of range.")
    return identity


def _count(value: Any, name: str, low: int, high: int) -> int:
    if type(value) is not int or not low <= value <= high:
        raise _fail(f"{name} must be an integer from {low} to {high}.")
    return value


def to_user(record: dict[str, Any]) -> dict[str, Any]:
    """Present an archived user as Curius's tRPC user summary."""
    name = " ".join(part for part in (record.get("firstName"), record.get("lastName")) if isinstance(part, str) and part)
    return {"id": str(record["id"]), "name": name, "handle": record["userLink"]}


def _author(item: dict[str, Any]) -> Any:
    user = item.get("user")
    return item.get("userId", user.get("id") if isinstance(user, dict) else None)


def to_bookmark(link: dict[str, Any], owner_id: int) -> dict[str, Any]:
    """Return the captured tRPC bookmark, or build one from a legacy REST-era link record."""
    if isinstance(link.get("upstream"), dict):
        return link["upstream"]
    return {
        "id": link["id"], "note": None, "isPinned": False,
        "isFavorite": link.get("favorite") is True, "isToRead": link.get("toRead") is True,
        "createdAt": link.get("createdDate"),
        "link": {"id": link["id"], "url": link["link"], "title": link["title"], "snippet": link.get("snippet")},
        "tags": [{"name": topic["topic"]} for topic in _records(link, "topics") if isinstance(topic.get("topic"), str)],
        "notes": [{"userId": str(_author(note)), "text": note["text"]}
                  for note in _records(link, "comments") if isinstance(note.get("text"), str)],
        # A tRPC bookmark carries only its owner's highlights; REST links carried everyone's.
        "highlights": [{"text": item.get("highlight"),
                        "comments": [{"userId": str(owner_id), "text": item["comment"]}]
                        if isinstance(item.get("comment"), str) else []}
                       for item in _records(link, "highlights") if _author(item) == owner_id],
    }


def _list_by_handle(archive: Archive, raw: str | None) -> dict[str, Any]:
    value = _input(raw, {"userId", "page", "limit", "filter", "query", "topicSlug"}, {"userId"})
    if "topicSlug" in value:
        raise _fail("Topic filtering is not available in the local archive.")
    user_id = _user_id(value["userId"])
    page = _count(value.get("page", 0), "page", 0, MAX_SAFE_INTEGER)
    limit = _count(value.get("limit", DEFAULT_LIMIT), "limit", 1, MAX_SHELF_LIMIT)
    selected = value.get("filter")
    if selected is not None and selected not in FILTERS:
        raise _fail("filter must be favorites, toRead or notes.")
    query = value.get("query", "")
    if not isinstance(query, str):
        raise _fail("query must be a string.")
    links = archive.shelf(user_id, page=page, query=query, limit=limit, favorited=selected == "favorites",
                          to_read=selected == "toRead", notes=selected == "notes",
                          # Like Curius, the unfiltered listing leaves to-read bookmarks to the toRead filter.
                          include_to_read=selected is not None)
    return {"bookmarks": [to_bookmark(link, user_id) for link in links]}


def _following_activity(archive: Archive, raw: str | None) -> list[dict[str, Any]]:
    value = _input(raw, {"userId", "limit"}, {"userId"})
    user_id = _user_id(value["userId"])
    limit = _count(value.get("limit", MAX_ACTIVITY_LIMIT), "limit", 1, MAX_ACTIVITY_LIMIT)
    rows = archive.following_activity(user_id, limit)
    return [{"user": to_user(row["user"]),
             "link": {"id": row["link"]["id"], "title": row["link"]["title"], "url": row["link"]["link"]},
             "note": None, "notes": [], "createdAt": row["link"].get("createdDate"),
             "activityAt": row["link"].get("createdDate")} for row in rows]


PROCEDURES: dict[str, Callable[[Archive, str | None], Any]] = {
    "bookmark.listByHandle": _list_by_handle,
    "user.getFollowingActivity": _following_activity,
}


def call(archive: Archive, procedure: str, raw_input: str | None) -> Any:
    """Run one declared query procedure and return its `result.data`."""
    handler = PROCEDURES.get(procedure)
    if handler is None:
        raise ArchiveError(404, f'No "query"-procedure on path "{procedure}".')
    return handler(archive, raw_input)
