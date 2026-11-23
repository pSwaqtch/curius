"""Export bounded, read-only Curius bookshelf snapshots without claiming server internals."""

from __future__ import annotations

from datetime import datetime, timezone
from http.client import HTTPException
import json
from typing import Any, Callable, Protocol
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

SOURCE = "https://curius.app"
API_BASE = f"{SOURCE}/api"
REQUEST_TIMEOUT_SECONDS = 15
MAX_RESPONSE_BYTES = 8 * 1024 * 1024
DEFAULT_MAX_PAGES = 100
MAX_EXPORT_PAGES = 1000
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
    """Fetch one API-relative path using a read-only transport."""

    def __call__(self, path: str) -> dict[str, Any]: ...


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request: Request, fp: Any, code: int, msg: str,
                         headers: Any, newurl: str) -> None:
        # Authentication must never follow a server-controlled redirect.
        return None


class CuriusClient:
    """Fetch JSON only from the fixed upstream API with explicit time and byte limits."""

    def __init__(self, token: str | None = None,
                 open_url: Callable[..., Response] | None = None) -> None:
        if token is not None and (not isinstance(token, str) or "\r" in token or "\n" in token):
            raise UpstreamError("Invalid authentication token.")
        self._token = token
        self._open = open_url or build_opener(_NoRedirect()).open

    def __call__(self, path: str) -> dict[str, Any]:
        if not isinstance(path, str) or not path.startswith("/") or path.startswith("//"):
            raise UpstreamError("Expected an API-relative path.")
        if any(character in path for character in ("\\", "\r", "\n")) or urlsplit(path).fragment:
            raise UpstreamError("Invalid API-relative path.")
        headers = {"Accept": "application/json", "User-Agent": "curius-owned-snapshot/1"}
        if self._token:
            headers["Authorization"] = f"Bearer {self._token}"
        request = Request(API_BASE + path, headers=headers, method="GET")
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
        if not isinstance(result, dict):
            raise UpstreamError("Curius returned an unexpected JSON envelope.")
        return result


def _identity(value: Any) -> bool:
    return type(value) is int and 0 < value <= MAX_SAFE_INTEGER


def _user(value: Any) -> dict[str, Any]:
    if (not isinstance(value, dict) or not _identity(value.get("id"))
            or not isinstance(value.get("firstName"), str)
            or not isinstance(value.get("userLink"), str) or not value["userLink"]
            or (value.get("lastName") is not None and not isinstance(value["lastName"], str))):
        raise UpstreamError("Curius returned an invalid public user profile.")
    return value


def _link(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict) or not _identity(value.get("id")) or not isinstance(value.get("title"), str):
        raise UpstreamError("Curius returned an invalid bookshelf link.")
    try:
        url = urlsplit(value.get("link", ""))
        valid_url = url.scheme in ("http", "https") and bool(url.hostname)
    except (TypeError, ValueError, AttributeError):
        valid_url = False
    if not valid_url:
        raise UpstreamError("Curius returned an invalid bookshelf URL.")
    for key in ("favorite", "toRead"):
        if key in value and value[key] is not None and type(value[key]) is not bool:
            raise UpstreamError(f"Curius returned an invalid {key} flag.")
    for key in ("snippet", "createdDate"):
        if value.get(key) is not None and not isinstance(value[key], str):
            raise UpstreamError(f"Curius returned invalid {key} metadata.")
    return value


def export_snapshot(handle: str, fetch: Fetch, *, max_pages: int = DEFAULT_MAX_PAGES,
                    captured_at: str | None = None) -> dict[str, Any]:
    """Capture one public bookshelf, marking bounded and non-atomic coverage explicitly."""
    if not isinstance(handle, str) or not handle.strip():
        raise UpstreamError("A public Curius handle is required.")
    if type(max_pages) is not int or not 1 <= max_pages <= MAX_EXPORT_PAGES:
        raise UpstreamError(f"max_pages must be between 1 and {MAX_EXPORT_PAGES}.")
    capture_time = captured_at if captured_at is not None else datetime.now(timezone.utc).isoformat()
    try:
        if datetime.fromisoformat(capture_time.replace("Z", "+00:00")).tzinfo is None:
            raise ValueError("Timezone required")
    except (AttributeError, TypeError, ValueError) as error:
        raise UpstreamError("captured_at must be a timezone-aware ISO date.") from error
    try:
        encoded_handle = quote(handle.strip(), safe="")
    except UnicodeError as error:
        raise UpstreamError("Curius handle contains invalid Unicode.") from error
    profile = fetch(f"/users/{encoded_handle}")
    if not isinstance(profile, dict):
        raise UpstreamError("Curius returned an unexpected public profile envelope.")
    user = _user(profile.get("user"))
    links: list[dict[str, Any]] = []
    seen: set[int] = set()
    complete = False
    pages_read = 0
    for page in range(max_pages):
        response = fetch(f"/users/{user['id']}/links?page={page}")
        pages_read += 1
        if not isinstance(response, dict) or not isinstance(response.get("userSaved"), list):
            raise UpstreamError("Curius returned an unexpected bookshelf envelope.")
        batch = response["userSaved"]
        if not batch:
            complete = True
            break
        for raw in batch:
            link = _link(raw)
            if link["id"] in seen:
                raise UpstreamError("Curius repeated a bookmark across pages; no snapshot was produced.")
            seen.add(link["id"])
            links.append(link)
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
