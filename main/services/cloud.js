// Cloud sync (Supabase) plus data import/export and the save dialog.
const fs = require('node:fs');
const { dialog } = require('electron');
const { mergeEntities, signIn, signUp, refreshSession, pullRows, pushRows } = require('../../lib/cloud');

function createCloud({ store, ipcMain, app }) {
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
    if (!url || !anonKey) {
      return { ok: false, error: 'Cloud sync is not set up - add your Supabase URL and key in Settings.' };
    }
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

  // ---------- Data import / export ----------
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

  return { cloudConfig, cloudSession, addTombstone, clearTombstone, runCloudSync };
}

module.exports = { createCloud };
