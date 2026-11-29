"""Export bounded, read-only Curius bookshelf snapshots without claiming server internals."""

from __future__ import annotations

from datetime import datetime, timezone
from http.client import HTTPException
import json
from typing import Any, Callable, Protocol
from urllib.error import HTTPError, URLError
import re
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

SOURCE = "https://curius.app"
API_BASE = f"{SOURCE}/trpc"
REQUEST_TIMEOUT_SECONDS = 15
MAX_RESPONSE_BYTES = 8 * 1024 * 1024
DEFAULT_MAX_PAGES = 100
MAX_EXPORT_PAGES = 1000
PAGE_SIZE = 100  # bookmark.listByHandle rejects limit > 100.
# The unfiltered listing omits to-read bookmarks; the toRead filter returns exactly those.
# Observed 2026-11-29: 127 + 94 rows, disjoint, summing to the profile's bookmarkCount of 221.
SHELF_PASSES: tuple[dict[str, str], ...] = ({}, {"filter": "toRead"})
MAX_SAFE_INTEGER = 9_007_199_254_740_991
SNAPSHOT_VERSION = 1


def _reject_nonfinite(value: str) -> None:
    raise ValueError(f"Non-finite JSON number: {value}")


class UpstreamError(Exception):
    """Surface upstream failures without retaining credentials or response error bodies."""


class Response(Protocol):
    """Describe the bounded response operations needed by the HTTP adapter."""

    status: int

    def read(self, size: int) -> bytes: ...
    def close(self) -> None: ...


class Fetch(Protocol):
    """Run one tRPC query procedure read-only and return its unwrapped `result.data`."""

    def __call__(self, procedure: str, input: dict[str, Any] | None = None) -> Any: ...


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request: Request, fp: Any, code: int, msg: str,
                         headers: Any, newurl: str) -> None:
        # Authentication must never follow a server-controlled redirect.
        return None


_PROCEDURE = re.compile(r"[A-Za-z]+\.[A-Za-z]+")


class CuriusClient:
    """Run tRPC queries only against the fixed upstream origin with explicit time and byte limits."""

    def __init__(self, token: str | None = None,
                 open_url: Callable[..., Response] | None = None) -> None:
        if token is not None and (not isinstance(token, str) or "\r" in token or "\n" in token):
            raise UpstreamError("Invalid authentication token.")
        self._token = token
        self._open = open_url or build_opener(_NoRedirect()).open

    def __call__(self, procedure: str, input: dict[str, Any] | None = None) -> Any:
        if not isinstance(procedure, str) or not _PROCEDURE.fullmatch(procedure):
            raise UpstreamError("Expected a tRPC procedure name such as user.getByHandle.")
        url = f"{API_BASE}/{procedure}"
        if input is not None:
            try:
                encoded = json.dumps(input, allow_nan=False, separators=(",", ":"))
            except (TypeError, ValueError) as error:
                raise UpstreamError("tRPC input must be finite JSON.") from error
            url += "?input=" + quote(encoded, safe="")
        headers = {"Accept": "application/json", "User-Agent": "curius-owned-snapshot/1"}
        if self._token:
            headers["Authorization"] = f"Bearer {self._token}"
        request = Request(url, headers=headers, method="GET")
        try:
            response = self._open(request, timeout=REQUEST_TIMEOUT_SECONDS)
            try:
                if response.status != 200:
                    raise UpstreamError(f"Curius returned HTTP {response.status}.")
                payload = response.read(MAX_RESPONSE_BYTES + 1)
            finally:
                response.close()
        except HTTPError as error:
            error.close()
            raise UpstreamError(f"Curius returned HTTP {error.code}.") from error
        except (URLError, TimeoutError, OSError, HTTPException) as error:
            raise UpstreamError("Curius request failed or timed out.") from error
        if len(payload) > MAX_RESPONSE_BYTES:
            raise UpstreamError("Curius response exceeded the configured byte limit.")
        try:
            result = json.loads(payload, parse_constant=_reject_nonfinite)
        except (ValueError, UnicodeDecodeError, RecursionError) as error:
            raise UpstreamError("Curius returned invalid JSON.") from error
        envelope = result.get("result") if isinstance(result, dict) else None
        if not isinstance(envelope, dict) or "data" not in envelope:
            raise UpstreamError("Curius returned an unexpected tRPC envelope.")
        return envelope["data"]


def _identity(value: Any) -> int:
    """Accept the string user IDs and numeric link IDs tRPC returns; the snapshot stores integers."""
    if type(value) is str and value.isascii() and value.isdigit() and not value.startswith("0"):
        value = int(value)
    if type(value) is not int or not 0 < value <= MAX_SAFE_INTEGER:
        raise ValueError("Invalid identity")
    return value


