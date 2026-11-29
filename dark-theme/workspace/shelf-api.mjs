/** Read paginated Curius bookshelf data without introducing any remote write operations. */

import { createCuriusReader } from "./api-reader.mjs";
import { fromBookmark } from "./model.mjs";
/** @typedef {'pages' | 'notes' | 'favorites' | 'to-read'} Segment */
/** @typedef {import('./model.mjs').SavedLink} SavedLink */
/** @typedef {{userId: number, segment: Segment, page: number, query?: string, signal: AbortSignal}} ShelfRequest */

export const PAGE_SIZE = 30;
/** @type {Record<Segment, string | undefined>} */
const FILTERS = { pages: undefined, notes: "notes", favorites: "favorites", "to-read": "toRead" };

/** @param {import('./api-reader.mjs').ReaderDependencies} dependencies */
export function createShelfClient(dependencies) {
  const read = createCuriusReader(dependencies);
  return {
    /** @param {ShelfRequest} request @returns {Promise<SavedLink[]>} */
    async loadPage({ userId, segment, page, query = "", signal }) {
      if (!Number.isSafeInteger(userId) || userId <= 0 || !Number.isSafeInteger(page) || page < 0) {
        throw new Error("Invalid bookshelf user or page.");
      }
      if (!Object.hasOwn(FILTERS, segment)) throw new Error("Unknown bookshelf segment.");
      /** @type {Record<string, unknown>} */
      const input = { userId: String(userId), page, limit: PAGE_SIZE };
      if (FILTERS[segment]) input.filter = FILTERS[segment];
      if (query.trim()) input.query = query.trim();
      const data = /** @type {{bookmarks?: unknown} | null} */ (await read("bookmark.listByHandle", input, signal, "Bookshelf"));
      const links = Array.isArray(data?.bookmarks) ? data.bookmarks.map((row) => fromBookmark(row, userId)) : null;
      if (!links || links.some((link) => link === null)) {
        throw new Error("Curius returned an unexpected bookshelf response.");
      }
      return /** @type {SavedLink[]} */ (links);
    },
  };
}
