# prnlb-browser

> **Your smart browser toolbox for pornolab.net** — crawl, search, and organize forum topics with ease.

---

## 📸 At a Glance

<p float="left">
  <img src=".github/assets/01-crawl.png" width="45%" alt="Crawl tab" />
  <img src=".github/assets/02-crawl-results.png" width="45%" alt="Results browser" />
</p>
<p float="left">
  <img src=".github/assets/03-screens.png" width="45%" alt="Screenshot tool" />
  <img src=".github/assets/04-search.png" width="45%" alt="Tracker search" />
</p>
<p float="left">
  <img src=".github/assets/05-downloaded.png" width="45%" alt="Downloaded library" />
  <img src=".github/assets/06-downloaded-details.png" width="45%" alt="Downloaded item detail" />
</p>
<p float="left">
  <img src=".github/assets/07-actresses.png" width="45%" alt="Actress catalogue" />
  <img src=".github/assets/08-actresses-details.png" width="45%" alt="Actress detail" />
</p>

---

## ✨ Features

- **🔍 Smart Crawler** — Automatically browse forums, collect topics, and extract rich metadata (title, cast, duration, file size, torrent links, and more)
- **🔎 Tracker Search** — Search pornolab.net's live tracker directly (scoped by category), then add any result straight into your local database
- **📂 Results Browser** — Full‑text search, filter by forum or actress, hide topics you're not interested in, and tag topics (e.g. "to download") to keep your local database organized
- **📥 Downloaded Library** — Point at a local folder of downloaded videos; each file is auto‑matched against pornolab search results to pull in title, cast, duration, size, and cover art, with search/sort and tagging to keep the library organized
- **🎭 Actress Catalogue** — Maintain a searchable roster of actresses (with aliases and photos) used to cross‑reference "Cast" across every tab
- **❤️ Favorites** — Save and organize your favorite topics and actresses for quick access
- **📸 Screenshot Tool** — Capture and review topic previews without leaving the app
- **⏱️ Screen Time** — See active time spent in the app today and a local day-by-day summary for the last 14 days
- **🧠 Deduplication** — Safe to re‑run: already‑scraped topics and previously scanned files are skipped automatically
- **🖥️ Desktop App** — Native macOS / Windows / Linux builds available (powered by Electron)
- **🔌 Embedded MCP Server** — Optionally expose local tools for crawling, searching, organizing items, analysing scaled screenshots, and managing actresses
- **🌐 Local Network HTTP Server** — Optionally share a read-only Downloaded library with other devices to browse, play, and download files using a username and access key

---

## 🚀 Quick Start

```bash
npm install
npm run electron
```

---

## 🛠️ Build & Run

```bash
npm install              # install dependencies
npm run build            # generate renderer assets and compile TypeScript → dist/

# Desktop app (Electron)
npm run electron         # development mode
npm run dist:full        # build distributable for current platform
```

The source is organized by application tab under `src/config`, `src/crawl`,
`src/results`, `src/search`, `src/downloaded`, and `src/actresses`. Shared
platform, server, scraping, image, and renderer functionality lives under
`src/core`.
`public/app.js` is generated from the feature `client.js` files and the Downloaded playlist module `src/downloaded/pack-client.js` during builds. Pack-file metadata is persisted by the Downloaded store; screenshot preparation lives in `src/downloaded/pack.ts`.
The build also compiles the shared `src/core/duplicate-hiding.ts` helper for Search.

Duplicate Topics settings apply to Crawl and the current Search results page.
Search hides matching quality variants as duration details load, and updates when
duplicate settings are saved.

The embedded MCP server is disabled by default. Enable it in the Config tab and
copy the displayed local `/mcp` endpoint into an MCP client. It listens only on
its own loopback HTTP server on the configurable port (3002 by default).
Port changes save automatically and apply immediately. Screenshot tools return MCP image content scaled
to a maximum dimension of 600 pixels by default; `every`, `offset`, and `limit`
can be used to sample large screenshot sets. Downloaded list and detail responses
include `type` and `kind`, both `file` or `pack`.

Local network sharing is disabled by default. Enable it under **Config → Local
network sharing** and save, then open a displayed HTTP address on another device
and sign in with the shown username and access key. Browsers that block cookies
automatically use a private session URL, valid for up to 12 hours. Treat that URL
like a password; changing sharing credentials or stopping sharing ends the session.
Packs have a **Browse files** view with file search, previews, playback, and individual
downloads. Hidden pack files are omitted. Pack metadata and previews use the saved
playlist prepared by the desktop app.
Keep the app running; playback
depends on browser format support. Use a trusted local network and do not forward
the sharing port to the internet.

A credentials-free `config.template.json` is bundled with the app so the
defaults are present on first launch; the actual `config.json` (with any
credentials you enter) is created and stored only inside Electron's user
data directory and is gitignored.

Screen-time data is also stored locally in the Electron user data directory.
Only time while the app window is active is counted; tracking can be disabled
from the Config tab, and no usage data is sent anywhere.

---

## ❤️ Support

If you find this tool useful, consider supporting the project:

```
BTC  — bc1q7q0536ctrllvf7sp0ghlw2evwz75jn7x7nzc79
ETH  — 0x87c7CB3d62Bc70A19638A01064B2028fB89E37BF
```

---

## ⚠️ Disclaimer

This is an **unofficial third‑party tool** and is not affiliated with, endorsed by, or connected to pornolab.net in any way. The author is not responsible for how you use this software.

**No telemetry, no tracking.** The app does not collect any usage metrics, analytics, or personal data. All scraped information is stored **locally** on your machine; optional MCP and local network sharing provide access when enabled. Your credentials and database stay entirely under your control.

---

## 🇷🇺 Сборка и запуск Electron‑приложения

```bash
# 1. Установить Node.js (если ещё не установлен): https://nodejs.org

# 2. Перейти в папку проекта
cd prnlb-browser

# 3. Установить зависимости
npm install

# 4. Собрать дистрибутив для текущей платформы (macOS / Windows / Linux)
npm run dist:full
```

Готовый установщик появится в папке `release/`.

## Torrent action scripts

In **Config → Torrent action**, enable the action, enter one script, optionally enable
**Refresh Downloaded after successful execution**, and save. Results and Search use
this action; disabling it restores their ordinary Torrent links. Select a Downloaded
folder before running a task.

Scripts run locally under the app user's account with Bash on macOS/Linux or
Windows PowerShell (`powershell.exe`) on Windows. They receive these environment variables:

| Variable | Value |
| --- | --- |
| `TORRENT_FILE` | Absolute path to the authenticated, temporary `.torrent` download |
| `DOWNLOADED_FOLDER` | Absolute Downloaded folder captured when the task started |
| `TOPIC_URL` | Tracker topic URL |
| `TOPIC_TITLE` | Topic title |

For example, access the paths as `"$TORRENT_FILE"` and `"$DOWNLOADED_FOLDER"` in Bash,
or `$env:TORRENT_FILE` and `$env:DOWNLOADED_FOLDER` in PowerShell. The working directory
is the task's temporary directory. No interactive shell profile is loaded.

Exit code 0 means success. In Bash, use `set -e` or explicitly propagate command failures;
in PowerShell, terminating errors fail the script, and native programs should have
failures propagated with `exit $LASTEXITCODE`. The app deletes temporary files after
the script ends. Copy the torrent to a persistent location before launching a background
consumer that needs it later, and redirect that process's output if it outlives the script. If refresh must discover finished downloads, the script
must wait for those downloads before exiting.

Tasks run asynchronously without a timeout. The Config tab badge shows the active
count and opens the task panel, which contains stages, elapsed time, live stdout/stderr,
cancellation, and dismissible results. Output retains the latest 64 KB per task;
history is kept in memory until app exit (up to 50 undismissed tasks). Cancelling stops
the script process tree and skips refresh; it does not undo work already performed by
the script. Automatic refresh uses the Downloaded tab’s Refresh progress, status,
controls, and filtered list update. Manual and automatic Downloaded scans are serialized. A refresh already
in progress stops at its next cancellation check. Closing the app cancels active tasks.

Downloaded packs can be added with **Add pack folder** next to **Add File**. Both imports ask whether to search Pornolab automatically; choose Cancel to import without searching, then use **Set topic URL** later. Packs occupy one library card; **Play list** opens their videos with individual previews, names, durations, sizes, and playback buttons. Folder scans skip existing pack folders and preserve their records and previews. Automatic topic screenshots come from the topic HTML: each file is matched by filename to a child spoiler title under **Скриншоты**, and its image is taken only from that child’s body. In **Config → Pack screenshots**, choose **HTML parsing (default)** or **OCR**. OCR resolves all first-post images and reads filenames from their top headers, independently of page labels or image order. It runs locally with bundled English and Russian Tesseract data and takes longer on the first pass. OCR uses exact filenames; unreadable, missing or ambiguous matches fall back to a frame from the actual video. Matching runs before pack addition completes and on explicit refresh, using the currently saved method. Opening a playlist only loads saved previews, even if the method changed or images are missing. Use the playlist’s **Refresh** button to rematch existing files; manual image overrides are preserved. Local frame extraction and duration probing use optional `ffmpeg` and `ffprobe` executables on PATH. When these tools or a supported preview are unavailable, playback remains available with an explicit missing-preview/length label. Deleting a pack folder deletes all its contents; **Delete DB record** keeps the folder.

Pack imports resolve and save per-file screenshots and probe media details before completing. The playlist supports search, the shared tag dialog, topic-style visibility and tag filters, and sorting by name, size, length, resolution or modification date. Hover or focus a row screenshot to enlarge it. **⋯ → ✏️ Edit** keeps the real file name and size read-only, allows duration edits, accepts an image URL or a local image through the image section’s **📂 Choose file** button, and supports the same Download / Resolve and Remove image controls as topic editing; per-file tags, visibility and screenshot overrides persist across restarts. **Delete File** removes that video from disk and from its pack.

Downloaded-item image sections support the same **📂 Choose file** button for local images. Pack-file duration edits are saved and used for sorting, and persist through media preparation.
