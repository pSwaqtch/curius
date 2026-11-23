"""Index completed local REA records without publishing response bodies or user data."""

from __future__ import annotations

from hashlib import sha256
import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
INPUTS = (
    ("extension-full", "static-client", None),
    ("public-home-full", "browser-runtime", "research/public-home.scenario.json"),
    ("public-profile", "browser-runtime", "research/public-profile.scenario.json"),
    ("public-filters", "browser-runtime", "research/public-filters.scenario.json"),
    ("owned-workspace-verified", "local-integration", "research/owned-workspace.scenario.json"),
)


def build_index() -> dict[str, Any]:
    """Keep provenance and coverage; full local bundles remain the authoritative records."""
    entries: list[dict[str, Any]] = []
    for name, kind, scenario in INPUTS:
        path = ROOT / "research" / "local" / f"{name}.rea.json"
        if not path.exists():
            continue
        content = path.read_bytes()
        bundle = json.loads(content)
        for record in bundle["records"]:
            normalized = record["normalized_result"]
            entry: dict[str, Any] = {
                "kind": kind, "operation": record["operation"],
                "evidenceId": record["evidence_id"], "localBundle": str(path.relative_to(ROOT)),
                "bundleSha256": sha256(content).hexdigest(), "reproducer": scenario,
                "limitations": record.get("limitations", []),
            }
            if record["operation"] == "analyze_javascript_application":
                entry.update({"artifactSha256": normalized.get("root_artifact_sha256"),
                              "sourceSelection": normalized.get("source_selection"),
                              "statistics": normalized.get("statistics"),
                              "coverage": normalized.get("summary", {}).get("coverage")})
            else:
                entry.update({"browser": normalized["browser"], "coverage": normalized["completeness"],
                              "steps": [{"id": step["step_id"], "status": step["status"]}
                                        for step in normalized["steps"]]})
            entries.append(entry)
    return {"date": "2026-11-23", "reaVersion": "6.10.1", "nodeVersion": "24.22.3",
            "records": entries,
            "note": "Local raw evidence is gitignored. Static client facts, controlled browser observations, "
                    "ordinary HTTP probes, and architecture decisions have distinct authority. "
                    "No entry establishes server implementation or complete application parity."}


if __name__ == "__main__":
    destination = ROOT / "research" / "evidence-index.json"
    destination.write_text(json.dumps(build_index(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
