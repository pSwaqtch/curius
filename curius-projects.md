# Curius projects and frontend implementations

Research date: 2026-11-23. Scope: projects built around the Curius bookmarking service at https://curius.app, including clients, integrations, data tools, and explicitly inspired alternatives.

The inventory contains 31 relevant repositories, four discovered forks, and one unverified candidate. GitHub account names identify repository owners; they are not a complete attribution of contributors.

## Who reused the original frontend

Two projects directly reuse the original Curius browser extension. This is reuse of distributed extension assets, rather than an independently rebuilt copy of the website.

| GitHub account | Project | What was reused or changed | Evidence |
| --- | --- | --- | --- |
| SerenityUX | [curius-but-with-semantic-search](https://github.com/SerenityUX/curius-but-with-semantic-search) | Preserves the original extension interface and patches new-tab search to use a local semantic-search API. The README describes the remaining UI as byte-for-byte the same. | [README](https://github.com/SerenityUX/curius-but-with-semantic-search/blob/90b613817b89ecaf1c7155bba3d1df766858667b/README.md), [bundle patcher](https://github.com/SerenityUX/curius-but-with-semantic-search/blob/90b613817b89ecaf1c7155bba3d1df766858667b/extension/patch-newtab.cjs), [new-tab HTML](https://github.com/SerenityUX/curius-but-with-semantic-search/blob/90b613817b89ecaf1c7155bba3d1df766858667b/extension/newtab.html). |
| pSwaqtch | [curius](https://github.com/pSwaqtch/curius) — this repository | Uses an unpacked copy of the original extension, rewrites bundle colors, and injects dark-theme CSS. The website theme styles the existing Curius site through Stylus. Its separate React/d3 explorer is a custom client. | [root README](https://github.com/pSwaqtch/curius/blob/6315c952cbabb95861da527be8d40638a4d91c2c/README.md), [theme implementation](https://github.com/pSwaqtch/curius/tree/6315c952cbabb95861da527be8d40638a4d91c2c/dark-theme). |

SerenityUX's `extension/dist/` is excluded from Git, so the original compiled UI bundle is not included in that repository snapshot. Its patcher expects a locally supplied `extension/dist/newtab.js`. The source supports the bundle-patching approach; the byte-for-byte visual-equivalence statement remains the author's claim and was not independently verified.

No independently rebuilt, pixel-perfect copy of the complete Curius website was verified in this investigation. Extension reuse, visual inspiration, and independent frontend implementations are different findings.

## Who built their own product interface

These projects contain their own app or extension source and explicitly connect their product concept or appearance to Curius. “Own implementation” describes the inspected source structure; it does not establish that every dependency, asset, or interaction is original.

| GitHub account | Project | Frontend implementation | Relationship to Curius |
| --- | --- | --- | --- |
| ImTheSquid | [george](https://github.com/ImTheSquid/george) | SvelteKit web app and a WXT/Svelte extension. | Alternative social bookmarking product with its own backend, feeds, highlights, comments, and Curius migration tooling. [Source](https://github.com/ImTheSquid/george/tree/7cd8592ee81f011d102451b86559845d3a2d5291/apps). |
| agucova | [gloss](https://github.com/agucova/gloss) | React/Vite web app, WXT extension, and shared dashboard components. | Describes itself as a spiritual successor. Includes a reverse-engineered Curius client for importing highlights, rather than using the original compiled UI as its app. [Source](https://github.com/agucova/gloss/tree/2f64ffee7570a6a8f76220a6986ee63777b2d73a/apps), [reverse-engineering notes](https://github.com/agucova/gloss/blob/2f64ffee7570a6a8f76220a6986ee63777b2d73a/docs/curius-reverse-engineering.md). |
| jeffchavez-dev | [readmemry](https://github.com/jeffchavez-dev/readmemry) | Next.js app and separately authored extension pages/scripts. | Curius-inspired social reading product using Supabase. Its new-tab page has its own HTML, CSS palette, and rendering code. [Web source](https://github.com/jeffchavez-dev/readmemry/tree/6d171a53a65ebf6940228ac9e6faa6a6776ea668/src), [extension new-tab page](https://github.com/jeffchavez-dev/readmemry/blob/6d171a53a65ebf6940228ac9e6faa6a6776ea668/extension/newtab.html). |
| kristiehuang | [snippets-chrome-extension](https://github.com/kristiehuang/snippets-chrome-extension) | React/TypeScript popup using styled-components and Chrome local storage. | Personal replacement focused on saved text snippets. The actual source implements a snippet list and highlighting despite its boilerplate README. [Popup source](https://github.com/kristiehuang/snippets-chrome-extension/blob/7a278162bb94e2d106b61a79abd9ef20072caac5/src/App.tsx). |
| VandeeFeng | [karacat](https://github.com/VandeeFeng/karacat) | TypeScript/Hono pages on Cloudflare Workers and D1. | Creates Curius-style public reading pages using Karakeep data. [Source](https://github.com/VandeeFeng/karacat/tree/06c1016255f54967226d808d91e72569527ae652/src). |
| alejoacelas | [margin-comments](https://github.com/alejoacelas/margin-comments) | Custom TypeScript extension and server. | Its README explicitly says the look and feel is modeled on Curius. This is the clearest explicit visual-inspiration claim among the custom implementations; it also credits Hypothesis for anchoring code. Hosted service retired on 2026-10-27. [README](https://github.com/alejoacelas/margin-comments/blob/2ab1d5374a90aade73b186dced3fa1f51b305af1/README.md), [source](https://github.com/alejoacelas/margin-comments/tree/2ab1d5374a90aade73b186dced3fa1f51b305af1/src/extension). |
| neelr | [calm](https://github.com/neelr/calm) | Custom browser extension with a Papery reading-list integration. | Describes its highlighting as Curius-style; stores data in its own backend and explicitly does not sync it to Curius. [README](https://github.com/neelr/calm#readme). |

## Who made a different interface over Curius data

| GitHub account | Project | Interface |
| --- | --- | --- |
| shivsid1 | [Curius Atlas](https://github.com/shivsid1/curius) | Next.js/React interface with topic exploration, trending links, text search, and d3 visualizations. Its data comes from Curius; its interface is a separate implementation. [Source](https://github.com/shivsid1/curius/tree/3210fc0da29dbb17bfa91b96e897d5f2afac8d44/curius-app). |
| anishthite | [curius](https://github.com/anishthite/curius) | Hacker News-style front page plus follower-graph and analysis pages. [Source](https://github.com/anishthite/curius/tree/c97d696bd955ea7b443ea0cfa1d84028c0eeb8d6/apps). |
| jackyzha0 | [curius-viz](https://github.com/jackyzha0/curius-viz) | Separate visualization frontend backed by scraped Curius data. [Source](https://github.com/jackyzha0/curius-viz/tree/d2ec36099ddff04e7ab6ace665e57a43b222f1a1/viz). |
| pSwaqtch | [curius explorer](https://github.com/pSwaqtch/curius/tree/6315c952cbabb95861da527be8d40638a4d91c2c/explorer) | React/d3 API explorer, separate from this repository's original-extension dark-theme work. |
| oh54321 | [curius-tui](https://github.com/oh54321/curius-tui) | Python/Textual terminal interface for navigating users, following relationships, saved links, and merged feeds. |

The search, categorization, and embedding tools below also expose task-specific interfaces or scripts. Their existence does not establish a clone of the Curius product UI.

## Complete inventory

| # | Repository | Type | Purpose |
| --- | --- | --- | --- |
| 1 | [pSwaqtch/curius](https://github.com/pSwaqtch/curius) | Original-extension modification and custom client | Reverse-engineered API reference, React/d3 explorer, extension dark theme, and website userstyle. |
| 2 | [oh54321/curius-tui](https://github.com/oh54321/curius-tui) | Custom client | Terminal browsing of users, bookmarks, follows, and merged feeds. |
| 3 | [amirgamil/curius-search](https://github.com/amirgamil/curius-search) | Search and export | Go search engine for personal Curius bookmarks with JSON export. |
| 4 | [aryanNaik123/curius-search](https://github.com/aryanNaik123/curius-search) | Search | Local semantic and keyword search using Go and Ollama embeddings. |
| 5 | [vishal-555/curius-search](https://github.com/vishal-555/curius-search) | Search | Described as Curius semantic search; documentation is minimal. |
| 6 | [lindaktong/semantic-search](https://github.com/lindaktong/semantic-search) | Search | Semantic search for Curius using Mixedbread. |
| 7 | [SerenityUX/curius-but-with-semantic-search](https://github.com/SerenityUX/curius-but-with-semantic-search) | Original-extension modification | Patches original-extension search to a local semantic API using PostgreSQL/pgvector, crawling, and Ollama. |
| 8 | [howwohmm/curius-rag](https://github.com/howwohmm/curius-rag) | Search | Chat search over a Curius export using Flask and Gemini; includes an optional FAISS version. |
| 9 | [shivsid1/curius](https://github.com/shivsid1/curius) | Custom discovery frontend | Curius Atlas: topic exploration, trending links, search, and d3 visualizations. |
| 10 | [anishthite/curius](https://github.com/anishthite/curius) | Crawling and discovery | Public-data crawler, SQLite storage, follower-graph analysis, and Hacker News-style front page. |
| 11 | [jackyzha0/curius-viz](https://github.com/jackyzha0/curius-viz) | Visualization | Curius scraper and separate visualization frontend. |
| 12 | [benthecoder/embedcurius](https://github.com/benthecoder/embedcurius) | Embedding visualization | OpenAI bookmark embeddings visualized through TensorFlow Embedding Projector. |
| 13 | [lawrenceh1850/curius-topic-clustering](https://github.com/lawrenceh1850/curius-topic-clustering) | Analysis | Curius scraping and topic-clustering scripts. |
| 14 | [weichunnn/curius-categorizer](https://github.com/weichunnn/curius-categorizer) | Categorization | App for recategorizing saved Curius links. |
| 15 | [KrishKrosh/curius-obsidian](https://github.com/KrishKrosh/curius-obsidian) | Obsidian integration | Plugin that periodically syncs bookmarks and highlights. |
| 16 | [parviam/curius-obsidian](https://github.com/parviam/curius-obsidian) | Obsidian integration | Python sync with highlights, comments, Markdown frontmatter, and AI summaries. |
| 17 | [jroge/Obsidian-WebClip-CuriusHighlights](https://github.com/jroge/Obsidian-WebClip-CuriusHighlights) | Obsidian integration | Bookmarklet that clips articles while preserving Curius highlights. |
| 18 | [vncntt/scripts](https://github.com/vncntt/scripts) | Export | Includes a scraper that exports profile bookmarks to CSV. |
| 19 | [lindaktong/curiusextension](https://github.com/lindaktong/curiusextension) | API experiment | Fetches Curius API data through a local CORS proxy; not a complete product frontend. |
| 20 | [moritzWa/pickup](https://github.com/moritzWa/pickup) | Reading platform integration | Reading/listening platform whose content-seeding pipeline uses Curius data. |
| 21 | [elizabethqiu/loop](https://github.com/elizabethqiu/loop) | Saved-links integration | Local personal tracker with a Curius connector. |
| 22 | [exanova-y/garden](https://github.com/exanova-y/garden) | Personal website integration | Curius bookmark-fetching and embedding scripts in a personal website. |
| 23 | [exanova-y/caelestinum-furry-terminal](https://github.com/exanova-y/caelestinum-furry-terminal) | Experimental integration | Terminal social simulator using recent Curius bookmarks as conversation context. |
| 24 | [lcb931023/personal-ecology-demo](https://github.com/lcb931023/personal-ecology-demo) | Static integration demo | Knowledge-graph snapshot documenting a Curius sync workflow; sync is informational in this demo. |
| 25 | [ImTheSquid/george](https://github.com/ImTheSquid/george) | Independent alternative | Social bookmarking app with its own frontend/backend, extension, highlights, comments, and Curius migration tooling. |
| 26 | [agucova/gloss](https://github.com/agucova/gloss) | Independent successor | Shared highlighting app with its own web/extension UI and reverse-engineered Curius import client. |
| 27 | [kristiehuang/snippets-chrome-extension](https://github.com/kristiehuang/snippets-chrome-extension) | Personal replacement | React extension for storing and displaying text snippets, using Chrome local storage. |
| 28 | [jeffchavez-dev/readmemry](https://github.com/jeffchavez-dev/readmemry) | Independent alternative | Curius-inspired social reading app with Next.js, Supabase, and a Chrome extension. |
| 29 | [VandeeFeng/karacat](https://github.com/VandeeFeng/karacat) | Inspired reading frontend | Curius-style public reading pages backed by Karakeep. |
| 30 | [neelr/calm](https://github.com/neelr/calm) | Inspired browser extension | Curius-style highlighting backed by Papery, without Curius synchronization. |
| 31 | [alejoacelas/margin-comments](https://github.com/alejoacelas/margin-comments) | Inspired annotation interface | Shared webpage comments and highlights modeled on Curius; hosted service retired, source available. |

## Discovered GitHub forks

These are repository forks, not four additional independently verified frontend implementations.

| Fork | Parent |
| --- | --- |
| [anishthite/curius-search](https://github.com/anishthite/curius-search) | [amirgamil/curius-search](https://github.com/amirgamil/curius-search) |
| [straightupjac/curius-search](https://github.com/straightupjac/curius-search) | [amirgamil/curius-search](https://github.com/amirgamil/curius-search) |
| [ahmedsaheed/curius-viz](https://github.com/ahmedsaheed/curius-viz) | [jackyzha0/curius-viz](https://github.com/jackyzha0/curius-viz) |
| [rayhanadev/george](https://github.com/rayhanadev/george) | [ImTheSquid/george](https://github.com/ImTheSquid/george) |

## Unverified and unrelated matches

- [hardeep-gambhir/curius-cursor](https://github.com/hardeep-gambhir/curius-cursor): only a README heading was present. No frontend implementation could be established.
- [shalinishakya-tech/curius-tech-hub](https://github.com/shalinishakya-tech/curius-tech-hub): only a README heading was present. A connection to the bookmarking service could not be established.
- [SemKrops/Website-Curius](https://github.com/SemKrops/Website-Curius): a website for the S.V.T.B. Curius student association in Delft, using curius.nl; unrelated to curius.app. This is not a clone of the bookmarking frontend.
- [yhastik/Curius](https://github.com/yhastik/Curius): inspected HTML contains a different educational/course site; no bookmarking-service connection was established.
- [reziSaktiva/curius-backend](https://github.com/reziSaktiva/curius-backend): its README describes a different posts/user-management backend; no curius.app connection was established.

## Search method and interpretation

GitHub was queried through the `gh` CLI. Repository descriptions and READMEs established relevance; targeted source trees and files were inspected for the frontend classifications above. Evidence links in the frontend sections are pinned to the inspected commits where available.

Representative searches:

```sh
gh search repos curius --include-forks=true --limit 100 --json fullName,description,url,isFork
gh search repos '"curius.app"' --match readme --limit 100 --json fullName,description,url,isFork
gh search repos '"curius"' --match readme --limit 100 --json fullName,description,url,isFork
gh search repos 'curius bookmark' --match readme --limit 100 --json fullName,description,url,isFork
gh search repos --topic curius --include-forks=true --limit 100 --json fullName,description,url,isFork
gh search code '"curius.app"' --limit 100 --json repository,path,url
```

Read-only `gh api graphql` queries inspected repository metadata, READMEs, file trees, selected source files, and fork lists. The inventory is a best-effort public discovery result, not a guarantee of every related repository. Classification is based on documentation and source inspection; no deployed UI was rendered or compared pixel by pixel, and the projects were not built or functionally tested.
