# Curius investigation and migration ledger

Date: 2026-11-23. Status: **first owned archival slice implemented; full product
migration remains in progress**. The original extension stays usable. No production
backend cutover or upstream account-data mutation was performed.

## Evidence rules

| Label | What it establishes | What it cannot establish |
| --- | --- | --- |
| HTTP observation | Exact status, payload shape, and behavior for recorded requests | Server source, transaction boundaries, universal endpoint behavior |
| Browser observation | Declared action, visible state, and captured network activity in one run | Complete causality, all timing paths, authenticated behavior without a session |
| Client static fact | Syntax, request construction, storage use, and candidate control flow in the exact hashed artifact | Runtime reachability, server acceptance, database or ranking implementation |
| Shipped documentation | What the distributed app claims its API does | Current enforcement or correctness of server internals |
| External research | A useful hypothesis from a named source and version | Verification against this deployed version |
| Owned design | Our implementation and tested contract | An assertion that Curius uses the same architecture |

Use [evidence-index.json](../../research/evidence-index.json) for REA record IDs,
artifact/bundle hashes, limitations, and scenario inputs. Complete raw evidence
stays in ignored `research/local/`; no evidence identifier is invented for an
ordinary shell or HTTP observation.

## Verified findings and implementation consequences

| Finding | Evidence | Consequence |
| --- | --- | --- |
| Public bookshelf pages 0/1/2 return 30 distinct records each; high page is empty | [HTTP P06–P09](live-api.md) | Export to explicit page bound or terminal empty response; abort repeated IDs |
| Unset `toRead` is null in recorded shelf rows | [HTTP P06](live-api.md) | Preserve null; index only literal true as a positive flag |
| Bookmark flags and saved dates are per shelf, not safely global by link ID | [HTTP shapes](live-api.md), [client contracts](extension-contracts.md) | Composite snapshot/user/link index, raw per-owner records |
| Favorite/read-later controls issue explicit flag-filtered GETs | REA public filter scenario; [website source](website-contracts.md) | Compatible bookshelf query surface; no need to infer a toggle endpoint |
| `followingUsers` has 163 entries while `followingLinks` has 149 users in the probe | [HTTP P05/P13](live-api.md) | Latest-save feed is not the complete relationship export |
| `groupLinks?user=raffi-hotter` and default response hashes match, with unrelated users present | [HTTP P04/P14](live-api.md) | Preserve existing intersection behavior; no graph edges inferred from groups |
| Missing auth returned 400 for `/user` and `/links/:id` | [HTTP P15/P16](live-api.md) | Avoid assumptions that every auth failure is 401/403 |
| Typing profile search triggers global `passageSearch`, with separate owner/network result sections | REA public filter/search capture; [source](website-contracts.md) | Local literal search is an intentional partial capability, not claimed parity |
| Popup opening auto-saves an unsaved page; notifications viewing marks read | [static extension traces](extension-contracts.md) | Avoid these UI entry points for nonmutating research |
| Notes/mentions use separate writes; PDF positions can be geometry objects | [static extension traces](extension-contracts.md) | Preserve raw annotations; future owned writes need explicit atomic contracts |
| Live website contains embedded API Markdown and a `/docs` route | [hashed website traces](website-contracts.md) | Attribute Typesense/ML descriptions as documentation claims |

REA's controlled public scenario completed Favorites, To Read, and search actions.
It recorded HTTP 200 responses for both filter variants and
`/api/passageSearch?query=Opinion`. The final overlay contains “Raffi's Links” and
“From Curius” sections. Two additional GET steps were declared probes, not UI
actions. Receipt sequence alone does not prove request causality.

## Ownership and feature preservation

| Capability | Existing patched extension | Owned implementation | Remaining gap |
| --- | --- | --- | --- |
| Pages, favorite and read-later views | Preserved | Local indexed 30-row pages | Authenticated/private shelf completeness |
| Comments/highlights/topics and raw metadata | Preserved | Lossless import/export; current-owner Notes rendering | Dedicated detail endpoint capture, full thread rendering and writes |
| Search | Preserved | Literal title/URL/snippet search with pagination/retry | Fuse parity, global passage/semantic results and ranking |
| Todos | Preserved | Same authored tab-local component | Persistence intentionally outside current behavior |
| Light/dark theme | Preserved, Chrome local storage | Local browser preference and cross-tab events | Separate stores by runtime, intentionally no account sync |
| Hidden bookshelf and reserved layout | Preserved | Lazy panel; keyboard tabs, Escape and close | Owned toggle uses a button; native extension gesture stays unchanged |
| Five-row Recents and multiple saves/person | Preserved | Shared renderer/client over captured explicit relations/history | Initial exporter does not migrate relationships or friend shelves |
| Random highlights/read queue actions | Preserved | Captured queue values only | Owned action implementation and highlight selection parity |
| Save/unsave/rename/rate/classify | Preserved | Not implemented | Owned mutations, authorization, retry contracts, metadata jobs |
| Highlight anchoring and PDF overlays | Preserved | Payload preservation only | Owned content script, anchoring behavior and PDF geometry fixtures |
| Follow/social graph/discovery | Preserved; explorer also retained | Explicit imported graph reads supported | Complete relationship export, follows, ranking and discovery |
| Trails/groups/mentions/replies/notifications | Preserved | Unknown raw fields remain in snapshots | Dedicated import contracts and owned functionality |
| Google/email auth, sessions, settings | Preserved | Loopback-only personal archive | Independent identity/session design and multi-user authorization |
| Independent frontend/backend runtime | Upstream still required | Owned web source + SQLite + Python HTTP; no upstream requests | Full product cutover blocked on remaining rows |

