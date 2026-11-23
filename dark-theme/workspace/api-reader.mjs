/** Perform bounded, authenticated GET requests shared by workspace data clients. */

export const REQUEST_TIMEOUT_MS = 10_000;
/** @typedef {{fetcher: typeof fetch, getToken: () => Promise<string | null>, baseUrl?: string}} ReaderDependencies */

/** @param {ReaderDependencies} dependencies */
export function createCuriusReader({ fetcher, getToken, baseUrl = "https://curius.app" }) {
  /** @param {string} path @param {Record<string, string>} params
   * @param {AbortSignal} signal @param {string} context @returns {Promise<unknown>} */
  return async (path, params, signal, context) => {
    const url = new URL(`/api/${path}`, baseUrl);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    const token = await getToken();
    signal.throwIfAborted();
    const response = await fetcher(url.href, {
      method: "GET", credentials: "include",
      headers: { Accept: "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
    });
    if (!response.ok) {
      if ([401, 403].includes(response.status)) throw new Error(`Sign in to Curius again to load ${context.toLowerCase()}.`);
      throw new Error(`${context} request failed (${response.status}). Try again.`);
    }
    return response.json();
  };
}
