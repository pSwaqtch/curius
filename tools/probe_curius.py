"""Capture bounded public Curius tRPC GET responses and derive value-free contract evidence."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import socket
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


API_ORIGIN = "https://curius.app"
TIMEOUT_SECONDS = 20
MAX_RESPONSE_BYTES = 12 * 1024 * 1024
MAX_API_REQUESTS = 24
GLOSS_NOTES = (
    "https://raw.githubusercontent.com/agucova/gloss/"
    "2f64ffee7570a6a8f76220a6986ee63777b2d73a/docs/curius-reverse-engineering.md"
)


class RejectRedirects(HTTPRedirectHandler):
    """Preserve original response status and avoid implicit requests to other origins."""

    def redirect_request(self, req: Request, fp: Any, code: int, msg: str,
                         headers: Any, newurl: str) -> None:
        return None


def shape(value: Any, depth: int = 0) -> Any:
    """Describe JSON structure without retaining scalar values in the public ledger."""
    if depth >= 4:
        return type(value).__name__
    if isinstance(value, dict):
        return {key: shape(item, depth + 1) for key, item in sorted(value.items())}
    if isinstance(value, list):
        variants = {json.dumps(shape(item, depth + 1), sort_keys=True)
                    for item in value[:30]}
        return {"count": len(value), "sampleShapes": [json.loads(item) for item in sorted(variants)]}
    if value is None:
        return "null"
    return type(value).__name__


class Probe:
    """Perform credential-free GET requests with explicit budgets and local raw retention."""

    def __init__(self, output: Path) -> None:
        self.output = output
        self.output.mkdir(parents=True, exist_ok=True)
        self.opener = build_opener(RejectRedirects())
        self.records: list[dict[str, Any]] = []
        self.api_count = 0

    def get(self, path: str, *, external: bool = False) -> Any:
        if external:
            if path != GLOSS_NOTES:
                raise ValueError("Only the pinned research document is allowed externally")
            url = path
        else:
            if not path.startswith("/trpc/") or urlsplit(path).netloc:
                raise ValueError("Expected a Curius tRPC path")
            self.api_count += 1
            if self.api_count > MAX_API_REQUESTS:
                raise ValueError("API request budget exhausted")
            url = API_ORIGIN + path
        request = Request(url, headers={"Accept": "application/json", "Accept-Encoding": "identity",
                                       "User-Agent": "curius-contract-research/1"}, method="GET")
        record: dict[str, Any] = {"ordinal": len(self.records) + 1, "method": "GET", "url": url,
                                  "capturedAt": datetime.now(timezone.utc).isoformat()}
        self.records.append(record)
        try:
            try:
                response = self.opener.open(request, timeout=TIMEOUT_SECONDS)
            except HTTPError as error:
                response = error
            with response:
                body = response.read(MAX_RESPONSE_BYTES + 1)
                if len(body) > MAX_RESPONSE_BYTES:
                    raise ValueError(f"Response exceeded {MAX_RESPONSE_BYTES} bytes")
                record.update(status=response.status, contentType=response.headers.get("Content-Type", ""),
                              bytes=len(body), sha256=hashlib.sha256(body).hexdigest())
            raw_path = f"{record['ordinal']:02d}.body"
            (self.output / raw_path).write_bytes(body)
            record["rawFile"] = raw_path
            try:
                data = json.loads(body)
            except (json.JSONDecodeError, UnicodeDecodeError):
                record["shape"] = "non-json"
                return body.decode("utf-8", errors="replace")
            record["shape"] = shape(data)
            return data
        except (URLError, TimeoutError, socket.timeout, ValueError) as error:
            record["error"] = str(error)
            raise RuntimeError(f"GET failed for {path}: {error}") from error
        finally:
            self.save()

    def query(self, procedure: str, input: dict[str, Any] | None = None) -> Any:
        """GET one tRPC query; return `result.data`, or None when the server answered an error envelope."""
        if not re.fullmatch(r"[A-Za-z]+\.[A-Za-z]+", procedure):
            raise ValueError("Expected a tRPC procedure name")
        path = "/trpc/" + procedure
        if input is not None:
            path += "?input=" + quote(json.dumps(input, separators=(",", ":")), safe="")
        body = self.get(path)
        result = body.get("result") if isinstance(body, dict) else None
        return result.get("data") if isinstance(result, dict) else None

    def save(self) -> None:
        (self.output / "ledger.json").write_text(json.dumps(self.records, indent=2) + "\n")


def bookmarks(data: Any) -> list[dict[str, Any]]:
    if not isinstance(data, dict) or not isinstance(data.get("bookmarks"), list):
        raise ValueError("Expected bookmarks array")
    return data["bookmarks"]


def investigate(probe: Probe, handle: str) -> dict[str, Any]:
    user = None
    for candidate in dict.fromkeys([handle, "mandy-xu2", "andrew-qiu"]):
        user = probe.query("user.getByHandle", {"handle": candidate})
        if isinstance(user, dict) and isinstance(user.get("id"), str):
            handle = candidate
            break
    if not isinstance(user, dict) or not isinstance(user.get("id"), str):
        directory = probe.query("user.listAll")
        candidate = next((entry["handle"] for entry in directory or []
                          if isinstance(entry, dict) and isinstance(entry.get("handle"), str)), None)
        if not candidate or not re.fullmatch(r"[A-Za-z0-9-]+", candidate):
            raise ValueError("No selected public profile returned a user ID")
        handle = candidate
        user = probe.query("user.getByHandle", {"handle": handle})
    if not isinstance(user, dict) or not isinstance(user.get("id"), str):
        raise ValueError("Discovered public profile did not return a user ID")
    uid = user["id"]

    def shelf(**extra: Any) -> list[dict[str, Any]]:
        return bookmarks(probe.query("bookmark.listByHandle", {"userId": uid, "limit": 30, **extra}))

    pages = [shelf(page=page) for page in range(3)]
    far = shelf(page=99999)
    favorites = shelf(page=0, filter="favorites")
    queue = shelf(page=0, filter="toRead")
    notes = shelf(page=0, filter="notes")
    first = pages[0][0]["link"] if pages[0] else {}
    token = next(iter(re.findall(r"[A-Za-z]{4,}", first.get("title", ""))), "reading")
    search = shelf(page=0, query=token)
    following = probe.query("user.following", {"userId": uid})
    activity = probe.query("user.getFollowingActivity", {"userId": uid, "limit": 50})
    tags = probe.query("tag.listByHandle", {"userId": uid})
    probe.query("user.me")
    if first:
        probe.query("bookmark.getByLink", {"linkId": first["id"]})
    probe.query("highlight.listRecent", {"page": 0})
    probe.get(GLOSS_NOTES, external=True)
    following = following if isinstance(following, list) else []
    activity = activity if isinstance(activity, list) else []
    followed_ids = {entry.get("id") for entry in following}
    activity_ids = {entry.get("user", {}).get("id") for entry in activity}
    ids = [[item["id"] for item in page] for page in pages]

    def matches(item: dict[str, Any]) -> bool:
        link = item.get("link", {})
        return token.lower() in " ".join(str(link.get(key) or "") for key in ["title", "url", "snippet"]).lower()

    return {
        "capturedAt": datetime.now(timezone.utc).isoformat(), "profileHandle": handle, "userId": uid,
        "profileBookmarkCount": user.get("bookmarkCount"), "profileFollowingCount": user.get("followingCount"),
        "apiRequests": probe.api_count, "pageLengths": list(map(len, pages)), "farPageLength": len(far),
        "pageOverlap01": len(set(ids[0]) & set(ids[1])), "pageOverlap12": len(set(ids[1]) & set(ids[2])),
        "page0DatesDescending": [item.get("createdAt", "") for item in pages[0]] ==
                                sorted((item.get("createdAt", "") for item in pages[0]), reverse=True),
        "favoritesCount": len(favorites), "favoritesAllTrue": all(item.get("isFavorite") is True for item in favorites),
        "toReadCount": len(queue), "toReadAllTrue": all(item.get("isToRead") is True for item in queue),
        # Upstream leaves to-read bookmarks out of the unfiltered listing; exports need a toRead pass.
        "unfilteredToReadRows": sum(item.get("isToRead") is True for page in pages for item in page),
        "toReadOverlapUnfiltered": len({item["id"] for item in queue} & {i for page in ids for i in page}),
        "notesCount": len(notes),
        "notesAllAnnotated": all(item.get("notes") or item.get("highlights") or item.get("note") for item in notes),
        "query": token, "queryCount": len(search), "queryTitleUrlSnippetMatches": sum(map(matches, search)),
        "followingEntries": len(following), "followingDistinctUsers": len(followed_ids),
        "activityEntries": len(activity), "activityDistinctUsers": len(activity_ids),
        "activityUsersOutsideFollowing": len(activity_ids - followed_ids),
        "tagCount": len(tags) if isinstance(tags, list) else None,
        "bookmarkFields": sorted(pages[0][0]) if pages[0] else [],
        "linkFields": sorted(first),
        "bookmarkTypes": {key: type(value).__name__ for key, value in pages[0][0].items()} if pages[0] else {},
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--handle", default="mandy-xu2")
    parser.add_argument("--output", type=Path, default=Path("research/local/public-probe"))
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9-]+", args.handle):
        parser.error("Handle must contain only letters, digits, and hyphens")
    probe = Probe(args.output)
    result = investigate(probe, args.handle)
    (args.output / "summary.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
