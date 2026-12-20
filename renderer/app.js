const $ = (sel) => document.querySelector(sel);

const els = {
  topic: $('#topic'),
  controlsPanel: $('#controls-panel'),
  cardSlot: $('#card-input-slot'),
  composer: $('#composer'),
  composerSlot: $('#composer-input-slot'),
  flavor: $('#flavor'),
  count: $('#count'),
  tone: $('#tone'),
  audience: $('#audience'),
  constraints: $('#constraints'),
  creativity: $('#creativity'),
  creativityValue: $('#creativity-value'),
  generateBtn: $('#generate-btn'),
  spinner: $('#generate-btn .spinner'),
  btnLabel: $('#generate-btn .btn-label'),
  error: $('#error'),
  results: $('#results'),
  resultsHead: $('#results-head'),
  resultsTitle: $('#results-title'),
  historyList: $('#history-list'),
  search: $('#chat-search'),
  toasts: $('#toasts'),
  newChat: $('#new-chat'),
  favFilter: $('#fav-filter'),
  clearHistory: $('#clear-history'),
  copyAll: $('#copy-all'),
  saveMd: $('#save-md'),
  saveJson: $('#save-json'),
  version: $('#version'),
  themeBtn: $('#theme-btn'),
  settingsBtn: $('#settings-btn'),
  settingsDialog: $('#settings-dialog'),
  cfgBase: $('#cfg-base'),
  cfgModel: $('#cfg-model'),
  cfgKey: $('#cfg-key'),
  cfgCount: $('#cfg-count'),
  cfgFlavor: $('#cfg-flavor'),
  cfgTone: $('#cfg-tone'),
  cfgStreaming: $('#cfg-streaming'),
  cfgHistoryLimit: $('#cfg-history-limit'),
  openData: $('#open-data'),
  clearData: $('#clear-data'),
  saveSettings: $('#save-settings'),
  testConn: $('#test-conn'),
  connStatus: $('#conn-status'),
  viewChats: $('#view-chats'),
  viewBoard: $('#view-board'),
  chatView: $('#chat-view'),
  boardView: $('#board-view'),
  boardColumns: $('#board-columns'),
  boardCount: $('#board-count'),
  boardRemix: $('#board-remix'),
  boardTournament: $('#board-tournament'),
  tournamentDialog: $('#tournament-dialog'),
  tournamentMatch: $('#tournament-match'),
  tournamentProgress: $('#tournament-progress'),
  tournamentCancel: $('#tournament-cancel'),
  developDialog: $('#develop-dialog'),
  developTitle: $('#develop-title'),
  developBody: $('#develop-body'),
  developRedo: $('#develop-redo'),
  developClose: $('#develop-close'),
  prototypeDialog: $('#prototype-dialog'),
  prototypeTitle: $('#prototype-title'),
  prototypeFrame: $('#prototype-frame'),
  prototypeRebuild: $('#prototype-rebuild'),
  prototypeSave: $('#prototype-save'),
  prototypeClose: $('#prototype-close')
};

const FIRST_PLACEHOLDER = 'e.g. cozy video games, sustainable packaging, sci-fi short stories…';
const FOLLOWUP_PLACEHOLDER = 'Follow-up: "make #2 cozier", "more like the bakery one", "3 wilder ones"…';

// ---------- State ----------
let chats = [];
let activeChat = null;
let pendingIdeas = [];
let boardItems = [];
let selectedBoardIds = new Set();
let tournament = null;
let currentView = 'chats';
let favOnly = false;
let busy = false;
let config = null;

// ---------- Helpers ----------
function esc(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[c]);
}

function showError(msg) {
  els.error.textContent = msg;
  els.error.hidden = !msg;
}

function setLoading(loading) {
  busy = loading;
  els.generateBtn.disabled = loading;
  els.spinner.hidden = !loading;
  els.btnLabel.textContent = loading ? 'Thinking…' : 'Send';
}

function shortDate(ts) {
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function slug(str) {
  return String(str)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'ideas';
}

function toast(message, kind = 'info') {
  if (!els.toasts) return;
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  els.toasts.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 250);
  }, 2400);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied to clipboard');
  } catch {
    toast('Copy failed', 'error');
  }
}

function chatIdeas(chat = activeChat) {
  if (!chat) return [];
  return chat.messages.flatMap((m) => (m.role === 'assistant' ? m.ideas || [] : []));
}

function ideaAt(messageIndex, ideaIndex) {
  if (messageIndex === 'pending') return pendingIdeas[ideaIndex] || null;
  return activeChat?.messages?.[messageIndex]?.ideas?.[ideaIndex] || null;
}

// ---------- Config / settings ----------
async function loadConfig() {
  config = await window.api.getConfig();
}

function applyTheme(theme) {
  const light = theme === 'light';
  document.body.classList.toggle('light', light);
  els.themeBtn.textContent = light ? '☀' : '🌙';
}

function applyDefaults() {
  const d = config.defaults || {};
  if (d.count) els.count.value = String(d.count);
  if (d.flavor) els.flavor.value = d.flavor;
  els.tone.value = d.tone || '';
}

function temperature() {
  return Math.round((0.2 + Number(els.creativity.value) / 100) * 100) / 100;
}

