# REA setup and evidence

REA source is cloned locally at `.tools/rea`, from
[morluto/rea](https://github.com/morluto/rea), commit
`ca26f2ac8499fa06af59f2590ec071af8a020094`. The clone and installed tools are
gitignored. The executed npm release is **rea-agents 6.10.1**, using local
**Node 24.22.3**. Source main and the published package are distinct artifacts;
all reported REA results came from that published CLI.

Recreate the tooling from the repository root:

```sh
git clone --depth 1 https://github.com/morluto/rea.git .tools/rea
npm install --prefix .tools/runtime --no-audit --no-fund node@24.22.3 rea-agents@6.10.1 --omit=optional
sh tools/rea.sh --version
```

For browser capture, the current local Chromium is Playwright build 1148,
Chromium 131.0.6778.33. These are pinned investigation tools, not a recommended
browser for everyday use. Existing browser test tooling is in
`/tmp/curius-ui-verification`. Recreate it if absent:

```sh
npm install --prefix /tmp/curius-ui-verification --no-audit --no-fund playwright@1.49.1 typescript@5.9.3
PLAYWRIGHT_BROWSERS_PATH="$PWD/.tools/browsers" node /tmp/curius-ui-verification/node_modules/playwright/cli.js install chromium
```

The scenario JSON files under `research/` retain the selected browser's exact
absolute executable path. Update that field if the checkout moves or use a
different explicitly selected local browser. No real browser profile, cookie
jar, extension storage, or JWT was supplied to the REA browser scenarios.

```sh
mkdir -p research/local
sh tools/rea.sh capture-browser-scenario research/public-filters.scenario.json --detail summary --evidence_output "$PWD/research/local/public-filters.rea.json" --json
```

REA refuses to overwrite an evidence bundle. Choose a new filename on subsequent
runs. Browser launch and macOS process-helper compilation required execution
outside this session's filesystem sandbox; no browser sandbox was disabled.
Initial failures and their diagnostics remain in `research/local/`.

The extension analysis selected `service_worker.js`, `dist/newtab.js`,
`dist/extension.js`, and `dist/helper.js`, from the already-built patched fork:

```sh
sh tools/rea.sh analyze-javascript-application "$PWD/dark-theme/fork" --source-path service_worker.js --source-path dist/newtab.js --source-path dist/extension.js --source-path dist/helper.js --detail summary --evidence_output "$PWD/research/local/extension-full.rea.json" --json
```

The four files parsed, but application and semantic coverage are **partial**.
Alias expansion, graph retention, and worker limits constrain the minified
bundles. Eighteen inventoried files were outside source selection. Summary-view
exhaustion does not mean full application coverage. Manual byte-level client
traces are separately labeled in the contract reports.

No global MCP configuration was changed. The CLI was sufficient for this run;
installing a skill or cloning a repository would not add tools to the current
agent session. No native analysis engine is needed for this scope.

Complete raw bundles, screenshots, downloaded scripts, probe responses, exported
bookmarks, and the SQLite database remain local and gitignored. The committed
evidence index retains identifiers, hashes, coverage, and reproduction inputs.
Public webpages also emit their own analytics; the investigator issued no
bookmark, profile, follow, annotation, or notification mutation requests.
