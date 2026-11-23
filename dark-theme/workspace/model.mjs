/** Normalize public bookshelf records and select only the current user's annotations. */

/** @typedef {{id: number, link: string, title: string, snippet?: string,
 * favorite?: boolean, toRead?: boolean, createdDate?: string,
 * comments?: Array<{userId?: number, user?: {id: number}, text?: string}>,
 * highlights?: Array<{userId?: number, user?: {id: number}, highlight?: string, comment?: string}>}} SavedLink
 */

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
