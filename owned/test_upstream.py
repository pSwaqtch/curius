"""Verify read-only export coverage, failure handling, and bounded credential-safe transport."""

from __future__ import annotations

import copy
import io
import unittest
from urllib.error import HTTPError, URLError
from unittest.mock import patch

from owned.upstream import (
    API_BASE, CuriusClient, MAX_RESPONSE_BYTES, REQUEST_TIMEOUT_SECONDS,
    UpstreamError, export_snapshot,
)

CAPTURE_TIME = "2026-11-23T10:00:00+00:00"
USER = {"id": 7, "firstName": "Example", "lastName": None, "userLink": "example"}
LINK = {"id": 23, "title": "Example page", "link": "https://example.com/path",
        "favorite": True, "toRead": False, "createdDate": "2026-11-22T12:00:00Z",
        "comments": [{"id": 5, "userId": 7, "text": "Keep me"}],
        "highlights": [{"id": 6, "position": {"pageNumber": 2}, "rawHighlight": "<span>Text</span>"}],
        "unknown": {"nested": [None, "original"]}}


class FakeResponse:
    """Provide deterministic bounded HTTP response behavior."""

    def __init__(self, payload: bytes = b'{"user":{}}', status: int = 200) -> None:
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
    """Check observable snapshot export behavior using an injected GET function."""

    def fetcher(self, responses: list[object]):
        calls: list[str] = []
        iterator = iter(responses)

        def fetch(path: str):
            calls.append(path)
            item = next(iterator)
            if isinstance(item, Exception):
                raise item
            return copy.deepcopy(item)

        return fetch, calls

    def export(self, responses: list[object], **kwargs):
        fetch, calls = self.fetcher(responses)
        return export_snapshot("example", fetch, captured_at=CAPTURE_TIME, **kwargs), calls

    def test_reads_pages_until_empty_and_preserves_raw_records(self) -> None:
        snapshot, calls = self.export([{"user": USER}, {"userSaved": [LINK]}, {"userSaved": []}])
        self.assertEqual(calls, ["/users/example", "/users/7/links?page=0", "/users/7/links?page=1"])
        self.assertEqual(snapshot["shelves"], [{"userId": 7, "links": [LINK]}])
        self.assertEqual(snapshot["users"], [USER])
        self.assertEqual(snapshot["capturedAt"], CAPTURE_TIME)
        self.assertEqual(snapshot["following"], [])
        self.assertTrue(snapshot["coverage"]["complete"])
        self.assertEqual(snapshot["coverage"]["following"], "not-exported")
        self.assertEqual(snapshot["coverage"]["bookshelf"]["stopReason"], "empty-page")

    def test_empty_bookshelf_is_complete(self) -> None:
        snapshot, calls = self.export([{"user": USER}, {"userSaved": []}])
        self.assertEqual(snapshot["shelves"][0]["links"], [])
        self.assertTrue(snapshot["coverage"]["complete"])
        self.assertEqual(len(calls), 2)

    def test_nullable_upstream_flags_are_preserved(self) -> None:
        link = {**LINK, "favorite": None, "toRead": None}
        snapshot, _ = self.export([{"user": USER}, {"userSaved": [link]}, {"userSaved": []}])
        self.assertEqual(snapshot["shelves"][0]["links"], [link])

    def test_page_cap_is_explicitly_incomplete(self) -> None:
        snapshot, calls = self.export([{"user": USER}, {"userSaved": [LINK]}], max_pages=1)
        self.assertFalse(snapshot["coverage"]["complete"])
        self.assertEqual(snapshot["coverage"]["bookshelf"]["pagesRead"], 1)
        self.assertEqual(snapshot["coverage"]["bookshelf"]["stopReason"], "page-limit")
        self.assertEqual(len(calls), 2)

    def test_duplicate_bookmark_aborts_instead_of_silently_dropping_data(self) -> None:
        for batches in ([{"userSaved": [LINK, LINK]}], [{"userSaved": [LINK]}, {"userSaved": [LINK]}]):
            with self.subTest(batches=batches), self.assertRaisesRegex(UpstreamError, "repeated"):
                self.export([{"user": USER}, *batches])

    def test_upstream_error_propagates_without_returning_a_partial_snapshot(self) -> None:
        with self.assertRaisesRegex(UpstreamError, "failed"):
            self.export([{"user": USER}, {"userSaved": [LINK]}, UpstreamError("failed")])

    def test_bad_inputs_fail_before_fetch(self) -> None:
        for value in (0, -1, True, 1001, "2"):
            with self.subTest(value=value), self.assertRaises(UpstreamError):
                export_snapshot("example", lambda _: self.fail("Fetched with invalid input"), max_pages=value)
        for handle in (None, "", "  ", "\ud800"):
            with self.subTest(handle=handle), self.assertRaises(UpstreamError):
                export_snapshot(handle, lambda _: self.fail("Fetched with invalid handle"))
        for stamp in ("2026-11-23T10:00:00", "", "invalid", 7):
            with self.subTest(stamp=stamp), self.assertRaises(UpstreamError):
                export_snapshot("example", lambda _: self.fail("Fetched with invalid date"), captured_at=stamp)

    def test_handle_is_encoded_as_one_path_segment(self) -> None:
        fetch, calls = self.fetcher([{"user": USER}, {"userSaved": []}])
        export_snapshot("name/path?query=yes", fetch)
        self.assertEqual(calls[0], "/users/name%2Fpath%3Fquery%3Dyes")

    def test_malformed_profile_page_and_link_fail(self) -> None:
        for profile in (None, [], {}, {"user": None}, {"user": {**USER, "id": True}},
                        {"user": {**USER, "firstName": 7}}, {"user": {**USER, "lastName": 7}},
                        {"user": {**USER, "userLink": ""}}):
            with self.subTest(profile=profile), self.assertRaises(UpstreamError):
                self.export([profile])
        for page in (None, [], {}, {"userSaved": {}}, {"userSaved": [None]},
                     {"userSaved": [{**LINK, "id": False}]},
                     {"userSaved": [{**LINK, "link": "javascript:alert(1)"}]},
                     {"userSaved": [{**LINK, "link": 1}]},
                     {"userSaved": [{**LINK, "favorite": 1}]},
                     {"userSaved": [{**LINK, "createdDate": 1}]}):
            with self.subTest(page=page), self.assertRaises(UpstreamError):
                self.export([{"user": USER}, page])


