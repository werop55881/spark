// Settings: theme, defaults, house style, history and data management.
// Provider/API-key management lives in the Providers tab (providers.js).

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
  els.cfgCount.value = String(config.defaults?.count || 5);
  els.cfgFlavor.value = config.defaults?.flavor || 'any';
  els.cfgTone.value = config.defaults?.tone || '';
  els.cfgStreaming.checked = config.streaming !== false;
  els.cfgHistoryLimit.value = config.historyLimit || 200;
  els.cfgPrompt.value = config.customPrompt || '';
}

els.settingsBtn.addEventListener('click', () => {
  fillSettingsForm();
  els.settingsDialog.showModal();
});

els.saveSettings.addEventListener('click', async (e) => {
  e.preventDefault();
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
  applyTheme(config.theme);
  await refreshHistory();
  if (currentView === 'board') await loadBoard();
  if (currentView === 'providers') renderProviders();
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
