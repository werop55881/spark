# Spark

A native desktop idea generator powered by any OpenAI-compatible LLM API -
and the same UI runs as a website.

## Features

- Chat threads with follow-ups; ideas stream in as the model writes them
- Idea Board: pin ideas, move them through Spark → Exploring → Building → Parked,
  with tags, search, notes and drag-and-drop
- Remix two ideas, run a knockout tournament, or develop an idea into a full plan
- Build a small working HTML prototype of an idea and preview it safely
- Multiple provider profiles with API keys encrypted by the OS
- Likes and dislikes that steer future ideas (personal first, opt-in community hints second)
- Chats sidebar with favorites, smart titles, undo, inline editing and search
- Export as Markdown / JSON / HTML; back up or import all data
- Share chats and boards as HTML or self-contained links
- Light and dark themes, a resizable sidebar and right-click menus
- Installable as a PWA on phones (Android / iOS)
- Cloud sync across devices via your own Supabase project (optional)
- Works with any OpenAI-compatible endpoint (OpenAI, Groq, Together, Ollama…)

## Desktop app

```bash
npm install
npm start
```

Build a portable Windows exe:

```bash
npm run dist   # -> dist/Spark <version>.exe
```

Every build is also copied to `releases/`, so older versions stay available.

## First use

1. Click **⚙ Settings**.
2. Fill in:
   - **Base URL** – e.g. `https://api.openai.com/v1`, `https://api.groq.com/openai/v1`, or `http://localhost:11434/v1` for Ollama
   - **Model** – e.g. `gpt-4o-mini`, `llama-3.3-70b-versatile`, `llama3`
   - **API key** – your key (for local Ollama, anything works, e.g. `ollama`)
3. Type a topic, tweak flavor/tone/audience/constraints, hit **Generate ideas**.
4. Use **Test connection** if something fails.

The API key is stored in Electron's per-user data folder (`config.json`), never in this repo.

## Web version

```bash
SPARK_API_KEY=sk-... npm run web
# open http://localhost:3000
```

Environment variables:

| Variable         | Default                     |
| ---------------- | --------------------------- |
| `SPARK_BASE_URL` | `https://api.openai.com/v1`  |
| `SPARK_API_KEY`  | _(optional fallback)_       |
| `SPARK_MODEL`    | `gpt-4o-mini`               |
| `PORT`           | `3000`                      |

The web app is multi-user: each visitor can add their own provider (Base URL,
model, API key) under **Providers**, and the server forwards those credentials
per request. `SPARK_API_KEY` is only a fallback for visitors who configure
nothing.

The web server (`web/server.js`) serves the same UI from `renderer/` and proxies
generation to the LLM, so the API key never reaches the browser. History and
favorites are kept in the browser's localStorage.

To deploy, run `node web/server.js` on any Node host (Render, Fly.io, Railway,
a VPS…) and set the `SPARK_*` environment variables there.

### Deploying the web app

The web server has no npm dependencies, so any Node host works.

**Render (one click)**

1. Push this repository to GitHub (already done).
2. On [render.com](https://render.com): **New → Blueprint**, connect the
   `werop55881/spark` repository - Render reads `render.yaml` and creates the
   `spark-web` service automatically.
3. Optionally set `SPARK_BASE_URL`, `SPARK_MODEL` and `SPARK_API_KEY` in the
   service's Environment tab (visitors can also bring their own key under
   **Providers**).
4. Open the service URL (like `https://spark-web.onrender.com`).

Note: the free plan sleeps after inactivity, so the first visit after a while
can take ~30-60 seconds to wake up.

**Railway / Fly.io**

1. Create a web service from this repository.
2. Start command: `node web/server.js`
3. Environment: `PORT` is usually provided by the host; optionally set
   `SPARK_BASE_URL`, `SPARK_MODEL` and `SPARK_API_KEY`.
4. Deploy.

**Docker**

```bash
docker build -t spark-web .
docker run -p 3000:3000 spark-web
```

## Cloud sync (optional)

Sync chats and the board between devices through your own Supabase project.
See [`supabase/README.md`](supabase/README.md) for the 5-minute setup, then paste
the project URL and anon key in **Settings → Cloud sync** and sign in.

LLM provider keys are never synced - each device keeps its own, encrypted.

## Project layout

```
main.js             Electron main process: window + IPC wiring
preload.js          Safe bridge exposing api.* to the UI
lib/llm.js          Shared LLM logic: prompt, streaming parse, API call
lib/store.js        Local config + history persistence
renderer/
  index.html        UI structure
  styles.css        Dark theme
  app.js            UI logic
  platform.js       Web adapter (fills window.api in the browser)
web/server.js       Zero-dependency web server
scripts/
  make-icon.js      Procedural app icon generator
  archive-release.js  Copies each build into releases/
  smoke-test.js     End-to-end smoke test (npm test)
```

## Versioning

Versions follow `MainVersion.SecondaryVersion.Other` (SemVer):

| Segment | Meaning | Example |
| ------- | ------- | ------- |
| MainVersion | breaking changes, big redesigns | `2.0.0` |
| SecondaryVersion | new features | `1.3.0` |
| Other | cleanups, refactors and bug fixes | `1.2.1` |

When a higher number increases, the lower ones reset to `0`. The version is
shown in the title bar and documented in `CHANGELOG.md`.

### Major release names

Every `x.0.0` release gets a constellation name, in this fixed order:

| Version | Name |
| ------- | ---- |
| 1.0.0 | Orion |
| 2.0.0 | Lyra |
| 3.0.0 | Cygnus |
| 4.0.0 | Draco |
| 5.0.0 | Aquila |
| 6.0.0 | Vela |
| 7.0.0 | Pegasus |
| 8.0.0 | Phoenix |
| 9.0.0 | Hydra |
| 10.0.0 | Andromeda |
