/** Serve the built extension and provide isolated browser pages for behavior tests. */

import { before, after } from "node:test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, extname, sep } from "node:path";
import { installFixture } from "./browser-fixture.mjs";

const { chromium } = await import(process.env.CURIUS_PLAYWRIGHT_MODULE || "playwright");
const ROOT = fileURLToPath(new URL("../fork/", import.meta.url));
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };

export function createBrowserHarness() {
  let server;
  let browser;
  let baseUrl;
  before(async () => {
    server = createServer(async (request, response) => {
      const filename = resolve(ROOT, `.${new URL(request.url, "http://localhost").pathname}`);
      if (!filename.startsWith(ROOT + (ROOT.endsWith(sep) ? "" : sep))) {
        response.writeHead(403).end();
        return;
      }
      try {
        const content = await readFile(filename);
        response.writeHead(200, { "Content-Type": MIME[extname(filename)] || "application/octet-stream" }).end(content);
      } catch {
        response.writeHead(404).end();
      }
    });
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ headless: true });
  });
  after(async () => {
    await browser?.close();
    await new Promise((resolve) => server?.close(resolve));
  });
  return {
    async openPage(options = {}, beforeNavigate = async () => {}) {
      const { openShelf = false, ...fixtureOptions } = options;
      const page = await browser.newPage({ viewport: { width: 1512, height: 982 } });
      page.setDefaultTimeout(5_000);
      await installFixture(page, fixtureOptions);
      await beforeNavigate(page);
      await page.goto(`${baseUrl}/newtab.html`);
      await page.locator("#todo-title").waitFor();
      if (openShelf && fixtureOptions.signedIn !== false) {
        await page.getByRole("link", { name: "My bookshelf", exact: true }).dblclick();
        await page.locator(".workspace-bookshelf").waitFor();
      }
      return page;
    },
  };
}
