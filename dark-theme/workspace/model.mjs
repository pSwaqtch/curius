/** Normalize public bookshelf records and select only the current user's annotations. */

/** @typedef {{id: number, link: string, title: string, snippet?: string,
 * favorite?: boolean | null, toRead?: boolean | null, createdDate?: string, modifiedDate?: string,
 * topics?: Array<{topic: string}>,
 * comments?: Array<{userId?: number, user?: {id: number}, text?: string}>,
 * highlights?: Array<{userId?: number, user?: {id: number}, highlight?: string, comment?: string}>}} SavedLink
 */

/** @param {unknown} value @returns {value is SavedLink} */
export function isSavedLink(value) {
  return typeof value === "object" && value !== null && "id" in value && Number.isSafeInteger(value.id)
    && "link" in value && typeof value.link === "string" && "title" in value && typeof value.title === "string";
}

/** @param {unknown} value @returns {value is Record<string, any>} */
function isRecord(value) {
  return typeof value === "object" && value !== null;
}

/** @param {unknown} value @returns {number} Curius serializes user ids as decimal strings. */
export function userIdOf(value) {
  const id = typeof value === "string" && /^[1-9][0-9]*$/.test(value) ? Number(value) : value;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : NaN;
}

/** Convert one `bookmark.listByHandle` row into the workspace link record, or null when malformed.
 * @param {unknown} raw @param {number} ownerId @returns {SavedLink | null} */
export function fromBookmark(raw, ownerId) {
  if (!isRecord(raw) || !isRecord(raw.link)) return null;
  const { link } = raw;
  if (!Number.isSafeInteger(link.id) || typeof link.url !== "string") return null;
  const title = typeof link.title === "string" && link.title.trim() ? link.title : link.url;
  const notes = Array.isArray(raw.notes) ? raw.notes.filter(isRecord) : [];
  const highlights = Array.isArray(raw.highlights) ? raw.highlights.filter(isRecord) : [];
  return {
    id: link.id, link: link.url, title,
    ...(typeof link.snippet === "string" ? { snippet: link.snippet } : {}),
    favorite: raw.isFavorite === true, toRead: raw.isToRead === true,
    ...(typeof raw.createdAt === "string" ? { createdDate: raw.createdAt } : {}),
    topics: (Array.isArray(raw.tags) ? raw.tags : [])
      .filter((tag) => isRecord(tag) && typeof tag.name === "string").map((tag) => ({ topic: tag.name })),
    comments: [
      ...(typeof raw.note === "string" ? [{ userId: ownerId, text: raw.note }] : []),
      ...notes.map((note) => ({ userId: userIdOf(note.userId), text: note.text })),
    ],
    // Bookmark highlights belong to the bookmark owner; their replies carry their own authors.
    highlights: highlights.map((item) => ({
      userId: ownerId, highlight: item.text,
      comment: (Array.isArray(item.comments) ? item.comments : [])
        .filter((reply) => isRecord(reply) && userIdOf(reply.userId) === ownerId && typeof reply.text === "string")
        .map((reply) => reply.text).join("\n") || undefined,
    })),
  };
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
const MONTH_MS = 30 * DAY_MS;
const YEAR_MS = 365 * DAY_MS;

/** @param {string | undefined} value @param {number} [nowMs] @returns {string} */
export function relativeTime(value, nowMs = Date.now()) {
  const timestamp = value ? Date.parse(value) : NaN;
  if (!Number.isFinite(timestamp)) return "";
  const elapsed = timestamp - nowMs;
  if (Math.abs(elapsed) < MINUTE_MS) return "Just now";
  /** @type {Array<[number, Intl.RelativeTimeFormatUnit]>} */
  const units = [[YEAR_MS, "year"], [MONTH_MS, "month"], [WEEK_MS, "week"],
    [DAY_MS, "day"], [HOUR_MS, "hour"], [MINUTE_MS, "minute"]];
  const [unitMs, unit] = units.find(([duration]) => Math.abs(elapsed) >= duration) ?? units[units.length - 1];
  return new Intl.RelativeTimeFormat("en", { numeric: "always" }).format(Math.trunc(elapsed / unitMs), unit);
}

/** @param {string} value @returns {string | null} */
export function safeUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** @param {string} value @returns {string} */
export function domain(value) {
  const url = safeUrl(value);
  return url ? new URL(url).hostname.replace(/^www\./, "") : "Invalid link";
}

/** @param {unknown} value @returns {value is string} */
function nonEmptyText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/** @param {SavedLink} link @param {number} userId @returns {string[]} */
export function notesFor(link, userId) {
  const comments = (link.comments ?? [])
    .filter((note) => (note.userId ?? note.user?.id) === userId)
    .map((note) => note.text);
  const highlights = (link.highlights ?? [])
    .filter((note) => (note.userId ?? note.user?.id) === userId)
    .flatMap((note) => [note.highlight, note.comment]);
  return [...new Set([...comments, ...highlights].filter(nonEmptyText))];
}