function syncCreativity() {
  const v = Number(els.creativity.value);
  els.creativityValue.textContent = v < 25 ? 'tame' : v < 75 ? 'balanced' : 'wild';
}

async function persistConfig() {
  await window.api.setConfig(config);
}

function fillSettingsForm() {
  els.cfgBase.value = config.baseUrl || '';
  els.cfgModel.value = config.model || '';
  els.cfgKey.value = config.apiKey || '';
  els.cfgCount.value = String(config.defaults?.count || 5);
  els.cfgFlavor.value = config.defaults?.flavor || 'any';
  els.cfgTone.value = config.defaults?.tone || '';
  els.cfgStreaming.checked = config.streaming !== false;
  els.cfgHistoryLimit.value = config.historyLimit || 200;
  els.connStatus.textContent = '';
  els.connStatus.className = 'conn-status';
}

els.settingsBtn.addEventListener('click', () => {
  fillSettingsForm();
  els.settingsDialog.showModal();
});

els.saveSettings.addEventListener('click', async (e) => {
  e.preventDefault();
  reconcileProvider();
  config = {
    ...config,
    baseUrl: els.cfgBase.value.trim() || 'https://api.openai.com/v1',
    model: els.cfgModel.value.trim() || 'gpt-4o-mini',
    apiKey: els.cfgKey.value.trim(),
    defaults: {
      count: Number(els.cfgCount.value) || 5,
      flavor: els.cfgFlavor.value,
      tone: els.cfgTone.value
    },
    streaming: els.cfgStreaming.checked,
    historyLimit: Math.min(Math.max(Number(els.cfgHistoryLimit.value) || 200, 10), 1000)
  };
  await persistConfig();
  applyTheme(config.theme);
  els.settingsDialog.close();
});

els.themeBtn.addEventListener('click', async () => {
  config.theme = config.theme === 'light' ? 'dark' : 'light';
  applyTheme(config.theme);
  await persistConfig();
});

els.creativity.addEventListener('input', syncCreativity);

// Fill in the matching provider URL when a recognizable key and a different
// provider's Base URL are combined. Returns a note when it changed something.
function reconcileProvider() {
  const key = els.cfgKey.value.trim();
  const base = els.cfgBase.value.trim();
  const onOpenAI = !base || /^https?:\/\/api\.openai\.com/.test(base);
  const onGroq = /^https?:\/\/api\.groq\.com/.test(base);
  if (key.startsWith('gsk_') && onOpenAI) {
    els.cfgBase.value = 'https://api.groq.com/openai/v1';
    if (!els.cfgModel.value || els.cfgModel.value === 'gpt-4o-mini') {
      els.cfgModel.value = 'llama-3.3-70b-versatile';
    }
    return 'Base URL switched to Groq to match the gsk_ key.';
  }
  if (key.startsWith('sk-') && !key.startsWith('sk-ant') && onGroq) {
    els.cfgBase.value = 'https://api.openai.com/v1';
    if (els.cfgModel.value === 'llama-3.3-70b-versatile') els.cfgModel.value = 'gpt-4o-mini';
    return 'Base URL switched to OpenAI to match the sk- key.';
  }
  return '';
}

els.cfgKey.addEventListener('input', reconcileProvider);

els.testConn.addEventListener('click', async () => {
  const note = reconcileProvider();
  els.connStatus.textContent = note ? `${note} Testing…` : 'Testing…';
  els.connStatus.className = 'conn-status';
  config = {
    ...config,
    baseUrl: els.cfgBase.value.trim() || 'https://api.openai.com/v1',
    model: els.cfgModel.value.trim() || 'gpt-4o-mini',
    apiKey: els.cfgKey.value.trim()
  };
  await persistConfig();
  const res = await window.api.testConnection();
  if (res.ok && Array.isArray(res.models) && res.models.length) {
    const list = document.getElementById('model-list');
    list.innerHTML = res.models.map((m) => `<option value="${esc(m)}"></option>`).join('');
    const current = els.cfgModel.value.trim();
    if (!current || !res.models.includes(current)) {
      els.connStatus.textContent = `Connection OK - "${current || '(empty)'}" is not a model id here, pick one from the Model field's suggestions`;
      els.connStatus.className = 'conn-status bad';
      return;
    }
  }
  els.connStatus.textContent = res.ok ? res.message || 'OK' : res.error || 'Failed';
  els.connStatus.className = `conn-status ${res.ok ? 'ok' : 'bad'}`;
});

els.openData.addEventListener('click', () => {
  if (window.api.openDataFolder) window.api.openDataFolder();
});

els.clearData.addEventListener('click', async () => {
  await window.api.history.clear();
  chats = [];
  activeChat = null;
  renderHistory();
  renderChat(null);
});

