/** Read paginated Curius bookshelf data without introducing any remote write operations. */

import { createCuriusReader } from "./api-reader.mjs";
import { isSavedLink } from "./model.mjs";
/** @typedef {'pages' | 'notes' | 'favorites' | 'to-read'} Segment */
/** @typedef {import('./model.mjs').SavedLink} SavedLink */
/** @typedef {{userId: number, segment: Segment, page: number, query?: string, signal: AbortSignal}} ShelfRequest */

/** @param {import('./api-reader.mjs').ReaderDependencies} dependencies */
export function createShelfClient(dependencies) {
  const read = createCuriusReader(dependencies);
  return {
    /** @param {ShelfRequest} request @returns {Promise<SavedLink[]>} */
    async loadPage({ userId, segment, page, query = "", signal }) {
      if (!Number.isSafeInteger(userId) || userId <= 0 || !Number.isSafeInteger(page) || page < 0) {
        throw new Error("Invalid bookshelf user or page.");
      }
      if (!["pages", "notes", "favorites", "to-read"].includes(segment)) {
        throw new Error("Unknown bookshelf segment.");
      }
      /** @type {Record<string, string>} */
      const params = { page: String(page) };
      if (query.trim()) params.query = query.trim();
      if (segment === "favorites") params.favorited = "1";
      if (segment === "to-read") params.toRead = "1";
      const data = /** @type {{userSaved?: unknown} | null} */ (await read(`users/${userId}/links`, params, signal, "Bookshelf"));
      if (!data || !Array.isArray(data.userSaved) || !data.userSaved.every(isSavedLink)) {
        throw new Error("Curius returned an unexpected bookshelf response.");
      }
      return data.userSaved;
    },
  };
}