The detailed [extension feature inventory](extension-contracts.md) records native
shortcuts, settings, and URL behaviors. No compiled original frontend was copied
into the new application. It imports only our previously authored workspace
modules. The shared model change is a type-only correction for nullable flags.

## Migration and validation performed

The read-only exporter, versioned envelope, transactional SQLite importer,
compatibility read API, owned reading workspace, atomic backups, and error paths
are implemented. Run them using [owned/README.md](../../owned/README.md).

One bounded public migration captured **90 bookmarks, 51 highlights, and 2
comments**, then verified exact JSON equality after import and re-export. The
source was `raffi-hotter` (uid 30), not the user's authenticated account.
`coverage.bookshelf.complete=false` explicitly records the three-page bound.
Annotation preservation covers the records actually returned by the shelf API;
it is not proof that dedicated detail endpoints contain nothing more.

Validation recorded for this stage:

| Check | Result |
| --- | --- |
| Owned Python behavior tests | 40 passing, including HTTP boundary, archive isolation, failure-safe exports and transport errors |
| Owned browser fixture tests | 7 passing; desktop/mobile, filters/notes/search/pagination, profiles, lazy panel, todos, theme, retry and empty/error states |
| Owned and shared JSDoc TypeScript | Strict checks pass |
| Existing extension Python tests | 9 passing |
| Existing workspace Node tests | 20 passing |
| Existing generated extension browser tests | 21 passing; no rebuild or bundle edits |
| Live public export/import/re-export | Exact raw JSON equality, 90 per-owner records |
| Real browser → owned HTTP → SQLite | All 10 declared actions completed; 9 API responses were 200; no page errors; only the loopback origin was requested |

The real-data integration record is
`ev_35b2f2122dd7c00049095ec00b1e942d9d60a812d9ffdcab5c70b2bfce245f29`.
It opens the imported bookshelf, changes Favorites and Notes, renders captured
annotations, and searches local pages. Browser cleanup confirmed termination of
the owned process. The capture still reports incomplete event-content coverage;
successful declared actions are not evidence that every possible event/body was
retained. Desktop/mobile fixture screenshots and a real-data screenshot were
visually inspected and remain local.

## Unknowns and next migration gates

| Question/gate | Status | Evidence needed |
| --- | --- | --- |
| Core public read payloads and filters | Partly answered | Add boundary/invalid-input cases and independent profiles before universal claims |
| Live website search and filter flow | Partly answered | Current controlled scenario plus source; search ranking/completeness remain unknown |
| Authenticated exports and ownership enforcement | Unverified | Operator-supplied test session and controlled owned records, without exposing JWTs |
| API mutation behavior and idempotency | Static candidates only | Recorded create/update/delete cycles on disposable records, including retries and authorization failures |
| Complete shelf annotations and relationships | Unverified | Compare shelf records with detail/highlight routes; verify explicit follow export shape and missing/inactive users |
| Server internals | Unknown | No server source or authorized server instrumentation exists here; do not infer schema/ORM/queues from DTOs |
| Existing text/PDF anchor semantics | Partial client traces | Browser fixtures across changed DOM, overlaps, multiple users, PDF pages, reload and resave |
| Production-owned service | Unimplemented | Auth, authorization, mutations, bounded feeds, indexes, jobs, backups and restore exercise before routing real users |
| Full frontend parity and extension replacement | Unimplemented | Component-by-component migration with the preservation matrix and scenario tests as cutover gates |

First resolve full export coverage and detail annotations; then implement owned
bookmark/flag/topic/note mutations with independent identities and retry safety.
Migrate content-script anchoring, social features, auth, and deployment behind
verified contracts. See [the archive ADR](../../owned/ADR.md) for the deliberate
single-machine storage boundary and reasons to defer a production cutover.

Initial candidate handles were invalid and a first profile wait selected multiple
timestamps. Those captures are retained as incomplete observations, not successful
profile tests. A stalled local browser locator was corrected and bounded before
the final integration replay. Captures may contain unfinished analytics requests;
their completeness fields remain authoritative even when declared product actions
succeed. No result here claims complete frontend or server reconstruction.
