const { app, BrowserWindow, ipcMain, shell, dialog, Menu, safeStorage } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const {
  buildPrompt,
  buildRemixPrompt,
  buildDevelopPrompt,
  parseDevelopment,
  buildPrototypePrompt,
  parsePrototype,
  buildRefinePrompt,
  buildStoryboardPrompt,
  parseStoryboard,
  buildJudgePrompt,
  parseVerdict,
  buildChatMessages,
  parseIdeas,
  makeLineParser,
  callLLM,
  friendlyError
} = require('./lib/llm');
const { createStore } = require('./lib/store');
const {
  mergeEntities,
  signIn,
  signUp,
  refreshSession,
  pullRows,
  pushRows,
  pullFeedback,
  pushFeedback
} = require('./lib/cloud');
const { selectFeedback, formatPreferences, selectCommunity, formatCommunity } = require('./lib/feedback');

const store = createStore(app.getPath('userData'));

// Carry settings over from the app's previous name ("Idea Generator").
store.migrateConfigFrom(path.join(path.dirname(store.dir), 'Idea Generator', 'config.json'));

// ---------- Provider config ----------
// API keys are encrypted with the OS credential protection when available
// and never leave the main process in plain text.
async function encryptSecret(plain) {
  if (!plain) return '';
  try {
    const available =
      typeof safeStorage.isAsyncEncryptionAvailable === 'function'
        ? await safeStorage.isAsyncEncryptionAvailable()
        : safeStorage.isEncryptionAvailable();
    if (!available) return '';
    const buf =
      typeof safeStorage.encryptStringAsync === 'function'
        ? await safeStorage.encryptStringAsync(plain)
        : Buffer.from(safeStorage.encryptString(plain));
    return buf.toString('base64');
  } catch {
    return '';
  }
}

async function revealSecret(profile) {
  if (!profile) return '';
  if (profile.apiKeyEnc) {
    try {
      const buf = Buffer.from(profile.apiKeyEnc, 'base64');
      if (typeof safeStorage.decryptStringAsync === 'function') {
        const { result } = await safeStorage.decryptStringAsync(buf);
        return result || '';
      }
      return safeStorage.decryptString(buf);
    } catch {
      return '';
    }
  }
  return profile.apiKey || '';
}

