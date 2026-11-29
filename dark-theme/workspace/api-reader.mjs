/** Perform bounded, authenticated tRPC queries shared by workspace data clients. */

export const REQUEST_TIMEOUT_MS = 10_000;
/** @typedef {{fetcher: typeof fetch, getToken: () => Promise<string | null>, baseUrl?: string}} ReaderDependencies */

/** @param {ReaderDependencies} dependencies */
export function createCuriusReader({ fetcher, getToken, baseUrl = "https://curius.app" }) {
  /** Run one tRPC query procedure and return its `result.data`.
   * @param {string} procedure @param {Record<string, unknown> | undefined} input
   * @param {AbortSignal} signal @param {string} context @returns {Promise<unknown>} */
  return async (procedure, input, signal, context) => {
    const url = new URL(`/trpc/${procedure}`, baseUrl);
    if (input !== undefined) url.searchParams.set("input", JSON.stringify(input));
    const token = await getToken();
    signal.throwIfAborted();
    const response = await fetcher(url.href, {
      method: "GET",
      headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
    });
    if (!response.ok) {
      if ([401, 403].includes(response.status)) throw new Error(`Sign in to Curius again to load ${context.toLowerCase()}.`);
      throw new Error(`${context} request failed (${response.status}). Try again.`);
    }
    const body = /** @type {{result?: {data?: unknown}} | null} */ (await response.json());
    if (!body || typeof body.result !== "object" || body.result === null || !("data" in body.result)) {
      throw new Error(`Curius returned an unexpected ${context.toLowerCase()} response.`);
    }
    return body.result.data;
  };
}
