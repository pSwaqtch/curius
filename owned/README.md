# Owned Curius archive

An independent, offline reading workspace over an owned SQLite database. It uses
our existing workspace components and no upstream compiled UI or runtime service.
Python 3.11+ and a browser are sufficient; REA is investigation tooling, not an
application dependency.

From the repository root:

```sh
mkdir -p research/local
python3 -m owned fetch raffi-hotter --output research/local/bookshelf.json
python3 -m owned import research/local/bookshelf.json
python3 -m owned serve
```

Open `http://127.0.0.1:8765`. Use your actual Curius handle to export your bookshelf.
The sample handle above is a public profile used for verification, not your
account. The checked-in repository contains no exported user data or JWT.

The fetch command issues tRPC GET queries only: `user.getByHandle`, then
`bookmark.listByHandle` in 100-row pages, once unfiltered and once with
`filter: "toRead"`, because the unfiltered listing leaves to-read bookmarks out.
Each pass reads up to 100 pages by default; use `--max-pages N` to adjust the bound. It maps each row to the snapshot's link
fields and keeps the raw tRPC bookmark (tags, notes, highlights, unknown fields)
under `upstream`. It refuses duplicate
IDs across pages or malformed responses and does not follow redirects. Set
`CURIUS_JWT` in the process environment if an authenticated capture is necessary;
authenticated export completeness is currently unverified. Never commit a token
or snapshot. Existing explorer credentials are not read automatically.

The workspace has Pages, Notes, Favorites, To Read, literal local search, pagination,
tab-local todos, a lazy bookshelf, profile selection, and a light/dark preference
synchronized across tabs. The right column stays reserved while hidden. Recent
saves work for imported explicit follow relationships and histories; the initial
owner-only exporter deliberately leaves them unexported.

The API is read-only. Saving, changing favorites or queues, annotations, trails,
groups, notifications, auth, and social writes still belong to the original
extension/app. This stage preserves access to their captured values; it does not
replace those operations. Continue using the existing extension throughout the
migration. See [migration status](../docs/research/README.md).

```sh
python3 -m owned export --output research/local/backup.json
python3 -m owned --db owned/data/another.sqlite3 import research/local/backup.json
python3 -m owned --db owned/data/another.sqlite3 serve --port 8766
```

Backup paths must not already exist. Exports publish complete files atomically
with private permissions. Imports validate before activating; errors leave the
old archive usable. Importing the same envelope again is a no-op. A novel envelope
replaces the active view and retains the previous snapshot in the database.

This is a loopback-only personal tool, not a deployable multi-user server.
There is no HTTP import route or mutation proxy. The source has no external Python
dependencies. [Architecture and limits](ADR.md) explain the boundary.

Routes (the `/trpc` procedures answer as Curius's do for the inputs the shared
workspace clients send):

| Route | Result |
| --- | --- |
| `GET /api/health` | Local service mode and status |
| `GET /api/archive` | Owner, capture time, coverage |
| `GET /api/archive/export` | Lossless versioned snapshot |
| `GET /api/users/all` | Captured profiles only |
| `GET /trpc/bookmark.listByHandle` | `{ userId, page?, limit? ≤ 100 (default 50), filter?: favorites/toRead/notes, query? }` → `{ bookmarks }` |
| `GET /trpc/user.getFollowingActivity` | `{ userId, limit? ≤ 50 }` → newest captured saves by explicitly followed users |

Errors on `/trpc` use tRPC's error envelope with `data.httpStatus`. Batched calls,
`topicSlug` and other procedures are refused explicitly. Links captured before the
tRPC exporter are presented as bookmarks; captured tRPC bookmarks are returned
as-is. As on Curius, the unfiltered listing leaves out to-read bookmarks; the
`toRead` filter returns them.

An empty page terminates local pagination. Unknown input fields fail explicitly.
Local search matches literal text in title, URL, and snippet; it differs from
upstream passage search. Empty databases, absent users, invalid input, unavailable
databases, and request failures surface errors. Host/origin checks and CSP constrain
browser access; they are not multi-user authentication.

Verification:

```sh
python3 -m unittest discover -s owned -p 'test_*.py'
PLAYWRIGHT_BROWSERS_PATH="$PWD/.tools/browsers" CURIUS_PLAYWRIGHT_MODULE=/tmp/curius-ui-verification/node_modules/playwright/index.mjs node --test owned/web/app.browser.test.mjs
```

Browser tooling setup is in [REA setup](../docs/research/rea-setup.md). Tests use
isolated fixture data. See the research ledger for separately recorded live-source
export/import and real browser → API → SQLite verification.
