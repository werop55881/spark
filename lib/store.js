// Local JSON persistence for config and history, kept out of Electron so it
// can be tested (or reused) with plain Node.
const fs = require('node:fs');
const path = require('node:path');

const HISTORY_LIMIT = 200;
const DEFAULT_CONFIG = { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' };

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(dir, file, data) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

function createStore(dir) {
  const configFile = path.join(dir, 'config.json');
  const historyFile = path.join(dir, 'history.json');

  return {
    dir,

    readConfig() {
      const cfg = readJson(configFile, null);
      return cfg && typeof cfg === 'object' ? { ...DEFAULT_CONFIG, ...cfg } : { ...DEFAULT_CONFIG };
    },

    writeConfig(cfg) {
      writeJson(dir, configFile, {
        baseUrl: String(cfg.baseUrl || ''),
        apiKey: String(cfg.apiKey || ''),
        model: String(cfg.model || '')
      });
    },

    readHistory() {
      const list = readJson(historyFile, []);
      return Array.isArray(list) ? list : [];
    },

    writeHistory(list) {
      writeJson(dir, historyFile, list.slice(0, HISTORY_LIMIT));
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