def _user(value: Any) -> dict[str, Any]:
    """Map a `user.getByHandle` profile to the snapshot's user record, keeping the raw profile."""
    try:
        if not isinstance(value, dict):
            raise ValueError("Profile must be an object")
        identity = _identity(value.get("id"))
        name, handle = value.get("name"), value.get("handle")
        if not isinstance(name, str) or not isinstance(handle, str) or not handle:
            raise ValueError("Profile name and handle must be strings")
    except ValueError as error:
        raise UpstreamError("Curius returned an invalid public user profile.") from error
    first, _, last = name.strip().partition(" ")
    return {"id": identity, "firstName": first, "lastName": last.strip() or None,
            "userLink": handle, "upstream": value}


def _link(value: Any) -> dict[str, Any]:
    """Map a `bookmark.listByHandle` row to the snapshot's link record, keeping the raw bookmark."""
    link = value.get("link") if isinstance(value, dict) else None
    if not isinstance(link, dict) or not isinstance(link.get("title"), str):
        raise UpstreamError("Curius returned an invalid bookshelf link.")
    try:
        identity = _identity(link.get("id"))
        _identity(value.get("id"))
    except ValueError as error:
        raise UpstreamError("Curius returned an invalid bookshelf link.") from error
    try:
        url = urlsplit(link.get("url", ""))
        valid_url = url.scheme in ("http", "https") and bool(url.hostname)
    except (TypeError, ValueError, AttributeError):
        valid_url = False
    if not valid_url:
        raise UpstreamError("Curius returned an invalid bookshelf URL.")
    for key in ("isFavorite", "isToRead"):
        if value.get(key) is not None and type(value[key]) is not bool:
            raise UpstreamError(f"Curius returned an invalid {key} flag.")
    if link.get("snippet") is not None and not isinstance(link["snippet"], str):
        raise UpstreamError("Curius returned invalid snippet metadata.")
    if value.get("createdAt") is not None and not isinstance(value["createdAt"], str):
        raise UpstreamError("Curius returned invalid createdAt metadata.")
    return {"id": identity, "title": link["title"], "link": link["url"], "snippet": link.get("snippet"),
            "favorite": value.get("isFavorite"), "toRead": value.get("isToRead"),
            "createdDate": value.get("createdAt"), "upstream": value}


def export_snapshot(handle: str, fetch: Fetch, *, max_pages: int = DEFAULT_MAX_PAGES,
                    captured_at: str | None = None) -> dict[str, Any]:
    """Capture one public bookshelf, marking bounded and non-atomic coverage explicitly."""
    if not isinstance(handle, str) or not handle.strip():
        raise UpstreamError("A public Curius handle is required.")
    try:
        handle.strip().encode("utf-8")
    except UnicodeError as error:
        raise UpstreamError("Curius handle contains invalid Unicode.") from error
    if type(max_pages) is not int or not 1 <= max_pages <= MAX_EXPORT_PAGES:
        raise UpstreamError(f"max_pages must be between 1 and {MAX_EXPORT_PAGES}.")
    capture_time = captured_at if captured_at is not None else datetime.now(timezone.utc).isoformat()
    try:
        if datetime.fromisoformat(capture_time.replace("Z", "+00:00")).tzinfo is None:
            raise ValueError("Timezone required")
    except (AttributeError, TypeError, ValueError) as error:
        raise UpstreamError("captured_at must be a timezone-aware ISO date.") from error
    profile = fetch("user.getByHandle", {"handle": handle.strip()})
    if profile is None:
        raise UpstreamError("Curius has no public profile for that handle.")
    user = _user(profile)
    links: list[dict[str, Any]] = []
    seen: set[int] = set()
    finished = 0
    pages_read = 0
    for extra in SHELF_PASSES:
        for page in range(max_pages):
            response = fetch("bookmark.listByHandle",
                             {"userId": str(user["id"]), "page": page, "limit": PAGE_SIZE, **extra})
            pages_read += 1
            if not isinstance(response, dict) or not isinstance(response.get("bookmarks"), list):
                raise UpstreamError("Curius returned an unexpected bookshelf envelope.")
            batch = response["bookmarks"]
            if not batch:
                finished += 1
                break
            for raw in batch:
                link = _link(raw)
                if link["id"] in seen:
                    raise UpstreamError("Curius repeated a bookmark across pages; no snapshot was produced.")
                seen.add(link["id"])
                links.append(link)
    complete = finished == len(SHELF_PASSES)
    return {
        "version": SNAPSHOT_VERSION,
        "source": SOURCE,
        "capturedAt": capture_time,
        "ownerId": user["id"],
        "users": [user],
        "shelves": [{"userId": user["id"], "links": links}],
        "following": [],
        "coverage": {
            "complete": complete,
            "scope": ["public-owner-profile", "public-owner-bookshelf"],
            "bookshelf": {"complete": complete, "pagesRead": pages_read,
                          "maxPages": max_pages, "stopReason": "empty-page" if complete else "page-limit"},
            "following": "not-exported",
            "trails": "not-exported",
            "groups": "not-exported",
            "privateData": "not-verified",
            "consistency": "Non-atomic sequential HTTP reads; concurrent upstream changes can shift pages.",
        },
    }
