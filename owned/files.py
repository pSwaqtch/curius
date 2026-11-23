"""Publish complete JSON backups atomically without replacing an existing destination."""

from __future__ import annotations

import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Any


def write_snapshot(path: Path, snapshot: dict[str, Any]) -> None:
    """Create a private backup only after serialization succeeds; never overwrite."""
    payload = json.dumps(snapshot, ensure_ascii=False, allow_nan=False, indent=2).encode("utf-8")
    temporary: Path | None = None
    try:
        with NamedTemporaryFile(dir=path.parent, prefix=".curius-export-", delete=False) as output:
            temporary = Path(output.name)
            output.write(payload)
            output.flush()
            os.fsync(output.fileno())
        # A hard link publishes a finished file and fails atomically if path exists.
        os.link(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink()
