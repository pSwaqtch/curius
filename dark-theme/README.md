# dark-theme

Dark theme for the Curius Chrome extension (an unpacked fork) and for
curius.app (a Stylus userstyle).

The extension new-tab page keeps the original Curius interface in the center,
shows five recent-link rows at a time, and adds a todo panel on the left and an on-demand
bookshelf on the right. The bookshelf segments are Pages, Notes, Favorites, and
To Read. The bookshelf starts hidden. Double-click the top-right My bookshelf
link to show it here; a single click keeps its native destination, with a 500 ms
grace period to recognize a double-click. Modified clicks and keyboard Enter
retain native behavior. Alt+Enter opens the panel from the keyboard; Escape or
the close button hides it again. The panel fetches bookmarks when first opened
and retains its state for the life of the tab.

The center stays in the viewport's middle, with equal-width todo and bookshelf
columns. The right column remains reserved while its panel is hidden, so opening
or closing it does not move or resize the center. On narrow screens the visible
panels stack below the center.
On desktop the layout fits the viewport: Recents scrolls independently, keeping
the surrounding search, highlights, and read-later controls in place. Further
saves appear as you scroll, without a More button or an increase in page height.
The list also supports keyboard scrolling when focused.

The sun/moon button beside the notification bell toggles the entire new-tab page
between light and dark. It updates colors in place and preserves todo, search,
and panel state. The selected theme is saved in Chrome local extension storage
under `curiusTheme`, restored in new tabs, and synchronized with other open tabs.
The default is dark. Storage failures keep the selected theme usable for the
current tab and show an error. The popup and settings pages retain their existing
dark theme.

The bookshelf follows the user-page layout: compact sans-serif rows, inline
domains, saved dates, topic tags, highlight counts, search above the tabs, and
small selected-tab pills. Search uses Curius's paginated bookmark endpoint.

Recents shows five saves in its viewport, ordered by saved date, with a small
render buffer and further saves appended in groups of five as you scroll. Row
height changes are measured so long titles and responsive widths retain the
five-row cap. It has no today-only filter and can show
multiple saves by the same person. Curius's original `followingLinks` endpoint
returns only one latest save per followed person. The workspace combines those
results with the history returned by `groupLinks`, retaining only people in the
followed-user feed. This is bounded to two requests; it does not crawl every
person's bookshelf. Available history depends on Curius's response. If history
fails, the latest-save feed remains usable and the failure is shown.

Todos support adding, completing, reopening, and deleting tasks. They are UI-only:
tasks live in the current tab and reset when it is reloaded. No tasks are stored
or sent to a server.

The bookshelf uses the existing Curius session for read-only, paginated requests.
Notes shows the signed-in user's comments and highlights from the pages loaded;
use Load more to check older saved pages. Loading, empty, signed-out, and retry
states are included. This workspace modifies the extension new-tab page, not the
hosted curius.app website.

Install instructions are in the [root README](../README.md).

## Layout

    fork/                      the unpacked extension — load this in Chrome
    build.py                   recolor + inject; works on any OS
    recolor.py                 rewrites colors in the JS bundles
    apply.sh                   injects dark.css into the HTML pages
    dark.css                   CSS layer for stable class names
    curius-site-dark.user.css  the website userstyle
    *.js.orig / *.html.orig    pristine sources
    workspace/                 typed panels, recent feed, and responsive styles
    newtab_layout.py           guarded patches to the native new-tab bundle
    theme_tokens.py            presentation colors converted to CSS palette tokens
    tests/                     isolated browser fixture and behavior checks

Build with `python3 build.py` or `./apply.sh` on macOS/Linux. Both entry points
apply the theme, native layout patches, and panel assets. Generated files
(`fork/dist/*.js`, `fork/*.html`, `fork/workspace/`) are gitignored, so a fresh
clone must build before loading. Reload the extension at `chrome://extensions`,
then open a new tab. Use `python3 build.py --no-check` for an offline build.

`python3 build.py --revert` restores the original JavaScript and HTML, including
the original four-link limit. A later normal build restores the workspace.

`helper.js` is deliberately **not** themed. It is the content script injected
into every website you browse; its tooltips sit on other people's pages,
which are mostly light.

## Palette

Perceptual match to the light theme, not a mathematical inversion — identical
contrast ratios don't produce identical perceived weight on a dark ground.

| Role      | Value     | Note                                       |
|-----------|-----------|--------------------------------------------|
| ground    | `#1a1b1e` |                                            |
| surface   | `#212226` | cards, bars                                |
| raised    | `#25262b` | hover                                      |
| pressed   | `#2c2d33` | tags                                       |
| rule      | `#2c2d31` | separators; 1.25:1, above the strict match |
| primary   | `#e4e4e7` | not pure white — white blooms on dark      |
| secondary | `#b4b4bc` |                                            |
| muted     | `#8b8b93` | lifted; grey sinks into dark faster        |
| accent    | `#e6cf00` | was `#ffe600`; hue held, luminance dropped |

Highlights keep bright yellow with near-black ink, preserving the "marker"
reading rather than inverting it.

Site theme verified by measuring computed contrast for every text node on the
feed, bookshelf and profile pages, and inside the search overlay: 0 elements
below 3:1. Avatar initials are excluded — they sit on per-user identity
colours that are meant to stay coloured.

## Editing

