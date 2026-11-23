/** Merge latest followed-user saves with available history while excluding unrelated users. */

import { createCuriusReader } from "./api-reader.mjs";
import { isSavedLink } from "./model.mjs";

/** @typedef {{id: number, firstName: string, lastName?: string, userLink: string}} Reader */
/** @typedef {{user: Reader, link: import('./model.mjs').SavedLink}} RecentSave */

/** @param {unknown} value @returns {value is Reader} */
function isReader(value) {
  return typeof value === "object" && value !== null && "id" in value && Number.isSafeInteger(value.id)
    && "firstName" in value && typeof value.firstName === "string"
    && "userLink" in value && typeof value.userLink === "string";
}

/** @param {unknown} latest @param {unknown} history @returns {RecentSave[]} */
export function mergeRecentSaves(latest, history) {
  const current = /** @type {{users?: Array<{user: unknown, link: unknown}>} | null} */ (latest);
  if (!current || !Array.isArray(current.users) || current.users.some((entry) =>
    !entry || !isReader(entry.user) || !isSavedLink(entry.link))) {
    throw new Error("Curius returned an unexpected recent-links response.");
  }
  const latestSaves = /** @type {RecentSave[]} */ (current.users);
  const followed = new Set(latestSaves.map((save) => save.user.id));
  const groups = /** @type {{users?: Array<{user: unknown, links: unknown}>} | null} */ (history);
  if (!groups || !Array.isArray(groups.users) || groups.users.some((group) =>
    !group || !isReader(group.user) || !Array.isArray(group.links) || !group.links.every(isSavedLink))) {
    throw new Error("Curius returned an unexpected recent-history response.");
  }
  const saves = new Map(latestSaves.map((save) => [`${save.user.id}:${save.link.id}`, save]));
  for (const group of /** @type {Array<{user: Reader, links: import('./model.mjs').SavedLink[]}>} */ (groups.users)) {
    if (!followed.has(group.user.id)) continue;
    for (const link of group.links) {
      const key = `${group.user.id}:${link.id}`;
      if (!saves.has(key)) saves.set(key, { user: group.user, link });
    }
  }
  const savedAt = (/** @type {RecentSave} */ save) => Date.parse(save.link.createdDate ?? save.link.modifiedDate ?? "") || 0;
  return [...saves.values()].sort((a, b) => savedAt(b) - savedAt(a) || a.user.id - b.user.id || b.link.id - a.link.id);
}

/** @param {import('./api-reader.mjs').ReaderDependencies} dependencies */
export function createRecentsClient(dependencies) {
  const read = createCuriusReader(dependencies);
  return {
    /** @param {{userId: number, signal: AbortSignal}} request
     * @returns {Promise<{saves: RecentSave[], notice: string}>} */
    async load({ userId, signal }) {
      if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error("Invalid recent-links user.");
      const [latest, history] = await Promise.allSettled([
        read(`users/${userId}/followingLinks`, {}, signal, "Recent links"),
        read("groupLinks", {}, signal, "Recent history"),
      ]);
      signal.throwIfAborted();
      if (latest.status === "rejected") throw latest.reason;
      try {
        if (history.status === "rejected") throw history.reason;
        return { saves: mergeRecentSaves(latest.value, history.value), notice: "" };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Recent history is unavailable.";
        return { saves: mergeRecentSaves(latest.value, { users: [] }),
          notice: `Showing each person’s latest save. ${message}` };
      }
    },
  };
}
