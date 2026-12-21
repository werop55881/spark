# Architecture

Spark is one UI that runs in two shells: an **Electron desktop app** and a
**zero-dependency web server**. The browser code is shared; only the "platform
adapter" differs.

```
                    renderer/ (shared UI)
                  ┌───────────────────────┐
  Electron  ──────┤ platform.js: no-op    │  window.api = preload bridge
  Web       ──────┤ platform.js: fills   │  window.api = fetch-based adapter
                  └───────────────────────┘
```

Everything the UI does goes through `window.api`. On the desktop the preload
script provides it over IPC; on the web `platform.js` provides an equivalent
implementation backed by `fetch` and `localStorage`.

## Processes

| Process | File | Role |
| ------- | ---- | ---- |
| Main | `main.js` | Window, lifecycle and service wiring |
| Main services | `main/services/*.js` | `providers` (keys + config IPC), `generation` (all LLM features), `chats` (chats, board, state), `cloud` (sync + data tools), `menus` (right-click menus). Each factory registers its own IPC handlers |
| Preload | `preload.js` | `contextBridge` - exposes `window.api` (context isolation on, no Node in the page) |
| Renderer | `renderer/*.js` | The UI. Classic scripts sharing one global scope |
| Web server | `web/server.js` | Serves `renderer/` as static files and proxies generation via `/api/*` (per-user provider credentials supported) |

## Renderer scripts (load order matters)

Classic scripts share a single global scope, so files are loaded in dependency
order from `renderer/index.html`:

1. `platform.js` - defines `window.api` on the web (no-op in Electron)
2. `app.js` - element references (`els`), shared state, helpers
3. `settings.js` - preferences, theme, data import/export
4. `providers.js` - the Providers tab (API profiles, connection test)
5. `chat.js` - idea cards, sending, streaming, sidebar, export
6. `board.js` - board columns, drag-and-drop, remix, tournament
7. `dialogs.js` - develop, storyboard and prototype dialogs
8. `share.js` - standalone HTML export and share links
9. `tutorial.js` - the first-run tour
10. `init.js` - keyboard shortcuts and startup

Functions may be used across files even when declared in another one; `init.js`
runs last, after every listener is registered.

## Shared Node modules

- `lib/llm.js` - prompt building, JSONL streaming parser, OpenAI-compatible
  `callLLM`, idea/development/prototype parsers. Used by both `main.js` and
  `web/server.js`.
- `lib/store.js` - JSON persistence (config, chats, board, UI state).
- `lib/cloud.js` - Supabase REST client (auth, pull/push) and the pure merge
  logic used by cloud sync. Schema + setup: `supabase/`.
- `lib/feedback.js` - selects the most relevant likes/dislikes and formats them
  as a taste guide for the prompt.

## Data files (desktop)

Stored in Electron's `userData` folder (`%APPDATA%\Spark` on Windows):

| File | Contents |
| ---- | -------- |
| `config.json` | Provider profiles (API keys OS-encrypted), defaults, streaming, history limit, theme, house style |
| `history.json` | Chat threads (`messages` with ideas) |
| `board.json` | Pinned ideas with status, notes, tags, development, prototype |
| `feedback.json` | Like/dislike ratings with their idea, flavor and topic |
| `state.json` | Window bounds, sidebar width, last opened chat, cloud session, tombstones |

Web builds keep chats, board and settings in `localStorage`, and can sync
through the same Supabase client (served to the browser at `/cloud.js`).

## IPC surface

| Channel | Direction | Purpose |
| ------- | --------- | ------- |
| `chat:send`, `chat:regenerate` | invoke | Generate ideas (streamed via `ideas:idea` events) |
| `ideas:reroll`, `ideas:remix`, `ideas:develop`, `ideas:prototype` | invoke | Single-shot LLM helpers |
| `history:*` | invoke | List / delete / clear / rename chats, toggle favorites |
| `board:*` | invoke | List / add / update / delete board items |
| `config:*` | invoke | Get / set / test provider settings |
| `state:*` | invoke | Window bounds, sidebar width and last chat |
| `cloud:*` | invoke | Supabase config, sign in/up/out, sync |
| `export:save` | invoke | Native save dialog and file write |
| `menu:show` / `menu:action` | invoke / event | Native context menus |
| `ideas:idea` | event | One streamed idea |

## Testing

`npm test` (`scripts/smoke-test.js`) starts a mock OpenAI-compatible server and
checks the streaming parser, prompt builders, the store (round-trip, limits,
migration), and the web server endpoints end-to-end.

CI runs lint and tests on every push (`.github/workflows/test.yml`).

## Releases

`npm run dist` builds the portable Windows exe with electron-builder and copies
it into `releases/`. Versions follow `MainVersion.SecondaryVersion.Other`, and
every `x.0.0` gets a constellation name (see README).