// ---------- Cards ----------
function cardEl(idea, messageIndex, ideaIndex) {
  const card = document.createElement('article');
  card.className = 'idea-card';
  card.dataset.msg = messageIndex;
  card.dataset.idea = ideaIndex;
  card.innerHTML = `
    <div class="card-head">
      <h3>${esc(idea.title)}</h3>
      <div class="card-tools">
        <button class="icon-btn star ${idea.favorite ? 'on' : ''}" data-act="star" title="Favorite">${idea.favorite ? '★' : '☆'}</button>
        <button class="icon-btn" data-act="pin" title="Pin to board">📌</button>
        <button class="icon-btn" data-act="reroll" title="Reroll this idea">⟳</button>
      </div>
    </div>
    <p>${esc(idea.pitch)}</p>
    ${idea.twist ? `<p class="twist">${esc(idea.twist)}</p>` : ''}
    <div class="card-actions">
      <button class="mini-btn" data-act="copy">Copy</button>
      <button class="mini-btn" data-act="more">More like this</button>
    </div>
  `;
  return card;
}

async function doCopy(messageIndex, ideaIndex) {
  const idea = ideaAt(messageIndex, ideaIndex);
  if (!idea) return;
  await copyText(`${idea.title}\n\n${idea.pitch}${idea.twist ? `\n\nTwist: ${idea.twist}` : ''}`);
}

function doMore(messageIndex, ideaIndex) {
  const idea = ideaAt(messageIndex, ideaIndex);
  if (!idea) return;
  els.topic.value = `More like: ${idea.title} - ${idea.pitch}`;
  els.topic.focus();
}

async function doStar(messageIndex, ideaIndex, btn) {
  if (!activeChat || messageIndex === 'pending') return;
  const idea = ideaAt(messageIndex, ideaIndex);
  if (!idea) return;
  const fav = await window.api.history.toggleFavorite({
    chatId: activeChat.id,
    messageIndex: Number(messageIndex),
    ideaIndex: Number(ideaIndex)
  });
  idea.favorite = fav;
  const star = btn || els.results.querySelector(`.idea-card[data-msg="${messageIndex}"][data-idea="${ideaIndex}"] [data-act="star"]`);
  if (star) {
    star.textContent = fav ? '★' : '☆';
    star.classList.toggle('on', fav);
  }
  renderHistory();
}

async function doReroll(messageIndex, ideaIndex, btn) {
  const idea = ideaAt(messageIndex, ideaIndex);
  if (!idea) return;
  if (btn) {
    btn.disabled = true;
    btn.classList.add('spin');
  }
  const res = await window.api.reroll({
    idea,
    flavor: els.flavor.value,
    chatId: activeChat?.id,
    messageIndex: messageIndex === 'pending' ? null : Number(messageIndex),
    ideaIndex: messageIndex === 'pending' ? null : Number(ideaIndex)
  });
  if (btn) {
    btn.disabled = false;
    btn.classList.remove('spin');
  }
  if (!res.ok) {
    showError(res.error);
    return;
  }
  if (messageIndex === 'pending') {
    pendingIdeas[ideaIndex] = { ...res.idea, favorite: idea.favorite };
  } else {
    activeChat.messages[messageIndex].ideas[ideaIndex] = { ...res.idea, favorite: idea.favorite };
  }
  const card = els.results.querySelector(`.idea-card[data-msg="${messageIndex}"][data-idea="${ideaIndex}"]`);
  if (card) card.replaceWith(cardEl(ideaAt(messageIndex, ideaIndex), messageIndex, ideaIndex));
}

async function doPin(messageIndex, ideaIndex) {
  const idea = ideaAt(messageIndex, ideaIndex);
  if (!idea) return;
  const res = await window.api.board.add({
    idea,
    chatId: activeChat?.id,
    chatTitle: activeChat?.title
  });
  if (!res.ok) {
    toast(res.error || 'Pin failed', 'error');
    return;
  }
  toast(res.duplicate ? 'Already on the board' : 'Pinned to board 📌');
  if (currentView === 'board') loadBoard();
}

function dispatchCardAction(act, messageIndex, ideaIndex, btn) {
  if (act === 'copy') doCopy(messageIndex, ideaIndex);
  else if (act === 'more') doMore(messageIndex, ideaIndex);
  else if (act === 'star') doStar(messageIndex, ideaIndex, btn);
  else if (act === 'pin') doPin(messageIndex, ideaIndex);
  else if (act === 'reroll') doReroll(messageIndex, ideaIndex, btn);
}

els.results.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const card = btn.closest('.idea-card');
  if (!card) return;
  const raw = card.dataset.msg;
  const messageIndex = raw === 'pending' ? 'pending' : Number(raw);
  dispatchCardAction(btn.dataset.act, messageIndex, Number(card.dataset.idea), btn);
});

// Little pop animation on every button click.
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  btn.classList.remove('clicked');
  void btn.offsetWidth; // restart the animation
  btn.classList.add('clicked');
  btn.addEventListener('animationend', () => btn.classList.remove('clicked'), { once: true });
});

// ---------- Context menus ----------
async function handleMenuAction({ action, messageIndex, ideaIndex, id }) {
  if (action === 'load') {
    const chat = chats.find((h) => h.id === id);
    if (chat) loadChat(chat);
    return;
  }
  if (action === 'delete') {
    await deleteChat(id);
    return;
  }
  if (action === 'rename') {
    startRename(id);
    return;
  }
  if (typeof messageIndex !== 'number') return;
  dispatchCardAction(action, messageIndex, ideaIndex);
}

