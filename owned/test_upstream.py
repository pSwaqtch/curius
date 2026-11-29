"""Verify read-only export coverage, failure handling, and bounded credential-safe transport."""

from __future__ import annotations

import copy
import io
import unittest
from urllib.error import HTTPError, URLError
from unittest.mock import patch

from owned.upstream import (
    API_BASE, CuriusClient, MAX_RESPONSE_BYTES, PAGE_SIZE, REQUEST_TIMEOUT_SECONDS,
    UpstreamError, export_snapshot,
)

CAPTURE_TIME = "2026-11-23T10:00:00+00:00"
PROFILE = {"id": "7", "name": "Example Person Name", "handle": "example", "bio": None, "bookmarkCount": 1}
USER = {"id": 7, "firstName": "Example", "lastName": "Person Name", "userLink": "example", "upstream": PROFILE}
BOOKMARK = {"id": 900, "note": None, "isPinned": False, "isFavorite": True, "isToRead": False,
            "createdAt": "2026-11-22T12:00:00Z",
            "link": {"id": 23, "url": "https://example.com/path", "title": "Example page", "snippet": "Snip"},
            "tags": [], "notes": [{"id": 5, "userId": "7", "text": "Keep me"}],
            "highlights": [{"id": 6, "text": "Text", "comments": []}],
            "unknown": {"nested": [None, "original"]}}
LINK = {"id": 23, "title": "Example page", "link": "https://example.com/path", "snippet": "Snip",
        "favorite": True, "toRead": False, "createdDate": "2026-11-22T12:00:00Z", "upstream": BOOKMARK}


def page(*bookmarks: object) -> dict[str, object]:
    return {"bookmarks": list(bookmarks)}


def listing(number: int, **extra: object) -> tuple[str, dict[str, object]]:
    return ("bookmark.listByHandle", {"userId": "7", "page": number, "limit": PAGE_SIZE, **extra})


QUEUED = {**BOOKMARK, "id": 901, "isFavorite": False, "isToRead": True,
          "link": {**BOOKMARK["link"], "id": 24, "url": "https://example.com/queued"}}


class FakeResponse:
    """Provide deterministic bounded HTTP response behavior."""

    def __init__(self, payload: bytes = b'{"result":{"data":{"id":"7"}}}', status: int = 200) -> None:
        self.status = status
        self.payload = payload
        self.closed = False
        self.read_size: int | None = None

    def read(self, size: int) -> bytes:
        self.read_size = size
        return self.payload[:size]

    def close(self) -> None:
        self.closed = True


