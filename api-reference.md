# Curius API Documentation

Base URL: `https://curius.app/trpc`

Evidence note (2026-11-29): Curius replaced its REST API (`/api/*`) with
[tRPC](https://trpc.io). This reference is reverse-engineered from the call sites in
the 0.3.2 extension (`dark-theme/upstream/`) and the live website bundle, plus
anonymous live requests on 2026-11-29. No server source or schema was obtained.
Input shapes marked *inferred* come from a call site whose arguments were not
fully visible. Response shapes are listed only where a live request returned
them. The research notes in [docs/research](docs/research/README.md) describe
the retired REST API and are kept as history.

## Calling convention

tRPC over HTTP, no transformer (plain JSON, not superjson).

- **Query:** `GET /trpc/<procedure>?input=<URL-encoded JSON>`. Leave out `input`
  for procedures that take none.
- **Mutation:** `POST /trpc/<procedure>`, `Content-Type: application/json`, the
  JSON input as the body. A GET to a mutation answers **405** `METHOD_NOT_SUPPORTED`.
- **Batching:** `GET /trpc/a,b?batch=1&input={"0":<inputA>,"1":<inputB>}` answers
  a JSON array of envelopes.
- **Success:** `{"result":{"data": <value>}}`, where `<value>` can be `null`.
- **Error:** `{"error":{"message", "code", "data":{"code", "httpStatus", "path", "requestId"}}}`,
  with the HTTP status set to `httpStatus`. Seen: 400 `BAD_REQUEST` (input
  validation, with a JSON-encoded list of issues in `message`), 401 `UNAUTHORIZED`,
  404 `NOT_FOUND`, 405 `METHOD_NOT_SUPPORTED`.
- CORS preflight allows credentials and `GET,HEAD,PUT,POST,DELETE,PATCH,QUERY`.

### Identifiers

User IDs are **strings** (`"2279"`), and inputs reject numbers (`userId: 2279` →
400). Link, bookmark, tag, highlight and comment IDs are **numbers**.

## Authentication

```
Authorization: Bearer <jwt>
```

The extension reads the token from the host-only `jwt` cookie on `curius.app` and
stores it as `jwt` in `chrome.storage.local`. Sign-in itself is not tRPC: the
website uses a Better Auth client under `/api/auth` (for example
`/api/auth/get-session`), which is not documented here.

The **Auth** column below means a call without a token answered 401. "no" means
it answered 200 without one, and "—" means it was not probed (every mutation
answered or is expected to answer 401).

## Retired REST API

Most `/api/*` paths now answer 404 (`{"error":"Not found: /api/…"}`), including
`/api/users/:userLink`, `/api/users/:uid/links`, `/api/links/:id`, `/api/groupLinks`
and `/api/health`. A few answer **200 with empty stubs**, probably so older
extensions keep working: `/api/users/all` → `{"users":[]}`,
`/api/users/:uid/followingLinks` → `{"users":[]}`, `/api/user/topics` →
`{"topics":[]}`, `/api/trails/:uid` → `{"trails":[]}`, `/api/user` →
`{"error":"Not logged in"}`. Do not read these stubs as data.

---

## Users

| Procedure | Kind | Auth | Input |
|---|---|---|---|
| `user.me` | query | yes | none |
| `user.getByHandle` | query | no | `{ handle }` |
| `user.listAll` | query | no | none |
| `user.following` | query | no | `{ userId }` |
| `user.getFollowingActivity` | query | no | `{ userId, limit }` (clients send 50) |
| `user.suggestedFollows` | query | yes | none |
| `user.update` | mutation | — | partial profile, e.g. `{ websiteUrl }`, `{ twitterHandle }` (*inferred*) |
| `user.follow` / `user.unfollow` | mutation | yes | `{ userId }` |

- `user.me` → `{ id, name, handle }`. The extension splits `name` at the first
  space into `firstName` / `lastName`.
- `user.getByHandle` → `{ id, name, image, handle, bio, twitterHandle, websiteUrl,
  githubHandle, createdAt, bookmarkCount, followerCount, followingCount, isFollowing }`,
  or `null` for an unknown handle (HTTP 200, not 404). `bookmarkCount` counts
  every bookmark, including to-read ones that the unfiltered
  `bookmark.listByHandle` leaves out (see below).
- `user.listAll` and `user.following` → `[{ id, name, handle, updatedAt }]`.
  `user.listAll` returned about 6,850 users.
- `user.getFollowingActivity` → `[{ user, link: { id, title, url }, note, notes,
  createdAt, activityAt }]`, several saves per person, newest first.

## Bookmarks

| Procedure | Kind | Auth | Input |
|---|---|---|---|
| `bookmark.listByHandle` | query | no | `{ userId, page?, limit?, filter?, query?, topicSlug? }` |
| `bookmark.listAllForSearch` | query | no | `{ userId }` |
| `bookmark.list` | query | yes | `{ filter?, limit? }` (extension: `{ filter: "toRead", limit: 100 }`) |
| `bookmark.networkFeed` | query | yes | `{ page, handle? }` |
| `bookmark.getByLink` | query | no | `{ linkId, handle? }` |
| `bookmark.getByUrl` | query | yes | `{ url, linkId? }` |
| `bookmark.findByTitle` | query | yes | `{ url, title, userIds }` |
| `bookmark.topicLibrary` | query | no | `{ slug }` |
| `bookmark.create` | mutation | — | `{ url, title, snippet, fullText }` |
| `bookmark.saveByLink` | mutation | — | `{ linkId }` |
| `bookmark.update` | mutation | — | `{ id, isFavorite?, isToRead? }` (bookmark ID) |
| `bookmark.updateByLink` | mutation | — | `{ linkId, title }` |
| `bookmark.delete` | mutation | — | `{ id }` (bookmark ID) |
| `bookmark.deleteByLink` | mutation | — | `{ linkId }` (*inferred*) |

`bookmark.listByHandle` is the bookshelf:

- `limit` defaults to **50** and must be **≤ 100**; a larger value answers 400.
- `page` is zero-based. Pages did not overlap, and a page past the end returns
  `bookmarks: []`.
- `filter` is `"favorites"`, `"toRead"` or `"notes"`. Every row returned for
  `favorites` and `toRead` had the matching flag set.
- **Without a filter, to-read bookmarks are left out.** For one profile the
  unfiltered listing returned 127 rows and `filter: "toRead"` returned 94 others,
  with no overlap. Together they make the profile's `bookmarkCount` of 221. A
  complete export needs both passes.
- `query` searches the title, URL and snippet.
- Response: `{ bookmarks: [Bookmark], nextCursor? }`. `nextCursor` is a string
  (`"<createdAt>|<id>"`) present while more pages exist. A string `cursor` input
  is accepted, and clients page with `page`.
- Rows on page 0 were not in strict `createdAt` order.

```
Bookmark = { id, note, isPinned, isFavorite, isToRead, createdAt,
             link: { id, url, title, snippet },
             tags: [{ id, name, slug }], notes: [...], highlights: [...] }
```

- `bookmark.listAllForSearch` → `[{ id, title, url, snippet }]` (link IDs), every
  saved link in one response.
- `bookmark.getByLink` → `{ link: { id, url, title, snippet, createdAt, updatedAt },
  bookmark, owner, highlights, notes, mentions }`.

## Tags

| Procedure | Kind | Auth | Input |
|---|---|---|---|
| `tag.list` | query | yes | none, → `[{ id, name, slug }]` |
| `tag.listByHandle` | query | no | `{ userId }` |
| `tag.create` | mutation | — | `{ name }` |
| `tag.update` | mutation | — | *inferred*: `{ id, name }` |
| `tag.addToBookmark` / `tag.removeFromBookmark` | mutation | — | `{ tagId, bookmarkId }` |

## Highlights

| Procedure | Kind | Auth | Input |
|---|---|---|---|
| `highlight.listRecent` | query | no | `{ page }` |
| `highlight.followingRecent` | query | yes | `{ limit? }` |
| `highlight.networkByUrl` | query | yes | `{ url, requestedUserIds, linkId? }` |
| `highlight.saveSnippet` | mutation | — | `{ url, snippet, ...highlight }` (*inferred*: the highlight object is spread in) |
| `highlight.setFeatured` | mutation | — | `{ id, featured }` (admin) |
| `highlight.delete` | mutation | — | `{ id }` |

`highlight.listRecent` → `[{ id, userId, linkId, text, featured, createdAt, user,
link: { id, url, title, snippet } }]`.

## Comments and mentions

| Procedure | Kind | Input |
|---|---|---|
| `comment.createPage` | mutation | page note. The extension passes its whole object, including `text` and `mentionedUserIds` (*inferred*) |
| `comment.upsertForHighlight` | mutation | `{ highlightId, text, mentionedUserIds }` |
| `comment.update` | mutation | `{ id, text, mentionedUserIds }` |
| `comment.reply` | mutation | `{ parentId, text }` |
| `comment.delete` | mutation | `{ id }` |
| `mention.sync` | mutation | `{ linkId, userIds }` |

## Search, trails, notifications, system

| Procedure | Kind | Auth | Input |
|---|---|---|---|
| `search.links` | query | no | `{ query, limit? }` or `{ domain }` |
| `trail.list` | query | no | none. Anonymous callers get `{ user: null, trails: [] }` |
| `trail.get` | query | no | `{ hash }`. 404 `NOT_FOUND` when unknown |
| `trail.forLink` | query | yes | `{ url }` |
| `trail.forPage` | query | no | `{ hash, url }`, → `null` when there is no trail |
| `trail.delete` | mutation | — | *inferred*: `{ hash }` |
| `notification.list` | query | yes | none, → `{ notifications }` |
| `notification.markAllRead` | mutation | — | none |
| `system.extensionNotice` | query | no | none, → notice or `null` |
| `stats.overview` | query | yes | none (admin) |

`search.links` → `[{ id, url, title, snippet, createdAt, updatedAt, savers }]`.

The extension marks trail mutations as read-only (`Trails are read-only`).

## Tools in this repo

- `explorer/` is an interactive console for every procedure above. Run
  `npm run dev`, which proxies `/trpc` to curius.app.
- `tools/probe_curius.py` records an anonymous contract probe (raw bodies plus a
  value-free summary).
- `owned/upstream.py` exports a public bookshelf through `user.getByHandle` and
  `bookmark.listByHandle` (unfiltered, then `toRead`) into the owned-archive
  snapshot format. `python3 -m owned serve` answers `bookmark.listByHandle` and
  `user.getFollowingActivity` from that archive, so the shared workspace clients
  work against it.
