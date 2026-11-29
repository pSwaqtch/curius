// v2: users are tRPC records ({ id, name, handle }) with a `following` list; v1 held REST users.
const CACHE_KEY = "curius_graph_cache_v2";

function loadCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveCache(cache) {
  localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
}

export function clearCache() {
  localStorage.removeItem(CACHE_KEY);
}

// Run one tRPC query through the dev-server proxy and return `result.data`.
async function trpcQuery(procedure, input, token) {
  const headers = { Accept: "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const qs = input === undefined ? "" : `?input=${encodeURIComponent(JSON.stringify(input))}`;
  const res = await fetch(`/trpc/${procedure}${qs}`, { headers });
  if (!res.ok) throw new Error(`${procedure} failed: ${res.status}`);
  const body = await res.json();
  if (!body?.result || !("data" in body.result)) throw new Error(`${procedure} returned an unexpected response`);
  return body.result.data;
}

const person = ({ id, name, handle }) => ({ id, name, handle });

async function fetchFollowing(user, token) {
  const following = await trpcQuery("user.following", { userId: user.id }, token);
  return { ...person(user), following: (following || []).map(person) };
}

// Find a known user ID for a handle, from fetched users or anyone's following list.
function knownUser(cache, handle) {
  for (const user of Object.values(cache)) {
    if (user.handle === handle) return user;
    const followed = (user.following || []).find((u) => u.handle === handle);
    if (followed) return followed;
  }
  return null;
}

// Build nodes + edges from a cache map { handle -> user with following }
function buildGraph(cache, rootHandle) {
  const nodes = [];
  const edges = [];
  const seen = new Set();
  const addNode = (user) => {
    if (seen.has(user.handle)) return;
    seen.add(user.handle);
    nodes.push({ id: user.handle, label: user.name?.trim() || user.handle, isRoot: user.handle === rootHandle });
  };

  for (const [handle, user] of Object.entries(cache)) {
    if (handle === "__me__") continue;
    addNode(user);
    for (const followed of user.following || []) {
      addNode(followed);
      edges.push({ source: handle, target: followed.handle });
    }
  }

  return { nodes, edges };
}

// Crawl: fetch root user + their following (1 level deep)
// onProgress(fetched, total) called as requests complete
export async function crawlFromRoot(token, onProgress) {
  const cache = loadCache();

  // Fetch root user
  let me = cache["__me__"];
  if (!me) {
    me = await fetchFollowing(await trpcQuery("user.me", undefined, token), token);
    cache["__me__"] = me;
    cache[me.handle] = me;
    saveCache(cache);
  }

  const rootHandle = me.handle;
  const toFetch = me.following.filter((u) => !cache[u.handle]);

  onProgress(0, toFetch.length);

  for (let i = 0; i < toFetch.length; i++) {
    const u = toFetch[i];
    try {
      cache[u.handle] = await fetchFollowing(u, token);
    } catch {
      // store minimal data so we don't retry on reload
      cache[u.handle] = { ...u, following: [] };
    }
    saveCache(cache);
    onProgress(i + 1, toFetch.length);
  }

  return { graph: buildGraph(cache, rootHandle), rootHandle };
}

// Expand a single node — fetch their following if not already cached
export async function expandNode(handle, token, onProgress) {
  const cache = loadCache();

  if (!cache[handle]) {
    onProgress(0, 1);
    const user = knownUser(cache, handle) ?? (await trpcQuery("user.getByHandle", { handle }, token));
    if (!user) throw new Error(`No Curius user with handle ${handle}`);
    cache[handle] = await fetchFollowing(user, token);
    saveCache(cache);
    onProgress(1, 1);
  }

  const rootHandle = cache["__me__"]?.handle || "";
  return { graph: buildGraph(cache, rootHandle), rootHandle };
}
