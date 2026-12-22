# Changelog

All notable changes to this project are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/):
`MainVersion.SecondaryVersion.Other` (e.g. `1.2.1`).

## [Unreleased]

## [5.4.0] - 2026-12-21

_Installable everywhere._

### Added
- PWA support: a web manifest, 192/512 icons, theme colors and a service worker
  with an offline shell - the web app can be installed on Android and iOS
  ("Add to Home Screen").
- Linux build target (AppImage) plus a GitHub Actions workflow that builds it on
  Ubuntu (AppImage cannot be built from Windows) and attaches it to the release.

## [5.3.2] - 2026-12-21

### Fixed
- Phone layout: the chat column scrolls as a whole (the controls panel could be
  taller than the screen), the composer sticks to the bottom, and the page uses
  the dynamic viewport height.
- Auto-scroll after new ideas works in both layouts (scrolls the last item into view).
- The web server's "no API key" message now points to the Providers tab instead
  of only mentioning `SPARK_API_KEY`.

## [5.3.1] - 2026-12-21

### Fixed
- The web server crashed on startup when `SPARK_API_KEY` was not set (a
  `provider` reference had leaked outside a request handler). It now starts and
  asks visitors to bring their own key under Providers.
- Added a smoke test for running the web server without a server key.

## [5.3.0] - 2026-12-21

_Small screens, small extras._

### Added
- Mobile-friendly layout: stacked chat view, horizontally scrolling board
  columns, wrapped toolbars and full-width dialogs on narrow screens.
- Shortcut cheat sheet, opened with `?`.
- Three new idea flavors: worldbuilding, app feature and marketing angle.
- Deployment ready: `Dockerfile`, `.dockerignore` and concrete deploy steps in
  the README (Render/Railway/Fly.io or Docker).

## [5.2.2] - 2026-12-21

### Changed
- The tutorial is more compact (shorter copy, tighter layout) so every step fits
  without scrolling in a normal window.

## [5.2.1] - 2026-12-21

### Fixed
- The tutorial dialog could be cut off in short windows: it now caps its height
  and scrolls its body while keeping the navigation buttons visible.

## [5.2.0] - 2026-12-21

_A guided first run._

### Added
- First-run tutorial: a six-step tour (generate, connect a provider, board,
  deep-dive actions, sharing/sync) shown only on a fresh install - and
  reopenable via Settings → Show tutorial. Finishing or skipping marks it seen.

## [5.1.1] - 2026-12-21

_Leaner under the hood - same features._

### Changed
- `main.js` split into services under `main/services/`: providers, generation,
  chats/board, cloud/data and menus (main.js is now window + lifecycle wiring).
- Added `npm run pack` for quick unpacked builds, and tightened ESLint for the
  multi-file renderer scripts.
- Architecture docs updated.

## [5.1.0] - 2026-12-21

_Share what you make, and shape prototypes on the spot._

### Added
- Share: "Share" on a chat and "Share board" export a polished standalone HTML
  page, or copy a self-contained link (the content is gzipped into the URL hash,
  so no server is needed). Share links open a read-only view with "Import to board".
- Prototype growth: the ⚡ dialog has a refine box (describe a change and the model
  updates the prototype), a Maximize toggle and "Open in browser".
- Web endpoint `/api/refine-prototype`.

## [5.0.0] "Aquila" - 2026-12-21

_Everyone brings their own key._

### Added
- Multi-user web: the browser build accepts a per-request provider (Base URL,
  model, API key) from the Providers tab, so every visitor can use their own API
  key. The server's `SPARK_*` env config remains the fallback.
