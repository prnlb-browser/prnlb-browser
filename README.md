# prnlb-browser

> **Your smart browser toolbox for pornolab.net** — crawl, search, and organize forum topics with ease.

---

[Download the latest release](https://github.com/prnlb-browser/prnlb-browser/releases/latest) · Windows x64 (`.exe`) · macOS Apple Silicon (`arm64.dmg`) or Intel (`x64.dmg`)

The installers include Chromium. Windows builds are unsigned. macOS builds use ad-hoc signing without Apple notarization. Your system may display a security warning.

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
- **📂 Results Browser** — Scroll to load more topics in batches of 50. Switching tabs keeps your place. Search titles, combine forum, actress, favourite, tag and visibility filters, and sort all matches by date, rating, file size or cast.
- **🗑 Downloaded deletion** — Config → Downloaded file deletion chooses Trash / Recycle Bin (default, including existing configurations) or permanent deletion. Applies to files, pack folders, and pack members. Trash uses the desktop app; failures preserve files and database records without falling back to permanent deletion. Record-only deletion keeps files on disk.
- **📥 Downloaded Library** — Point at a local folder of downloaded videos; each file is auto‑matched against pornolab search results to pull in title, cast, duration, size, and cover art, with search/sort and tagging to keep the library organized
- **📦 Packs** — Add a video folder as one library item with a searchable playlist, per-file previews, playback, tags, and filters; match screenshots from topic HTML or local OCR
- **⚙️ Torrent Actions** — Run a custom local script from Results or Search, track its progress, and optionally refresh the Downloaded library when it finishes
- **🎭 Actress Catalogue** — Maintain a searchable roster of actresses (with aliases and photos) used to cross‑reference "Cast" across every tab; sort by name, favourites, or Downloaded/Results counts
- **🔀 Play random** — Play a random video from the filtered Downloaded list, including visible videos inside packs.
- **Ratings** — Click the rating label in Results or Downloaded to set a value from 0 to 100; leave it blank to clear it. UI and MCP use the same saved rating.
- **❤️ Favorites** — Save and organize your favorite topics and actresses for quick access
- **📸 Screenshot Tool** — Capture and review topic previews, browse between items, and add Search items, hide Results, or play Downloaded items directly from the preview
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

## Manual release builds

Maintainers can open [Desktop release](https://github.com/prnlb-browser/prnlb-browser/actions/workflows/desktop.yml), choose **Run workflow** on `main`, and check the three installers in the draft under Releases. Publish the draft manually after testing. Use a new version in `package.json` and `package-lock.json` for each release. Pushes and tags never start this workflow.

## 🛠️ Build & Run

```bash
npm install              # install dependencies
npm run build            # generate renderer assets and compile TypeScript → dist/

# Desktop app (Electron)
npm run electron         # development mode
npm run dist:full        # build distributable for current platform
```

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
- **🎭 Каталог актрис** — Поиск по актрисам, псевдонимам и фотографиям с сопоставлением имён в поле «Состав» на всех вкладках; сортировка по имени, избранному и количеству загрузок или результатов
- **🔀 Случайное видео** — Воспроизведение случайного видео из отфильтрованного списка загрузок, включая видимые видео внутри паков.
- **Оценки** — Нажмите на оценку в результатах или загрузках, чтобы задать значение от 0 до 100; оставьте поле пустым, чтобы удалить оценку. Интерфейс и MCP используют одну сохранённую оценку.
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

## Скачать приложение

Откройте [последний релиз](https://github.com/prnlb-browser/prnlb-browser/releases/latest) и выберите файл для своей системы.

- Windows x64 — `win-x64.exe`
- macOS с чипом Apple — `mac-arm64.dmg`
- macOS с процессором Intel — `mac-x64.dmg`

Chromium уже включён. Установщик Windows без подписи. Для macOS используется подпись ad-hoc без нотарификации Apple. Система может вывести предупреждение.

Для выпуска новой версии обновите номер в `package.json` и `package-lock.json`. В [Desktop release](https://github.com/prnlb-browser/prnlb-browser/actions/workflows/desktop.yml) нажмите **Run workflow** для ветки `main`. Проверьте три установщика в черновике Releases и опубликуйте его вручную. Пуши и теги сборку не запускают.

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
