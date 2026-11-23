# ADR: Extend the original Curius new tab with isolated panels

## Context

The requested interface preserves Curius while adding a left todo list, ten
recent links, and a pinned right bookshelf. This repository has the distributed
extension bundle and pristine copies, rather than Curius's original React source.
Rebuilding the whole application would duplicate existing behavior and auth.

## Decision

Keep the native React application. Apply three guarded bundle replacements:
increase its collapsed recent-link limit, expose the current user through DOM
attributes, and give its recent row a definite width for responsive columns.
Replace the row's fixed half-widths with percentages. Always rebuild from the
pristine bundle; reject changed anchors instead of silently skipping them.

Implement the panels as separate browser modules. Observe the user attributes
without accessing React internals. Inject the bookshelf's read client, use only
GET requests, paginate server-side, cancel superseded requests, and surface
errors with a retry action. Pages and Notes use the saved-links endpoint;
Favorites and To Read use its server filters. Notes selects the current user's
annotations from loaded pages instead of eagerly crawling an entire library.

Keep todo state in the panel's closure. Tasks are UI-only and reset on reload;
the interface states this behavior. No persistence or backend is introduced.

## Consequences

The center retains the original Curius components, and new UI can be edited
without modifying minified application logic. The extension build remains
Python-only; runtime panels have no package dependencies. Source JavaScript is
checked through strict TypeScript/JSDoc contracts, with separate API/model,
build, and browser behavior tests.

Upstream bundle changes require re-deriving a small set of anchors. Desktop
panels stay visible beside the center; narrow screens stack them expanded.
Browser fixtures establish UI behavior but do not establish live login or API
availability. Stock JavaScript and HTML can be restored through `--revert`.

[REA](https://github.com/morluto/rea) was reviewed as a reverse-engineering option.
Its module-analysis tooling is relevant to opaque JavaScript applications, but
the available bundle and local parser were sufficient for these targeted
changes. No REA installation or global agent configuration change was needed.
