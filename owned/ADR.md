# ADR: Own immutable archives before replacing upstream mutations
## Context

The existing extension contains opaque compiled Curius code plus our authored
workspace components. Existing users need that functionality throughout migration.
HTTP probes establish observable contracts but cannot reveal transactions,
authorization internals, deployment topology, or search implementation. A global
link ID has distinct saved timestamps, flags, and annotations in each user's shelf.

## Decision

Add an independent frontend and Python/SQLite archive alongside the extension.
The owned frontend imports only our workspace source modules. It loads no upstream
bundle, script, API, image, or font. Existing extension and explorer behavior is
preserved by leaving their source and runtime wiring unchanged.

Capture a versioned, lossless JSON envelope with explicit coverage; preserve unknown
fields and nested annotation structures. Index records by snapshot, owner, and
link ID. Store the original JSON and derived read indexes in one transaction.
Activate only after validation and index writes succeed. Known-payload retries
are no-ops, including replays of an older snapshot; they cannot roll active state
backward. New captures replace the active view while retaining previous snapshots.
WAL read transactions pin a single snapshot per archive operation.

Export only one public owner's profile and shelf in the initial exporter. Do not
derive follow edges from a latest-save feed; it omits followed people with no
returned save. Imported envelopes can represent explicitly supplied relationships
and multiple shelves; that support is not a claim that the exporter captures them.

Expose a declared GET-only compatibility subset on loopback. Reject unrecognized
hosts and foreign origins; serve static assets from a fixed allowlist; emit no
CORS permission. Backups publish completed private files without replacing an
existing destination. Real account tokens are optional exporter environment inputs,
never frontend state or database authentication credentials.

## Consequences

This is a working local archival stage, not a production social-service cutover.
There is no multi-user authentication or owned mutation API yet. No upstream
feature is removed to make this stage appear complete. The original extension
remains the full-feature client while its responsibilities migrate individually.

SQLite has a single-writer boundary; every retained snapshot also duplicates raw
and indexed data. `groupLinks` currently returns the complete captured histories,
and literal search scans a user's shelf. At substantially larger imports these
memory, disk, and scan costs become the first constraints. There is no measured
load ceiling. Do not expose this stdlib HTTP service to a network or place several
instances over shared SQLite storage. A hosted multi-user service requires an
authenticated API, bounded feed queries, Postgres transactions, migrations,
pagination/version contracts, and indexed search before cutover.

Page-number exports are sequential observations of a changing upstream dataset.
An empty page proves termination within this run; it cannot prove a point-in-time
snapshot or capture hidden/private data. Repeated IDs abort instead of silently
dropping records. Page caps produce explicit partial coverage.

Local search is a literal title/URL/snippet filter; it does not claim parity with
the upstream Fuse/passage-search overlay. Notes reuse the existing authored
current-user annotation selection. Raw metadata remains available in exports even
where the current UI does not render it. Todos intentionally remain tab-local.

The envelope and raw-data preservation make storage and frontend replacement
reversible. A future owned write model should keep upstream IDs as provenance,
use independent identities, explicit value assignments, idempotency keys, and
atomic annotation/mention writes. Server internals remain unknown until there is
evidence; those choices will be our architecture, not a claimed reconstruction.