class ExportTests(unittest.TestCase):
    """Check observable snapshot export behavior using an injected query function."""

    def fetcher(self, responses: list[object]):
        calls: list[tuple[str, object]] = []
        iterator = iter(responses)

        def fetch(procedure: str, input: object = None):
            calls.append((procedure, input))
            item = next(iterator)
            if isinstance(item, Exception):
                raise item
            return copy.deepcopy(item)

        return fetch, calls

    def export(self, responses: list[object], **kwargs):
        fetch, calls = self.fetcher(responses)
        return export_snapshot("example", fetch, captured_at=CAPTURE_TIME, **kwargs), calls

    def test_reads_both_passes_until_empty_and_preserves_raw_records(self) -> None:
        snapshot, calls = self.export([PROFILE, page(BOOKMARK), page(), page(QUEUED), page()])
        self.assertEqual(calls, [("user.getByHandle", {"handle": "example"}), listing(0), listing(1),
                                 listing(0, filter="toRead"), listing(1, filter="toRead")])
        queued = {**LINK, "id": 24, "link": "https://example.com/queued", "favorite": False, "toRead": True,
                  "upstream": QUEUED}
        self.assertEqual(snapshot["shelves"], [{"userId": 7, "links": [LINK, queued]}])
        self.assertEqual(snapshot["coverage"]["bookshelf"]["pagesRead"], 4)
        self.assertEqual(snapshot["users"], [USER])
        self.assertEqual(snapshot["ownerId"], 7)
        self.assertEqual(snapshot["capturedAt"], CAPTURE_TIME)
        self.assertEqual(snapshot["following"], [])
        self.assertTrue(snapshot["coverage"]["complete"])
        self.assertEqual(snapshot["coverage"]["following"], "not-exported")
        self.assertEqual(snapshot["coverage"]["bookshelf"]["stopReason"], "empty-page")

    def test_empty_bookshelf_is_complete(self) -> None:
        snapshot, calls = self.export([PROFILE, page(), page()])
        self.assertEqual(snapshot["shelves"][0]["links"], [])
        self.assertTrue(snapshot["coverage"]["complete"])
        self.assertEqual(len(calls), 3)

    def test_nullable_upstream_flags_are_preserved(self) -> None:
        bookmark = {**BOOKMARK, "isFavorite": None, "isToRead": None}
        snapshot, _ = self.export([PROFILE, page(bookmark), page(), page()])
        self.assertEqual(snapshot["shelves"][0]["links"],
                         [{**LINK, "favorite": None, "toRead": None, "upstream": bookmark}])

    def test_single_word_name_has_no_last_name(self) -> None:
        snapshot, _ = self.export([{**PROFILE, "name": "Mononym"}, page(), page()])
        self.assertEqual(snapshot["users"][0]["firstName"], "Mononym")
        self.assertIsNone(snapshot["users"][0]["lastName"])

    def test_missing_profile_fails_before_listing(self) -> None:
        with self.assertRaisesRegex(UpstreamError, "no public profile"):
            self.export([None])

    def test_page_cap_on_either_pass_is_explicitly_incomplete(self) -> None:
        for responses in ([page(BOOKMARK), page()], [page(), page(QUEUED)]):
            with self.subTest(responses=responses):
                snapshot, calls = self.export([PROFILE, *responses], max_pages=1)
                self.assertFalse(snapshot["coverage"]["complete"])
                self.assertEqual(snapshot["coverage"]["bookshelf"]["pagesRead"], 2)
                self.assertEqual(snapshot["coverage"]["bookshelf"]["stopReason"], "page-limit")
                self.assertEqual(len(calls), 3)

    def test_duplicate_bookmark_aborts_instead_of_silently_dropping_data(self) -> None:
        for batches in ([page(BOOKMARK, BOOKMARK)], [page(BOOKMARK), page(BOOKMARK)],
                        [page(BOOKMARK), page(), page(BOOKMARK)]):
            with self.subTest(batches=batches), self.assertRaisesRegex(UpstreamError, "repeated"):
                self.export([PROFILE, *batches])

    def test_upstream_error_propagates_without_returning_a_partial_snapshot(self) -> None:
        with self.assertRaisesRegex(UpstreamError, "failed"):
            self.export([PROFILE, page(BOOKMARK), UpstreamError("failed")])

    def test_bad_inputs_fail_before_fetch(self) -> None:
        for value in (0, -1, True, 1001, "2"):
            with self.subTest(value=value), self.assertRaises(UpstreamError):
                export_snapshot("example", lambda *_: self.fail("Fetched with invalid input"), max_pages=value)
        for handle in (None, "", "  ", "\ud800"):
            with self.subTest(handle=handle), self.assertRaises(UpstreamError):
                export_snapshot(handle, lambda *_: self.fail("Fetched with invalid handle"))
        for stamp in ("2026-11-23T10:00:00", "", "invalid", 7):
            with self.subTest(stamp=stamp), self.assertRaises(UpstreamError):
                export_snapshot("example", lambda *_: self.fail("Fetched with invalid date"), captured_at=stamp)

    def test_handle_is_passed_as_trimmed_input(self) -> None:
        fetch, calls = self.fetcher([PROFILE, page(), page()])
        export_snapshot("  name/path?query=yes ", fetch)
        self.assertEqual(calls[0], ("user.getByHandle", {"handle": "name/path?query=yes"}))

    def test_malformed_profile_page_and_link_fail(self) -> None:
        for profile in ([], {}, {**PROFILE, "id": True}, {**PROFILE, "id": 7.5}, {**PROFILE, "id": "07"},
                        {**PROFILE, "id": "-7"}, {**PROFILE, "id": "x"}, {**PROFILE, "name": 7},
                        {**PROFILE, "handle": ""}):
            with self.subTest(profile=profile), self.assertRaises(UpstreamError):
                self.export([profile])
        link = BOOKMARK["link"]
        for response in (None, [], {}, {"bookmarks": {}}, page(None), page({**BOOKMARK, "link": None}),
                         page({**BOOKMARK, "id": False}),
                         page({**BOOKMARK, "link": {**link, "id": "23x"}}),
                         page({**BOOKMARK, "link": {**link, "url": "javascript:alert(1)"}}),
                         page({**BOOKMARK, "link": {**link, "url": 1}}),
                         page({**BOOKMARK, "link": {**link, "title": None}}),
                         page({**BOOKMARK, "link": {**link, "snippet": 1}}),
                         page({**BOOKMARK, "isFavorite": 1}),
                         page({**BOOKMARK, "createdAt": 1})):
            with self.subTest(response=response), self.assertRaises(UpstreamError):
                self.export([PROFILE, response])