class TransportTests(unittest.TestCase):
    """Check HTTP boundaries, bounded reads, and surfaced network failures."""

    def test_sends_only_get_to_fixed_api_with_optional_bearer(self) -> None:
        for token in (None, "secret-token"):
            response = FakeResponse()
            requests = []

            def open_url(request, *, timeout):
                requests.append((request, timeout))
                return response

            result = CuriusClient(token=token, open_url=open_url)("/users/example")
            request, timeout = requests[0]
            self.assertEqual(request.full_url, API_BASE + "/users/example")
            self.assertEqual(request.method, "GET")
            self.assertEqual(request.get_header("Authorization"), f"Bearer {token}" if token else None)
            self.assertEqual(timeout, REQUEST_TIMEOUT_SECONDS)
            self.assertEqual(result, {"user": {}})
            self.assertEqual(response.read_size, MAX_RESPONSE_BYTES + 1)
            self.assertTrue(response.closed)

    def test_refuses_paths_outside_fixed_origin_and_header_injection(self) -> None:
        for path in ("https://evil.test", "//evil.test", "relative", "/x\\y", "/x\ny", "/x#fragment", None):
            with self.subTest(path=path), self.assertRaises(UpstreamError):
                CuriusClient(open_url=lambda *_: self.fail("Opened invalid path"))(path)
        for token in ("token\ninjected", 7):
            with self.subTest(token=token), self.assertRaises(UpstreamError):
                CuriusClient(token=token)

    def test_default_transport_refuses_redirects(self) -> None:
        with patch("owned.upstream.build_opener") as factory:
            CuriusClient()
            handler = factory.call_args.args[0]
            self.assertIsNone(handler.redirect_request(None, None, 302, "redirect", None, "https://evil.test"))

    def test_bounded_response_and_invalid_envelopes_fail_and_close(self) -> None:
        for payload in (b"x" * (MAX_RESPONSE_BYTES + 1), b"not json", b"[]", b"\xff", b'{"bad":NaN}'):
            response = FakeResponse(payload)
            with self.subTest(size=len(payload)), self.assertRaises(UpstreamError):
                CuriusClient(open_url=lambda *args, **kwargs: response)("/user")
            self.assertTrue(response.closed)
        response = FakeResponse(status=503)
        with self.assertRaisesRegex(UpstreamError, "503"):
            CuriusClient(open_url=lambda *args, **kwargs: response)("/user")
        self.assertTrue(response.closed)

    def test_network_http_and_timeout_errors_surface_without_payloads(self) -> None:
        for error in (HTTPError(API_BASE, 401, "secret-body", {}, io.BytesIO(b"private")),
                      URLError("secret-body"), TimeoutError("secret-body"), OSError("secret-body")):
            def open_url(*args, **kwargs):
                raise error

            with self.subTest(error=type(error)), self.assertRaises(UpstreamError) as caught:
                CuriusClient(open_url=open_url)("/user")
            self.assertNotIn("secret-body", str(caught.exception))
            self.assertNotIn("private", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
