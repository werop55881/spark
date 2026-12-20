const $ = (sel) => document.querySelector(sel);

const els = {
  topic: $('#topic'),
  flavor: $('#flavor'),
  count: $('#count'),
  tone: $('#tone'),
  audience: $('#audience'),
  constraints: $('#constraints'),
  generateBtn: $('#generate-btn'),
  spinner: $('#generate-btn .spinner'),
  btnLabel: $('#generate-btn .btn-label'),
  error: $('#error'),
  results: $('#results'),
  resultsHead: $('#results-head'),
  resultsTitle: $('#results-title'),
  historyList: $('#history-list'),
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
  creativity: $('#creativity'),
  creativityValue: $('#creativity-value'),
  saveSettings: $('#save-settings'),
  testConn: $('#test-conn'),
  connStatus: $('#conn-status')
};

// ---------- State ----------
let ideas = [];
let currentTopic = '';
let currentHistoryId = null;
let historyEntries = [];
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
  els.btnLabel.textContent = loading ? 'Thinking…' : 'Generate ideas';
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
  return Math.round((0.2 + (Number(els.creativity.value) / 100)) * 100) / 100;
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
  els.connStatus.textContent = res.ok ? (res.message || 'OK') : res.error || 'Failed';
  els.connStatus.className = `conn-status ${res.ok ? 'ok' : 'bad'}`;
});

els.openData.addEventListener('click', () => {
  if (window.api.openDataFolder) window.api.openDataFolder();
});

els.clearData.addEventListener('click', async () => {
  await window.api.history.clear();
  historyEntries = [];
  currentHistoryId = null;
  renderHistory();
});

