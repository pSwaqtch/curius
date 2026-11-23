# Extension contracts and preservation boundary

Investigation date: 2026-11-23. Target: this repository's distributed Curius
extension, manifest version `0.2.8.45`, and separately authored workspace.
This report records **static client observations**. No authenticated mutation,
server source inspection, or runtime execution was performed for these findings.
REA's workflow informed the investigation; the source locations below are direct
byte inspections, not invented REA Evidence IDs or observed network requests.

## Artifact identity

Offsets are zero-based UTF-8 **byte** offsets into the exact files below; ranges
are half-open. They are reproducible with `Path(path).read_bytes()[start:end]`.
Minified symbol names are not stable identities across versions.

| Source | Bytes | SHA-256 |
| --- | ---: | --- |
| `dark-theme/newtab.js.orig` | 974228 | `d5edf3bd12fd7d16a3d2173ffc1b49c8b522ea3d4dba9eb3f9f4c1184d39e5b5` |
| `dark-theme/extension.js.orig` | 821430 | `480285add2b36f983c2d90640ead3a60edde7bdd8d6f4dc80a457b9a85d0bc49` |
| `dark-theme/fork/service_worker.js` | 226662 | `6bce6da589edfaa644b4e4264325231d26aa3d14ed3ec49fd9c063bd51def16f` |
| `dark-theme/fork/dist/helper.js` | 1863989 | `f2a438cb9949122515d7f5c6b1a841085e3005c52a10ff7cabb6a934bbb52316` |

## Request construction observed in shipped clients

The service worker creates an Axios fetch-adapter client with base URL
`https://curius.app`, a 3000 ms timeout, and an interceptor adding
`Authorization: Bearer <jwt>` when a token exists (bytes 35683–36120).
Its request wrapper returns `response.data`; HTTP response failures become
`Error(response.data.error)` and request failures become
`Error("No response received from server")`. These are client error mappings,
not a complete server error vocabulary.

A different fetch wrapper in `newtab.js.orig` bytes 101700–102280 prefixes
`/api/`, includes credentials, sets JSON headers, and serializes non-GET bodies.
For non-2xx responses it returns parsed error JSON rather than throwing.
An independent client should unify its own error contract and preserve HTTP
status information rather than copying this inconsistency.

The service worker's link wrapper cluster at bytes 96030–97900 and route table at
36100–36860 establish these **request candidates**:

| Operation | Method/path under `/api` | JSON body constructed by client | Evidence |
| --- | --- | --- | --- |
| Save new URL | `POST /links` | `{link:{link,title,snippet,doc,classify},highlight}`; optional properties may be omitted by JSON serialization | Worker 96030–96260 |
| Lookup own saved URL | `POST /links/url` | `{url}` | Worker 96240–96340 |
| Lookup network URL | `POST /links/url/network` | `{url}` | Worker 96320–96440 |
| Remove own save | `DELETE /links/:id` | None | Worker 96430–96520 |
| Rename | `POST /links/:id/title` | `{title}` | Worker 96500–96610 |
| Set favorite | `POST /links/:id/favorite` | `{favorite: boolean}` | Worker 96600–96710 |
| Set reading-queue state | `POST /links/:id` | `{toRead: boolean}` | Worker 96700–96810 |
| Add highlight | `POST /links/:id/highlights` | `{highlight}` | Worker 96800–96930 |
| Delete highlight | `DELETE /links/:id/highlights` | `{highlightText}` | Worker 96920–97050 |
| Replace mentions | `PUT /links/:id/mention` | `{toUids,comment,highlight,link}` | Worker 97040–97260 |
| Reply | `POST /comments` | `{commentId,replyText}` | Worker 97250–97420 |
| Delete comment | `DELETE /comments` | `{commentId}` | Worker 97410–97550 |
| Upsert link note | `PUT /links/:id/comment` | `{commentText}` | Worker action anchor `"upsertLinkComment"` near 225780 |
| Upsert highlight note | `PUT /links/:id/highlight/comment` | `{commentText,highlightId}` | Worker action anchor `"updateHighlight"` near 225520 |

Favorite and read-later buttons compute the next boolean in the client and send
that value (`extension.js.orig` bytes 816400–817050). The observed client protocol
is an explicit assignment, not a request asking the server to toggle. Server
idempotency and concurrency behavior remain unverified.

Topic wrappers in `extension.js.orig` bytes 566200–566850 construct:

| Operation | Method/path | Body |
| --- | --- | --- |
| Classify document | `POST /links/:id/classify` | `{doc}` |
| Add topic | `POST /links/:id/topics` | `{topic:{topic: name}}` at popup call site |
| Remove topic | `DELETE /links/:id/topics` | `{topic:{topic: name}}` at popup call site |
| Replace topics | `PUT /links/:id/topics` | `{topics}` |

