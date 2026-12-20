const { app, BrowserWindow, ipcMain, shell, dialog, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { buildPrompt, parseIdeas, makeLineParser, callLLM } = require('./lib/llm');

// ---------- Config (stored in userData, never in the repo) ----------
function configPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch {
    return {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'gpt-4o-mini'
    };
  }
}

function writeConfig(cfg) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(cfg, null, 2), 'utf8');
}

// Carry settings over from the app's previous name ("Idea Generator").
function migrateOldConfig() {
  const newPath = configPath();
  if (fs.existsSync(newPath)) return;
  const oldPath = path.join(app.getPath('appData'), 'Idea Generator', 'config.json');
  try {
    if (fs.existsSync(oldPath)) {
      fs.mkdirSync(path.dirname(newPath), { recursive: true });
      fs.copyFileSync(oldPath, newPath);
    }
  } catch {
    // best effort - a failed migration just means re-entering the key
  }
}

// ---------- History (userData/history.json) ----------
const HISTORY_LIMIT = 200;

function historyPath() {
  return path.join(app.getPath('userData'), 'history.json');
}

function readHistory() {
  try {
    const list = JSON.parse(fs.readFileSync(historyPath(), 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeHistory(list) {
  fs.mkdirSync(path.dirname(historyPath()), { recursive: true });
  fs.writeFileSync(historyPath(), JSON.stringify(list.slice(0, HISTORY_LIMIT), null, 2), 'utf8');
}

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
  const cfg = readConfig();
  const streamed = [];
  const onDelta = makeLineParser((idea) => {
    streamed.push(idea);
    if (onIdea) onIdea(idea, streamed.length - 1);
  });

  const full = await callLLM(cfg, {
    messages: buildPrompt(options),
    temperature: 0.9,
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
  const history = readHistory();
  history.unshift(entry);
  writeHistory(history);

  return { ideas: entry.ideas, historyId: entry.id };
}

async function reroll({ idea, flavor }) {
  const cfg = readConfig();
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
ipcMain.handle('config:get', () => readConfig());
ipcMain.handle('config:set', (_e, cfg) => {
  writeConfig({
    baseUrl: String(cfg.baseUrl || ''),
    apiKey: String(cfg.apiKey || ''),
    model: String(cfg.model || '')
  });
  return true;
});
ipcMain.handle('config:test', async () => {
  const cfg = readConfig();
  if (!cfg.apiKey) return { ok: false, error: 'No API key set.' };
  try {
    const url = `${String(cfg.baseUrl).replace(/\/+$/, '')}/models`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${cfg.apiKey}` } });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status} from /models` };
    return { ok: true, message: 'Connection OK' };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});
ipcMain.handle('app:version', () => app.getVersion());

// ---------- IPC: ideas ----------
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
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ideas:reroll', async (_e, payload) => {
  try {
    return { ok: true, idea: await reroll(payload) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ---------- IPC: history ----------
ipcMain.handle('history:list', () => readHistory());
ipcMain.handle('history:delete', (_e, id) => {
  writeHistory(readHistory().filter((h) => h.id !== id));
  return true;
});
ipcMain.handle('history:clear', () => {
  writeHistory([]);
  return true;
});
ipcMain.handle('history:toggle-favorite', (_e, { historyId, index }) => {
  const history = readHistory();
  const entry = history.find((h) => h.id === historyId);
  const idea = entry?.ideas?.[index];
  if (!idea) return false;
  idea.favorite = !idea.favorite;
  writeHistory(history);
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
  migrateOldConfig();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
