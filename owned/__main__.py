"""Export, import, and serve owned snapshots without issuing upstream writes."""

from __future__ import annotations

import argparse
import json
import logging
import os
import sqlite3
import sys
from pathlib import Path

from .archive import Archive, ArchiveError
from .files import write_snapshot
from .server import DEFAULT_PORT, make_server
from .upstream import DEFAULT_MAX_PAGES, CuriusClient, UpstreamError, export_snapshot

DEFAULT_DB = Path(__file__).parent / "data" / "archive.sqlite3"


def main() -> int:
    """Return an exit code and surface errors without printing credentials."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=DEFAULT_DB)
    commands = parser.add_subparsers(dest="command", required=True)
    fetch = commands.add_parser("fetch", help="Export one upstream bookshelf using GET only.")
    fetch.add_argument("handle")
    fetch.add_argument("--output", required=True, type=Path)
    fetch.add_argument("--max-pages", type=int, default=DEFAULT_MAX_PAGES)
    load = commands.add_parser("import", help="Atomically activate a validated snapshot.")
    load.add_argument("file", type=Path)
    dump = commands.add_parser("export", help="Write the current local snapshot.")
    dump.add_argument("--output", type=Path, required=True)
    serve = commands.add_parser("serve")
    serve.add_argument("--port", type=int, default=DEFAULT_PORT)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    try:
        if args.command == "fetch":
            snapshot = export_snapshot(args.handle, CuriusClient(token=os.environ.get("CURIUS_JWT")), max_pages=args.max_pages)
            write_snapshot(args.output, snapshot)
            print(json.dumps({"event": "snapshot_exported", "coverage": snapshot["coverage"]}))
            return 0
        archive = Archive(args.db)
        if args.command == "import":
            result = archive.import_snapshot(json.loads(args.file.read_text(encoding="utf-8")))
            print(json.dumps({"event": "snapshot_imported", "result": result}))
        elif args.command == "export":
            write_snapshot(args.output, archive.export_snapshot())
        else:
            with make_server(archive, args.port) as server:
                print(json.dumps({"event": "archive_listening", "url": f"http://127.0.0.1:{server.server_port}"}), flush=True)
                try:
                    server.serve_forever()
                except KeyboardInterrupt:
                    logging.info('{"event":"archive_stopped"}')
        return 0
    except (ArchiveError, UpstreamError, OSError, ValueError, sqlite3.Error) as error:
        print(json.dumps({"event": "command_failed", "error": str(error)}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
