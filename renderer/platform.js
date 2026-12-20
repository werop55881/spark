// Web platform adapter: fills in window.api when running in a browser.
// In Electron the preload script has already defined window.api, so this is a no-op.
(() => {
  if (window.api) return;

  const key = 'spark.history';
  const configKey = 'spark.config';
  const DEFAULT_CONFIG = {
    baseUrl: '',
    apiKey: '',
    model: '',
    defaults: { count: 5, flavor: 'any', tone: '' },
    streaming: true,
    historyLimit: 200,
    theme: 'dark'
  };
  const readConfig = () => {
    try {
      const cfg = JSON.parse(localStorage.getItem(configKey)) || {};
      return { ...DEFAULT_CONFIG, ...cfg, defaults: { ...DEFAULT_CONFIG.defaults, ...(cfg.defaults || {}) } };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  };
  const readH = () => {
    try {
      return JSON.parse(localStorage.getItem(key)) || [];
    } catch {
      return [];
    }
  };
  const writeH = (h) => localStorage.setItem(key, JSON.stringify(h.slice(0, readConfig().historyLimit || 200)));
  const uuid = () =>
    (crypto.randomUUID && crypto.randomUUID()) ||
    `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  let ideaHandler = null;

  async function streamGenerate(options) {
    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options)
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
    const entry = {
      id: uuid(),
      createdAt: Date.now(),
      topic: options.topic,
      flavor: options.flavor || 'any',
      ideas: ideas.map((i) => ({ ...i, favorite: false }))
    };
    const h = readH();
    h.unshift(entry);
    writeH(h);
    return { ok: true, ideas: entry.ideas, historyId: entry.id };
  }

  window.api = {
    version: async () => 'web',
    getConfig: async () => readConfig(),
    setConfig: async (cfg) => {
      localStorage.setItem(configKey, JSON.stringify(cfg));
      return true;
    },
    testConnection: async () => ({ ok: false, error: 'Configure the server with SPARK_API_KEY / SPARK_MODEL.' }),
    generate: streamGenerate,
    reroll: async (payload) => {
      try {
        const res = await fetch('/api/reroll', {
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
    onIdea: (cb) => {
      ideaHandler = cb;
    },
    history: {
      list: async () => readH(),
      delete: async (id) => {
        writeH(readH().filter((e) => e.id !== id));
        return true;
      },
      clear: async () => {
        writeH([]);
        return true;
      },
      toggleFavorite: async ({ historyId, index }) => {
        const h = readH();
        const entry = h.find((e) => e.id === historyId);
        const idea = entry?.ideas?.[index];
        if (!idea) return false;
        idea.favorite = !idea.favorite;
        writeH(h);
        return idea.favorite;
      }
    },
    saveExport: async ({ content, suggestedName, format }) => {
      const blob = new Blob([content], { type: format === 'json' ? 'application/json' : 'text/markdown' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = suggestedName;
      a.click();
      URL.revokeObjectURL(a.href);
      return { ok: true };
    },
    openLink: (url) => window.open(url, '_blank', 'noopener')
  };
})();
