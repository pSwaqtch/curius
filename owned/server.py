"""Serve an immutable local archive and the owned workspace on loopback only."""

from __future__ import annotations

import json
import logging
import re
import sqlite3
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlsplit
from uuid import uuid4

from .archive import Archive, ArchiveError

LOGGER = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "owned" / "web"
WORKSPACE = ROOT / "dark-theme" / "workspace"
ASSETS = frozenset({
    "api-reader.mjs", "shelf-api.mjs", "recents-api.mjs", "model.mjs", "dom.mjs",
    "bookshelf.mjs", "bookmark-row.mjs", "recents.mjs", "todos.mjs",
    "workspace.css", "theme.css",
})
MIME = {".html": "text/html; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8"}
REQUEST_TIMEOUT_SECONDS = 10
MAX_QUERY_LENGTH = 2000
DEFAULT_PORT = 8765


class ArchiveHandler(BaseHTTPRequestHandler):
    """Expose only the declared archive routes and allowlisted static assets."""

    def __init__(self, *args: Any, archive: Archive, **kwargs: Any) -> None:
        self.archive = archive
        super().__init__(*args, **kwargs)

    def setup(self) -> None:
        super().setup()
        self.connection.settimeout(REQUEST_TIMEOUT_SECONDS)

    def log_message(self, format: str, *args: Any) -> None:
        # Request targets and header values can contain private search strings.
        LOGGER.debug(json.dumps({"event": "http_access", "client": self.client_address[0]}))

    def _send(self, status: int, body: bytes, mime: str, trace: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Trace-Id", trace)
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'self'; "
                         "style-src 'self'; connect-src 'self'; img-src 'self' data:; "
                         "base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        self.end_headers()
        self.wfile.write(body)

    def _check_origin(self) -> None:
        port = self.server.server_address[1]
        allowed = {f"127.0.0.1:{port}", f"localhost:{port}"}
        host = self.headers.get("Host", "")
        if host not in allowed:
            raise ArchiveError(403, "Unrecognized local host.")
        origin = self.headers.get("Origin")
        if origin is not None and origin != f"http://{host}":
            raise ArchiveError(403, "Cross-origin access is disabled.")
        if self.headers.get("Sec-Fetch-Site") == "cross-site":
            raise ArchiveError(403, "Cross-site access is disabled.")

    def _api(self, path: str, query: dict[str, list[str]]) -> Any:
        if path == "/api/health":
            return {"status": "ok", "mode": "local-archive"}
        if path == "/api/archive":
            snapshot = self.archive.export_snapshot()
            return {key: snapshot[key] for key in ("version", "source", "ownerId", "capturedAt", "coverage")}
        if path == "/api/archive/export":
            return self.archive.export_snapshot()
        if path == "/api/users/all":
            return {"users": self.archive.users()}
        if path == "/api/groupLinks":
            if query:
                raise ArchiveError(400, "Local groupLinks accepts no filters.")
            return self.archive.group_links()
        match = re.fullmatch(r"/api/users/([1-9][0-9]*)/(links|followingLinks)", path)
        if match:
            uid, action = int(match[1]), match[2]
            if action == "followingLinks":
                return self.archive.latest_following(uid)
            if set(query) - {"page", "query", "favorited", "toRead"} or any(len(v) != 1 for v in query.values()):
                raise ArchiveError(400, "Unsupported or duplicate bookshelf parameter.")
            page = query.get("page", ["0"])[0]
            if not re.fullmatch(r"[0-9]{1,9}", page):
                raise ArchiveError(400, "Page must be a nonnegative integer.")
            for flag in ("favorited", "toRead"):
                if query.get(flag, ["0"])[0] not in {"0", "1"}:
                    raise ArchiveError(400, "Flags must be 0 or 1.")
            return {"userSaved": self.archive.shelf(uid, page=int(page), query=query.get("query", [""])[0],
                    favorited=query.get("favorited", ["0"])[0] == "1",
                    to_read=query.get("toRead", ["0"])[0] == "1")}
        raise ArchiveError(404, "Archive route not found.")

    def do_GET(self) -> None:
        trace = uuid4().hex
        try:
            self._check_origin()
            target = urlsplit(self.path)
            if len(target.query) > MAX_QUERY_LENGTH:
                raise ArchiveError(400, "Search query is too long.")
            path = unquote(target.path)
            if path.startswith("/api/"):
                result = self._api(path, parse_qs(target.query, keep_blank_values=True))
                self._send(200, json.dumps(result, ensure_ascii=False).encode(), MIME_JSON, trace)
                return
            assets = {"/": WEB / "index.html", "/app.mjs": WEB / "app.mjs", "/app.css": WEB / "app.css"}
            assets.update({f"/workspace/{name}": WORKSPACE / name for name in ASSETS})
            resource = assets.get(path)
            if resource is None:
                raise ArchiveError(404, "Asset not found.")
            self._send(200, resource.read_bytes(), MIME[resource.suffix], trace)
        except ArchiveError as error:
            self._send(error.status, json.dumps({"error": str(error), "traceId": trace}).encode(), MIME_JSON, trace)
        except (OSError, sqlite3.Error, ValueError, KeyError):
            LOGGER.exception(json.dumps({"event": "archive_request_failed", "traceId": trace}))
            self._send(500, json.dumps({"error": "Archive could not be read.", "traceId": trace}).encode(), MIME_JSON, trace)

    def _read_only(self) -> None:
        self._send(405, b'{"error":"This archive API is read-only."}', MIME_JSON, uuid4().hex)

    do_POST = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = _read_only


MIME_JSON = "application/json; charset=utf-8"


def make_server(archive: Archive, port: int = DEFAULT_PORT) -> ThreadingHTTPServer:
    """Bind only loopback; callers own serve_forever/shutdown lifecycle."""
    return ThreadingHTTPServer(("127.0.0.1", port), partial(ArchiveHandler, archive=archive))
