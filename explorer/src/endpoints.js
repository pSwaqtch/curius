// Curius tRPC procedures (https://curius.app/trpc/<procedure>), taken from the call sites in the
// 0.3.2 extension and the live website bundle. Queries are GET with `?input=<JSON>`; mutations are
// POST with the JSON input as the body. `input` is an example input (null = procedure takes none).
// `auth` reflects anonymous probes on 2026-11-29: queries marked false answered without a token.
// Inputs marked `inferred` come from a client call site whose arguments were not fully visible.

const query = (procedure, description, input = null, { auth = true, inferred = false } = {}) =>
  ({ procedure, description, input, auth, inferred, kind: "query" });
const mutation = (procedure, description, input = null, { inferred = false } = {}) =>
  ({ procedure, description, input, auth: true, inferred, kind: "mutation" });

const groups = [
  {
    name: "Users",
    procedures: [
      query("user.me", "The signed-in user ({ id, name, handle }). 401 without a token."),
      query("user.getByHandle", "Public profile with bookmark/follower/following counts; null when the handle is unknown.",
        { handle: "mandy-xu2" }, { auth: false }),
      query("user.listAll", "Every user ({ id, name, handle, updatedAt }); used for mention autocomplete.", null, { auth: false }),
      query("user.following", "Users the given user follows.", { userId: "2279" }, { auth: false }),
      query("user.getFollowingActivity", "Recent saves by the users the given user follows.",
        { userId: "2279", limit: 50 }, { auth: false }),
      query("user.suggestedFollows", "Suggested people to follow."),
      mutation("user.update", "Patch the signed-in profile (fields seen: websiteUrl, twitterHandle; name/handle in settings).",
        { websiteUrl: "https://example.com" }, { inferred: true }),
      mutation("user.follow", "Follow a user.", { userId: "2279" }),
      mutation("user.unfollow", "Unfollow a user.", { userId: "2279" }),
    ],
  },
  {
    name: "Bookmarks",
    procedures: [
      query("bookmark.listByHandle", "One page of a user's bookshelf. limit ≤ 100 (default 50); filter: favorites | toRead | notes; optional query, topicSlug.",
        { userId: "2279", page: 0, limit: 30 }, { auth: false }),
      query("bookmark.listAllForSearch", "Every saved link of a user ({ id, title, url, snippet }) for client-side search.",
        { userId: "2279" }, { auth: false }),
      query("bookmark.list", "The signed-in user's bookmarks, cursor-paged.", { filter: "toRead", limit: 100 }),
      query("bookmark.networkFeed", "Home feed of saves from the signed-in user's network; optional handle.", { page: 0 }),
      query("bookmark.getByLink", "A link with its bookmark, owner, highlights, notes and mentions; optional handle.",
        { linkId: 127816 }, { auth: false }),
      query("bookmark.getByUrl", "The signed-in user's bookmark for a URL.", { url: "https://example.com/" }),
      query("bookmark.findByTitle", "Bookmarks by the given users whose title matches a page (extension URL-change detection).",
        { url: "https://example.com/", title: "Example", userIds: [] }),
      query("bookmark.topicLibrary", "Saved links and highlights under a topic slug.", { slug: "design" }, { auth: false }),
      mutation("bookmark.create", "Save a page.", { url: "https://example.com/", title: "Example", snippet: "", fullText: "" }),
      mutation("bookmark.saveByLink", "Save an existing link by ID.", { linkId: 127816 }),
      mutation("bookmark.update", "Set flags on one of your bookmarks.", { id: 1, isFavorite: true }),
      mutation("bookmark.updateByLink", "Rename one of your saved links.", { linkId: 127816, title: "New title" }),
      mutation("bookmark.delete", "Delete one of your bookmarks by bookmark ID.", { id: 1 }),
      mutation("bookmark.deleteByLink", "Delete your bookmark of a link.", { linkId: 127816 }, { inferred: true }),
    ],
  },
  {
    name: "Tags",
    procedures: [
      query("tag.list", "The signed-in user's tags ({ id, name, slug })."),
      query("tag.listByHandle", "A user's tags.", { userId: "2279" }, { auth: false }),
      mutation("tag.create", "Create a tag.", { name: "Design" }),
      mutation("tag.update", "Rename a tag.", { id: 1, name: "Design" }, { inferred: true }),
      mutation("tag.addToBookmark", "Tag a bookmark.", { tagId: 1, bookmarkId: 1 }),
      mutation("tag.removeFromBookmark", "Untag a bookmark.", { tagId: 1, bookmarkId: 1 }),
    ],
  },
  {
    name: "Highlights",
    procedures: [
      query("highlight.listRecent", "Recent public highlights, paged.", { page: 0 }, { auth: false }),
      query("highlight.followingRecent", "Recent highlights by people the signed-in user follows.", { limit: 10 }),
      query("highlight.networkByUrl", "Highlights on a page by the requested users.",
        { url: "https://example.com/", requestedUserIds: [] }),
      mutation("highlight.saveSnippet", "Save a highlight (the extension spreads its highlight object into the input).",
        { url: "https://example.com/", snippet: "", text: "Highlighted text" }, { inferred: true }),
      mutation("highlight.setFeatured", "Feature or unfeature a highlight (admin).", { id: 1, featured: true }),
      mutation("highlight.delete", "Delete a highlight.", { id: 1 }),
    ],
  },
  {
    name: "Comments & mentions",
    procedures: [
      mutation("comment.createPage", "Add a page note.", { linkId: 127816, text: "Note", mentionedUserIds: [] }, { inferred: true }),
      mutation("comment.upsertForHighlight", "Create or replace the note on a highlight.",
        { highlightId: 1, text: "Note", mentionedUserIds: [] }),
      mutation("comment.update", "Edit a note.", { id: 1, text: "Note", mentionedUserIds: [] }),
      mutation("comment.reply", "Reply to a note.", { parentId: 1, text: "Reply" }),
      mutation("comment.delete", "Delete a note.", { id: 1 }),
      mutation("mention.sync", "Set the users mentioned on a page.", { linkId: 127816, userIds: [] }),
    ],
  },
  {
    name: "Search, trails & system",
    procedures: [
      query("search.links", "Search saved links by text ({ query, limit }) or by domain ({ domain }).",
        { query: "design", limit: 25 }, { auth: false }),
      query("trail.list", "Trails; anonymous callers get { user: null, trails: [] }.", null, { auth: false }),
      query("trail.get", "One trail by hash; 404 when unknown.", { hash: "abc123" }, { auth: false }),
      query("trail.forLink", "Trails that contain a URL.", { url: "https://example.com/" }),
      query("trail.forPage", "The trail a page belongs to; null when none.", { hash: "abc123", url: "https://example.com/" },
        { auth: false }),
      mutation("trail.delete", "Delete one of your trails.", { hash: "abc123" }, { inferred: true }),
      query("notification.list", "The signed-in user's notifications."),
      mutation("notification.markAllRead", "Mark every notification read."),
      query("system.extensionNotice", "Current extension notice, or null.", null, { auth: false }),
      query("stats.overview", "Site statistics (admin only)."),
    ],
  },
];

export const sections = groups.map(({ name, procedures }) => ({
  name,
  endpoints: procedures.map((procedure) => ({
    ...procedure,
    id: procedure.procedure,
    method: procedure.kind === "query" ? "GET" : "POST",
    path: `/trpc/${procedure.procedure}`,
  })),
}));

export const BASE_URL = "";
