"""Capture bounded public Curius GET responses and derive value-free contract evidence."""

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
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


API_ORIGIN = "https://curius.app"
TIMEOUT_SECONDS = 20
MAX_RESPONSE_BYTES = 12 * 1024 * 1024
MAX_API_REQUESTS = 20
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
            if not path.startswith("/api/") or urlsplit(path).netloc:
                raise ValueError("Expected a Curius API path")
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

    def save(self) -> None:
        (self.output / "ledger.json").write_text(json.dumps(self.records, indent=2) + "\n")


def saved(data: Any) -> list[dict[str, Any]]:
    if not isinstance(data, dict) or not isinstance(data.get("userSaved"), list):
        raise ValueError("Expected userSaved array")
    return data["userSaved"]


def investigate(probe: Probe, handle: str) -> dict[str, Any]:
    user = None
    for candidate in dict.fromkeys([handle, "anish", "amirgamil"]):
        profile = probe.get("/api/users/" + candidate)
        user = profile.get("user") if isinstance(profile, dict) else None
        if isinstance(user, dict) and type(user.get("id")) is int:
            handle = candidate
            break
    if not isinstance(user, dict) or type(user.get("id")) is not int:
        discovery = probe.get("/api/groupLinks")
        entries = discovery.get("users", []) if isinstance(discovery, dict) else []
        candidate = next((entry["user"]["userLink"] for entry in entries
                          if isinstance(entry.get("user", {}).get("userLink"), str)), None)
        if not candidate or not re.fullmatch(r"[A-Za-z0-9-]+", candidate):
            raise ValueError("No selected public profile returned a numeric user ID")
        handle = candidate
        profile = probe.get("/api/users/" + handle)
        user = profile.get("user") if isinstance(profile, dict) else None
    if not isinstance(user, dict) or type(user.get("id")) is not int:
        raise ValueError("Discovered public profile did not return a numeric user ID")
    uid = user["id"]
    base = f"/api/users/{uid}/links"
    pages = [saved(probe.get(base + "?page=" + str(page))) for page in range(3)]
    far = saved(probe.get(base + "?page=99999"))
    favorites = saved(probe.get(base + "?page=0&favorited=1"))
    queue = saved(probe.get(base + "?page=0&toRead=1"))
    token = next(iter(re.findall(r"[A-Za-z]{4,}", pages[0][0]["title"])), "reading") if pages[0] else "reading"
    search = saved(probe.get(base + "?" + urlencode({"page": 0, "query": token})))
    following = probe.get(f"/api/users/{uid}/followingLinks")
    groups = probe.get("/api/groupLinks?" + urlencode({"user": handle}))
    probe.get("/api/user")
    if pages[0]:
        link_id = pages[0][0]["id"]
        probe.get(f"/api/links/{link_id}")
        probe.get(f"/api/linkview/{link_id}")
    probe.get(f"/api/user/topics?uid={uid}")
    probe.get("/api/health")
    probe.get(GLOSS_NOTES, external=True)
    following_entries = following.get("users", [])
    group_entries = groups.get("users", [])
    followed_ids = {entry["user"]["id"] for entry in following_entries}
    group_ids = {entry["user"]["id"] for entry in group_entries}
    ids = [[link["id"] for link in page] for page in pages]
    own_following = user.get("followingUsers")
    return {
        "capturedAt": datetime.now(timezone.utc).isoformat(), "profileHandle": handle, "userId": uid,
        "apiRequests": probe.api_count, "pageLengths": list(map(len, pages)), "farPageLength": len(far),
        "pageOverlap01": len(set(ids[0]) & set(ids[1])), "pageOverlap12": len(set(ids[1]) & set(ids[2])),
        "page0DatesDescending": [item.get("createdDate", "") for item in pages[0]] ==
                                sorted((item.get("createdDate", "") for item in pages[0]), reverse=True),
        "favoritesCount": len(favorites), "favoritesAllTrue": all(item.get("favorite") is True for item in favorites),
        "toReadCount": len(queue), "toReadAllTrue": all(item.get("toRead") is True for item in queue),
        "query": token, "queryCount": len(search),
        "queryTitleUrlSnippetMatches": sum(token.lower() in " ".join(str(item.get(key) or "")
                                         for key in ["title", "link", "snippet"]).lower() for item in search),
        "followingEntries": len(following_entries), "followingDistinctUsers": len(followed_ids),
        "groupEntries": len(group_entries), "groupDistinctUsers": len(group_ids),
        "groupUsersOutsideLatestFollowing": len(group_ids - followed_ids),
        "profileFollowingType": type(own_following).__name__,
        "profileFollowingCount": len(own_following) if isinstance(own_following, list) else None,
        "linkFields": sorted(pages[0][0]) if pages[0] else [],
        "linkTypes": {key: type(value).__name__ for key, value in pages[0][0].items()} if pages[0] else {},
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--handle", default="amir-gamil")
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
