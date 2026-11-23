# Live Curius API observations

Observed 2026-11-23, 10:28–10:29 UTC. This report records credential-free HTTP GETs,
not server source analysis. The public profile `raffi-hotter` (user ID 30) was
selected from one `/api/groupLinks` response after three named candidates returned
404. No login, save, delete, notification-update, or other write request was made.

## Reproduction and evidence boundary

From the repository root:

```sh
python3 tools/probe_curius.py --handle raffi-hotter --output research/local/public-probe-next
```

The probe permits at most 20 API GETs plus one pinned external research document,
rejects redirects, uses a 20-second per-request timeout, limits each response to
12 MiB, sends no credentials, and stores original response bytes plus a JSON
ledger. It deliberately does not request `/users/all` or crawl following users.
The current run used 19 API GETs and one external GET. Its full response bytes,
status, timestamps, SHA-256 digests, and value-free shapes are retained under
ignored `research/local/public-probe-discovered/`. This is ordinary HTTP evidence;
it is not assigned a REA Evidence ID. Parent investigation records REA separately.

`Pnn` below identifies the numbered `.body` file and corresponding ledger entry.
Response data changes over time; reruns establish a new observation, rather than
validating equality with these captured bytes. Responses contain public profile
and annotation data and are intentionally excluded from version control.

## Verified request results

| Evidence | Request under `https://curius.app` | HTTP | Observed result |
| --- | --- | --- | --- |
| P01–P03 | `/api/users/amir-gamil`, `/api/users/anish`, `/api/users/amirgamil` | 404 | JSON `{error,code}`; named profile unavailable. |
| P04 | `/api/groupLinks` | 200 | `{users}`; 24 `{user,links}` groups. |
| P05 | `/api/users/raffi-hotter` | 200 | `{user}`; numeric ID 30, `followingUsers` array with 163 basic user DTOs. |
| P06–P08 | `/api/users/30/links?page=0`, `page=1`, `page=2` | 200 | `{userSaved}`; 30 rows each, no adjacent-page ID overlap. |
| P09 | `/api/users/30/links?page=99999` | 200 | `{userSaved:[]}`. |
| P10 | `/api/users/30/links?page=0&favorited=1` | 200 | 3 rows, each `favorite:true`. |
| P11 | `/api/users/30/links?page=0&toRead=1` | 200 | 30 rows, each `toRead:true`. |
| P12 | `/api/users/30/links?page=0&query=Opinion` | 200 | 8 rows; only 3 contain the case-insensitive literal in title, URL, or snippet. |
| P13 | `/api/users/30/followingLinks` | 200 | 149 entries, each a distinct user with one `link`. |
| P14 | `/api/groupLinks?user=raffi-hotter` | 200 | 24 groups; byte-identical to P04, including 5 user IDs absent from P13. |
| P15 | `/api/user` without Authorization | 400 | `{error:"Your request must include an Authorization header",code:"ERR_UNKNOWN"}`. |
| P16 | `/api/links/248081` without Authorization | 400 | Same error body as P15. |
| P17 | `/api/linkview/248081` without Authorization | 200 | `{link}` with metadata and `saveCount`; no `fullLink` key. |
| P18 | `/api/user/topics?uid=30` | 200 | `{topics}` array without authentication. |
| P19 | `/api/health` | 200 | `{status:"ok",timestamp}`. |

P06's 30 `createdDate` values were descending. Three 30-row pages and an empty
distant page support page-indexed reads for this sample. They do not establish
transactionally stable pagination, all profile sizes, or absence of a server cap.
No changes were made between requests intentionally; unrelated users could have
changed data during the capture.

## Data contracts that affect migration

The P06 shelf row keys were `id`, `link`, `title`, `favorite`, `snippet`, `toRead`,
`createdBy`, `createdDate`, `modifiedDate`, `lastCrawled`, `trails`, `comments`,
`mentions`, `topics`, `highlights`, and `userIds`. IDs were JSON numbers. The
30 page-zero `toRead` fields were all **null**; `favorite` fields were booleans.
All three favorite-filter results also had `toRead:null`. Unfiltered `toRead`
must therefore preserve null, rather than reject it under a boolean-only DTO.
P11 independently demonstrated the true value. This sample does not establish
whether false is also returned by every endpoint.

Captured highlight records have numeric `id`, `userId`, `linkId`, text under
`highlight`, `leftContext`, `rightContext`, `rawHighlight`, `createdDate`,
`comment_ids:[]`, and `comment:null`. Context fields are separate from any
position field. Captured comment records use `text`, include an embedded `user`,
have `parentId:null` for the sampled root comments, and include `replies:[]`.
Topic records include their own ID, `userId`, `topic`, `slug`, `public`, and dates.
These are sampled shapes, not exhaustive type definitions.