function setupContextMenus() {
  if (!window.api.showContextMenu) return; // web: keep browser defaults
  els.results.addEventListener('contextmenu', (e) => {
    const card = e.target.closest('.idea-card');
    if (!card || card.dataset.msg === 'pending') return;
    e.preventDefault();
    window.api.showContextMenu({
      type: 'idea',
      messageIndex: Number(card.dataset.msg),
      ideaIndex: Number(card.dataset.idea)
    });
  });
  els.historyList.addEventListener('contextmenu', (e) => {
    const item = e.target.closest('.history-item');
    if (!item) return;
    e.preventDefault();
    window.api.showContextMenu({ type: 'history', id: item.dataset.id });
  });
  document.addEventListener('contextmenu', (e) => {
    if (!e.target.closest('input, textarea')) return;
    e.preventDefault();
    window.api.showContextMenu({ type: 'edit' });
  });
  window.api.onMenuAction(handleMenuAction);
}

// ---------- Chat rendering ----------
function updateResultsHead() {
  const has = activeChat && chatIdeas().length > 0;
  els.resultsHead.hidden = !has;
  if (has) els.resultsTitle.textContent = activeChat.title;
}

function renderChat(chat) {
  els.results.innerHTML = '';
  els.controlsPanel.hidden = !!chat;

  // The input follows the context: in the card for a new chat, docked at the
  // bottom of the window inside a chat.
  const slot = chat ? els.composerSlot : els.cardSlot;
  if (els.topic.parentElement !== slot) {
    slot.appendChild(els.topic);
    slot.appendChild(els.generateBtn);
  }
  els.composer.hidden = !chat;

  if (!chat) {
    els.results.innerHTML = '<p class="empty-state">Start a chat - type a topic and hit Send ✦</p>';
    updateResultsHead();
    return;
  }
  for (const [mi, m] of chat.messages.entries()) {
    if (m.role === 'user') {
      const div = document.createElement('div');
      div.className = 'msg user';
      div.textContent = m.content;
      els.results.appendChild(div);
    } else {
      (m.ideas || []).forEach((idea, ii) => els.results.appendChild(cardEl(idea, mi, ii)));
    }
  }
  const last = chat.messages[chat.messages.length - 1];
  if (last && last.role === 'assistant') {
    const bar = document.createElement('div');
    bar.className = 'regen-bar';
    const btn = document.createElement('button');
    btn.className = 'ghost-btn small';
    btn.textContent = '↻ Regenerate last answer';
    btn.addEventListener('click', regenerate);
    bar.appendChild(btn);
    els.results.appendChild(bar);
  }
  updateResultsHead();
}

function scrollToBottom() {
  els.results.scrollTop = els.results.scrollHeight;
}

window.api.onIdea(({ idea, index }) => {
  if (config && config.streaming === false) return;
  const empty = els.results.querySelector('.empty-state');
  if (empty) empty.remove();
  pendingIdeas[index] = idea;
  els.results.appendChild(cardEl(idea, 'pending', index));
  updateResultsHead();
  scrollToBottom();
});

function controlsPayload() {
  return {
    count: Number(els.count.value),
    tone: els.tone.value,
    audience: els.audience.value.trim(),
    constraints: els.constraints.value.trim(),
    flavor: els.flavor.value,
    temperature: temperature()
  };
}

function autoGrow() {
  els.topic.style.height = 'auto';
  els.topic.style.height = `${Math.min(els.topic.scrollHeight, 180)}px`;
}

async function send() {
  if (busy) return;
  const text = els.topic.value.trim();
  if (!text) {
    showError('Type a topic or follow-up first.');
    els.topic.focus();
    return;
  }
  showError('');
  setLoading(true);
  pendingIdeas = [];

  const bubble = document.createElement('div');
  bubble.className = 'msg user';
  bubble.textContent = text;
  const empty = els.results.querySelector('.empty-state');
  if (empty) empty.remove();
  els.results.appendChild(bubble);
  scrollToBottom();
  els.topic.value = '';
  autoGrow();

  const res = await window.api.send({
    chatId: activeChat ? activeChat.id : null,
    text,
    controls: controlsPayload()
  });

  setLoading(false);
  if (!res.ok) {
    showError(res.error);
    if (activeChat) renderChat(activeChat);
    else {
      bubble.remove();
      renderChat(null);
    }
    return;
  }
  chats = await window.api.history.list();
  activeChat = chats.find((c) => c.id === res.chatId) || null;
  renderChat(activeChat);
  renderHistory();
  highlightHistory();
  els.topic.placeholder = FOLLOWUP_PLACEHOLDER;
  if (activeChat) window.api.setLastChat(activeChat.id);
  scrollToBottom();
}

els.generateBtn.addEventListener('click', send);
els.topic.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    send();
  }
});
els.topic.addEventListener('input', autoGrow);

// Re-run the last user message and replace the last answer.
async function regenerate() {
  if (busy || !activeChat) return;
  showError('');
  setLoading(true);
  pendingIdeas = [];

  const lastMsgIndex = activeChat.messages.length - 1;
  els.results.querySelectorAll(`.idea-card[data-msg="${lastMsgIndex}"]`).forEach((el) => el.remove());
  const bar = els.results.querySelector('.regen-bar');
  if (bar) bar.remove();

  const res = await window.api.regenerate({ chatId: activeChat.id, controls: controlsPayload() });
  setLoading(false);
  if (!res.ok) {
    showError(res.error);
    renderChat(activeChat);
    return;
  }
  chats = await window.api.history.list();
  activeChat = chats.find((c) => c.id === res.chatId) || null;
  renderChat(activeChat);
  renderHistory();
  highlightHistory();
  scrollToBottom();
}

