// Settings: provider config, theme, defaults, connection test.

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
  els.cfgPrompt.value = config.customPrompt || '';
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
    historyLimit: Math.min(Math.max(Number(els.cfgHistoryLimit.value) || 200, 10), 1000),
    customPrompt: els.cfgPrompt.value.trim().slice(0, 4000)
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

els.exportData.addEventListener('click', async () => {
  const res = await window.api.exportData();
  if (res.ok) toast('Backup exported');
  else if (!res.canceled) toast(res.error || 'Export failed', 'error');
});

els.importData.addEventListener('click', async () => {
  const res = await window.api.importData();
  if (!res.ok) {
    if (!res.canceled) toast(res.error || 'Import failed', 'error');
    return;
  }
  toast('Data imported');
  config = await window.api.getConfig();
  applyTheme(config.theme);
  await refreshHistory();
  if (currentView === 'board') await loadBoard();
  if (activeChat) {
    const chat = chats.find((c) => c.id === activeChat.id);
    if (chat) loadChat(chat);
    else renderChat(null);
  }
});

els.clearData.addEventListener('click', async () => {
  await window.api.history.clear();
  chats = [];
  activeChat = null;
  renderHistory();
  renderChat(null);
});
