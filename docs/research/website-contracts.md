# Website bundle contracts

Static analysis date: 2026-11-23. Target: the exact script URL observed by the
parent REA browser capture, downloaded with an HTTP GET:
`https://curius.app/dist/main.e1d1f34ce251cfd09ee3.js`.
The retained file is ignored `research/local/live-web/main.js`, 3,047,269 bytes,
SHA-256 `b5d4cf0b3ca44fb53ffbe31f59f75c96445b59896e1e62e72b84e45218114aa1`.

This report uses inert-source inspection, not execution or a server source tree.
Offsets below are **zero-based UTF-8 byte ranges**, with an exclusive end. They
are tied to this exact hash; minified names are only local reference aids. The
related [live HTTP findings](live-api.md) establish response behavior separately.

To inspect a cited range without executing the bundle:

```sh
python3 - <<'PY'
from pathlib import Path
data = Path('research/local/live-web/main.js').read_bytes()
print(data[2390080:2390460].decode())
PY
```

## Profile navigation and controls

| Byte range | Static client observation | Runtime question or implication |
| --- | --- | --- |
| 3003720–3004510 | An exact `/:userLink` route sets the profile and renders a bookshelf page; title uses the profile first name. | `https://curius.app/raffi-hotter` is the concrete public profile selected by the HTTP probe. Rendering and loaded state require browser evidence. |
| 3004510–3005160 | `/:userLink/overview` routes to a separate notes/overview component. | This is distinct from clicking Notes in the bookshelf. |
| 3005100–3005580 | `/:userLink/:topic` passes the topic route parameter into the bookshelf. | Topic filtering has a route-level entry as well as query construction. |
| 2390080–2390460 | Visible filter labels: **Pages**, **Notes**, **Favorites**, **To Read**. Click handlers assign view values `pages`, `notes`, `starred`, `toRead`. | Use the freshly observed rendered text to identify controls. A source label alone does not prove visibility. |
| 2396351–2396570 | The filter component `YF` renders a styled plain `div`, with passed event properties. No role, tab index, or test ID is added in this component. | Do not assume these filters are buttons or ARIA tabs when building a REA locator. Inspect actual DOM first. |
| 2391080–2391350 | Changing a view sets page number to zero. | A view change should begin a new page sequence. |
| 2391680–2391930 | Favorites adds `favorited=1`; To Read adds `toRead=1`; an optional topic adds `topicSlug`; the request path contains current profile ID and page number. | These are candidate GET requests; the HTTP probe independently confirmed these filters for user 30. |
| 2395780–2396260 | Previous and next are clickable `span` text; previous is hidden at page zero and next is hidden when the current array has fewer than 30 items. | Thirty is the client's pagination assumption. This does not establish atomic or uncapped server pagination. |
| 2363454–2364170 | The bookshelf Notes component keeps rows with nonempty highlights or comments, then renders their annotations. | It does not introduce a dedicated notes endpoint in this component. This source does not establish whether every nested annotation belongs to the profile owner. |

The control styles derive from styled-components. No stable application-owned
attribute was found in these bounded control definitions. Generated classes are
not an independent contract; rendered DOM and the REA capture should supply the
concrete locator for a scenario.

## Search has multiple paths

The input rendered by `TF` has the website placeholder **Search bookmarks on
Curius**; extension mode changes it to **What do you want to learn?**
(bytes 2386040–2386440). It renders recent links when focused without a query,
local matches under an owner's links label, and remote results under **From
Curius** (bytes 2386400–2387200).

The `WF` component fetches `users/<uid>/searchLinks`, retains its `links` array,
and supplies it to `TF` as `allLinks` (bytes 2389360–2390080). Within `TF`, a
100-millisecond timer builds a Fuse search over title, URL, and snippet, weights
title by 10, uses threshold 0.1, and keeps four local hits. A separate
300-millisecond timer requests the global `passageSearch?query=...` route
(bytes 2384946–2386040). The response helper filters out titles containing CJK
characters when the query lacks characters in the source's configured CJK range
(bytes 2384280–2384946). These are client rules, not evidence of semantic ranking
or a particular search engine.

The bookshelf component also contains a separate function that requests its
paged links path plus `query`, but the inspected `WF` render passes only
`allLinks`, `ownerName`, and `isSelf` into `TF`; it does not pass that function
through (bytes 2392280–2392710 and 2389950–2390080). The existence of the paged
query function therefore does not establish that typing into the visible search
input invokes it. The HTTP probe separately confirmed that the paged query
endpoint accepts a query and returns results. Browser evidence is needed to
measure the visible path, requests, stale-query behavior, and global results.

## Profile reads, auth, and recents

| Byte range | Static client observation | Limit |
| --- | --- | --- |
| 2994100–2994780 | The profile loader requests `users/<handle>` and stores response `user` as current profile; missing user selects a not-found state. | No evidence here of account authorization or server lookup internals. |
| 2084270–2084540 | Auth reader chooses the `jwt` cookie before localStorage; an Axios instance declares Curius base URL and a 3,000-millisecond timeout. | That timeout belongs to the declared Axios client; it cannot be assigned to every request path. |
| 2086924–2088160 | The main `ui` wrapper constructs `/api/` fetch URLs, serializes GET parameters, uses credentials `include`, and adds a Bearer header using the auth reader. | A header's construction does not prove token acceptance. The wrapper's fetch path does not inherit the Axios timeout merely because both clients exist. |
| 2281000–2281700 | Recents requests `users/<uid>/followingLinks`, consumes `users`, and can cache it in localStorage for extension mode. The website branch filters out the current user. | The source does not enumerate every followed person. HTTP evidence shows 149 latest-feed users versus 163 profile follow DTOs. |
| 2281700–2283000 | Friend rows are keyed by user ID; a collapsed view shows a bounded subset with an expansion action. | This supports a one-latest-link-per-person UI model; history aggregation in this repository is an added feature. |

## Shipped documentation is a separate evidence class

The bundle embeds API documentation as a string at bytes 2969641 onward and
routes an exact `/docs` page to its renderer at bytes 3001770–3001900. A copy
action writes the markdown string to the clipboard (bytes 2990920–2991240).
These are static route and render candidates; this pass did not navigate there.

The decoded markdown has 19,301 characters and SHA-256
`0291bd5d9338dda59c390a5be8fe34b5e10be6608b9a59dc9b88880973377819`.
It largely matches the existing repository API reference. The local reference
adds the groupLinks scope caveat, Stats/Wrapped material, and relocates Health.
This gives much of the reference a shipped-documentation source, but it does not
turn every documentation claim into an observed live response.

The only case-sensitive `Typesense` match in this exact bundle is prose in that
embedded documentation (byte 2985430). Bounded full-file searches found no
lowercase `typesense`, `TypeORM`, `typeorm`, `Prisma`, `prisma`, or `sequelize`
literal. Absence of these strings says nothing about a server process. The
Typesense statement is a **shipped documentation claim**, not proof obtained
from a running search server. The database engine, ORM, schema, background jobs,
and deployment topology remain unknown.

## Remaining browser checks

The parent REA scenario should verify the public profile's initial loaded state,
actual filter DOM, requests and visible rows after Favorites and To Read, Notes
filtering, and the search overlay. Static handler definitions do not prove a
click completed, requests were sent, a response was accepted, or a particular row
was displayed. Authentication and write flows remain separate open work.