// ---------- Chats sidebar ----------
function renderHistory() {
  els.historyList.innerHTML = '';
  const query = els.search.value.trim().toLowerCase();
  const entries = chats.filter((entry) => {
    if (favOnly && !entry.messages.some((m) => m.role === 'assistant' && (m.ideas || []).some((i) => i.favorite))) {
      return false;
    }
    if (!query) return true;
    const haystack = [entry.title, ...entry.messages.map((m) => m.content || '')].join(' ').toLowerCase();
    return haystack.includes(query);
  });
  if (!entries.length) {
    const msg = query ? 'No chats match your search.' : favOnly ? 'No favorites yet.' : 'No chats yet.';
    els.historyList.innerHTML = `<p class="history-empty">${msg}</p>`;
    return;
  }
  for (const entry of entries) {
    const ideas = entry.messages.flatMap((m) => (m.role === 'assistant' ? m.ideas || [] : []));
    const favCount = ideas.filter((i) => i.favorite).length;
    const item = document.createElement('div');
    item.className = `history-item${activeChat && activeChat.id === entry.id ? ' active' : ''}`;
    item.dataset.id = entry.id;
    item.innerHTML = `
      <div class="history-main">
        <span class="history-topic">${esc(entry.title)}</span>
        <span class="history-meta">${shortDate(entry.updatedAt || entry.createdAt)} · ${ideas.length} ideas${favCount ? ` · ★ ${favCount}` : ''}</span>
      </div>
      <button class="icon-btn history-del" data-del="${entry.id}" title="Delete">×</button>
    `;
    els.historyList.appendChild(item);
  }
}

function highlightHistory() {
  document.querySelectorAll('.history-item').forEach((el) => {
    el.classList.toggle('active', !!activeChat && el.dataset.id === activeChat.id);
  });
}

async function refreshHistory() {
  chats = await window.api.history.list();
  renderHistory();
}

function loadChat(chat) {
  activeChat = chat;
  els.topic.value = '';
  els.topic.placeholder = FOLLOWUP_PLACEHOLDER;
  renderChat(chat);
  highlightHistory();
  window.api.setLastChat(chat.id);
  scrollToBottom();
}

function startRename(id) {
  const item = els.historyList.querySelector(`.history-item[data-id="${CSS.escape(id)}"]`);
  const span = item?.querySelector('.history-topic');
  const chat = chats.find((c) => c.id === id);
  if (!span || !chat) return;
  const input = document.createElement('input');
  input.className = 'rename-input';
  input.value = chat.title;
  span.replaceWith(input);
  input.focus();
  input.select();

  let done = false;
  const commit = async (save) => {
    if (done) return;
    done = true;
    const title = input.value.trim();
    if (save && title && title !== chat.title) {
      const saved = await window.api.history.rename({ id, title });
      if (saved) chat.title = saved;
      if (activeChat && activeChat.id === id) {
        activeChat.title = chat.title;
        updateResultsHead();
      }
    }
    renderHistory();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') commit(true);
    else if (e.key === 'Escape') commit(false);
  });
  input.addEventListener('blur', () => commit(true));
}

async function deleteChat(id) {
  await window.api.history.delete(id);
  if (activeChat && activeChat.id === id) {
    activeChat = null;
    renderChat(null);
    els.topic.placeholder = FIRST_PLACEHOLDER;
    window.api.setLastChat('');
  }
  await refreshHistory();
}

els.newChat.addEventListener('click', () => {
  activeChat = null;
  els.topic.value = '';
  els.topic.placeholder = FIRST_PLACEHOLDER;
  renderChat(null);
  highlightHistory();
  window.api.setLastChat('');
  els.topic.focus();
});

els.historyList.addEventListener('click', async (e) => {
  const del = e.target.closest('[data-del]');
  if (del) {
    await deleteChat(del.dataset.del);
    return;
  }
  const item = e.target.closest('.history-item');
  if (!item) return;
  const chat = chats.find((h) => h.id === item.dataset.id);
  if (chat) loadChat(chat);
});

els.historyList.addEventListener('dblclick', (e) => {
  const item = e.target.closest('.history-item');
  if (item) startRename(item.dataset.id);
});

els.search.addEventListener('input', renderHistory);

els.favFilter.addEventListener('click', () => {
  favOnly = !favOnly;
  els.favFilter.textContent = favOnly ? '★' : '☆';
  els.favFilter.classList.toggle('on', favOnly);
  renderHistory();
});

els.clearHistory.addEventListener('click', async () => {
  await window.api.history.clear();
  chats = [];
  activeChat = null;
  els.topic.placeholder = FIRST_PLACEHOLDER;
  window.api.setLastChat('');
  renderHistory();
  renderChat(null);
});

// ---------- Export ----------
function toMarkdown() {
  const ideas = chatIdeas();
  const head = `# Spark ideas\n\n**Chat:** ${activeChat.title}\n\n`;
  const body = ideas
    .map((idea, i) => {
      const lines = [`## ${i + 1}. ${idea.title}`, '', idea.pitch];
      if (idea.twist) lines.push('', `> Twist: ${idea.twist}`);
      return lines.join('\n');
    })
    .join('\n\n');
  return head + body + '\n';
}

