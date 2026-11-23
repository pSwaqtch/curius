# ADR: Preserve bookshelf navigation while supporting inline disclosure

## Context

The top-right My bookshelf link must retain native single-click navigation and
open the inline bookshelf on double-click. The panel starts hidden, and the
center must stay fixed between equal-width side columns. Browsers dispatch the
first click before they know whether a second click will follow.

## Decision

Intercept plain primary pointer clicks on the native link at the workspace
boundary. Defer the native anchor action for 500 ms. A second click cancels that
action and reveals the inline panel. Replay the original anchor instead of
duplicating its destination or target behavior. Modified clicks and keyboard
Enter remain native; Alt+Enter provides keyboard access to inline disclosure.

Keep disclosure state local to the tab. Load the bookshelf on first open and
preserve its state across subsequent closes. Clear account-specific content if
the native user changes. Close through the panel button or Escape, restoring
focus to the original link. Cancel pending navigation when leaving the page.

Use equal fractional side columns around the native center. Hide the panel
without removing its grid column, so disclosure cannot shift the center.

## Consequences

Plain single-click navigation has a short delay, which is necessary to
distinguish it from a double-click. The native link, modified-click behavior,
and destination remain available. The right-hand space is intentionally empty
while hidden on desktop. Narrow screens keep the existing stacked layout.
No preference storage, new native bundle anchor, or remote write is introduced.
