#!/usr/bin/env python3
"""
Build the themed extension with the native center and persistent workspace panels.

Run after cloning, then load ./fork as an unpacked extension. fork/ is generated:
each build replaces it with a fresh copy of upstream/ (the pristine Web Store
extension) and applies the theme, layout patches and panel assets on top. apply.sh
delegates to this same entry point.

    python3 build.py             build
    python3 build.py --revert    restore the stock extension, unthemed
    python3 build.py --no-check  skip the upstream version check
"""

import json
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

from newtab_layout import patch_newtab
from theme_tokens import tokenize_css, tokenize_newtab

HERE = Path(__file__).parent
PAGES = ["newtab", "popup", "options"]
UPSTREAM = HERE / "upstream"
FORK = HERE / "fork"
# Chunks rendered on the new tab; tokenized so the light/dark toggle reaches them.
NEWTAB_TOKENIZED = ("chunks/newtab-*.js", "chunks/ExtensionNotice-*.js")
BEGIN = "<!-- BEGIN curius-dark -->"
END = "<!-- END curius-dark -->"
WORKSPACE = HERE / "workspace"
WORKSPACE_FILES = (
    "main.mjs", "dom.mjs", "model.mjs", "shelf-api.mjs", "todos.mjs", "rss.mjs",
    "bookshelf.mjs", "bookmark-row.mjs", "api-reader.mjs", "recents-api.mjs",
    "recents.mjs", "bookshelf-toggle.mjs", "theme-store.mjs", "theme-toggle.mjs",
    "workspace.css", "theme.css",
)

EXT_ID = "fbpnbdifockifjiimogdjndhpmmfgjkl"
UPDATE_URL = (
    "https://clients2.google.com/service/update2/crx"
    "?response=updatecheck&prodversion=131.0&acceptformat=crx3"
    f"&x=id%3D{EXT_ID}%26uc"
)


def _parse_version(v: str) -> tuple:
    return tuple(int(p) for p in re.findall(r"\d+", v))


def check_upstream() -> None:
    """Warn if the Web Store has a newer Curius than this fork.

    The fork never auto-updates, so it silently drifts behind upstream. This
    runs at build time -- the moment you would act on the answer -- rather
    than on a schedule. Failures here are never fatal: no network, or Google
    changing the endpoint, must not block a build.
    """
    manifest = UPSTREAM / "manifest.json"
    try:
        local = json.loads(manifest.read_text(encoding="utf-8"))["version"]
    except Exception:
        return

    try:
        with urllib.request.urlopen(UPDATE_URL, timeout=6) as r:
            xml = r.read().decode("utf-8", "replace")
    except (urllib.error.URLError, OSError, TimeoutError):
        print(f"  fork is Curius {local} (upstream check skipped: offline)")
        return

    m = re.search(r'<updatecheck[^>]*\sversion="([^"]+)"', xml)
    if not m:
        print(f"  fork is Curius {local} (upstream version not reported)")
        return
    upstream = m.group(1)

    if _parse_version(upstream) > _parse_version(local):
        print()
        print(f"  ! Curius {upstream} is out upstream; this fork is {local}.")
        print("    The fork does not auto-update, so it will not pick up")
        print("    their fixes. To re-fork: install Curius from the Web")
        print("    Store, replace upstream/ with its version folder, delete")
        print("    upstream/_metadata and the manifest's \"key\" and")
        print("    \"update_url\", then re-run this script.")
        print("    See README 'Caution'.")
        print()
    elif _parse_version(upstream) < _parse_version(local):
        print(f"  fork is Curius {local}; Web Store lists {upstream}")
    else:
        print(f"  fork is current with Curius {upstream}")


def inject(revert: bool) -> bool:
    css_path = HERE / "dark.css"
    if not revert and not css_path.exists():
        print(f"error: {css_path} not found", file=sys.stderr)
        return False
    css = "" if revert else css_path.read_text(encoding="utf-8")

    if not revert:
        for name in WORKSPACE_FILES:
            source = WORKSPACE / name
            if not source.is_file():
                print(f"error: workspace asset missing: {source}", file=sys.stderr)
                return False
        destination = FORK / "workspace"
        destination.mkdir(parents=True, exist_ok=True)
        for name in WORKSPACE_FILES:
            if name == "workspace.css":
                (destination / name).write_text(tokenize_css((WORKSPACE / name).read_text(encoding="utf-8")), encoding="utf-8")
            else:
                shutil.copyfile(WORKSPACE / name, destination / name)

    for page in PAGES:
        target = FORK / f"{page}.html"
        pristine = UPSTREAM / f"{page}.html"

        # Always write from the pristine source, so repeated runs can't
        # accumulate injected blocks.
        if not pristine.exists():
            print(f"error: {pristine} not found", file=sys.stderr)
            return False
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(pristine.read_text(encoding="utf-8"),
                          encoding="utf-8")

        if revert:
            print(f"  reverted {page}.html")
            continue

        html = target.read_text(encoding="utf-8")
        if "</head>" not in html:
            print(f"error: no </head> in {page}.html", file=sys.stderr)
            return False

        page_css = tokenize_css(css) if page == "newtab" else css
        block = f"{BEGIN}\n<style>\n{page_css}\n</style>\n{END}\n"
        if page == "newtab":
            block += '<link rel="stylesheet" href="workspace/theme.css">\n'
            block += '<link rel="stylesheet" href="workspace/workspace.css">\n'
            block += '<script type="module" src="workspace/main.mjs"></script>\n'
        target.write_text(html.replace("</head>", block + "</head>", 1),
                          encoding="utf-8")
        print(f"  injected {page}.html")
    return True


def copy_upstream() -> bool:
    """Replace fork/ with a pristine copy of upstream/."""
    if not (UPSTREAM / "manifest.json").is_file():
        print(f"error: {UPSTREAM / 'manifest.json'} not found", file=sys.stderr)
        return False
    if FORK.exists():
        shutil.rmtree(FORK)
    shutil.copytree(UPSTREAM, FORK, ignore=shutil.ignore_patterns(".DS_Store"))
    return True


def one(pattern: str) -> Path:
    matches = sorted(FORK.glob(pattern))
    if len(matches) != 1:
        raise ValueError(f"Curius bundle changed: expected one {pattern}, found {len(matches)}")
    return matches[0]


def main() -> int:
    revert = "--revert" in sys.argv

    if not copy_upstream():
        return 1
    if not revert:
        recolor = HERE / "recolor.py"
        if not recolor.exists():
            print(f"error: {recolor} not found", file=sys.stderr)
            return 1
        result = subprocess.run([sys.executable, str(recolor)])
        if result.returncode != 0:
            return result.returncode
        try:
            for pattern in NEWTAB_TOKENIZED:
                bundle = one(pattern)
                source = bundle.read_text(encoding="utf-8")
                if pattern.startswith("chunks/newtab-"):
                    source = patch_newtab(source)
                bundle.write_text(tokenize_newtab(source), encoding="utf-8")
            css = one("assets/newtab-*.css")
            css.write_text(tokenize_css(css.read_text(encoding="utf-8")), encoding="utf-8")
        except (OSError, ValueError) as error:
            print(f"error: {error}", file=sys.stderr)
            return 1
        print()

    if not inject(revert):
        return 1

    print()
    if revert:
        print("Reverted to stock. Reload the extension.")
    else:
        print("Built. Load ./fork via chrome://extensions -> Load unpacked,")
        print("or hit reload on the card if it is already loaded.")

    if not revert and "--no-check" not in sys.argv:
        print()
        check_upstream()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