Popup call sites at bytes 817400–818200 add/remove trail membership with
`POST`/`DELETE /links/:id/trails` and `{trailHash}`. Topic/trail suggestions load
`user/topics` and `trails/:uid` (`extension.js.orig` bytes 810200–810800).
Neither topic classification's algorithm nor topic creation behavior can be
proved from these client request builders.

## Important interaction semantics

**Opening the popup can save a URL.** In `extension.js.orig` bytes
814600–816200, the component first reads the active tab's stored saved-link
record. If missing, it requests page metadata and submits `POST /links` during
the mount effect. It initializes an optimistic record with empty annotation
arrays, then replaces it with the returned `link`. Non-PDF pages subsequently
submit the document to classification; `.pdf`/arXiv PDF handling skips that
classification and uses `"N/A"` when there is no usable snippet. This is a
client behavior, not evidence that a bookmark write always succeeds.

**Notes and mentions are separate writes.** Worker actions `"updateHighlight"`
and `"upsertLinkComment"` first await a note PUT, then await the mention PUT,
then refresh markings. A failure between them can leave only the note written.
The independent backend can choose one atomic local command; matching this
upstream partial-write behavior is not a product requirement.

**Highlight anchoring is richer than text and an integer.** Helper bytes
1803600–1805000 derive `rawHighlight`, `leftContext`, and `rightContext` from
selected DOM text. At 1810200–1811100 the helper sends these with
`highlightText`; at 1860000–1861000 it prefers raw-highlight anchoring and falls
back to matching display text for old records. PDF selection at 1851900–1852400
sends `{position: e.position, highlightText: e.content.text}`: `position` is
passed through from a PDF selection object. The API reference's numeric-only
`position` type is therefore too narrow for the observed client use.

The unsaved-page `"addHighlight"` worker branch passes `highlightText` and
`highlightPosition` at the top level to its new-link wrapper, while that wrapper
destructures a `highlight` property (worker 225050–225400 versus 96030–96260).
This is a static mismatch requiring a focused runtime test; do not implement it
as a desired contract or conclude that every first-save highlight is lost.

**Notification viewing has a write effect.** New-tab `notifications/update`
anchors at bytes 902437 and 902490 are PUT calls made when the notification menu
opens. Merely inspecting an authenticated menu may mark notifications read.

## Authentication and storage boundary

The worker's `w()` at bytes 222450–222800 reads the `jwt` cookie through its
Chrome cookie adapter, copies its value into extension auth storage, and calls
`GET /user`. The auth helper at 45550–45880 stores `jwt` in Chrome local storage
and an extension-document cookie; reads prefer the document cookie then local
storage. This observes token transport and bootstrap, not JWT verification,
expiry enforcement, issuer, revocation, or signing algorithm.

The new-tab auth hook (`newtab.js.orig` 540800–541360) imports the web cookie,
fetches `user`, and caches the user. Missing cookie plus `hasClickedLogin` maps
to a `"Permission missing"` UI state. Worker installation opens `/onboarding`
for a recognized user or `/extension-login` otherwise (223900–224350).
The popup/new-tab sources do not establish email or Google login implementation;
those API-reference entries require live website inspection.

## New-tab feature preservation checklist

This table inventories current responsibilities; it does not claim migration
completion or new runtime verification. Existing fixture tests cover many
workspace behaviors; the parent investigation records actual executed checks.

