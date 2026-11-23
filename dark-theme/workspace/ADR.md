# ADR: Extend the original Curius new tab with isolated panels

## Context

The requested interface preserves Curius while adding a left todo list, recent
links, and an on-demand right bookshelf. This repository has the distributed
extension bundle and pristine copies, rather than Curius's original React source.
Rebuilding the whole application would duplicate existing behavior and auth.

## Decision

Keep the native React application, including its header, main search, highlights,
and read-later UI. Guard the original recent-limit, user-marker, and row-width
patches. Replace the native one-save-per-person component with a narrow DOM
mount point for the workspace's recent-save list. Always rebuild from the
pristine bundle; reject changed anchors instead of silently skipping them.

Implement the panels as separate browser modules. Observe the user attributes
without accessing React internals. Inject the bookshelf's read client, use only
GET requests, paginate server-side, cancel superseded requests, and surface
errors with a retry action. Pages and Notes use the saved-links endpoint;
Favorites and To Read use its server filters. Notes selects the current user's
annotations from loaded pages instead of eagerly crawling an entire library.
Match the actual profile page's compact bookmark rows and tab styling. Include
server-side bookshelf search with a short debounce and cancellation of stale
requests.

For Recents, fetch `users/:uid/followingLinks` and authenticated `groupLinks` in
parallel. Merge saves by person and link ID, retain the latest save from every
person, and order by saved date. History entries must belong to a person in the
latest followed-user result. A public API comparison found unrelated people in
`groupLinks`; the undocumented `user` query parameter did not reliably scope it.
The workspace therefore does not use that parameter or trust group membership
without checking it. A failed history read surfaces a notice while preserving
the latest saves. A failed scope read fails the feed, rather than displaying
unrelated public content.

Show five rows in the viewport, buffer the next rows, and append further fetched
saves in increments of five as the user scrolls. Observe the first five rows to
keep the height correct when titles wrap or the viewport changes. Appending
preserves existing DOM nodes and keyboard focus. There is no date cutoff.
History is limited to what these endpoints
return; avoid a request for every followed person's full bookshelf.

Keep todo state in the panel's closure. Tasks are UI-only and reset on reload;
the interface states this behavior. No persistence or backend is introduced.

## Consequences

The center retains its surrounding original Curius components, and the new
feed and panels can be edited without modifying their minified logic. The extension build remains
Python-only; runtime panels have no package dependencies. Source JavaScript is
checked through strict TypeScript/JSDoc contracts, with separate API/model,
build, and browser behavior tests.

Upstream bundle changes require re-deriving a small set of anchors. Desktop
panels occupy equal-width columns beside the fixed center; the bookshelf is
hidden until requested. Narrow screens stack the visible panels.
Browser fixtures establish UI behavior but do not establish live login or API
availability. Stock JavaScript and HTML can be restored through `--revert`.

[REA](https://github.com/morluto/rea) was reviewed as a reverse-engineering option.
Its module-analysis tooling is relevant to opaque JavaScript applications, but
the available bundle and local parser were sufficient for these targeted
changes. No REA installation or global agent configuration change was needed.
