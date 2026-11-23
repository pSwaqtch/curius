/** Read paginated Curius bookshelf data without introducing any remote write operations. */

export const REQUEST_TIMEOUT_MS = 10_000;
/** @typedef {'pages' | 'notes' | 'favorites' | 'to-read'} Segment */
/** @typedef {import('./model.mjs').SavedLink} SavedLink */
/** @typedef {{userId: number, segment: Segment, page: number, signal: AbortSignal}} ShelfRequest */

/** @param {{fetcher: typeof fetch, getToken: () => Promise<string | null>, baseUrl?: string}} dependencies */
export function createShelfClient({ fetcher, getToken, baseUrl = "https://curius.app" }) {
  return {
    /** @param {ShelfRequest} request @returns {Promise<SavedLink[]>} */
    async loadPage({ userId, segment, page, signal }) {
      if (!Number.isSafeInteger(userId) || userId <= 0 || !Number.isSafeInteger(page) || page < 0) {
        throw new Error("Invalid bookshelf user or page.");
      }
      if (!["pages", "notes", "favorites", "to-read"].includes(segment)) {
        throw new Error("Unknown bookshelf segment.");
      }
      const url = new URL(`/api/users/${userId}/links`, baseUrl);
      url.searchParams.set("page", String(page));
      if (segment === "favorites") url.searchParams.set("favorited", "1");
      if (segment === "to-read") url.searchParams.set("toRead", "1");
      const token = await getToken();
      signal.throwIfAborted();
      const response = await fetcher(url.href, {
        method: "GET",
        credentials: "include",
        headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      });
      if (!response.ok) {
        if ([401, 403].includes(response.status)) throw new Error("Sign in to Curius again to load your bookshelf.");
        throw new Error(`Bookshelf request failed (${response.status}). Try again.`);
      }
      const data = /** @type {{userSaved?: unknown} | null} */ (await response.json());
      if (!data || !Array.isArray(data.userSaved) || data.userSaved.some((link) =>
        !link || !Number.isSafeInteger(link.id) || typeof link.link !== "string" || typeof link.title !== "string")) {
        throw new Error("Curius returned an unexpected bookshelf response.");
      }
      return data.userSaved;
    },
  };
}
