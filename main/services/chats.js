// Chats, board items and UI state (persistence + IPC).
const crypto = require('node:crypto');

const BOARD_STATUSES = ['spark', 'exploring', 'building', 'parked'];

function createChats({ store, ipcMain, cloud }) {
  const { addTombstone, clearTombstone } = cloud;
  const limit = () => store.readConfig().historyLimit;

  // ---------- Chats ----------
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
      store.writeHistory(chats, limit());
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
    store.writeHistory(chats, limit());
    return idea.favorite;
  });

  ipcMain.handle('history:rename', (_e, { id, title }) => {
    const chats = store.readHistory();
    const chat = chats.find((c) => c.id === id);
    if (!chat) return false;
    chat.title = String(title || '').slice(0, 120) || chat.title;
    store.writeHistory(chats, limit());
    return chat.title;
  });

  // ---------- UI state ----------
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

  // ---------- Idea board ----------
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
}

module.exports = { createChats, BOARD_STATUSES };
