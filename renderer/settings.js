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
  els.cfgCommunity.checked = config.communityFeedback === true;
  els.cfgHistoryLimit.value = config.historyLimit || 200;
  els.cfgPrompt.value = config.customPrompt || '';
}

els.settingsBtn.addEventListener('click', async () => {
  fillSettingsForm();
  await fillCloudStatus();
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
    communityFeedback: els.cfgCommunity.checked,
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

// ---------- Cloud sync ----------
function setCloudStatus(msg, kind = '') {
  els.cloudStatus.textContent = msg;
  els.cloudStatus.className = `conn-status ${kind}`;
}

async function fillCloudStatus() {
  if (!window.api.cloudStatus) return;
  const status = await window.api.cloudStatus();
  els.cfgCloudUrl.value = status.url || '';
  els.cfgCloudKey.value = status.anonKey || '';
  if (status.signedIn) {
    els.cfgCloudEmail.value = status.email || '';
    const last = status.lastSync ? ` · last sync ${shortDate(status.lastSync)}` : '';
    setCloudStatus(`Signed in as ${status.email || 'user'}${last}`, 'ok');
  } else if (status.configured) {
    setCloudStatus('Configured - sign in to sync');
  } else {
    setCloudStatus('');
  }
}

async function saveCloudFields() {
  await window.api.setCloudConfig({
    url: els.cfgCloudUrl.value.trim(),
    anonKey: els.cfgCloudKey.value.trim()
  });
}

async function afterCloudChange() {
  await refreshHistory();
  if (currentView === 'board') await loadBoard();
  if (activeChat) {
    const chat = chats.find((c) => c.id === activeChat.id);
    if (chat) loadChat(chat);
    else renderChat(null);
  }
}

els.cloudSignin.addEventListener('click', async () => {
  await saveCloudFields();
  setCloudStatus('Signing in…');
  const res = await window.api.cloudSignIn({
    email: els.cfgCloudEmail.value.trim(),
    password: els.cfgCloudPass.value
  });
  if (res.ok) {
    els.cfgCloudPass.value = '';
    setCloudStatus(`Signed in as ${res.email}`, 'ok');
    toast('Signed in to cloud sync');
  } else {
    setCloudStatus(res.error, 'bad');
  }
});

els.cloudSignup.addEventListener('click', async () => {
  await saveCloudFields();
  setCloudStatus('Creating account…');
  const res = await window.api.cloudSignUp({
    email: els.cfgCloudEmail.value.trim(),
    password: els.cfgCloudPass.value
  });
  if (res.ok) {
    els.cfgCloudPass.value = '';
    setCloudStatus(res.message || `Signed in as ${res.email}`, 'ok');
  } else {
    setCloudStatus(res.error, 'bad');
  }
});

els.cloudSync.addEventListener('click', async () => {
  await saveCloudFields();
  setCloudStatus('Syncing…');
  const res = await window.api.cloudSync();
  if (res.ok) {
    setCloudStatus(`Synced - ${res.pushed} change${res.pushed === 1 ? '' : 's'} pushed`, 'ok');
    await afterCloudChange();
  } else {
    setCloudStatus(res.error, 'bad');
  }
});

els.cloudSignout.addEventListener('click', async () => {
  await window.api.cloudSignOut();
  setCloudStatus('Signed out');
});