function toJson() {
  return JSON.stringify({ chat: activeChat?.title, exportedAt: new Date().toISOString(), ideas: chatIdeas() }, null, 2);
}

async function exportAs(format, content, suggestedName) {
  const res = await window.api.saveExport({ format, content, suggestedName });
  const label = format === 'json' ? 'JSON' : format === 'html' ? 'HTML' : 'Markdown';
  if (res.ok) toast(`Saved ${label}`);
  else if (!res.canceled) toast(res.error || 'Save failed', 'error');
}

els.copyAll.addEventListener('click', () => {
  const text = chatIdeas()
    .map((idea, i) => `${i + 1}. ${idea.title}\n${idea.pitch}${idea.twist ? `\nTwist: ${idea.twist}` : ''}`)
    .join('\n\n');
  if (text) copyText(text);
});

els.saveMd.addEventListener('click', () => {
  exportAs('md', toMarkdown(), `spark-${slug(activeChat?.title || 'ideas')}.md`);
});

els.saveJson.addEventListener('click', () => {
  exportAs('json', toJson(), `spark-${slug(activeChat?.title || 'ideas')}.json`);
});

// ---------- Idea board ----------
const BOARD_STATUSES = [
  { key: 'spark', label: '✦ Spark' },
  { key: 'exploring', label: 'Exploring' },
  { key: 'building', label: 'Building' },
  { key: 'parked', label: 'Parked' }
];

async function switchView(view) {
  currentView = view === 'board' ? 'board' : 'chats';
  els.chatView.hidden = currentView !== 'chats';
  els.boardView.hidden = currentView !== 'board';
  els.viewChats.classList.toggle('active', currentView === 'chats');
  els.viewBoard.classList.toggle('active', currentView === 'board');
  if (currentView === 'board') await loadBoard();
}

async function loadBoard() {
  boardItems = await window.api.board.list();
  renderBoard();
}

function boardCardEl(item) {
  const card = document.createElement('article');
  card.className = 'board-card';
  if (selectedBoardIds.has(item.id)) card.classList.add('selected');
  card.draggable = true;
  card.dataset.id = item.id;
  card.innerHTML = `
    <div class="board-card-head">
      <h4>${esc(item.idea.title)}</h4>
      <div class="board-card-tools">
        <button class="icon-btn" data-develop title="Develop this idea">✎</button>
        <button class="icon-btn" data-build title="Build a prototype">⚡</button>
        <button class="icon-btn" data-del title="Remove from board">×</button>
      </div>
    </div>
    <p class="board-pitch">${esc(item.idea.pitch)}</p>
    ${item.idea.twist ? `<p class="twist">${esc(item.idea.twist)}</p>` : ''}
    ${item.sourceTitle ? `<span class="board-source">from “${esc(item.sourceTitle)}”</span>` : ''}
    <textarea class="board-notes" rows="1" placeholder="Notes…">${esc(item.notes || '')}</textarea>
  `;
  return card;
}

function renderBoard() {
  els.boardColumns.innerHTML = '';
  els.boardCount.textContent = `${boardItems.length} idea${boardItems.length === 1 ? '' : 's'}`;
  for (const status of BOARD_STATUSES) {
    const items = boardItems.filter((it) => it.status === status.key);
    const col = document.createElement('div');
    col.className = 'board-column';
    col.dataset.status = status.key;
    col.innerHTML = `
      <div class="board-column-head">
        <span>${status.label}</span>
        <span class="board-column-count">${items.length}</span>
      </div>
      <div class="board-column-body"></div>
    `;
    const body = col.querySelector('.board-column-body');
    if (!items.length) body.innerHTML = '<p class="board-empty">Drop ideas here</p>';
    for (const item of items) body.appendChild(boardCardEl(item));
    els.boardColumns.appendChild(col);
  }
  const ids = new Set(boardItems.map((it) => it.id));
  selectedBoardIds = new Set([...selectedBoardIds].filter((id) => ids.has(id)));
  updateBoardActions();
}

function updateBoardActions() {
  const n = selectedBoardIds.size;
  els.boardRemix.hidden = n !== 2;
  els.boardTournament.hidden = n < 2;
}

els.boardColumns.addEventListener('click', async (e) => {
  const dev = e.target.closest('[data-develop]');
  if (dev) {
    const card = dev.closest('.board-card');
    const item = boardItems.find((it) => it.id === card.dataset.id);
    if (item) developItem(item);
    return;
  }
  const build = e.target.closest('[data-build]');
  if (build) {
    const card = build.closest('.board-card');
    const item = boardItems.find((it) => it.id === card.dataset.id);
    if (item) buildPrototype(item);
    return;
  }
  const del = e.target.closest('[data-del]');
  if (del) {
    const card = del.closest('.board-card');
    await window.api.board.delete(card.dataset.id);
    toast('Removed from board');
    loadBoard();
    return;
  }
  if (e.target.closest('textarea, button')) return;
  const card = e.target.closest('.board-card');
  if (!card) return;
  const id = card.dataset.id;
  if (selectedBoardIds.has(id)) selectedBoardIds.delete(id);
  else selectedBoardIds.add(id);
  card.classList.toggle('selected', selectedBoardIds.has(id));
  updateBoardActions();
});

