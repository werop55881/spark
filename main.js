const { app, BrowserWindow, ipcMain, shell, dialog, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { buildPrompt, parseIdeas, makeLineParser, callLLM } = require('./lib/llm');
const { createStore } = require('./lib/store');

const store = createStore(app.getPath('userData'));

// Carry settings over from the app's previous name ("Idea Generator").
store.migrateConfigFrom(path.join(path.dirname(store.dir), 'Idea Generator', 'config.json'));

// ---------- Window ----------
function createWindow() {
  const win = new BrowserWindow({
    width: 1100,
    height: 820,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: '#0e1116',
    title: 'Spark',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  return win;
}

// ---------- Generation ----------
async function generate(options, onIdea) {
  const cfg = store.readConfig();
  const streamed = [];
  const onDelta = makeLineParser((idea) => {
    streamed.push(idea);
    if (onIdea) onIdea(idea, streamed.length - 1);
  });

  const full = await callLLM(cfg, {
    messages: buildPrompt(options),
    temperature: Number(options.temperature) || 0.9,
    stream: true,
    onDelta
  });

  let ideas = streamed;
  if (!ideas.length) ideas = parseIdeas(full);
  if (!ideas.length) throw new Error('The model returned no ideas.');

  const entry = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    topic: options.topic,
    flavor: options.flavor || 'any',
    ideas: ideas.map((i) => ({ ...i, favorite: false }))
  };
  const history = store.readHistory();
  history.unshift(entry);
  store.writeHistory(history, store.readConfig().historyLimit);

  return { ideas: entry.ideas, historyId: entry.id };
}

async function reroll({ idea, flavor }) {
  const cfg = store.readConfig();
  const options = {
    topic: `${idea.title} - ${idea.pitch}`,
    count: 1,
    flavor,
    constraints: 'Give a fresh alternative to this idea, not a variation of the same title.'
  };
  const full = await callLLM(cfg, { messages: buildPrompt(options), temperature: 1.0, stream: false });
  const ideas = parseIdeas(full);
  if (!ideas.length) throw new Error('No replacement came back.');
  return ideas[0];
}

// ---------- IPC: config ----------
ipcMain.handle('config:get', () => store.readConfig());
ipcMain.handle('config:set', (_e, cfg) => {
  store.writeConfig(cfg);
  return true;
});
ipcMain.handle('config:test', async () => {
  const cfg = store.readConfig();
  if (!cfg.apiKey) return { ok: false, error: 'No API key set.' };
  const url = `${String(cfg.baseUrl).replace(/\/+$/, '')}/models`;
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${cfg.apiKey}` } });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      let detail = '';
      try {
        detail = JSON.parse(body)?.error?.message || '';
      } catch {
        detail = body.slice(0, 200);
      }
      const hint =
        res.status === 401 || res.status === 403
          ? ' - check that the API key belongs to the provider in Base URL.'
          : '';
      return { ok: false, error: `HTTP ${res.status} from ${url}${detail ? ` (${detail})` : ''}${hint}` };
    }
    const data = await res.json().catch(() => ({}));
    const models = Array.isArray(data?.data) ? data.data.map((m) => m.id).filter(Boolean) : [];
    return { ok: true, message: 'Connection OK', models };
  } catch (err) {
    return { ok: false, error: `${err.message} (${url})` };
  }
});
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:open-data-folder', () => shell.openPath(store.dir));

// ---------- IPC: ideas ----------
function withHint(message) {
  if (/model_not_found|does not exist or you do not have access/i.test(message)) {
    return `${message} - check the Model field in Settings (it needs the exact model id, e.g. llama-3.3-70b-versatile for Groq).`;
  }
  return message;
}

ipcMain.handle('ideas:generate', async (event, options) => {
  const sender = event.sender;
  const send = (channel, payload) => {
    if (!sender.isDestroyed()) sender.send(channel, payload);
  };
  try {
    const result = await generate(options, (idea, index) => send('ideas:idea', { idea, index }));
    send('ideas:done', { historyId: result.historyId });
    return { ok: true, ...result };
  } catch (err) {
    return { ok: false, error: withHint(err.message) };
  }
});

ipcMain.handle('ideas:reroll', async (_e, payload) => {
  try {
    return { ok: true, idea: await reroll(payload) };
  } catch (err) {
    return { ok: false, error: withHint(err.message) };
  }
});

// ---------- IPC: history ----------
ipcMain.handle('history:list', () => store.readHistory());
ipcMain.handle('history:delete', (_e, id) => {
  store.writeHistory(store.readHistory().filter((h) => h.id !== id));
  return true;
});
ipcMain.handle('history:clear', () => {
  store.writeHistory([]);
  return true;
});
ipcMain.handle('history:toggle-favorite', (_e, { historyId, index }) => {
  const history = store.readHistory();
  const entry = history.find((h) => h.id === historyId);
  const idea = entry?.ideas?.[index];
  if (!idea) return false;
  idea.favorite = !idea.favorite;
  store.writeHistory(history);
  return idea.favorite;
});

// ---------- IPC: export / links ----------
ipcMain.handle('export:save', async (_e, { format, content, suggestedName }) => {
  const filters =
    format === 'json'
      ? [{ name: 'JSON', extensions: ['json'] }]
      : [{ name: 'Markdown', extensions: ['md'] }];
  const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: suggestedName, filters });
  if (canceled || !filePath) return { ok: false, canceled: true };
  try {
    fs.writeFileSync(filePath, content, 'utf8');
    return { ok: true, path: filePath };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('link:open', (_e, url) => {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
});

// ---------- Context menus ----------
ipcMain.handle('menu:show', (event, payload = {}) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;
  const send = (action, extra = {}) => {
    if (!event.sender.isDestroyed()) event.sender.send('menu:action', { action, ...extra });
  };

  let template;
  if (payload.type === 'idea') {
    const index = Number(payload.index);
    template = [
      { label: 'Copy idea', click: () => send('copy', { index }) },
      { label: 'Reroll', click: () => send('reroll', { index }) },
      { label: 'Toggle favorite', click: () => send('star', { index }) },
      { label: 'More like this', click: () => send('more', { index }) }
    ];
  } else if (payload.type === 'history') {
    const id = String(payload.id);
    template = [
      { label: 'Load', click: () => send('load', { id }) },
      { label: 'Delete', click: () => send('delete', { id }) }
    ];
  } else {
    template = [
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { type: 'separator' },
      { role: 'selectAll' }
    ];
  }
  Menu.buildFromTemplate(template).popup({ window: win });
});

// ---------- Lifecycle ----------
app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