// ---------- Cards ----------
function cardEl(idea, index) {
  const card = document.createElement('article');
  card.className = 'idea-card';
  card.dataset.index = index;
  card.style.animationDelay = `${Math.min(index * 50, 300)}ms`;
  card.innerHTML = `
    <div class="card-head">
      <h3>${esc(idea.title)}</h3>
      <div class="card-tools">
        <button class="icon-btn star ${idea.favorite ? 'on' : ''}" data-act="star" title="Favorite">${idea.favorite ? '★' : '☆'}</button>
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

function appendIdea(idea, index) {
  const empty = els.results.querySelector('.empty-state');
  if (empty) empty.remove();
  els.results.appendChild(cardEl(idea, index));
  updateResultsHead();
}

function renderAll() {
  els.results.innerHTML = '';
  ideas.forEach((idea, i) => els.results.appendChild(cardEl(idea, i)));
  updateResultsHead();
}

function updateResultsHead() {
  const has = ideas.length > 0;
  els.resultsHead.hidden = !has;
  if (has) els.resultsTitle.textContent = currentTopic || 'Ideas';
}

async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    if (btn) {
      const old = btn.textContent;
      btn.textContent = 'Copied ✓';
      setTimeout(() => (btn.textContent = old), 1200);
    }
  } catch {
    if (btn) btn.textContent = 'Copy failed';
  }
}

async function doCopy(index, btn) {
  const idea = ideas[index];
  if (!idea) return;
  await copyText(`${idea.title}\n\n${idea.pitch}${idea.twist ? `\n\nTwist: ${idea.twist}` : ''}`, btn);
}

function doMore(index) {
  const idea = ideas[index];
  if (!idea) return;
  els.topic.value = `${idea.title} - ${idea.pitch}`;
  els.topic.focus();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function doStar(index, btn) {
  if (!currentHistoryId) return;
  const fav = await window.api.history.toggleFavorite({ historyId: currentHistoryId, index });
  ideas[index].favorite = fav;
  const star = btn || els.results.querySelector(`.idea-card[data-index="${index}"] [data-act="star"]`);
  if (star) {
    star.textContent = fav ? '★' : '☆';
    star.classList.toggle('on', fav);
  }
  refreshHistory();
}

async function doReroll(index, btn) {
  const idea = ideas[index];
  if (!idea) return;
  if (btn) {
    btn.disabled = true;
    btn.classList.add('spin');
  }
  const res = await window.api.reroll({ idea, flavor: els.flavor.value });
  if (btn) {
    btn.disabled = false;
    btn.classList.remove('spin');
  }
  if (!res.ok) {
    showError(res.error);
    return;
  }
  ideas[index] = { ...res.idea, favorite: idea.favorite };
  const card = els.results.querySelector(`.idea-card[data-index="${index}"]`);
  if (card) card.replaceWith(cardEl(ideas[index], index));
}

els.results.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const card = btn.closest('.idea-card');
  const index = Number(card.dataset.index);
  const act = btn.dataset.act;
  if (act === 'copy') doCopy(index, btn);
  else if (act === 'more') doMore(index);
  else if (act === 'star') doStar(index, btn);
  else if (act === 'reroll') doReroll(index, btn);
});

// ---------- Context menus ----------
async function handleMenuAction({ action, index, id }) {
  if (action === 'load') {
    const entry = historyEntries.find((h) => h.id === id);
    if (entry) loadEntry(entry);
    return;
  }
  if (action === 'delete') {
    await deleteEntry(id);
    return;
  }
  if (typeof index !== 'number') return;
  if (action === 'copy') doCopy(index);
  else if (action === 'more') doMore(index);
  else if (action === 'star') doStar(index);
  else if (action === 'reroll') doReroll(index);
}

function setupContextMenus() {
  if (!window.api.showContextMenu) return; // web: keep browser defaults
  els.results.addEventListener('contextmenu', (e) => {
    const card = e.target.closest('.idea-card');
    if (!card) return;
    e.preventDefault();
    window.api.showContextMenu({ type: 'idea', index: Number(card.dataset.index) });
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

// ---------- Generate ----------
window.api.onIdea(({ idea }) => {
  if (config && config.streaming === false) return;
  ideas.push(idea);
  appendIdea(idea, ideas.length - 1);
});

async function generate() {
  if (busy) return;
  const topic = els.topic.value.trim();
  if (!topic) {
    showError('Give me a topic first.');
    els.topic.focus();
    return;
  }
  showError('');
  setLoading(true);
  ideas = [];
  currentHistoryId = null;
  currentTopic = topic;
  renderAll();
  els.results.innerHTML = '<p class="empty-state">Sparking…</p>';

  const res = await window.api.generate({
    topic,
    count: Number(els.count.value),
    tone: els.tone.value,
    audience: els.audience.value.trim(),
    constraints: els.constraints.value.trim(),
    flavor: els.flavor.value,
    temperature: temperature()
  });

  setLoading(false);
  if (!res.ok) {
    els.results.innerHTML = '';
    showError(res.error);
    return;
  }
  currentHistoryId = res.historyId;
  if (ideas.length !== res.ideas.length) {
    ideas = res.ideas;
    renderAll();
  } else {
    ideas = res.ideas;
  }
  refreshHistory();
}

els.generateBtn.addEventListener('click', generate);
els.topic.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) generate();
});

// ---------- History ----------
function renderHistory() {
  els.historyList.innerHTML = '';
  const entries = historyEntries.filter((entry) => !favOnly || entry.ideas.some((i) => i.favorite));
  if (!entries.length) {
    els.historyList.innerHTML = `<p class="history-empty">${favOnly ? 'No favorites yet.' : 'Nothing here yet.'}</p>`;
    return;
  }
  for (const entry of entries) {
    const item = document.createElement('div');
    item.className = 'history-item';
    item.dataset.id = entry.id;
    const favCount = entry.ideas.filter((i) => i.favorite).length;
    item.innerHTML = `
      <div class="history-main">
        <span class="history-topic">${esc(entry.topic)}</span>
        <span class="history-meta">${shortDate(entry.createdAt)} · ${entry.ideas.length} ideas${favCount ? ` · ★ ${favCount}` : ''}</span>
      </div>
      <button class="icon-btn history-del" data-del="${entry.id}" title="Delete">×</button>
    `;
    els.historyList.appendChild(item);
  }
}

async function refreshHistory() {
  historyEntries = await window.api.history.list();
  renderHistory();
}

async function deleteEntry(id) {
  await window.api.history.delete(id);
  if (id === currentHistoryId) currentHistoryId = null;
  refreshHistory();
}

function loadEntry(entry) {
  currentHistoryId = entry.id;
  currentTopic = entry.topic;
  ideas = entry.ideas.map((i) => ({ ...i }));
  els.topic.value = entry.topic;
  renderAll();
  document.querySelectorAll('.history-item').forEach((el) => el.classList.toggle('active', el.dataset.id === entry.id));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

els.historyList.addEventListener('click', async (e) => {
  const del = e.target.closest('[data-del]');
  if (del) {
    await deleteEntry(del.dataset.del);
    return;
  }
  const item = e.target.closest('.history-item');
  if (!item) return;
  const entry = historyEntries.find((h) => h.id === item.dataset.id);
  if (entry) loadEntry(entry);
});

els.favFilter.addEventListener('click', () => {
  favOnly = !favOnly;
  els.favFilter.textContent = favOnly ? '★' : '☆';
  els.favFilter.classList.toggle('on', favOnly);
  renderHistory();
});

els.clearHistory.addEventListener('click', async () => {
  await window.api.history.clear();
  historyEntries = [];
  currentHistoryId = null;
  renderHistory();
});

// ---------- Export ----------
function toMarkdown() {
  const head = `# Spark ideas\n\n**Topic:** ${currentTopic}\n\n`;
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
  return JSON.stringify({ topic: currentTopic, exportedAt: new Date().toISOString(), ideas }, null, 2);
}

els.copyAll.addEventListener('click', () => {
  const text = ideas
    .map((idea, i) => `${i + 1}. ${idea.title}\n${idea.pitch}${idea.twist ? `\nTwist: ${idea.twist}` : ''}`)
    .join('\n\n');
  copyText(text, els.copyAll);
});

els.saveMd.addEventListener('click', () => {
  window.api.saveExport({
    format: 'md',
    content: toMarkdown(),
    suggestedName: `spark-${slug(currentTopic)}.md`
  });
});

els.saveJson.addEventListener('click', () => {
  window.api.saveExport({
    format: 'json',
    content: toJson(),
    suggestedName: `spark-${slug(currentTopic)}.json`
  });
});

// ---------- Init ----------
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
  els.results.innerHTML = '<p class="empty-state">Type a topic and hit Generate ✦</p>';
})();
