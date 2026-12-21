// Local JSON persistence for config and history, kept out of Electron so it
// can be tested (or reused) with plain Node.
const fs = require('node:fs');
const path = require('node:path');

const HISTORY_LIMIT = 200;
const DEFAULT_CONFIG = {
  profiles: [],
  activeProfileId: '',
  defaults: { count: 5, flavor: 'any', tone: '' },
  streaming: true,
  historyLimit: HISTORY_LIMIT,
  theme: 'dark',
  customPrompt: '',
  communityFeedback: false,
  cloud: { url: '', anonKey: '' }
};

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// Old history entries were one-shot generations ({ topic, ideas }).
// Convert them into chats ({ title, messages: [user, assistant] }).
function migrateChat(entry, index) {
  if (!entry || typeof entry !== 'object') return null;
  if (Array.isArray(entry.messages)) return entry;
  const ideas = Array.isArray(entry.ideas) ? entry.ideas : [];
  const topic = entry.topic || '';
  if (!topic && !ideas.length) return null;
  return {
    id: entry.id || `legacy-${entry.createdAt || 0}-${index}`,
    title: topic || 'Untitled',
    createdAt: entry.createdAt || Date.now(),
    updatedAt: entry.createdAt || Date.now(),
    messages: [
      { role: 'user', content: topic },
      { role: 'assistant', content: '', ideas }
    ]
  };
}

function writeJson(dir, file, data) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

function createStore(dir) {
  const configFile = path.join(dir, 'config.json');
  const historyFile = path.join(dir, 'history.json');
  const boardFile = path.join(dir, 'board.json');
  const feedbackFile = path.join(dir, 'feedback.json');
  const stateFile = path.join(dir, 'state.json');

  return {
    dir,

    readConfig() {
      const cfg = readJson(configFile, null);
      if (!cfg || typeof cfg !== 'object') return structuredClone(DEFAULT_CONFIG);
      const out = {
        ...DEFAULT_CONFIG,
        ...cfg,
        defaults: { ...DEFAULT_CONFIG.defaults, ...(cfg.defaults || {}) }
      };
      if (!Array.isArray(out.profiles)) out.profiles = [];
      // Older configs kept a single provider at the top level.
      if (!out.profiles.length && (cfg.apiKey || cfg.baseUrl || cfg.model)) {
        out.profiles = [
          {
            id: 'default',
            name: 'Default',
            baseUrl: cfg.baseUrl || 'https://api.openai.com/v1',
            model: cfg.model || 'gpt-4o-mini',
            apiKey: cfg.apiKey || ''
          }
        ];
        out.activeProfileId = 'default';
      }
      if (!out.profiles.some((p) => p.id === out.activeProfileId)) {
        out.activeProfileId = out.profiles[0]?.id || '';
      }
      return out;
    },

    writeConfig(cfg) {
      const profiles = (Array.isArray(cfg.profiles) ? cfg.profiles : [])
        .filter((p) => p && typeof p === 'object')
        .slice(0, 20)
        .map((p, i) => ({
          id: String(p.id || `provider-${i}`),
          name: String(p.name || 'Provider').slice(0, 60),
          baseUrl: String(p.baseUrl || ''),
          model: String(p.model || ''),
          ...(p.apiKeyEnc ? { apiKeyEnc: String(p.apiKeyEnc) } : p.apiKey ? { apiKey: String(p.apiKey) } : {})
        }));
      writeJson(dir, configFile, {
        profiles,
        activeProfileId: String(cfg.activeProfileId || profiles[0]?.id || ''),
        defaults: {
          count: Number(cfg.defaults?.count) || DEFAULT_CONFIG.defaults.count,
          flavor: String(cfg.defaults?.flavor || 'any'),
          tone: String(cfg.defaults?.tone || '')
        },
        streaming: cfg.streaming !== false,
        historyLimit: Math.min(Math.max(Number(cfg.historyLimit) || HISTORY_LIMIT, 10), 1000),
        theme: cfg.theme === 'light' ? 'light' : 'dark',
        customPrompt: String(cfg.customPrompt || '').slice(0, 4000),
        communityFeedback: cfg.communityFeedback === true,
        cloud: {
          url: String(cfg.cloud?.url || ''),
          anonKey: String(cfg.cloud?.anonKey || '')
        }
      });
    },

    readHistory() {
      const list = readJson(historyFile, []);
      if (!Array.isArray(list)) return [];
      return list.map(migrateChat).filter(Boolean);
    },

    writeHistory(list, limit = HISTORY_LIMIT) {
      writeJson(dir, historyFile, list.slice(0, Math.max(1, limit)));
    },

    // Small UI state (window bounds, last opened chat) - not user settings.
    readState() {
      const state = readJson(stateFile, null);
      return state && typeof state === 'object' ? state : {};
    },

    writeState(state) {
      writeJson(dir, stateFile, state || {});
    },

    // Idea board: ideas pinned out of chats, with status and notes.
    readBoard() {
      const list = readJson(boardFile, []);
      return Array.isArray(list) ? list : [];
    },

    writeBoard(items) {
      writeJson(dir, boardFile, items);
    },

    // Likes / dislikes that steer future generations.
    readFeedback() {
      const list = readJson(feedbackFile, []);
      return Array.isArray(list) ? list : [];
    },

    writeFeedback(list) {
      writeJson(dir, feedbackFile, list.slice(0, 500));
    },

    // Copy a config from an older location (e.g. the app's previous name).
    migrateConfigFrom(oldConfigPath) {
      if (fs.existsSync(configFile) || !fs.existsSync(oldConfigPath)) return false;
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.copyFileSync(oldConfigPath, configFile);
        return true;
      } catch {
        return false;
      }
    }
  };
}

module.exports = { createStore, DEFAULT_CONFIG, HISTORY_LIMIT };
