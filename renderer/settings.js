// Settings: provider profiles, theme, defaults, connection test.

let editingProfileId = null;
const isWeb = !window.api.openDataFolder;

// ---------- Config / settings ----------
async function loadConfig() {
  config = await window.api.getConfig();
}

function ensureProfiles() {
  if (!Array.isArray(config.profiles)) config.profiles = [];
  if (!config.profiles.length) {
    config.profiles.push({
      id: crypto.randomUUID(),
      name: 'Default',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      hasKey: false
    });
    config.activeProfileId = config.profiles[0].id;
    persistConfig();
  }
  if (!config.profiles.some((p) => p.id === config.activeProfileId)) {
    config.activeProfileId = config.profiles[0].id;
  }
}

function activeProfile() {
  return config.profiles.find((p) => p.id === config.activeProfileId) || config.profiles[0] || null;
}

function renderProfileSelects() {
  const opts = config.profiles
    .map((p) => `<option value="${esc(p.id)}">${esc(p.name || 'Provider')}</option>`)
    .join('');
  els.cfgProvider.innerHTML = opts;
  els.cfgProvider.value = editingProfileId || config.activeProfileId || '';
  els.profileSwitch.innerHTML = opts || '<option value="">No provider</option>';
  els.profileSwitch.value = config.activeProfileId || '';
}

function fillProfileFields() {
  const p = config.profiles.find((x) => x.id === editingProfileId) || activeProfile();
  els.cfgName.value = p?.name || '';
  els.cfgBase.value = p?.baseUrl || '';
  els.cfgModel.value = p?.model || '';
  els.cfgKey.value = '';
  if (isWeb) {
    els.cfgKey.disabled = true;
    els.cfgKey.placeholder = 'Managed by the server (SPARK_API_KEY)';
  } else {
    els.cfgKey.placeholder = p?.hasKey ? '•••••• saved - type to replace' : 'sk-…';
  }
}

function collectProfile() {
  const p = config.profiles.find((x) => x.id === editingProfileId) || {};
  const out = {
    ...p,
    name: els.cfgName.value.trim() || 'Provider',
    baseUrl: els.cfgBase.value.trim() || 'https://api.openai.com/v1',
    model: els.cfgModel.value.trim() || 'gpt-4o-mini'
  };
  const key = els.cfgKey.value.trim();
  if (key && !isWeb) out.apiKey = key;
  return out;
}

function commitProfileToConfig() {
  if (!editingProfileId) return;
  config.profiles = config.profiles.map((p) => (p.id === editingProfileId ? collectProfile() : p));
  config.activeProfileId = editingProfileId;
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
  editingProfileId = config.activeProfileId;
  renderProfileSelects();
  fillProfileFields();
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

// Quick provider switch in the title bar (remembers the last used one).
els.profileSwitch.addEventListener('change', async () => {
  config.activeProfileId = els.profileSwitch.value;
  await persistConfig();
  const p = activeProfile();
  if (p) toast(`Provider: ${p.name}`);
});

els.cfgProvider.addEventListener('change', () => {
  editingProfileId = els.cfgProvider.value;
  fillProfileFields();
});

els.cfgAddProvider.addEventListener('click', () => {
  const id = crypto.randomUUID();
  config.profiles.push({ id, name: 'New provider', baseUrl: '', model: '', hasKey: false });
  editingProfileId = id;
  renderProfileSelects();
  fillProfileFields();
  els.cfgName.focus();
});

let removeArmed = false;
els.cfgDelProvider.addEventListener('click', async () => {
  if (config.profiles.length <= 1) {
    toast('Keep at least one provider', 'error');
    return;
  }
  if (!removeArmed) {
    removeArmed = true;
    els.cfgDelProvider.textContent = 'Really remove?';
    setTimeout(() => {
      removeArmed = false;
      els.cfgDelProvider.textContent = 'Remove';
    }, 3000);
    return;
  }
  removeArmed = false;
  els.cfgDelProvider.textContent = 'Remove';
  config.profiles = config.profiles.filter((p) => p.id !== editingProfileId);
  if (!config.profiles.some((p) => p.id === config.activeProfileId)) {
    config.activeProfileId = config.profiles[0].id;
  }
  editingProfileId = config.activeProfileId;
  await persistConfig();
  renderProfileSelects();
  fillProfileFields();
  toast('Provider removed');
});

els.saveSettings.addEventListener('click', async (e) => {
  e.preventDefault();
  reconcileProvider();
  commitProfileToConfig();
  config = {
    ...config,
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
  renderProfileSelects();
  applyTheme(config.theme);
  els.settingsDialog.close();
  toast('Settings saved');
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
  commitProfileToConfig();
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
  ensureProfiles();
  renderProfileSelects();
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