| Feature to retain | Current implementation and source anchor | Independence boundary |
| --- | --- | --- |
| Center search | Original `newtab.js.orig` 959500–961500: local Fuse search after 100 ms; remote `passageSearch?query=` after 300 ms; local candidate slice of four | Still depends on original bundle and remote passage search. Extension rendering treats local and remote results differently; preserve both intentionally |
| Bookmark preload and read later | Original 964600–968800: fetch `users/:uid/searchLinks`, cache first 1000 bookmarks, select first ten with `toRead`; desktop/mobile tile counts differ | Requires complete own-save records and queue state; cache is a client ceiling, not proof of API ceiling |
| Recent friend highlights | Original 964600–968000: `users/:uid/followingHighlights`, cached array, shows two excerpts on sufficiently wide screens | Depends on upstream endpoint and original renderer |
| Native header/profile/navigation | Original `Jr`/`qr` components and `newtab_layout.py`'s `THEME_ANCHOR` | Owned shell must preserve destinations, session states, notification access, and theme slot |
| Native hide/show preferences | Original 964650–968800, keys `hideFriends`, `hideBookmarks` in local Chrome storage | Preserve settings semantics or document an explicit migration |
| Five-row Recents with repeated people | `workspace/recents.mjs` `RECENT_PAGE_SIZE`, `sizeViewport`, `render`; `recents-api.mjs` `mergeRecentSaves` | Already independently authored; API adapter still remote |
| Followed-user scope and history degradation | `recents-api.mjs` `createRecentsClient`, `mergeRecentSaves` | Two requests: latest following links plus `groupLinks`; intersect person IDs; retain latest feed and show notice when history fails |
| Bookshelf Pages/Notes/Favorites/To Read | `workspace/bookshelf.mjs` `SEGMENTS`, `renderLinks`, `load`; `shelf-api.mjs` `loadPage` | Already authored independently. Notes filters current user's annotations from loaded pages; there is no complete-annotation guarantee |
| Bookshelf server query and pagination | `bookshelf.mjs` `SEARCH_DEBOUNCE_MS`, `resetResults`; `shelf-api.mjs` query flags | Cancel superseded reads, deduplicate by link ID, reset on segment/query/user changes; empty page ends pagination |
| Hidden bookshelf gesture | `bookshelf-toggle.mjs` `SINGLE_CLICK_DELAY_MS`, `setOpen`, delegated listeners | Single pointer click delays native action 500 ms; double-click/Alt+Enter opens; Escape/close hides; modified clicks and keyboard Enter preserve native navigation |
| Stable responsive columns | `workspace/workspace.css`; `newtab_layout.py` `ROOT_REPLACEMENT`, `RECENT_SLOT` | Center remains centered with equal reserved side columns; mobile panels stack |
| Todos | `workspace/todos.mjs` `createTodos` | Tab-local add/complete/reopen/delete; 240-character input maximum. Persistence would be a new product decision |
| Theme and cross-tab preference | `theme-store.mjs` `THEME_STORAGE_KEY`; `theme-toggle.mjs` | Dark default; local Chrome `curiusTheme`, light/dark tokens, storage subscription, surfaced failures |
| Keyboard/accessibility/error states | `bookshelf.mjs`, `bookshelf-toggle.mjs`, `recents.mjs`, browser tests | Preserve tab arrows/Home/End, focus return, status announcements, independent scrolling and retry actions |
| Popup save/edit workflow | `extension.js.orig` 814600–818200 | Still original bundle; auto-save, rename, favorite, read later, note, topics, trails and unsave must remain available during migration |
| In-page highlights and network annotations | `fork/dist/helper.js`; worker `updatePageMarkings` / `updateOtherHighlights` | Still original; depends on DOM/PDF anchoring, current-user identity, network lookup and refresh messaging |
| Keyboard/context-menu saves | Worker `"save-link"`, `"curiusSave"` anchors; manifest `commands` | Still original; save hotkey and selection menu are separate from new-tab ownership |
| New-tab enable setting | `options.js.orig` 158650–159200; new-tab 970450–970850 | Sync `defaultnewtab` flag; when true, original new tab redirects to Chrome's local new-tab URL |

## Observations versus inferred internals

| Claim | What the inspected client establishes | What stays unknown |
| --- | --- | --- |
| Own-save versus shared link | User-local booleans and annotations appear alongside link IDs; network lookup has a different endpoint | Actual SQL tables, uniqueness constraints, transaction boundaries, cross-user title ownership |
| Canonical URL lookup | Client sends raw URL to a lookup endpoint | Canonicalization rules, redirects, tracking-parameter removal, alias storage |
| Search implementation | A bundled local Fuse instance and a remote route named `passageSearch` | Remote engine, ranking algorithm, indexing freshness, semantic versus lexical behavior |
| Classification | Client submits extracted document and consumes `suggestions` | Model/provider, prompt, training data, deterministic or retry behavior |
| Follows and feeds | Client requests following/highlight feeds and uses user IDs | Complete follow visibility, privacy rules, feed query internals or hard server limits |
| Error policy | Two inconsistent client wrappers and UI strings | Complete response status/body contract, authorization matrix, rate limits |

## Next verification targets

1. Capture public profile/bookshelf/search requests and compare response shape,
   pagination end conditions and filters with these static candidates.
2. Verify authenticated own-save exports without changing remote records; preserve
   original payloads as migration evidence and treat imported IDs as external IDs.
3. Exercise save/unsave, explicit flag assignment, notes, topic replacement and
   annotations against an isolated owned backend before changing extension routing.
4. Use a designated test record to verify upstream mutations only when a runtime
   comparison is necessary; notification-menu and popup-open side effects matter.
5. Verify PDF highlight `position` shapes and the first-save-highlight mismatch.
6. Inspect website login/search/trails/groups separately. Extension route strings
   and the existing API reference cannot establish the full website contract.
