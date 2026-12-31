# prnlb-browser Project Instructions

## Architecture

- Organize application code by the six UI features:
  - `src/config/` — configuration persistence, routes, and Config tab client code.
  - `src/crawl/` — crawl orchestration, scraping, routes, and Crawl tab client code.
  - `src/results/` — topic persistence, result routes, export behavior, and Results tab client code.
  - `src/search/` — tracker search, topic-detail fetching, routes, and Search tab client code.
  - `src/downloaded/` — downloaded-item persistence, scanning, preview handling, routes, and Downloaded tab client code.
  - `src/actresses/` — actress catalogue persistence, routes, and Actress tab client code. Has no foreign key to Results or Downloaded entries. Exact name/alias lookup lives in the Actress store; renderer filter controls live in `src/core/ui/helpers.js`, shared matching lives in `src/core/actress-matching.ts`, and entry counting lives in `src/actresses/counts.ts`.
- Put functionality used across features in `src/core/`, including Electron bootstrap, preload IPC, HTTP infrastructure, shared types, browser launching, captcha handling, scraping helpers, image resolvers, and shared renderer UI.
- Keep Downloaded playlist renderer behavior in `src/downloaded/pack-client.js`, pack-file persistence in the Downloaded store, and screenshot preparation in `src/downloaded/pack.ts`.
- Compile `src/core/actress-matching.ts` into the renderer before `src/core/ui/helpers.js`; server counts import the same pure helpers.
- Keep duplicate-quality matching shared by Crawl and Search in `src/core/duplicate-hiding.ts`; the renderer build compiles this helper for Search.
- Keep feature-specific code in its owning feature folder. Move code to `src/core/` only when it is genuinely shared or platform-level.
- Do not add source modules directly under `src/` or reintroduce legacy paths such as `src/server.ts`, `src/db.ts`, `src/scraper.ts`, or `src/search-scraper.ts`. The current source uses feature/core modules exclusively.

## Backend Conventions

- Register desktop HTTP API behavior through the feature `routes.ts` modules composed by `src/core/server/index.ts`; shared infrastructure routes (images and data events) live in `src/core/`. The desktop server binds to loopback. MCP has a dedicated optional loopback listener in `src/core/mcp/listener.ts`; optional authenticated LAN sharing is owned by `src/downloaded/lan-server.ts` and must not expose desktop management APIs.
- Use `AppContext` from `src/core/server/context.ts` for configuration, stores, and shared crawl state instead of introducing new module-level application state.
- Use the HTTP helpers in `src/core/server/http.ts` for JSON bodies/responses, SSE streams, and static files. Do not duplicate request-body or SSE boilerplate in feature routes.
- Preserve existing endpoint paths, response bodies, status codes, and SSE event shapes unless an API change is explicitly requested.
- Keep SQLite access behind the owning feature store (`src/results/store.ts`, `src/downloaded/store.ts`, or `src/actresses/store.ts`).
- Keep Playwright launching, captcha coordination, image-host resolution, and generic scraping utilities in `src/core/`.

## Events and Derived Caches

- Publish entry insert/delete/title/cast changes, Results hide/unhide changes, and actress insert/delete/name/alias changes at the owning store's persistence boundary through callbacks wired by `AppContext` to `src/core/data-events.ts`. This covers HTTP, crawl, scan, and MCP callers without duplicating invalidation hooks in each route. The current event stream supports count invalidation; it is not a complete change feed for tags, ratings, favorites, groups, or pack-file metadata.
- For cache invalidation, source features must not import another feature's cache or call its refresh functions. The consuming feature owns its derived cache and subscribes to domain events to invalidate it.
- Use `src/core/async-cache.ts` for shared asynchronous cache behavior: deduplicate concurrent loads, allow retries after failures, and discard results invalidated while in flight. Keep cached state scoped to the application context.
- Actress entry counts belong to `src/actresses/counts.ts`. Read grouped title/Cast text through the Results and Downloaded stores; share name/alias matching with the renderer via `src/core/actress-matching.ts`, counting each entry once. Totals cover all Downloaded entries and non-hidden Results, independently of temporary tab filters. Hiding or unhiding a Result must invalidate the count cache.
- Count and filter matching must stay identical: `castHaystack()` searches the title plus Cast text with parenthetical annotations removed, using case-insensitive name/alias substring matching. Actress card icons clear destination search/tag filters (and Results forum filters), exclude hidden Results, select the actress, and reload the list so displayed entries match the card count. Destination features own these navigation helpers; reject stale list responses after a newer load begins.
- Deliver renderer notifications through the shared `/api/events` SSE transport in `src/core/server/events.ts` and `src/core/ui/data-events.js`. Revalidate on reconnect because events may have been missed.
- Persist Actress sorting in `actressSort` (Name by default; favourites first; Downloaded or Results count descending). Sort within each group in grouped view, with names breaking ties. Reorder existing cards when asynchronous counts arrive. Results/Downloaded actress dropdowns follow `actressGrouped`, using named option groups when enabled and alphabetical flat options otherwise; preserve selection when rebuilding.
- Render Actress cards before requesting counts, update only count labels when responses arrive, and debounce refreshes during bursts of data changes. Reject stale responses after invalidation; show pending/unavailable states instead of a misleading zero.

