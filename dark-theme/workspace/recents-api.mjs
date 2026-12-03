/** Read recent saves from followed people, newest first, in one bounded request. */

import { createCuriusReader } from "./api-reader.mjs";

/** Curius rejects larger limits for this procedure. */
export const ACTIVITY_LIMIT = 50;

/** @typedef {{id: string, firstName: string, lastName?: string, userLink: string}} Reader */
/** @typedef {{user: Reader, link: import('./model.mjs').SavedLink}} RecentSave */

/** Convert `user.getFollowingActivity` rows into recent saves, rejecting malformed responses.
 * @param {unknown} data @returns {RecentSave[]} */
export function toRecentSaves(data) {
  if (!Array.isArray(data)) throw new Error("Curius returned an unexpected recent-links response.");
  const saves = data.map((row) => {
    const user = row?.user;
    const link = row?.link;
    // Older Curius accounts have numeric-string IDs ("2445"); newer ones have opaque strings.
    const id = user?.id;
    if (typeof id !== "string" || !id || typeof user.handle !== "string" || typeof user.name !== "string"
      || !Number.isSafeInteger(link?.id) || typeof link.url !== "string") return null;
    const [firstName = "", ...rest] = user.name.trim().split(/\s+/);
    const createdDate = typeof row.createdAt === "string" ? row.createdAt : undefined;
    return {
      user: { id, firstName, lastName: rest.join(" "), userLink: user.handle },
      link: { id: link.id, link: link.url, title: typeof link.title === "string" && link.title.trim() ? link.title : link.url,
        ...(createdDate ? { createdDate } : {}) },
    };
  });
  if (saves.some((save) => save === null)) throw new Error("Curius returned an unexpected recent-links response.");
  const savedAt = (/** @type {RecentSave} */ save) => Date.parse(save.link.createdDate ?? "") || 0;
  return /** @type {RecentSave[]} */ (saves).sort((a, b) => savedAt(b) - savedAt(a) || a.user.id.localeCompare(b.user.id) || b.link.id - a.link.id);
}

/** @param {import('./api-reader.mjs').ReaderDependencies} dependencies */
export function createRecentsClient(dependencies) {
  const read = createCuriusReader(dependencies);
  return {
    /** @param {{userId: number, signal: AbortSignal}} request
     * @returns {Promise<{saves: RecentSave[], notice: string}>} */
    async load({ userId, signal }) {
      if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error("Invalid recent-links user.");
      const data = await read("user.getFollowingActivity", { userId: String(userId), limit: ACTIVITY_LIMIT }, signal, "Recent links");
      return { saves: toRecentSaves(data), notice: "" };
    },
  };
}