async function activeConfig() {
  const cfg = store.readConfig();
  const profile = cfg.profiles.find((p) => p.id === cfg.activeProfileId) || cfg.profiles[0];
  if (!profile) return { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' };
  return {
    baseUrl: profile.baseUrl || 'https://api.openai.com/v1',
    model: profile.model || 'gpt-4o-mini',
    apiKey: await revealSecret(profile)
  };
}

// Move plaintext keys into OS-protected storage.
async function protectStoredKeys() {
  const cfg = store.readConfig();
  let changed = false;
  for (const p of cfg.profiles) {
    if (p.apiKey && !p.apiKeyEnc) {
      const enc = await encryptSecret(p.apiKey);
      if (enc) {
        p.apiKeyEnc = enc;
        delete p.apiKey;
        changed = true;
      }
    }
  }
  if (changed) store.writeConfig(cfg);
}

// ---------- Window ----------
function createWindow() {
  const state = store.readState();
  const saved = state.window || {};
  const win = new BrowserWindow({
    width: saved.width || 1100,
    height: saved.height || 820,
    x: saved.x,
    y: saved.y,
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
  if (saved.maximized) win.maximize();
  win.on('close', () => {
    const bounds = win.getBounds();
    store.writeState({
      ...store.readState(),
      window: { ...bounds, maximized: win.isMaximized() }
    });
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  return win;
}

function saveChat(chat) {
  const chats = store.readHistory();
  const idx = chats.findIndex((c) => c.id === chat.id);
  if (idx === -1) chats.unshift(chat);
  else chats[idx] = chat;
  store.writeHistory(chats, store.readConfig().historyLimit);
}

// ---------- Chat ----------
// Learned taste from likes/dislikes, as a block for the system prompt.
function feedbackPreferences({ chatId, flavor, topic }) {
  const entries = store.readFeedback();
  if (!entries.length) return '';
  const { likes, dislikes } = selectFeedback(entries, { chatId, flavor, topic });
  return formatPreferences(likes, dislikes);
}

// Opt-in: community signals, cached per flavor for 10 minutes.
const communityCache = new Map();

async function communityPreferences({ flavor }) {
  const cfg = store.readConfig();
  if (!cfg.communityFeedback) return '';
  const { url, anonKey } = cloudConfig();
  if (!url || !anonKey) return '';
  const session = await cloudSession();
  if (!session) return '';

  const cacheKey = flavor || 'any';
  const cached = communityCache.get(cacheKey);
  let rows = cached && Date.now() - cached.at < 10 * 60 * 1000 ? cached.rows : null;
  if (!rows) {
    try {
      rows = await pullFeedback({ url, anonKey, accessToken: session.accessToken, flavor });
      communityCache.set(cacheKey, { rows, at: Date.now() });
    } catch {
      return '';
    }
  }
  const picked = selectCommunity(rows, { flavor });
  return formatCommunity(picked.likes, picked.dislikes);
}

// Personal taste always comes first; community is only a secondary hint.
async function promptPreferences({ chatId, flavor, topic }) {
  const personal = feedbackPreferences({ chatId, flavor, topic });
  const community = await communityPreferences({ flavor });
  return [personal, community].filter(Boolean).join('\n\n');
}

async function streamAssistant(cfg, messages, controls, onIdea) {
  const streamed = [];
  const onDelta = makeLineParser((idea) => {
    streamed.push(idea);
    if (onIdea) onIdea(idea, streamed.length - 1);
  });

  const full = await callLLM(cfg, {
    messages,
    temperature: Number(controls.temperature) || 0.9,
    stream: true,
    onDelta
  });

  let ideas = streamed;
  if (!ideas.length) ideas = parseIdeas(full);
  if (!ideas.length) throw new Error('The model returned no ideas.');
  return ideas;
}

async function sendMessage({ chatId, text, controls = {} }, onIdea) {
  const cfg = await activeConfig();
  const chats = store.readHistory();
  let chat = chats.find((c) => c.id === chatId);
  if (!chat) {
    chat = {
      id: crypto.randomUUID(),
      title: text.slice(0, 80) || 'New chat',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: []
    };
  }

  const isFirst = chat.messages.length === 0;
  const userMsg = {
    role: 'user',
    content: text,
    ...(isFirst
      ? {
          controls: {
            count: Number(controls.count) || 5,
            tone: controls.tone || '',
            audience: controls.audience || '',
            constraints: controls.constraints || ''
          }
        }
      : {})
  };
  const messages = buildChatMessages([...chat.messages, userMsg], {
    flavor: controls.flavor,
    extra: controls.customPrompt,
    preferences: await promptPreferences({ chatId: chat.id, flavor: controls.flavor, topic: chat.title })
  });
  const ideas = await streamAssistant(cfg, messages, controls, onIdea);

  chat.messages.push(userMsg);
  chat.messages.push({
    role: 'assistant',
    content: '',
    ideas: ideas.map((i) => ({ ...i, favorite: false }))
  });
  chat.updatedAt = Date.now();
  saveChat(chat);
  const title = await maybeGenerateTitle(chat);

  return {
    chatId: chat.id,
    messageIndex: chat.messages.length - 1,
    ideas: chat.messages[chat.messages.length - 1].ideas,
    title
  };
}

// After the first exchange, replace the raw first line with a short AI title.
async function maybeGenerateTitle(chat) {
  if (chat.messages.length !== 2) return chat.title;
  try {
    const cfg = await activeConfig();
    const first = chat.messages[0].content;
    const ideaTitles = (chat.messages[1].ideas || []).map((i) => i.title).slice(0, 3);
    const text = await callLLM(cfg, {
      messages: [
        {
          role: 'system',
          content:
            'Reply with only a short title (2-6 words, no quotes, no trailing punctuation) for a conversation.'
        },
        { role: 'user', content: `First message: ${first}\nIdeas: ${ideaTitles.join('; ')}` }
      ],
      temperature: 0.3,
      stream: false
    });
    const title = String(text)
      .trim()
      .replace(/^["'#\s]+|["'.\s]+$/g, '')
      .slice(0, 60);
    if (title) {
      chat.title = title;
      saveChat(chat);
      return title;
    }
  } catch {
    // keep the existing title
  }
  return chat.title;
}

// Re-run the last user message, replacing the trailing assistant answer.
async function regenerateChat({ chatId, controls = {} }, onIdea) {
  const cfg = await activeConfig();
  const chats = store.readHistory();
  const chat = chats.find((c) => c.id === chatId);
  if (!chat) throw new Error('Chat not found.');
  while (chat.messages.length && chat.messages[chat.messages.length - 1].role === 'assistant') {
    chat.messages.pop();
  }
  if (!chat.messages.length || chat.messages[chat.messages.length - 1].role !== 'user') {
    throw new Error('Nothing to regenerate.');
  }
  const messages = buildChatMessages(chat.messages, {
    flavor: controls.flavor,
    extra: controls.customPrompt,
    preferences: await promptPreferences({ chatId: chat.id, flavor: controls.flavor, topic: chat.title })
  });
  const ideas = await streamAssistant(cfg, messages, controls, onIdea);
  chat.messages.push({
    role: 'assistant',
    content: '',
    ideas: ideas.map((i) => ({ ...i, favorite: false }))
  });
  chat.updatedAt = Date.now();
  saveChat(chat);

  return {
    chatId: chat.id,
    messageIndex: chat.messages.length - 1,
    ideas: chat.messages[chat.messages.length - 1].ideas
  };
}

async function reroll(payload) {
  const { idea, flavor, chatId, messageIndex, ideaIndex } = payload;
  const cfg = await activeConfig();
  const options = {
    topic: `${idea.title} - ${idea.pitch}`,
    count: 1,
    flavor,
    constraints: 'Give a fresh alternative to this idea, not a variation of the same title.'
  };
  const full = await callLLM(cfg, { messages: buildPrompt(options), temperature: 1.0, stream: false });
  const ideas = parseIdeas(full);
  if (!ideas.length) throw new Error('No replacement came back.');
  const replacement = ideas[0];

  // Keep the stored chat in sync when the reroll came from a card.
  if (chatId != null && messageIndex != null && ideaIndex != null) {
    const chats = store.readHistory();
    const chat = chats.find((c) => c.id === chatId);
    const msg = chat?.messages?.[messageIndex];
    if (msg?.ideas?.[ideaIndex]) {
      const favorite = msg.ideas[ideaIndex].favorite;
      msg.ideas[ideaIndex] = { ...replacement, favorite };
      chat.updatedAt = Date.now();
      store.writeHistory(chats, cfg.historyLimit);
    }
  }
  return replacement;
}

// ---------- IPC: config ----------
ipcMain.handle('config:get', () => {
  const cfg = store.readConfig();
  return {
    ...cfg,
    profiles: cfg.profiles.map((p) => ({
      id: p.id,
      name: p.name,
      baseUrl: p.baseUrl,
      model: p.model,
      hasKey: Boolean(p.apiKeyEnc || p.apiKey)
    }))
  };
});
ipcMain.handle('config:set', async (_e, incoming) => {
  const current = store.readConfig();
  const existing = new Map(current.profiles.map((p) => [p.id, p]));
  const profiles = await Promise.all(
    (incoming.profiles || []).map(async (p) => {
      const old = existing.get(p.id);
      const next = { id: p.id, name: p.name, baseUrl: p.baseUrl, model: p.model };
      const newKey = typeof p.apiKey === 'string' ? p.apiKey.trim() : '';
      if (newKey) {
        const enc = await encryptSecret(newKey);
        if (enc) next.apiKeyEnc = enc;
        else next.apiKey = newKey;
      } else if (old?.apiKeyEnc) {
        next.apiKeyEnc = old.apiKeyEnc;
      } else if (old?.apiKey) {
        next.apiKey = old.apiKey;
      }
      return next;
    })
  );
  store.writeConfig({ ...incoming, profiles });
  return true;
});
// A key prefix that contradicts the Base URL host is a very common mistake.
async function errorResult(err) {
  const cfg = await activeConfig().catch(() => null);
  return { ok: false, error: friendlyError(err, cfg) };
}

ipcMain.handle('config:test', async () => {
  const cfg = await activeConfig();
  if (!cfg.apiKey) return { ok: false, error: 'No API key set.' };
  const url = `${String(cfg.baseUrl).replace(/\/+$/, '')}/models`;
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${cfg.apiKey}` } });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      let providerMessage = '';
      try {
        providerMessage = JSON.parse(body)?.error?.message || '';
      } catch {
        providerMessage = '';
      }
      const err = new Error(providerMessage || `HTTP ${res.status} from ${url}`);
      err.status = res.status;
      err.providerMessage = providerMessage;
      return { ok: false, error: friendlyError(err, cfg) };
    }
    const data = await res.json().catch(() => ({}));
    const models = Array.isArray(data?.data) ? data.data.map((m) => m.id).filter(Boolean) : [];
    return { ok: true, message: 'Connection OK', models };
  } catch (err) {
    return { ok: false, error: friendlyError(err, cfg) };
  }
});
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:open-data-folder', () => shell.openPath(store.dir));

// ---------- IPC: chat ----------
ipcMain.handle('chat:send', async (event, payload) => {
  const sender = event.sender;
  try {
    const result = await sendMessage(payload, (idea, index) => {
      if (!sender.isDestroyed()) sender.send('ideas:idea', { idea, index });
    });
    return { ok: true, ...result };
  } catch (err) {
    return errorResult(err);
  }
});

ipcMain.handle('chat:regenerate', async (event, payload) => {
  const sender = event.sender;
  try {
    const result = await regenerateChat(payload, (idea, index) => {
      if (!sender.isDestroyed()) sender.send('ideas:idea', { idea, index });
    });
    return { ok: true, ...result };
  } catch (err) {
    return errorResult(err);
  }
});

ipcMain.handle('ideas:reroll', async (_e, payload) => {
  try {
    return { ok: true, idea: await reroll(payload) };
  } catch (err) {
    return errorResult(err);
  }
});

// Fuse two ideas into one.
ipcMain.handle('ideas:remix', async (_e, { ideaA, ideaB, flavor } = {}) => {
  try {
    if (!ideaA?.title || !ideaB?.title) throw new Error('Pick two ideas to remix.');
    const cfg = await activeConfig();
    const full = await callLLM(cfg, {
      messages: buildRemixPrompt({ ideaA, ideaB, flavor }),
      temperature: 1.0,
      stream: false
    });
    const ideas = parseIdeas(full);
    if (!ideas.length) throw new Error('The model returned no remix.');
    return { ok: true, idea: ideas[0] };
  } catch (err) {
    return errorResult(err);
  }
});

// Expand one idea into a structured development.
ipcMain.handle('ideas:develop', async (_e, { idea, flavor } = {}) => {
  try {
    if (!idea?.title) throw new Error('Missing idea.');
    const cfg = await activeConfig();
    const full = await callLLM(cfg, {
      messages: buildDevelopPrompt({ idea, flavor }),
      temperature: 0.7,
      stream: false
    });
    return { ok: true, development: parseDevelopment(full) };
  } catch (err) {
    return errorResult(err);
  }
});

// Build a small self-contained HTML prototype for an idea.
ipcMain.handle('ideas:prototype', async (_e, { idea, development } = {}) => {
  try {
    if (!idea?.title) throw new Error('Missing idea.');
    const cfg = await activeConfig();
    const full = await callLLM(cfg, {
      messages: buildPrototypePrompt({ idea, development }),
      temperature: 0.8,
      stream: false
    });
    return { ok: true, html: parsePrototype(full) };
  } catch (err) {
    return errorResult(err);
  }
});

// Expand an idea into a storyboard.
ipcMain.handle('ideas:storyboard', async (_e, { idea, flavor } = {}) => {
  try {
    if (!idea?.title) throw new Error('Missing idea.');
    const cfg = await activeConfig();
    const full = await callLLM(cfg, {
      messages: buildStoryboardPrompt({ idea, flavor }),
      temperature: 0.8,
      stream: false
    });
    return { ok: true, storyboard: parseStoryboard(full) };
  } catch (err) {
    return errorResult(err);
  }
});

// Refine an existing prototype with a follow-up instruction.
ipcMain.handle('ideas:refine-prototype', async (_e, { idea, html, instruction } = {}) => {
  try {
    if (!html) throw new Error('No prototype to refine.');
    if (!instruction?.trim()) throw new Error('Describe the change you want.');
    const cfg = await activeConfig();
    const full = await callLLM(cfg, {
      messages: buildRefinePrompt({ idea, html, instruction }),
      temperature: 0.7,
      stream: false
    });
    return { ok: true, html: parsePrototype(full) };
  } catch (err) {
    return errorResult(err);
  }
});

// Open a prototype in the default browser.
ipcMain.handle('prototype:open', async (_e, { html } = {}) => {
  if (!html) return { ok: false, error: 'Nothing to open.' };
  try {
    const file = path.join(app.getPath('temp'), `spark-prototype-${Date.now()}.html`);
    fs.writeFileSync(file, html, 'utf8');
    await shell.openExternal(`file:///${file.replace(/\\/g, '/')}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Judge one tournament match, weighing the user's learned preferences.
ipcMain.handle('ideas:judge', async (_e, { ideaA, ideaB, flavor } = {}) => {
  try {
    if (!ideaA?.title || !ideaB?.title) throw new Error('Two ideas are needed for a match.');
    const cfg = await activeConfig();
    const preferences = feedbackPreferences({ flavor, topic: `${ideaA.title} ${ideaB.title}` });
    const full = await callLLM(cfg, {
      messages: buildJudgePrompt({ ideaA, ideaB, flavor, preferences }),
      temperature: 0.4,
      stream: false
    });
    return { ok: true, verdict: parseVerdict(full) };
  } catch (err) {
    return errorResult(err);
  }
});

// ---------- IPC: chats (history) ----------
ipcMain.handle('history:list', () => store.readHistory());
ipcMain.handle('history:delete', (_e, id) => {
  store.writeHistory(store.readHistory().filter((h) => h.id !== id));
  addTombstone('chat', id);
  return true;
});
ipcMain.handle('history:restore', (_e, entry) => {
  if (!entry?.id) return false;
  const chats = store.readHistory();
  if (!chats.some((c) => c.id === entry.id)) {
    chats.unshift(entry);
    store.writeHistory(chats, store.readConfig().historyLimit);
  }
  clearTombstone('chat', entry.id);
  return true;
});
ipcMain.handle('history:clear', () => {
  for (const chat of store.readHistory()) addTombstone('chat', chat.id);
  store.writeHistory([]);
  return true;
});
ipcMain.handle('history:toggle-favorite', (_e, { chatId, messageIndex, ideaIndex }) => {
  const chats = store.readHistory();
  const idea = chats.find((c) => c.id === chatId)?.messages?.[messageIndex]?.ideas?.[ideaIndex];
  if (!idea) return false;
  idea.favorite = !idea.favorite;
  store.writeHistory(chats, store.readConfig().historyLimit);
  return idea.favorite;
});
ipcMain.handle('history:rename', (_e, { id, title }) => {
  const chats = store.readHistory();
  const chat = chats.find((c) => c.id === id);
  if (!chat) return false;
  chat.title = String(title || '').slice(0, 120) || chat.title;
  store.writeHistory(chats, store.readConfig().historyLimit);
  return chat.title;
});

// ---------- IPC: UI state ----------
ipcMain.handle('state:get', () => store.readState());
ipcMain.handle('state:set', (_e, patch) => {
  if (!patch || typeof patch !== 'object') return false;
  store.writeState({ ...store.readState(), ...patch });
  return true;
});
ipcMain.handle('state:set-last-chat', (_e, id) => {
  store.writeState({ ...store.readState(), lastChatId: id || '' });
  return true;
});

// ---------- IPC: idea board ----------
const BOARD_STATUSES = ['spark', 'exploring', 'building', 'parked'];

ipcMain.handle('board:list', () => store.readBoard());
ipcMain.handle('board:add', (_e, { idea, chatId, chatTitle } = {}) => {
  if (!idea || !idea.title) return { ok: false, error: 'Missing idea.' };
  const items = store.readBoard();
  const existing = items.find((it) => it.idea.title === idea.title && it.idea.pitch === idea.pitch);
  if (existing) return { ok: true, item: existing, duplicate: true };
  const item = {
    id: crypto.randomUUID(),
    idea: {
      title: String(idea.title),
      pitch: String(idea.pitch || ''),
      twist: String(idea.twist || '')
    },
    status: 'spark',
    notes: '',
    sourceChatId: chatId || null,
    sourceTitle: chatTitle || '',
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  items.unshift(item);
  store.writeBoard(items);
  return { ok: true, item };
});
ipcMain.handle('board:update', (_e, { id, patch } = {}) => {
  const items = store.readBoard();
  const item = items.find((it) => it.id === id);
  if (!item) return { ok: false, error: 'Not found.' };
  if (patch && typeof patch === 'object') {
    if (BOARD_STATUSES.includes(patch.status)) item.status = patch.status;
    if (typeof patch.notes === 'string') item.notes = patch.notes.slice(0, 5000);
    if (patch.development && typeof patch.development === 'object') item.development = patch.development;
    if (patch.storyboard && typeof patch.storyboard === 'object') item.storyboard = patch.storyboard;
    if (typeof patch.prototype === 'string') item.prototype = patch.prototype.slice(0, 300000);
    if (Array.isArray(patch.tags)) {
      item.tags = patch.tags
        .map((t) => String(t).trim())
        .filter(Boolean)
        .slice(0, 10);
    }
    if (patch.idea && typeof patch.idea === 'object') {
      if (typeof patch.idea.title === 'string' && patch.idea.title.trim()) {
        item.idea.title = patch.idea.title.trim().slice(0, 140);
      }
      if (typeof patch.idea.pitch === 'string') item.idea.pitch = patch.idea.pitch.slice(0, 2000);
    }
  }
  item.updatedAt = Date.now();
  store.writeBoard(items);
  return { ok: true, item };
});
ipcMain.handle('board:delete', (_e, id) => {
  store.writeBoard(store.readBoard().filter((it) => it.id !== id));
  addTombstone('board', id);
  return true;
});
ipcMain.handle('board:restore', (_e, item) => {
  if (!item?.id) return false;
  const items = store.readBoard();
  if (!items.some((it) => it.id === item.id)) {
    items.unshift(item);
    store.writeBoard(items);
  }
  clearTombstone('board', item.id);
  return true;
});

// ---------- IPC: feedback (likes / dislikes) ----------
ipcMain.handle(
  'feedback:rate',
  async (_e, { idea, rating, chatId, messageIndex, ideaIndex, flavor, topic } = {}) => {
    if (!idea?.title || !chatId) return { ok: false, error: 'Missing idea.' };
    const entries = store.readFeedback();
    const rest = entries.filter(
      (f) => !(f.chatId === chatId && f.messageIndex === messageIndex && f.ideaIndex === ideaIndex)
    );
    let saved = null;
    if (rating === 'like' || rating === 'dislike') {
      saved = {
        id: crypto.randomUUID(),
        rating,
        idea: { title: String(idea.title), pitch: String(idea.pitch || ''), twist: String(idea.twist || '') },
        chatId,
        messageIndex,
        ideaIndex,
        flavor: flavor || 'any',
        topic: String(topic || '').slice(0, 200),
        createdAt: Date.now()
      };
      rest.unshift(saved);
    }
    store.writeFeedback(rest);

    // Opt-in: share the rating anonymously with the community table.
    let shared = false;
    if (saved && store.readConfig().communityFeedback) {
      const { url, anonKey } = cloudConfig();
      const session = url && anonKey ? await cloudSession() : null;
      if (session) {
        try {
          await pushFeedback({
            url,
            anonKey,
            accessToken: session.accessToken,
            userId: session.userId,
            row: saved
          });
          shared = true;
        } catch {
          // sharing is best effort
        }
      }
    }
    return { ok: true, rating: saved?.rating || null, shared };
  }
);
ipcMain.handle('feedback:list', () =>
  store.readFeedback().map(({ chatId, messageIndex, ideaIndex, rating }) => ({
    chatId,
    messageIndex,
    ideaIndex,
    rating
  }))
);

// ---------- IPC: data import / export ----------
ipcMain.handle('data:export', async () => {
  const cfg = store.readConfig();
  const data = {
    app: 'spark',
    exportedAt: new Date().toISOString(),
    version: app.getVersion(),
    // Keys are secrets: never exported.
    config: {
      ...cfg,
      profiles: cfg.profiles.map((p) => ({ id: p.id, name: p.name, baseUrl: p.baseUrl, model: p.model }))
    },
    chats: store.readHistory(),
    board: store.readBoard()
  };
  const { canceled, filePath } = await dialog.showSaveDialog({
    defaultPath: 'spark-backup.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    return { ok: true, path: filePath };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('data:import', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled || !filePaths?.[0]) return { ok: false, canceled: true };
  try {
    const data = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
    if (!data || typeof data !== 'object') throw new Error('Not a Spark backup.');
    if (Array.isArray(data.chats)) store.writeHistory(data.chats, store.readConfig().historyLimit);
    if (Array.isArray(data.board)) store.writeBoard(data.board);
    if (data.config && typeof data.config === 'object') {
      // Keep the current API keys - backups never contain them.
      const current = store.readConfig();
      const byId = new Map(current.profiles.map((p) => [p.id, p]));
      const profiles = (data.config.profiles || []).map((p) => {
        const old = byId.get(p.id);
        return {
          ...p,
          ...(old?.apiKeyEnc ? { apiKeyEnc: old.apiKeyEnc } : old?.apiKey ? { apiKey: old.apiKey } : {})
        };
      });
      store.writeConfig({ ...data.config, profiles });
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ---------- Cloud sync (Supabase) ----------
function cloudConfig() {
  const cfg = store.readConfig();
  return { url: cfg.cloud?.url || '', anonKey: cfg.cloud?.anonKey || '' };
}

function addTombstone(type, id) {
  const state = store.readState();
  const tombstones = (state.tombstones || []).filter((t) => !(t.type === type && t.id === id));
  tombstones.push({ type, id, deletedAt: Date.now() });
  store.writeState({ ...state, tombstones });
}

function clearTombstone(type, id) {
  const state = store.readState();
  store.writeState({
    ...state,
    tombstones: (state.tombstones || []).filter((t) => !(t.type === type && t.id === id))
  });
}

async function cloudSession() {
  const state = store.readState();
  let session = state.cloudSession;
  if (!session?.refreshToken) return null;
  if (!session.accessToken || Date.now() > (session.expiresAt || 0) - 60000) {
    const { url, anonKey } = cloudConfig();
    try {
      session = await refreshSession({ url, anonKey, refreshToken: session.refreshToken });
      store.writeState({ ...store.readState(), cloudSession: session });
    } catch {
      return null;
    }
  }
  return session;
}

async function runCloudSync() {
  const { url, anonKey } = cloudConfig();
  if (!url || !anonKey)
    return { ok: false, error: 'Cloud sync is not set up - add your Supabase URL and key in Settings.' };
  const session = await cloudSession();
  if (!session) return { ok: false, error: 'Sign in to cloud sync first.' };
  const opts = { url, anonKey, accessToken: session.accessToken, userId: session.userId };

  try {
    const [remoteChats, remoteBoard] = await Promise.all([
      pullRows({ ...opts, table: 'chats' }),
      pullRows({ ...opts, table: 'board_items' })
    ]);
    const tombstones = store.readState().tombstones || [];
    const mergedChats = mergeEntities({
      localList: store.readHistory(),
      remoteRows: remoteChats,
      tombstones,
      type: 'chat'
    });
    const mergedBoard = mergeEntities({
      localList: store.readBoard(),
      remoteRows: remoteBoard,
      tombstones,
      type: 'board'
    });

    store.writeHistory(mergedChats.merged, store.readConfig().historyLimit);
    store.writeBoard(mergedBoard.merged);
    await pushRows({ ...opts, table: 'chats', rows: mergedChats.toPush });
    await pushRows({ ...opts, table: 'board_items', rows: mergedBoard.toPush });

    store.writeState({
      ...store.readState(),
      tombstones: [
        ...mergedChats.tombstones.filter((t) => t.type === 'chat'),
        ...mergedBoard.tombstones.filter((t) => t.type === 'board')
      ],
      lastCloudSync: Date.now()
    });
    return { ok: true, pushed: mergedChats.toPush.length + mergedBoard.toPush.length };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

ipcMain.handle('cloud:status', async () => {
  const { url, anonKey } = cloudConfig();
  const session = await cloudSession();
  return {
    configured: Boolean(url && anonKey),
    signedIn: Boolean(session),
    email: session?.email || '',
    url,
    anonKey,
    lastSync: store.readState().lastCloudSync || 0
  };
});

ipcMain.handle('cloud:config', (_e, { url, anonKey } = {}) => {
  const cfg = store.readConfig();
  cfg.cloud = { url: String(url || '').trim(), anonKey: String(anonKey || '').trim() };
  store.writeConfig(cfg);
  return { ok: true };
});

ipcMain.handle('cloud:sign-in', async (_e, { email, password } = {}) => {
  const { url, anonKey } = cloudConfig();
  if (!url || !anonKey) return { ok: false, error: 'Set the Supabase URL and key first.' };
  try {
    const session = await signIn({ url, anonKey, email, password });
    store.writeState({ ...store.readState(), cloudSession: session });
    return { ok: true, email: session.email };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('cloud:sign-up', async (_e, { email, password } = {}) => {
  const { url, anonKey } = cloudConfig();
  if (!url || !anonKey) return { ok: false, error: 'Set the Supabase URL and key first.' };
  try {
    const result = await signUp({ url, anonKey, email, password });
    if (result.needsConfirmation) return { ok: true, message: result.message };
    store.writeState({ ...store.readState(), cloudSession: result.session });
    return { ok: true, email: result.session.email };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('cloud:sign-out', () => {
  const state = store.readState();
  delete state.cloudSession;
  store.writeState(state);
  return { ok: true };
});

ipcMain.handle('cloud:sync', () => runCloudSync());

// ---------- IPC: export / links ----------
ipcMain.handle('export:save', async (_e, { format, content, suggestedName }) => {
  const filters =
    format === 'json'
      ? [{ name: 'JSON', extensions: ['json'] }]
      : format === 'html'
        ? [{ name: 'HTML', extensions: ['html'] }]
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

// ---------- Context menus ----------
ipcMain.handle('menu:show', (event, payload = {}) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;
  const send = (action, extra = {}) => {
    if (!event.sender.isDestroyed()) event.sender.send('menu:action', { action, ...extra });
  };

  let template;
  if (payload.type === 'idea') {
    const ref = { messageIndex: Number(payload.messageIndex), ideaIndex: Number(payload.ideaIndex) };
    template = [
      { label: 'Copy idea', click: () => send('copy', ref) },
      { label: 'Reroll', click: () => send('reroll', ref) },
      { label: 'Toggle favorite', click: () => send('star', ref) },
      { label: 'Like', click: () => send('like', ref) },
      { label: 'Dislike', click: () => send('dislike', ref) },
      { label: 'Pin to board', click: () => send('pin', ref) },
      { label: 'More like this', click: () => send('more', ref) }
    ];
  } else if (payload.type === 'history') {
    const id = String(payload.id);
    template = [
      { label: 'Open', click: () => send('load', { id }) },
      { label: 'Rename', click: () => send('rename', { id }) },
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
app.whenReady().then(async () => {
  await protectStoredKeys();
  createWindow();
  // Packaged installs keep themselves up to date from GitHub Releases.
  if (app.isPackaged) {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  }
  // Background sync every few minutes when signed in.
  if (store.readState().cloudSession) {
    runCloudSync().catch(() => {});
    setInterval(() => runCloudSync().catch(() => {}), 5 * 60 * 1000);
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