// ---------- Remix ----------
els.boardRemix.addEventListener('click', async () => {
  const picked = boardItems.filter((it) => selectedBoardIds.has(it.id));
  if (picked.length !== 2) return;
  els.boardRemix.disabled = true;
  const res = await window.api.remix({ ideaA: picked[0].idea, ideaB: picked[1].idea, flavor: 'any' });
  els.boardRemix.disabled = false;
  if (!res.ok) {
    toast(res.error || 'Remix failed', 'error');
    return;
  }
  await window.api.board.add({ idea: res.idea, chatTitle: 'Remix' });
  selectedBoardIds.clear();
  toast('Remixed ✦ added to the board');
  loadBoard();
});

// ---------- Tournament ----------
const shuffle = (arr) => arr.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);

els.boardTournament.addEventListener('click', () => {
  const picked = boardItems.filter((it) => selectedBoardIds.has(it.id));
  if (picked.length < 2) return;
  tournament = {
    queue: shuffle(picked),
    winners: [],
    round: 1,
    match: null,
    played: 0,
    total: picked.length - 1,
    champion: null
  };
  els.tournamentDialog.showModal();
  nextMatch();
});

function nextMatch() {
  if (!tournament) return;
  if (tournament.queue.length < 2) {
    if (tournament.queue.length === 1) tournament.winners.push(tournament.queue.pop());
    if (tournament.winners.length === 1) {
      tournament.champion = tournament.winners[0];
      tournament.match = null;
      renderTournament();
      return;
    }
    tournament.queue = shuffle(tournament.winners);
    tournament.winners = [];
    tournament.round++;
    return nextMatch();
  }
  tournament.match = [tournament.queue.shift(), tournament.queue.shift()];
  renderTournament();
}

function renderTournament() {
  if (!tournament) return;
  els.tournamentProgress.textContent = tournament.champion
    ? `${tournament.total} match${tournament.total === 1 ? '' : 'es'} played`
    : `Round ${tournament.round} · Match ${tournament.played + 1} of ${tournament.total}`;

  if (tournament.champion) {
    const c = tournament.champion;
    els.tournamentMatch.innerHTML = `
      <div class="champion">
        <span class="crown">🏆</span>
        <h3>${esc(c.idea.title)}</h3>
        <p>${esc(c.idea.pitch)}</p>
        ${c.idea.twist ? `<p class="twist">${esc(c.idea.twist)}</p>` : ''}
        <button class="ghost-btn small" id="champion-copy">Copy champion</button>
      </div>
    `;
    document
      .getElementById('champion-copy')
      .addEventListener('click', () => copyText(`${c.idea.title}\n\n${c.idea.pitch}${c.idea.twist ? `\n\nTwist: ${c.idea.twist}` : ''}`));
    return;
  }

  const contender = (item, side) => `
    <div class="contender">
      <h3>${esc(item.idea.title)}</h3>
      <p>${esc(item.idea.pitch)}</p>
      ${item.idea.twist ? `<p class="twist">${esc(item.idea.twist)}</p>` : ''}
      <button class="primary-btn" data-pick="${side}">Pick this one</button>
    </div>
  `;
  const [a, b] = tournament.match;
  els.tournamentMatch.innerHTML = `${contender(a, 0)}<div class="vs">VS</div>${contender(b, 1)}`;
}

els.tournamentMatch.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-pick]');
  if (!btn || !tournament?.match) return;
  tournament.winners.push(tournament.match[Number(btn.dataset.pick)]);
  tournament.played++;
  nextMatch();
});

els.tournamentCancel.addEventListener('click', () => {
  els.tournamentDialog.close();
  tournament = null;
  selectedBoardIds.clear();
  loadBoard();
});

els.boardColumns.addEventListener('change', async (e) => {
  const notes = e.target.closest('.board-notes');
  if (!notes) return;
  const card = notes.closest('.board-card');
  const item = boardItems.find((it) => it.id === card.dataset.id);
  if (!item || item.notes === notes.value) return;
  await window.api.board.update({ id: item.id, patch: { notes: notes.value } });
  item.notes = notes.value;
});

els.boardColumns.addEventListener('dragstart', (e) => {
  const card = e.target.closest('.board-card');
  if (!card) return;
  card.classList.add('dragging');
  e.dataTransfer.setData('text/plain', card.dataset.id);
  e.dataTransfer.effectAllowed = 'move';
});

els.boardColumns.addEventListener('dragend', (e) => {
  const card = e.target.closest('.board-card');
  if (card) card.classList.remove('dragging');
  document.querySelectorAll('.board-column.drag-over').forEach((c) => c.classList.remove('drag-over'));
});

els.boardColumns.addEventListener('dragover', (e) => {
  const col = e.target.closest('.board-column');
  if (!col) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  document.querySelectorAll('.board-column.drag-over').forEach((c) => {
    if (c !== col) c.classList.remove('drag-over');
  });
  col.classList.add('drag-over');
});

