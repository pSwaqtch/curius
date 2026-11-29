"""Verify native new-tab patching, safe rebuilds, and stock restoration."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import build
from newtab_layout import (
    ROOT_ANCHOR, RECENT_ROW, RECENT_COMPONENT_START, RECENT_COMPONENT_END,
    RECENT_SLOT, THEME_ANCHOR, patch_newtab,
)


class NewtabLayoutTests(unittest.TestCase):
    def setUp(self) -> None:
        (chunk,) = (build.UPSTREAM / "chunks").glob("newtab-*.js")
        self.source = chunk.read_text(encoding="utf-8")

    def test_native_layout_hooks_and_recent_slot(self) -> None:
        result = patch_newtab(self.source)
        self.assertIn("className:`curius-native-center`", result)
        self.assertNotIn("calc(min(90vw, 750px)/2)", result)
        self.assertIn("className:`curius-native-feed`", result)
        self.assertIn(RECENT_SLOT, result)
        self.assertIn("className:`curius-theme-slot`", result)
        self.assertNotIn(RECENT_COMPONENT_START, result)

    def test_repeating_patch_is_idempotent(self) -> None:
        result = patch_newtab(self.source)
        self.assertEqual(patch_newtab(result), result)

    def test_missing_or_duplicate_upstream_anchor_rejects_build(self) -> None:
        for anchor in (ROOT_ANCHOR, RECENT_ROW, RECENT_COMPONENT_START, RECENT_COMPONENT_END, THEME_ANCHOR):
            for source in (self.source.replace(anchor, "changed"), self.source + anchor):
                with self.subTest(anchor=anchor, duplicated=source.endswith(anchor)):
                    with self.assertRaisesRegex(ValueError, "bundle changed"):
                        patch_newtab(source)

    def test_injection_rebuild_does_not_duplicate_assets(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in build.PAGES:
                (root / "upstream").mkdir(exist_ok=True)
                (root / f"upstream/{name}.html").write_text("<html><head></head><body></body></html>")
            (root / "dark.css").write_text("body { color: white; }")
            with patch.object(build, "HERE", root), patch.object(build, "UPSTREAM", root / "upstream"), \
                    patch.object(build, "FORK", root / "fork"):
                self.assertTrue(build.inject(False))
                first = (root / "fork/newtab.html").read_text()
                self.assertTrue(build.inject(False))
                self.assertEqual(first, (root / "fork/newtab.html").read_text())
                self.assertEqual(first.count('src="workspace/main.mjs"'), 1)
                self.assertNotIn("workspace/main.mjs", (root / "fork/options.html").read_text())
                self.assertTrue((root / "fork/workspace/bookshelf.mjs").is_file())
                self.assertTrue(build.inject(True))
                self.assertNotIn("workspace/main.mjs", (root / "fork/newtab.html").read_text())

    def test_missing_workspace_asset_fails(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "dark.css").write_text("")
            with patch.object(build, "HERE", root), patch.object(build, "WORKSPACE", root / "missing"):
                self.assertFalse(build.inject(False))


if __name__ == "__main__":
    unittest.main()