**Colors in the extension** live in `recolor.py` (bundle substitutions) and
`dark.css` (Bootstrap and Material-UI class names). Run `build.py`, reload the
card.

Two traps when adding substitutions:

- Most styled-components use **real newlines**, but a few are inside JS string
  literals where the newlines are the two characters `\` and `n`. A pattern
  with the wrong kind silently doesn't match.
- `recolor.py` prints a WARN for every pattern that found nothing. Read them —
  that is the only signal a substitution has gone stale.

Anything MUI or Bootstrap is better fixed in `dark.css`: those class names are
stable, while emotion's are build hashes.

**Colors on the site** live in `curius-site-dark.user.css`. Bump `@version`
and push, or other devices keep the old style.

Stylus strips the `@-moz-document` wrapper. Chrome ignores that at-rule in a
plain `<style>` tag, so don't test the file by pasting it into DevTools.

## When Curius redeploys

The `css-*` selectors near the bottom of the userstyle are emotion class
hashes generated at build time. They **will** change. Everything above that
block matches on values Curius writes (inline styles, Bootstrap and `Mui*`
class names, SVG attributes) and should survive.

If a light patch appears after an update, regenerate the list from the
curius.app DevTools console:

    const light=new Set(), dark=new Set();
    const lum=c=>{const m=c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      return m? .299*+m[1]+.587*+m[2]+.114*+m[3] : null;};
    for(const s of document.styleSheets){try{for(const r of s.cssRules){
      if(!r.style||!r.selectorText||!/css-/.test(r.selectorText))continue;
      const bg=r.style.backgroundColor, c=r.style.color;
      if(bg&&lum(bg)>200) light.add(r.selectorText);
      if(c&&(c==='black'||lum(c)<90)) dark.add(r.selectorText);
    }}catch(e){}}
    console.log([...light].join(','), '\n\n', [...dark].join(','));

For the extension, a Curius release won't touch the fork (it doesn't
auto-update), but you also won't get their fixes until you re-fork.

## Staying current with upstream

The fork never auto-updates, so it drifts behind Curius silently. Every
build checks the Chrome Web Store and says which side is newer:

    fork is current with Curius 0.2.8.45

It degrades quietly when offline and never fails a build. Skip it with
`--no-check`.

### Re-forking a newer release

1. Install Curius from the Web Store, open a new tab so it fully unpacks
2. Copy its version folder over `fork/` — on macOS it lives under
   `~/Library/Application Support/Google/Chrome/<Profile>/Extensions/fbpnbdifockifjiimogdjndhpmmfgjkl/`
3. Delete `fork/_metadata/`, and the `"key"` and `"update_url"` entries from
   `fork/manifest.json` (keeping `key` would collide with the store copy)
4. Refresh the pristine sources (they must gain the `.orig` suffix, or the
   build silently rewrites the old bundles):

       for n in newtab extension options; do
         cp "fork/dist/$n.js" "$n.js.orig"
         cp "fork/$n.html"    "$n.html.orig"
       done
5. `python3 build.py`, then reload the card

Expect `recolor.py` to emit WARNs if Curius restructured their CSS — each
one is a substitution that no longer matches and needs re-deriving.

`newtab_layout.py` rejects an unknown bundle if its patch anchors change. Update
those anchors against the new original bundle and run the checks below before
loading a rebuilt extension.

## Verification

From `dark-theme/`:

```sh
python3 -m unittest test_newtab_layout.py test_theme_tokens.py
node --test workspace/*.test.mjs
```

Browser tests load the actual generated extension UI with isolated Chrome APIs
and fixture API responses. They exercise the five-row Recents viewport,
multiple saves per person, older dates, progressive scrolling, both panels, todos,
profile-style metadata, bookshelf search and segments, keyboard navigation, pagination, retries, login state,
and overflow at desktop, laptop, tablet, and phone widths. They do not access a
real account or verify live authentication.

Install browser/type-check tooling outside the repository if it is not already
available, then build and verify:

```sh
npm install --prefix /tmp/curius-ui-verification --no-audit --no-fund playwright@1.49.1 typescript@5.9.3
node /tmp/curius-ui-verification/node_modules/playwright/cli.js install chromium
python3 build.py --no-check
node /tmp/curius-ui-verification/node_modules/typescript/bin/tsc -p workspace/tsconfig.json
CURIUS_PLAYWRIGHT_MODULE=/tmp/curius-ui-verification/node_modules/playwright/index.mjs node --test tests/*.browser.test.mjs
```

Set `CURIUS_SCREENSHOT_PATH` and `CURIUS_MOBILE_SCREENSHOT_PATH` to save fixture
desktop and mobile screenshots. The public saved-links response fields were
also checked against a live profile; live account authentication remains
unverified. See
[the workspace architecture decision](workspace/ADR.md) for the bundle boundary.
`CURIUS_LIGHT_SCREENSHOT_PATH` saves the light-mode preview, and
`CURIUS_HIDDEN_SCREENSHOT_PATH` saves the default hidden-bookshelf view. The
[bookshelf gesture decision](workspace/ADR-bookshelf-toggle.md) and
[theme decision](workspace/ADR-theme.md) describe those interaction boundaries.

## Caution

The original Chrome-managed extension folder no longer exists, so the
`*.orig` files and `fork/`'s vendored assets are the only copies. Don't
delete them without a Web Store install to re-copy from.