els.boardColumns.addEventListener('dragleave', (e) => {
  const col = e.target.closest('.board-column');
  if (col && !col.contains(e.relatedTarget)) col.classList.remove('drag-over');
});

els.boardColumns.addEventListener('drop', async (e) => {
  const col = e.target.closest('.board-column');
  if (!col) return;
  e.preventDefault();
  col.classList.remove('drag-over');
  const id = e.dataTransfer.getData('text/plain');
  const item = boardItems.find((it) => it.id === id);
  if (!item || item.status === col.dataset.status) return;
  await window.api.board.update({ id, patch: { status: col.dataset.status } });
  loadBoard();
});

els.viewChats.addEventListener('click', () => switchView('chats'));
els.viewBoard.addEventListener('click', () => switchView('board'));

// ---------- Develop idea ----------
let developTarget = null;

function renderDevelopment(d) {
  const section = (title, body) =>
    body ? `<section class="dev-section"><h4>${title}</h4>${body}</section>` : '';
  const list = (arr, ordered = false) => {
    if (!arr || !arr.length) return '';
    const items = arr.map((x) => `<li>${esc(x)}</li>`).join('');
    return ordered ? `<ol>${items}</ol>` : `<ul>${items}</ul>`;
  };
  els.developBody.innerHTML = `
    ${d.name ? `<h3 class="dev-name">${esc(d.name)}</h3>` : ''}
    ${d.pitch ? `<p class="dev-pitch">${esc(d.pitch)}</p>` : ''}
    ${section('Audience', d.audience ? `<p>${esc(d.audience)}</p>` : '')}
    ${section('Strengths', list(d.strengths))}
    ${section('Critique', list(d.critique))}
    ${section('First steps', list(d.firstSteps, true))}
    ${section('Risks', list(d.risks))}
    ${d.verdict ? `<p class="dev-verdict">${esc(d.verdict)}</p>` : ''}
  `;
}

async function developItem(item, force = false) {
  developTarget = item;
  els.developTitle.textContent = item.idea.title;
  if (!els.developDialog.open) els.developDialog.showModal();
  if (item.development && !force) {
    renderDevelopment(item.development);
    return;
  }
  els.developBody.innerHTML = '<p class="empty-state">Developing…</p>';
  els.developRedo.disabled = true;
  const res = await window.api.develop({ idea: item.idea, flavor: 'any' });
  els.developRedo.disabled = false;
  if (!res.ok) {
    els.developBody.innerHTML = `<p class="error">${esc(res.error)}</p>`;
    return;
  }
  item.development = res.development;
  await window.api.board.update({ id: item.id, patch: { development: res.development } });
  renderDevelopment(res.development);
}

els.developRedo.addEventListener('click', () => {
  if (developTarget) developItem(developTarget, true);
});

els.developClose.addEventListener('click', () => els.developDialog.close());

// ---------- Prototype ----------
let prototypeTarget = null;
let prototypeHtml = '';

// Keep the LLM-written page from reaching the network or the parent window.
// (The iframe is sandboxed without allow-same-origin as well.)
function safePrototype(html) {
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:;">`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + csp);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (m) => m + csp);
  return csp + html;
}

function showPrototype(html) {
  prototypeHtml = html;
  els.prototypeFrame.srcdoc = safePrototype(html);
}

async function buildPrototype(item, force = false) {
  prototypeTarget = item;
  els.prototypeTitle.textContent = item.idea.title;
  if (!els.prototypeDialog.open) els.prototypeDialog.showModal();
  if (item.prototype && !force) {
    showPrototype(item.prototype);
    return;
  }
  els.prototypeFrame.srcdoc = '<p style="font-family:sans-serif;padding:20px;color:#555">Building prototype…</p>';
  els.prototypeRebuild.disabled = true;
  const res = await window.api.prototype({ idea: item.idea, development: item.development || null });
  els.prototypeRebuild.disabled = false;
  if (!res.ok) {
    els.prototypeFrame.srcdoc = `<p style="font-family:sans-serif;padding:20px;color:#b00020">${esc(res.error)}</p>`;
    return;
  }
  item.prototype = res.html;
  await window.api.board.update({ id: item.id, patch: { prototype: res.html } });
  showPrototype(res.html);
}

els.prototypeRebuild.addEventListener('click', () => {
  if (prototypeTarget) buildPrototype(prototypeTarget, true);
});

els.prototypeClose.addEventListener('click', () => {
  els.prototypeDialog.close();
  els.prototypeFrame.srcdoc = '';
});

els.prototypeSave.addEventListener('click', () => {
  if (!prototypeHtml) return;
  exportAs('html', prototypeHtml, `spark-${slug(prototypeTarget?.idea.title || 'prototype')}.html`);
});

// ---------- Init ----------
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    els.newChat.click();
  }
});

(async function init() {
  const v = await window.api.version();
  els.version.textContent = v ? `v${v}` : '';
  await loadConfig();
  applyTheme(config.theme);
  applyDefaults();
  syncCreativity();
  if (!window.api.openDataFolder) els.openData.hidden = true;
  await refreshHistory();
  setupContextMenus();

  const state = await window.api.getState();
  const last = state.lastChatId ? chats.find((c) => c.id === state.lastChatId) : null;
  if (last) loadChat(last);
  else renderChat(null);
})();
