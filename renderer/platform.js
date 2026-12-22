// Web platform adapter: fills in window.api when running in a browser.
// In Electron the preload script has already defined window.api, so this is a no-op.
(() => {
  if (window.api) return;

  const historyKey = 'spark.chats';
  const configKey = 'spark.config';
  const lastChatKey = 'spark.lastChat';
  const DEFAULT_CONFIG = {
    profiles: [],
    activeProfileId: '',
    defaults: { count: 5, flavor: 'any', tone: '' },
    streaming: true,
    historyLimit: 200,
    theme: 'dark',
    customPrompt: '',
    communityFeedback: false,
    cloud: { url: '', anonKey: '' }
  };

  const readConfig = () => {
    try {
      const cfg = JSON.parse(localStorage.getItem(configKey)) || {};
      return { ...DEFAULT_CONFIG, ...cfg, defaults: { ...DEFAULT_CONFIG.defaults, ...(cfg.defaults || {}) } };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  };

  const readChats = () => {
    try {
      return JSON.parse(localStorage.getItem(historyKey)) || [];
    } catch {
      return [];
    }
  };

  const writeChats = (chats) =>
    localStorage.setItem(historyKey, JSON.stringify(chats.slice(0, readConfig().historyLimit || 200)));

  const uuid = () =>
    (crypto.randomUUID && crypto.randomUUID()) || `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  // Installable app (PWA) when served over http(s).
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  // ---- UI state (tombstones, cloud session) ----
  const stateGet = () => {
    try {
      return JSON.parse(localStorage.getItem('spark.state')) || {};
    } catch {
      return {};
    }
  };
  const stateSet = (patch) =>
    localStorage.setItem('spark.state', JSON.stringify({ ...stateGet(), ...patch }));

  const addTombstone = (type, id) => {
    const list = (stateGet().tombstones || []).filter((t) => !(t.type === type && t.id === id));
    list.push({ type, id, deletedAt: Date.now() });
    stateSet({ tombstones: list });
  };
  const clearTombstone = (type, id) =>
    stateSet({ tombstones: (stateGet().tombstones || []).filter((t) => !(t.type === type && t.id === id)) });

  // ---- Cloud (shared client loaded from /cloud.js) ----
  let cloudPromise = null;
  function loadCloud() {
    if (!cloudPromise) {
      cloudPromise = new Promise((resolve, reject) => {
        if (window.SparkCloud) return resolve(window.SparkCloud);
        const s = document.createElement('script');
        s.src = '/cloud.js';
        s.onload = () => resolve(window.SparkCloud);
        s.onerror = () => reject(new Error('Could not load the cloud module.'));
        document.head.appendChild(s);
      });
    }
    return cloudPromise;
  }

  const cloudSession = () => {
    try {
      return JSON.parse(localStorage.getItem('spark.cloudSession')) || null;
    } catch {
      return null;
    }
  };
  const saveCloudSession = (session) => {
    if (session) localStorage.setItem('spark.cloudSession', JSON.stringify(session));
    else localStorage.removeItem('spark.cloudSession');
  };

  let ideaHandler = null;

  // The active provider (with key) is sent along so every web user can use
  // their own API key instead of the server's.
  function activeProvider() {
    const cfg = readConfig();
    const p = cfg.profiles.find((x) => x.id === cfg.activeProfileId) || cfg.profiles[0];
    if (!p?.apiKey) return null;
    return { baseUrl: p.baseUrl, model: p.model, apiKey: p.apiKey };
  }

  async function streamIdeas(messages, controls, context = {}) {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages,
        flavor: controls.flavor,
        temperature: controls.temperature,
        customPrompt: controls.customPrompt,
        feedback: JSON.parse(localStorage.getItem('spark.feedback') || '[]'),
        chatId: context.chatId,
        topic: context.topic,
        provider: activeProvider()
      })
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: false, error: data.error || res.statusText };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const ideas = [];
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.type === 'idea') {
          ideas.push(msg.idea);
          if (ideaHandler) ideaHandler({ idea: msg.idea, index: ideas.length - 1 });
        } else if (msg.type === 'error') {
          return { ok: false, error: msg.error };
        }
      }
    }
    if (!ideas.length) return { ok: false, error: 'The model returned no ideas.' };
    return { ok: true, ideas };
  }

  function saveAssistant(chat, ideas) {
    chat.messages.push({
      role: 'assistant',
      content: '',
      ideas: ideas.map((i) => ({ ...i, favorite: false }))
    });
    chat.updatedAt = Date.now();
    const chats = readChats();
    const idx = chats.findIndex((c) => c.id === chat.id);
    if (idx === -1) chats.unshift(chat);
    else chats[idx] = chat;
    writeChats(chats);
    return {
      ok: true,
      chatId: chat.id,
      messageIndex: chat.messages.length - 1,
      ideas: chat.messages[chat.messages.length - 1].ideas
    };
  }

  async function send({ chatId, text, controls = {} }) {
    const chats = readChats();
    let chat = chats.find((c) => c.id === chatId);
    if (!chat) {
      chat = {
        id: uuid(),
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
    const res = await streamIdeas([...chat.messages, userMsg], controls, {
      chatId: chat.id,
      topic: chat.title
    });
    if (!res.ok) return res;
    chat.messages.push(userMsg);
    const result = saveAssistant(chat, res.ideas);
    if (chat.messages.length === 2) {
      try {
        const tRes = await fetch('/api/title', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            firstMessage: chat.messages[0].content,
            ideas: res.ideas.map((i) => i.title),
            provider: activeProvider()
          })
        });
        const tData = await tRes.json();
        if (tData.title) {
          chat.title = tData.title;
          const cs = readChats();
          const idx = cs.findIndex((c) => c.id === chat.id);
          if (idx !== -1) {
            cs[idx].title = tData.title;
            writeChats(cs);
          }
          result.title = tData.title;
        }
      } catch {
        // keep the existing title
      }
    }
    return result;
  }

  async function regenerate({ chatId, controls = {} }) {
    const chats = readChats();
    const chat = chats.find((c) => c.id === chatId);
    if (!chat) return { ok: false, error: 'Chat not found.' };
    while (chat.messages.length && chat.messages[chat.messages.length - 1].role === 'assistant') {
      chat.messages.pop();
    }
    if (!chat.messages.length || chat.messages[chat.messages.length - 1].role !== 'user') {
      return { ok: false, error: 'Nothing to regenerate.' };
    }
    const res = await streamIdeas(chat.messages, controls, { chatId: chat.id, topic: chat.title });
    if (!res.ok) return res;
    return saveAssistant(chat, res.ideas);
  }

  window.api = {
    version: async () => 'web',
    getConfig: async () => readConfig(),
    setConfig: async (cfg) => {
      localStorage.setItem(configKey, JSON.stringify(cfg));
      return true;
    },
    testConnection: async () => {
      const cfg = readConfig();
      const p = cfg.profiles.find((x) => x.id === cfg.activeProfileId) || cfg.profiles[0];
      if (!p?.apiKey) return { ok: false, error: 'Enter an API key first.' };
      try {
        const url = `${(p.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '')}/models`;
        const res = await fetch(url, { headers: { Authorization: `Bearer ${p.apiKey}` } });
        if (!res.ok)
          return { ok: false, error: `HTTP ${res.status} from ${url} - check the key and Base URL.` };
        const data = await res.json().catch(() => ({}));
        return {
          ok: true,
          message: 'Connection OK',
          models: (data.data || []).map((m) => m.id).filter(Boolean)
        };
      } catch (err) {
        return {
          ok: false,
          error: `${err.message} - the provider may block requests from a browser (CORS).`
        };
      }
    },
    send,
    regenerate,
    reroll: async (payload) => {
      try {
        const res = await fetch('/api/reroll', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data.error || res.statusText };
        const { chatId, messageIndex, ideaIndex } = payload;
        if (chatId != null && messageIndex != null && ideaIndex != null) {
          const chats = readChats();
          const chat = chats.find((c) => c.id === chatId);
          const msg = chat?.messages?.[messageIndex];
          if (msg?.ideas?.[ideaIndex]) {
            const favorite = msg.ideas[ideaIndex].favorite;
            msg.ideas[ideaIndex] = { ...data.idea, favorite };
            chat.updatedAt = Date.now();
            writeChats(chats);
          }
        }
        return { ok: true, idea: data.idea };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    },
    onIdea: (cb) => {
      ideaHandler = cb;
    },
    remix: async (payload) => {
      try {
        const res = await fetch('/api/remix', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data.error || res.statusText };
        return { ok: true, idea: data.idea };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    },
    develop: async (payload) => {
      try {
        const res = await fetch('/api/develop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data.error || res.statusText };
        return { ok: true, development: data.development };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    },
    prototype: async (payload) => {
      try {
        const res = await fetch('/api/prototype', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data.error || res.statusText };
        return { ok: true, html: data.html };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    },
    storyboard: async (payload) => {
      try {
        const res = await fetch('/api/storyboard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data.error || res.statusText };
        return { ok: true, storyboard: data.storyboard };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    },
    judge: async (payload) => {
      try {
        const res = await fetch('/api/judge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data.error || res.statusText };
        return { ok: true, verdict: data.verdict };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    },
    refinePrototype: async (payload) => {
      try {
        const res = await fetch('/api/refine-prototype', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data.error || res.statusText };
        return { ok: true, html: data.html };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    },
    openPrototype: async ({ html } = {}) => {
      if (!html) return { ok: false, error: 'Nothing to open.' };
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      window.open(url, '_blank', 'noopener');
      return { ok: true };
    },
    history: {
      list: async () => readChats(),
      delete: async (id) => {
        writeChats(readChats().filter((e) => e.id !== id));
        addTombstone('chat', id);
        return true;
      },
      restore: async (entry) => {
        if (!entry?.id) return false;
        const chats = readChats();
        if (!chats.some((c) => c.id === entry.id)) chats.unshift(entry);
        writeChats(chats);
        clearTombstone('chat', entry.id);
        return true;
      },
      clear: async () => {
        for (const chat of readChats()) addTombstone('chat', chat.id);
        writeChats([]);
        return true;
      },
      rename: async ({ id, title }) => {
        const chats = readChats();
        const chat = chats.find((c) => c.id === id);
        if (!chat) return false;
        chat.title = String(title || '').slice(0, 120) || chat.title;
        writeChats(chats);
        return chat.title;
      },
      toggleFavorite: async ({ chatId, messageIndex, ideaIndex }) => {
        const chats = readChats();
        const idea = chats.find((c) => c.id === chatId)?.messages?.[messageIndex]?.ideas?.[ideaIndex];
        if (!idea) return false;
        idea.favorite = !idea.favorite;
        writeChats(chats);
        return idea.favorite;
      }
    },
    getState: async () => {
      let ui = {};
      try {
        ui = JSON.parse(localStorage.getItem('spark.state')) || {};
      } catch {
        ui = {};
      }
      return { ...ui, lastChatId: localStorage.getItem(lastChatKey) || '' };
    },
    cloudStatus: async () => {
      const cfg = readConfig();
      const session = cloudSession();
      return {
        configured: Boolean(cfg.cloud?.url && cfg.cloud?.anonKey),
        signedIn: Boolean(session?.refreshToken),
        email: session?.email || '',
        url: cfg.cloud?.url || '',
        anonKey: cfg.cloud?.anonKey || '',
        lastSync: stateGet().lastCloudSync || 0
      };
    },
    setCloudConfig: async ({ url, anonKey }) => {
      const cfg = readConfig();
      cfg.cloud = { url: String(url || '').trim(), anonKey: String(anonKey || '').trim() };
      localStorage.setItem(configKey, JSON.stringify(cfg));
      return { ok: true };
    },
    cloudSignIn: async ({ email, password }) => {
      try {
        const cloud = await loadCloud();
        const cfg = readConfig();
        if (!cfg.cloud?.url || !cfg.cloud?.anonKey)
          return { ok: false, error: 'Set the Supabase URL and key first.' };
        const session = await cloud.signIn({
          url: cfg.cloud.url,
          anonKey: cfg.cloud.anonKey,
          email,
          password
        });
        saveCloudSession(session);
        return { ok: true, email: session.email };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    },
    cloudSignUp: async ({ email, password }) => {
      try {
        const cloud = await loadCloud();
        const cfg = readConfig();
        if (!cfg.cloud?.url || !cfg.cloud?.anonKey)
          return { ok: false, error: 'Set the Supabase URL and key first.' };
        const result = await cloud.signUp({
          url: cfg.cloud.url,
          anonKey: cfg.cloud.anonKey,
          email,
          password
        });
        if (result.needsConfirmation) return { ok: true, message: result.message };
        saveCloudSession(result.session);
        return { ok: true, email: result.session.email };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    },
    cloudSignOut: async () => {
      saveCloudSession(null);
      return { ok: true };
    },
    cloudSync: async () => {
      try {
        const cloud = await loadCloud();
        const cfg = readConfig();
        if (!cfg.cloud?.url || !cfg.cloud?.anonKey) {
          return { ok: false, error: 'Cloud sync is not set up - add your Supabase URL and key.' };
        }
        let session = cloudSession();
        if (!session?.refreshToken) return { ok: false, error: 'Sign in to cloud sync first.' };
        if (!session.accessToken || Date.now() > (session.expiresAt || 0) - 60000) {
          session = await cloud.refreshSession({
            url: cfg.cloud.url,
            anonKey: cfg.cloud.anonKey,
            refreshToken: session.refreshToken
          });
          saveCloudSession(session);
        }
        const opts = {
          url: cfg.cloud.url,
          anonKey: cfg.cloud.anonKey,
          accessToken: session.accessToken,
          userId: session.userId
        };
        const [remoteChats, remoteBoard] = await Promise.all([
          cloud.pullRows({ ...opts, table: 'chats' }),
          cloud.pullRows({ ...opts, table: 'board_items' })
        ]);
        const tombstones = stateGet().tombstones || [];
        let localBoard = [];
        try {
          localBoard = JSON.parse(localStorage.getItem('spark.board')) || [];
        } catch {
          localBoard = [];
        }
        const mergedChats = cloud.mergeEntities({
          localList: readChats(),
          remoteRows: remoteChats,
          tombstones,
          type: 'chat'
        });
        const mergedBoard = cloud.mergeEntities({
          localList: localBoard,
          remoteRows: remoteBoard,
          tombstones,
          type: 'board'
        });
        writeChats(mergedChats.merged);
        localStorage.setItem('spark.board', JSON.stringify(mergedBoard.merged));
        await cloud.pushRows({ ...opts, table: 'chats', rows: mergedChats.toPush });
        await cloud.pushRows({ ...opts, table: 'board_items', rows: mergedBoard.toPush });
        stateSet({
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
    },
    setState: async (patch) => {
      let ui = {};
      try {
        ui = JSON.parse(localStorage.getItem('spark.state')) || {};
      } catch {
        ui = {};
      }
      localStorage.setItem('spark.state', JSON.stringify({ ...ui, ...patch }));
      return true;
    },
    setLastChat: async (id) => {
      localStorage.setItem(lastChatKey, id || '');
      return true;
    },
    board: {
      list: async () => {
        try {
          return JSON.parse(localStorage.getItem('spark.board')) || [];
        } catch {
          return [];
        }
      },
      add: async ({ idea, chatId, chatTitle }) => {
        if (!idea || !idea.title) return { ok: false, error: 'Missing idea.' };
        const items = JSON.parse(localStorage.getItem('spark.board') || '[]');
        const existing = items.find((it) => it.idea.title === idea.title && it.idea.pitch === idea.pitch);
        if (existing) return { ok: true, item: existing, duplicate: true };
        const item = {
          id: uuid(),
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
        localStorage.setItem('spark.board', JSON.stringify(items));
        return { ok: true, item };
      },
      update: async ({ id, patch = {} }) => {
        const items = JSON.parse(localStorage.getItem('spark.board') || '[]');
        const item = items.find((it) => it.id === id);
        if (!item) return { ok: false, error: 'Not found.' };
        if (['spark', 'exploring', 'building', 'parked'].includes(patch.status)) item.status = patch.status;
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
        item.updatedAt = Date.now();
        localStorage.setItem('spark.board', JSON.stringify(items));
        return { ok: true, item };
      },
      delete: async (id) => {
        const items = JSON.parse(localStorage.getItem('spark.board') || '[]').filter((it) => it.id !== id);
        localStorage.setItem('spark.board', JSON.stringify(items));
        addTombstone('board', id);
        return true;
      },
      restore: async (item) => {
        if (!item?.id) return false;
        const items = JSON.parse(localStorage.getItem('spark.board') || '[]');
        if (!items.some((it) => it.id === item.id)) items.unshift(item);
        localStorage.setItem('spark.board', JSON.stringify(items));
        clearTombstone('board', item.id);
        return true;
      }
    },
    feedback: {
      rate: async ({ idea, rating, chatId, messageIndex, ideaIndex, flavor, topic }) => {
        if (!idea?.title || !chatId) return { ok: false, error: 'Missing idea.' };
        const entries = JSON.parse(localStorage.getItem('spark.feedback') || '[]').filter(
          (f) => !(f.chatId === chatId && f.messageIndex === messageIndex && f.ideaIndex === ideaIndex)
        );
        const rated = rating === 'like' || rating === 'dislike';
        if (rated) {
          entries.unshift({
            id: uuid(),
            rating,
            idea: { title: idea.title, pitch: idea.pitch || '', twist: idea.twist || '' },
            chatId,
            messageIndex,
            ideaIndex,
            flavor: flavor || 'any',
            topic: String(topic || '').slice(0, 200),
            createdAt: Date.now()
          });
        }
        localStorage.setItem('spark.feedback', JSON.stringify(entries.slice(0, 500)));
        return { ok: true, rating: rated ? rating : null };
      },
      list: async () =>
        JSON.parse(localStorage.getItem('spark.feedback') || '[]').map(
          ({ chatId, messageIndex, ideaIndex, rating }) => ({
            chatId,
            messageIndex,
            ideaIndex,
            rating
          })
        )
    },
    exportData: async () => {
      const data = {
        app: 'spark',
        exportedAt: new Date().toISOString(),
        config: readConfig(),
        chats: readChats(),
        board: JSON.parse(localStorage.getItem('spark.board') || '[]')
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'spark-backup.json';
      a.click();
      URL.revokeObjectURL(a.href);
      return { ok: true };
    },
    importData: async () =>
      new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.onchange = async () => {
          try {
            const data = JSON.parse(await input.files[0].text());
            if (!data || typeof data !== 'object') throw new Error('Not a Spark backup.');
            if (Array.isArray(data.chats)) localStorage.setItem(historyKey, JSON.stringify(data.chats));
            if (Array.isArray(data.board)) localStorage.setItem('spark.board', JSON.stringify(data.board));
            if (data.config && typeof data.config === 'object') {
              localStorage.setItem(configKey, JSON.stringify({ ...readConfig(), ...data.config }));
            }
            resolve({ ok: true });
          } catch (err) {
            resolve({ ok: false, error: err.message });
          }
        };
        input.click();
      }),
    saveExport: async ({ content, suggestedName, format }) => {
      const blob = new Blob([content], { type: format === 'json' ? 'application/json' : 'text/markdown' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = suggestedName;
      a.click();
      URL.revokeObjectURL(a.href);
      return { ok: true };
    }
  };
})();
