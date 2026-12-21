// Provider profiles and API-key handling.
// Keys are encrypted with the OS credential protection when available and
// never leave the main process in plain text.
const { safeStorage } = require('electron');
const { friendlyError } = require('../../lib/llm');

function createProviders({ store, ipcMain }) {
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

  return { encryptSecret, activeConfig, protectStoredKeys };
}

module.exports = { createProviders };
