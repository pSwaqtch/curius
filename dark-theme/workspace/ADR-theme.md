# ADR: Switch new-tab themes through a shared CSS palette

## Context

The original native bundle contains light-theme colors and is recolored during
the build. The native UI and workspace panels must switch between light and
dark without reloading, losing tab-local todos, or recreating the React app.

## Decision

Keep the existing recolor step and transform presentation declarations, native
palette tokens, and inline style properties into semantic CSS references during
the new-tab build. Preserve the library's raw color tables used in calculations.
Apply the same tokens to workspace CSS. Define the light overrides in theme.css
and select them through a document attribute.

Insert a guarded mount point immediately after the native notification bell.
Render a sun/moon button there and keep it independent of native React state.
Persist the absolute selection in Chrome local extension storage. Serialize
writes so rapid toggles retain the last selection. Subscribe to storage changes
for synchronization across tabs, while ignoring stale intermediate local writes.

Use dark as the default. A failed preference read or write surfaces a visible
message while allowing in-memory theme switching. Keep the existing popup and
settings themes outside this new-tab control.

## Consequences

Theme changes do not navigate, remount the native app, or reset todos and search.
The new-tab build has no additional runtime or package dependencies. Tokenizer
tests protect color-table calculations and repeatability; browser tests check
native and panel colors, icon placement, persistence, and storage failures.

New upstream colors may require extending the semantic mapping. Brand colors,
identity colors, and dark ink on highlights remain deliberate literal colors.