- The web Providers tab can store an API key (in that browser's localStorage)
  and test the connection directly against the provider.

### Changed
- On the web, `SPARK_API_KEY` is no longer required if users configure a provider.

## [4.5.0] - 2026-12-21

_Stories and a judging eye._

### Added
- Storyboard: the 🎬 button on a board card turns an idea into a logline,
  genre/tone, characters with arcs, scenes grouped by act, themes and an
  opening line. Saved on the card; Redo regenerates. Web endpoint `/api/storyboard`.
- AI-judged tournament: a "🤖 AI judge" toggle lets the model weigh each match -
  favoring your learned preferences - and shows its pick with a reason and the
  **trade-off** of the losing idea. Accept or override by hand. Web endpoint `/api/judge`.

## [4.4.0] - 2026-12-21

_Sync everywhere._

### Added
- Cloud sync in the web version: the browser build loads the same Supabase
  client (`/cloud.js`) and can sign in, sync chats and the board, and keeps
  tombstones - matching the desktop app.
- The Cloud sync section is now available in the web settings (only the
  data-folder shortcut stays desktop-only).

### Changed
- `lib/cloud.js` is environment-agnostic (Node and browser).

## [4.3.2] - 2026-12-21

### Changed
- Dependency refresh: `npm audit fix` updated 8 transitive packages. The
  remaining advisories are in build-time tooling (electron-builder's chain) or
  electron-updater's nested semver; fixing those would mean downgrading.

## [4.3.1] - 2026-12-20

### Fixed
- The `dist` script forced the portable target, so the NSIS installer and the
  `latest.yml` update metadata were never built. Auto-update now has artifacts.

## [4.3.0] - 2026-12-20

_It updates itself._

### Added
- Auto-update (`electron-updater`): installed copies check GitHub Releases on
  launch, download in the background and install on quit.
- NSIS installer target alongside the portable exe (auto-update needs an
  installed app; the portable exe stays manual).

## [4.2.0] - 2026-12-20

_Community signals, on your terms._

### Added
- Opt-in community feedback (off by default): when enabled and signed in, your
  ratings are shared anonymously and community hints are added to the prompt.
- Personal preferences always come first - community signals are a clearly
  labeled secondary hint.
- `supabase/community.sql` for the shared table (idea text, rating and flavor
  only - never your prompts or topics).

## [4.1.0] - 2026-12-20

_Spark learns your taste._

### Added
- Like / dislike buttons on idea cards. Ratings are stored with their flavor and
  topic, and the most relevant ones are added to the prompt as a taste guide -
  the same chat and flavor weigh most, then similar topics.
- Feedback lives in `feedback.json` (web: localStorage) and is passed to the web
  server, so browser users get the same personalization.

### Notes
- Personalization is local only; nothing is shared between users. Aggregating
  "what everyone wants" would need an opt-in sharing design.

## [4.0.0] "Draco" - 2026-12-20

_Your ideas, on every device._

### Added
- Cloud sync through your own Supabase project: chats and board sync between
  devices with a per-entity merge (last write wins by `updatedAt`) and
  tombstones so deletions propagate instead of resurrecting.
- Cloud section in Settings: project URL + anon key, email/password sign-in and
  sign-up, "Sync now", and background sync every 5 minutes.
- `supabase/schema.sql` and a setup guide.
- API keys are never synced - each device keeps its own, encrypted.

## [3.5.5] - 2026-12-20

### Fixed
- Model selection after Test connection: a model list now appears under the
  Model field and fills it when chosen. The datalist alone could look empty
  because browsers filter it by the text already in the field.

## [3.5.4] - 2026-12-20

### Changed
- Errors are now plain-language and actionable: provider/key mismatches, rejected
  keys, unknown models, rate limits, provider outages and network failures each get
  a specific message instead of raw HTTP/JSON dumps - on desktop and web alike.

## [3.5.3] - 2026-12-20

### Fixed
- API keys were sent as `[object Object]` because `safeStorage.decryptStringAsync`
  resolves to `{ result }` - the decrypted string is now used.
- Encrypt/decrypt now use the async safeStorage APIs (the sync ones are deprecated).
- 401 errors now name the likely provider mismatch (e.g. a Groq key with an OpenAI Base URL).

## [3.5.2] - 2026-12-20

_Smoother everywhere._

### Changed
- Motion pass: view transitions between Chats/Board/Providers, dialog entrance
  animations, hover lift on idea and board cards, staggered board cards, a star
  pop, and smooth scrolling - all disabled when the OS asks for reduced motion.

## [3.5.1] - 2026-12-20

_A polish pass._

### Added
- `aria-label`s on icon-only buttons, a web favicon, and `.gitattributes` for
  consistent line endings.

### Changed
- Focus rings, themed scrollbars, keyboard-reachable card actions, and toasts
  moved to the bottom-right corner so they no longer cover the composer.
- README feature list and architecture notes brought up to date.

### Fixed
- Enter no longer sends a message while an IME composition is active.
- Removed the unused `openLink` bridge.

## [3.5.0] - 2026-12-20

_Drag to fit._

### Added
- The chats sidebar is resizable (drag its edge, 180-480 px) and the width is
  remembered across launches.

### Fixed
- Replaced the deprecated `safeStorage.decryptString` with its async variant.

## [3.4.0] - 2026-12-20

_Providers get their own home._

### Added
- Providers tab (Chats | Board | Providers): saved API profiles as cards you can
  use, edit, test, delete (with undo) or add.

### Changed
- The title-bar provider dropdown and the provider section in Settings were
  replaced by the Providers tab.

## [3.3.0] - 2026-12-20

_Your keys, organized and protected._

### Added
- Provider profiles: save multiple API setups (name, Base URL, model, key) and
  switch between them from the title bar; the last used one is remembered.
- API keys are encrypted at rest with the OS credential storage
  (Electron `safeStorage`) and never sent to the UI - it only shows whether a
  key is saved.
- Existing single-provider settings are migrated to a "Default" profile automatically.

### Changed
- Backups still exclude API keys, and importing a backup keeps your saved keys.

## [3.2.0] - 2026-12-20

_More ways to capture, tidy and shape ideas._

### Added
- Board search: filter board cards by title, pitch, notes or tags.
- Tags on board cards (comma separated, shown as coloured chips).
- Smart chat titles: the first exchange gets a short AI-generated title.
- Undo for deletes: removing a chat or board card shows an Undo toast.
- Edit ideas: double-click a board card's title or pitch to edit it inline.
- House style: a custom instruction field in Settings, appended to every chat's system prompt.
- Import/Export: back up or restore chats, board and settings as JSON (the API key is never exported).

## [3.1.1] - 2026-12-20

_Cleaner foundations: a modular renderer, CI, linting and docs._

### Added
- GitHub Actions workflow running lint and tests on every push.
- `docs/ARCHITECTURE.md` describing processes, data files and the IPC surface.
- ESLint and Prettier setup (`npm run lint`, `npm run format`).

### Changed
- The renderer is split into focused files: core, settings, chat, board, dialogs, init.

## [3.1.0] - 2026-12-20

_Turn any idea into a working mini web app._

### Added
- Bring ideas to life: the ⚡ button on a board card builds a small working HTML
  prototype of the idea and previews it in a sandboxed iframe. Prototypes are
  saved on the card, can be rebuilt, and exported as `.html`. The preview gets a
  strict CSP (no network access) on top of the iframe sandbox.
- Web endpoint `/api/prototype` for the same feature.

## [3.0.0] "Cygnus" - 2026-12-20

_Expand one idea into a structured plan._

### Added
- Develop idea: the ✎ button on a board card expands an idea into a structured
  development - punchier name, elevator pitch, audience, strengths, critique,
  first steps, risks and a verdict. It is saved on the board card and can be
  reopened or redone. Available on desktop and web (`/api/develop`).

## [2.2.2] - 2026-12-20

_A knockout tournament to crown the best idea._

### Added
- Idea Tournament: select 2+ ideas on the board and knock them out in pairs
  until one champion is left. Shows the round/match progress and lets you copy
  the champion.

## [2.1.2] - 2026-12-20

_Fuse two ideas into one._

### Added
- Remix: select two ideas on the board and fuse them into one new idea, which
  is added to the board. Works in the desktop app and on the web (`/api/remix`).

## [2.0.2] - 2026-12-20

_Board deletes update instantly, and buttons pop when clicked._

### Added
- Small pop animation when clicking buttons.

### Fixed
- Removing an idea from the board updates the board immediately. The toast
  container was declared after the scripts, so `toast()` crashed after every
  action and skipped the refresh that followed it.

## [2.0.1] - 2026-12-20

_The board actually opens._

### Fixed
- The Board view crashed on open (`#chat-view` was missing), so pinned ideas
  never appeared. Pinning itself already worked and saved the ideas.

## [2.0.0] "Lyra" - 2026-12-20

_Ideas get a home: a four-column board._

### Added
- Idea Board: pin ideas from any chat (📌 on the card, or right-click → Pin to
  board) and manage them on a four-column board:
  Spark → Exploring → Building → Parked.
- Board cards can be dragged between columns and have inline notes.
- View switcher in the title bar (Chats / Board).
- The board is stored separately (`board.json`); the web version keeps it in localStorage.

## [1.5.2] - 2026-12-20

_The topic field is back on the card for new chats._

### Fixed
- The topic field is back on the controls card when starting a new chat: the
  input now lives in the card for new chats and docks to the bottom composer
  inside a chat.

## [1.5.1] - 2026-12-19

_Chat-style layout: composer at the bottom._

### Changed
- The message composer now sits at the bottom of the window, chat-style; the
  controls card is only shown when starting a new chat.

## [1.5.0] - 2026-12-19

_A pile of small conveniences._

### Added
- Quality-of-life batch:
  - Enter sends, Shift+Enter adds a newline.
  - Rename chats (double-click a chat title or right-click → Rename).
  - Search chats from the sidebar.
  - Window size/position and the last opened chat are restored on launch.
  - Regenerate the last answer with one click.
  - The message box grows with your text.
  - Toasts for copy/save feedback.
  - Ctrl+N starts a new chat.

## [1.4.0] - 2026-12-19

_Threads: chats with follow-up messages._

### Added
- Multiple chats: every generation is a chat thread listed in the sidebar, with
  a "＋ New" button, and follow-up messages that keep the conversation context
  ("make #2 cozier", "more like the bakery one").
- Follow-up messages render as chat bubbles above their ideas.

### Changed
- The sidebar now lists chats instead of one-shot generations; older history
  entries are migrated into chats automatically.
- Rerolls and favorites are stored in the chat they belong to.

## [1.3.3] - 2026-12-19

_Model suggestions and clearer model errors._

### Fixed
- Model errors now explain how to fix them: after a successful connection test
  the Model field suggests the provider's real model ids, and a "model does not
  exist" API error points to Settings.

## [1.3.2] - 2026-12-19

_Provider URL reconciliation on test and save._

### Fixed
- Provider auto-fill now also runs when testing or saving, so an already-saved
  `gsk_` key with an OpenAI Base URL is corrected even if the key is not retyped.

## [1.3.1] - 2026-12-19

_Clearer connection errors and Groq auto-fill._

### Fixed
- Test connection with a Groq key no longer fails with a bare "HTTP 401 from /models":
  the settings now auto-fill the matching Base URL (and model) when a `gsk_` key is
  pasted, and the error message shows the URL that was called plus the provider's
  own error text.

## [1.3.0] - 2026-12-19

_More settings, a creativity slider and a light theme._

### Added
- Settings: default idea count, flavor and tone; streaming on/off; history limit;
  open data folder; clear history.
- Creativity slider on the main panel (maps to the LLM temperature).
- Light theme toggle next to the Settings button.

## [1.2.1] - 2026-12-19

_Tidy the project: store module, tests, license, metadata._

### Added
- Build archive: `npm run dist` keeps a copy of every exe in `releases/`.
- `npm test`: end-to-end smoke test (mock LLM server, streaming parse, store, web endpoints).
- `LICENSE` (MIT), `.editorconfig` and package metadata (repository, keywords, engines).

### Changed
- Config and history persistence moved to `lib/store.js`; `main.js` is now only
  window and IPC wiring.

## [1.2.0] - 2026-12-19

_Right-click menus everywhere._

### Added
- Right-click context menus:
  - on idea cards: Copy idea, Reroll, Toggle favorite, More like this
  - on history items: Load, Delete
  - in text fields: Cut, Copy, Paste, Select all

## [1.1.0] - 2026-12-19

### Added
- Streaming ideas: cards appear as the model writes them, one JSON object per line.
- History sidebar with past generations and per-idea favorites (starred filter).
- Reroll a single idea without regenerating the whole batch.
- Idea "flavors": startup, story seed, product, game concept and names.
- Export toolbar: copy all, save as Markdown, save as JSON.
- "Test connection" button in Settings.
- Custom app icon (rendered procedurally by `scripts/make-icon.js`).
- Web version: `npm run web` serves the same UI with a tiny zero-dependency
  Node backend (`web/server.js`), configured with `SPARK_*` env vars.

### Changed
- Renamed the app to **Spark** (window title, header, installer name); settings
  are migrated automatically from the old "Idea Generator" config folder.
- LLM logic moved to a shared `lib/llm.js` used by both the desktop app and the web server.
- The version number is shown in the title bar.

### Fixed
- Web streaming could duplicate ideas when the model response ended with a newline.

## [1.0.0] "Orion" - 2026-12-19

_The first release: an LLM idea generator for desktop._

### Added
- Electron desktop app with a native window.
- LLM-powered idea generation via any OpenAI-compatible API
  (OpenAI, Groq, Together, local Ollama, …).
- Topic input with configurable idea count, tone, audience and constraints.
- Idea cards with one-click **Copy** and **More like this**.
- Settings dialog for base URL, model and API key, stored locally in the
  user data folder.
- Dark theme UI.

### Distribution
- Windows portable `.exe` build via electron-builder.
