These fixtures were fetched from the real topic pages on 2026-11-04:

- https://pornolab.net/forum/viewtopic.php?t=3316214 — 6 scene screenshots under Скриншоты → Scenes; scene titles have no file extensions and images link to Fastpic viewer pages.
- https://pornolab.net/forum/viewtopic.php?t=3321936 — 52 screenshots, including separate IMG_3955.MP4 and IMG_3843.MP4 sections.
- https://pornolab.net/forum/viewtopic.php?t=3321691 — 32 screenshots with filenames containing spaces and parentheses.

Each HTML file is the complete first `.post-user-message` element captured after the forum initialized its spoilers in Chromium. This preserves the real `.sp-head`, duplicate `.sp-title`, nested sections, poster images, links, and encoded characters. No screenshot binaries, cookies, credentials, or surrounding account UI are included.

The checked-in expected JSON pairs come from the corresponding spoiler title and image/link in the separately fetched Windows-1251 page source, decoded to Unicode. They are fixed test data, not output from the application parser. All 90 pairs are asserted, including durations. Tests also replace duplicate body titles and add misleading body filenames while leaving the actual section headings intact.

Tests load these snapshots locally and block all network requests. Chromium must be installed (`npm run install-browsers`); the existing bundled `browsers/` directory is used when present.
