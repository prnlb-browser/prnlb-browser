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
- **🗑 Downloaded deletion** — Config → Downloaded file deletion chooses Trash / Recycle Bin (default, including existing configurations) or permanent deletion. Applies to files, pack folders, and pack members. Trash uses the desktop app; failures preserve files and database records without falling back to permanent deletion. Record-only deletion keeps files on disk.
- **📥 Downloaded Library** — Point at a local folder of downloaded videos; each file is auto‑matched against pornolab search results to pull in title, cast, duration, size, and cover art, with search/sort and tagging to keep the library organized
- **📦 Packs** — Add a video folder as one library item with a searchable playlist, per-file previews, playback, tags, and filters; match screenshots from topic HTML or local OCR
- **⚙️ Torrent Actions** — Run a custom local script from Results or Search, track its progress, and optionally refresh the Downloaded library when it finishes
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
Keep the app running. While an authenticated sharing page is connected or a file
is being transferred, the desktop app prevents automatic system sleep while
allowing the screen to turn off. Closing the last page releases this immediately
when the browser sends its goodbye; lost connections expire after 90 seconds.
Torrent custom scripts also keep the computer awake until they exit, fail, or finish
cancelling. Sleep is allowed again once all scripts have stopped and no sharing
clients or transfers remain. Playback depends on browser format support. Use a trusted local network and do not forward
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

## 🇷🇺 Возможности

- **🔍 Умный краулер** — Обход разделов форума, сбор тем и метаданных: название, актрисы, длительность, размер, ссылки на торренты и другое
- **🔎 Поиск по трекеру** — Поиск на pornolab.net по категориям с добавлением результатов в локальную базу
- **📂 Просмотр результатов** — Полнотекстовый поиск, фильтры по разделам и актрисам, скрытие тем и теги для организации базы
- **📥 Библиотека загрузок** — Сопоставление локальных видео с темами pornolab.net, загрузка метаданных и обложек, поиск, сортировка и теги
- **📦 Паки** — Добавление папки с видео одной записью: плейлист с поиском, превью, воспроизведением, тегами и фильтрами; подбор скриншотов из HTML темы или с помощью локального OCR
- **⚙️ Действия с торрентами** — Запуск своего локального скрипта из результатов или поиска, просмотр хода выполнения и обновление библиотеки после завершения по желанию
- **🎭 Каталог актрис** — Поиск по актрисам, псевдонимам и фотографиям с сопоставлением имён в поле «Состав» на всех вкладках
- **❤️ Избранное** — Быстрый доступ к любимым темам и актрисам
- **📸 Скриншоты** — Создание и просмотр превью тем прямо в приложении
- **⏱️ Экранное время** — Активное время в приложении за сегодня и локальная статистика за последние 14 дней
- **🧠 Удаление дублей** — Уже собранные темы и просканированные файлы автоматически пропускаются
- **🖥️ Настольное приложение** — Сборки для macOS, Windows и Linux на Electron
- **🔌 Встроенный MCP-сервер** — Опциональный доступ к локальным инструментам сбора, поиска, организации данных, анализа уменьшенных скриншотов и управления каталогом актрис
- **🌐 HTTP-сервер для локальной сети** — Доступ к библиотеке загрузок с других устройств для просмотра, воспроизведения и скачивания по имени пользователя и ключу доступа

---

## 🇷🇺 Поддержка

Если приложение вам полезно, поддержите проект:

```
BTC  — bc1q7q0536ctrllvf7sp0ghlw2evwz75jn7x7nzc79
ETH  — 0x87c7CB3d62Bc70A19638A01064B2028fB89E37BF
```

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