class TransportTests(unittest.TestCase):
    """Check HTTP boundaries, bounded reads, and surfaced network failures."""

    def test_sends_only_get_to_fixed_trpc_origin_with_optional_bearer(self) -> None:
        for token in (None, "secret-token"):
            response = FakeResponse()
            requests = []

            def open_url(request, *, timeout):
                requests.append((request, timeout))
                return response

            result = CuriusClient(token=token, open_url=open_url)("user.getByHandle", {"handle": "a b"})
            request, timeout = requests[0]
            self.assertEqual(request.full_url,
                             API_BASE + "/user.getByHandle?input=%7B%22handle%22%3A%22a%20b%22%7D")
            self.assertEqual(request.method, "GET")
            self.assertEqual(request.get_header("Authorization"), f"Bearer {token}" if token else None)
            self.assertEqual(timeout, REQUEST_TIMEOUT_SECONDS)
            self.assertEqual(result, {"id": "7"})
            self.assertEqual(response.read_size, MAX_RESPONSE_BYTES + 1)
            self.assertTrue(response.closed)

    def test_no_input_sends_no_query_string(self) -> None:
        requests = []
        CuriusClient(open_url=lambda request, **_: requests.append(request) or FakeResponse())("user.me")
        self.assertEqual(requests[0].full_url, API_BASE + "/user.me")

    def test_refuses_non_procedure_names_and_header_injection(self) -> None:
        for name in ("https://evil.test", "//evil.test", "user", "/user.me", "user.me?x=1", "user.me#f",
                     "a.b.c", "user.me\n", "../api", None):
            with self.subTest(name=name), self.assertRaises(UpstreamError):
                CuriusClient(open_url=lambda *_: self.fail("Opened invalid procedure"))(name)
        with self.assertRaises(UpstreamError):
            CuriusClient(open_url=lambda *_: self.fail("Opened with invalid input"))("user.me", {"x": float("nan")})
        for token in ("token\ninjected", 7):
            with self.subTest(token=token), self.assertRaises(UpstreamError):
                CuriusClient(token=token)

    def test_default_transport_refuses_redirects(self) -> None:
        with patch("owned.upstream.build_opener") as factory:
            CuriusClient()
            handler = factory.call_args.args[0]
            self.assertIsNone(handler.redirect_request(None, None, 302, "redirect", None, "https://evil.test"))

    def test_bounded_response_and_invalid_envelopes_fail_and_close(self) -> None:
        for payload in (b"x" * (MAX_RESPONSE_BYTES + 1), b"not json", b"[]", b"\xff", b'{"bad":NaN}',
                        b'{"user":{}}', b'{"result":{}}', b'{"result":[]}',
                        b'{"error":{"message":"UNAUTHORIZED","code":-32001}}'):
            response = FakeResponse(payload)
            with self.subTest(size=len(payload)), self.assertRaises(UpstreamError):
                CuriusClient(open_url=lambda *args, **kwargs: response)("user.me")
            self.assertTrue(response.closed)
        response = FakeResponse(status=503)
        with self.assertRaisesRegex(UpstreamError, "503"):
            CuriusClient(open_url=lambda *args, **kwargs: response)("user.me")
        self.assertTrue(response.closed)

    def test_network_http_and_timeout_errors_surface_without_payloads(self) -> None:
        for error in (HTTPError(API_BASE, 401, "secret-body", {}, io.BytesIO(b"private")),
                      URLError("secret-body"), TimeoutError("secret-body"), OSError("secret-body")):
            def open_url(*args, **kwargs):
                raise error

            with self.subTest(error=type(error)), self.assertRaises(UpstreamError) as caught:
                CuriusClient(open_url=open_url)("user.me")
            self.assertNotIn("secret-body", str(caught.exception))
            self.assertNotIn("private", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