Results requests with page or perPage use the Results store to filter and sort before paging. Keep unpaged responses as arrays for existing callers. Results loads pages on scroll in `src/results/client.js`. Search owns its numbered page controls.

## Renderer Conventions

- Treat each feature's `client.js` as the source for that tab's renderer behavior.
- Put renderer behavior shared by multiple tabs in `src/core/ui/`.
- Do not edit `public/app.js` directly; it is generated by `scripts/build-renderer.js` during `npm run build` (and is gitignored/untracked for that reason). Edits made straight to `public/app.js` build/run without error, so the mistake isn't visible until the next build silently overwrites them from the stale `client.js` — always change the owning feature's `client.js` and regenerate with `node scripts/build-renderer.js` or `npm run build`.
- When adding or moving renderer modules, update the ordered source list in `scripts/build-renderer.js`. The generated scripts are classic scripts sharing one global scope, so source order and globally unique top-level declarations matter.
- Keep `public/index.html` and `public/style.css` as static assets unless a task explicitly changes the frontend build model.

## TypeScript and Imports

- Use strict TypeScript for backend and Electron code.
- The project uses `module: "nodenext"` with CommonJS output. Use explicit `.js` extensions in relative TypeScript imports, for example `import { json } from "../core/server/http.js"`.
- Prefer `node:` specifiers for Node built-ins.
- Keep shared domain interfaces in `src/core/types.ts`; keep feature-only interfaces with their feature.
- Avoid `any`; narrow `unknown` values and use explicit request-body types.

## Build and Test

- Run `npm run build` after source changes. It cleans `dist/`, regenerates `public/app.js`, and compiles TypeScript.
- Run `npm test` after behavior changes. Tests use the Node test runner through `tsx`, so `better-sqlite3` must be built for the Node ABI first; if `npm test` fails with `NODE_MODULE_VERSION` mismatches, run `npm rebuild better-sqlite3`, then `npm run rebuild` to restore the Electron ABI before launching the app.
- Add focused tests under `test/` for extracted helpers, stores, parsers, and route infrastructure. Tests use the Node test runner through `tsx`.
- Browser tests require Chromium: install it with `npm run install-browsers` if absent. To explicitly use the bundled browser, run `PLAYWRIGHT_BROWSERS_PATH="$PWD/browsers" npm test`. Build before tests that load the generated renderer.
- If the `tsx` CLI IPC socket is blocked, `node --import tsx --test test/**/*.test.ts` avoids that socket; HTTP/browser tests still require local server/browser access. If parallel Node test workers fail with serialization errors, use `PLAYWRIGHT_BROWSERS_PATH="$PWD/browsers" node --import tsx --test --test-concurrency=1 test/**/*.test.ts`.
- For Electron or packaging changes, also verify `npm run electron`; use the relevant `npm run dist:<platform>` command when packaging behavior changes.
- Never commit credentials, passwords, local database paths, downloaded-folder paths, or other machine-specific values from `config.json`. The bundled default configuration is `config.template.json` (credentials-free); the live `config.json` is created inside Electron's user data directory at runtime.

## Change Discipline

- Make feature moves atomically: update imports, tests, Electron entry paths, and renderer build inputs in the same change.
- Avoid compatibility shims unless they are required for a staged migration; remove them once all imports use the canonical path.
- Preserve local data persistence and Electron security settings (`contextIsolation: true`, `nodeIntegration: false`). Expose renderer-requested native operations only through the minimal preload API. Optional MCP and authenticated LAN sharing expose local data only when enabled; preserve their listener boundaries and access controls.
- Keep architecture, source ownership, and implementation conventions in `AGENTS.md`; update it when the application design changes.
- Keep `README.md` focused on the product overview, user-facing features, and installation/build/run instructions. Update it when those change; do not add internal design notes or source-layout explanations.
