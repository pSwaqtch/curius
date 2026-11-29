import { BASE_URL } from "./endpoints";

/** Run one tRPC procedure: queries GET `?input=<JSON>`, mutations POST the JSON input as the body. */
export async function executeRequest(endpoint, inputText, token) {
  let input;
  try {
    input = inputText.trim() ? JSON.parse(inputText) : undefined;
  } catch (err) {
    return { ok: false, status: 0, statusText: "Invalid JSON input", data: { error: err.message }, elapsed: 0, url: endpoint.path };
  }

  const isQuery = endpoint.method === "GET";
  let url = `${BASE_URL}${endpoint.path}`;
  if (isQuery && input !== undefined) url += `?input=${encodeURIComponent(JSON.stringify(input))}`;

  const headers = { Accept: "application/json" };
  if (!isQuery) headers["Content-Type"] = "application/json";
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const opts = { method: endpoint.method, headers };
  if (!isQuery && input !== undefined) opts.body = JSON.stringify(input);

  const start = Date.now();
  try {
    const res = await fetch(url, opts);
    const elapsed = Date.now() - start;
    let data;
    const ct = res.headers.get("content-type") || "";
    if (ct.includes("application/json")) {
      data = await res.json();
    } else {
      data = await res.text();
    }
    return { ok: res.ok, status: res.status, statusText: res.statusText, data, elapsed, url };
  } catch (err) {
    return { ok: false, status: 0, statusText: "Network Error", data: { error: err.message }, elapsed: Date.now() - start, url };
  }
}
