# Spark

A native desktop idea generator powered by any OpenAI-compatible LLM API -
and the same UI runs as a website.

## Features

- Streaming ideas that appear as the model writes them
- History sidebar with favorites
- Reroll a single idea
- Idea flavors: startup, story seed, product, game concept, names
- Export as Markdown / JSON, or copy all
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
| `SPARK_API_KEY`  | _(required)_                |
| `SPARK_MODEL`    | `gpt-4o-mini`               |
| `PORT`           | `3000`                      |

The web server (`web/server.js`) serves the same UI from `renderer/` and proxies
generation to the LLM, so the API key never reaches the browser. History and
favorites are kept in the browser's localStorage.

To deploy, run `node web/server.js` on any Node host (Render, Fly.io, Railway,
a VPS…) and set the `SPARK_*` environment variables there.

## Project layout

```
main.js             Electron main process: window, config, history, IPC
preload.js          Safe bridge exposing api.* to the UI
lib/llm.js          Shared LLM logic: prompt, streaming parse, API call
renderer/
  index.html        UI structure
  styles.css        Dark theme
  app.js            UI logic
  platform.js       Web adapter (fills window.api in the browser)
web/server.js       Zero-dependency web server
scripts/make-icon.js  Procedural app icon generator
```

## Versioning

Versions follow `MainVersion.SecondaryVersion.Bugfix` (SemVer): when a higher
number increases, the lower ones reset to `0` (e.g. `1.2.0` → `1.3.0`, or
`1.3.0` → `2.0.0`). The version is shown in the title bar and documented in
`CHANGELOG.md`.