The P05 profile has `followingUsers` as basic DTO objects:
`{id,firstName,lastName,userLink,lastOnline}`. This is a stronger source for the
captured follow graph than the latest-link feed. P13 has 149 users against 163 in
P05; the latest-link feed cannot be treated as a complete following list. Whether
the difference reflects missing saves, privacy, limits, or another rule remains
unknown.

P17's public detail has `metadata` and `saveCount`, which were absent from P06's
first listing row. A listing import cannot claim complete article content or
network detail merely because it preserved every listing key. The `metadata`
object was observed; its construction, fetch scheduling, and storage are unknown.

## Behavioral implications and limits

`groupLinks?user=raffi-hotter` did not scope this sample to the latest followed-user
feed, and changing from no `user` query to that handle did not change the bytes.
This does not prove the parameter is universally ignored. The existing recents
client's explicit intersection is justified; an independent backend should use
its actual captured follow relationships and captured shelves instead of relying
on this ambiguous endpoint for ownership or access control.

`query=Opinion` matched five rows without that literal in their title, URL, or
snippet. Replacing remote search with only those three fields changes behavior.
The endpoint may use article contents, annotations, tokenization, or other logic;
the capture cannot choose between those explanations. A local substring search
must identify its smaller contract rather than claim search parity.

Missing authentication returned **400** for the two requests tested. Clients
must not infer valid authentication merely from the absence of a 401/403 status.
No invalid-token or expired-token case was tested. No claim about JWT verification
rules, cookie handling, authorization scope, or account ownership follows.

## Useful lead: Gloss research

P20 fetched the [pinned Gloss reverse-engineering notes](https://github.com/agucova/gloss/blob/2f64ffee7570a6a8f76220a6986ee63777b2d73a/docs/curius-reverse-engineering.md).
That author's target is an older Firefox extension, version 0.2.8.23. The notes
suggest investigating text/context anchoring, fuzzy reattachment, and PDF
highlighting as separate migration concerns. They provide route and messaging
leads, not verification for the current app. Their ID types and URL-lookup method
should be checked against this repository's current artifacts before reuse.
Speculation about real-time collaboration in that document remains speculation.

The exact live website script observed by the parent's browser capture was also
downloaded with a bounded GET:
`https://curius.app/dist/main.e1d1f34ce251cfd09ee3.js`, HTTP 200, 3,047,269 bytes,
SHA-256 `b5d4cf0b3ca44fb53ffbe31f59f75c96445b59896e1e62e72b84e45218114aa1`.
Its inert bytes are at ignored `research/local/live-web/main.js`. A fetched bundle
is a source artifact; it does not prove every code path ran in the browser.

## Remaining unknowns

Authenticated reads and all remote writes remain untested here. Save deduplication,
canonical URL rules, pagination under concurrent saves, privacy, authorization,
server search ranking, passage indexing, highlight anchoring, notifications,
trails, group membership, and account migration need separate evidence. The
server framework, schema, database engine, search engine, background jobs, and
deployment topology were not observed by these GETs.

## Response identities

| Evidence | Original body SHA-256 |
| --- | --- |
| P04 / P14 | `354f5073c897f3d49e12fc8eceee210b8a61dd43da8cee1f3d098e0212438d37` |
| P05 | `5e0062fe6d3781e35ccc0b171bed3ff2dcad236fc11118216b8490941bc8964e` |
| P06 | `5a3eb79762260a3a9a2004385b2960ccfa620aeb91466f4547c6e516cc580f15` |
| P07 | `afe6917a08038222d9cb0e6c1047cf2f67b000df65cdace0085ef6cc60fd6a1f` |
| P08 | `93aab796dbdfed7711c8aacfb5e049f6297385e45d8ecad59a16b0e232791252` |
| P09 | `1ce7546497d152e37f92b00160e56b5b8c1fe5b475fb97761896412d9df4dcdc` |
| P10 | `7326923051bc2fb2760718f9b067989d8ca82298ac40c696b8b6bb4b7a925abf` |
| P11 | `10368c28fb65c7cf14b7c9ab354324aa7db3705847c5c204162c02659154be27` |
| P12 | `03cf5e1295ca0267681d5edd0d9e7ce21d6827916039d8809c58632ad4b5749a` |
| P13 | `94ef939d54d5cc0d0df50c993d5b96fd123fe5c742115aa513ba11d09af738ed` |
| P15 / P16 | `d61d595d87fe4ff4050105bc77ac7c910842d99c00f5b09aa2064d9126c6ccc2` |
| P17 | `3476df7a6b8993e54c88076b3bac8ae8bee90d3e36a69cd07c0be1adb8908399` |
| P18 | `e810e1d129a0b8e8f35d8c2ebfd6eac6f709149905cc6faaa4fa36903fd16619` |
| P19 | `01944e9a4f32a803d62263303480ba710d1e6fb8426a34464a8e8da9c5a33710` |
| P20 | `ee19f18cec10ddad17c5ec1ae58ea9ba0a1039b97f422ee81e2d4f6a4f27911f` |
