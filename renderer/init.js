// Bootstrap: global shortcuts and startup. Loaded last.

// ---------- Init ----------
document.addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
    e.preventDefault();
    els.newChat.click();
  } else if (e.key === '?' && !typing) {
    e.preventDefault();
    if (!els.shortcutsDialog.open) els.shortcutsDialog.showModal();
  }
});

els.shortcutsClose.addEventListener('click', () => els.shortcutsDialog.close());

(async function init() {
  const v = await window.api.version();
  els.version.textContent = v ? `v${v}` : '';
  await loadConfig();
  ensureProfiles();
  applyTheme(config.theme);
  applyDefaults();
  syncCreativity();
  if (!window.api.openDataFolder) {
    els.openData.hidden = true;
    els.cfgCommunity.closest('.check').hidden = true;
  }
  await refreshHistory();
  setupContextMenus();

  const state = await window.api.getState();
  const feedback = await window.api.feedback.list();
  feedbackMap = new Map(feedback.map((f) => [`${f.chatId}:${f.messageIndex}:${f.ideaIndex}`, f.rating]));
  if (state.sidebarWidth) {
    document.documentElement.style.setProperty('--sidebar-width', `${state.sidebarWidth}px`);
  }
  setupSidebarResize();
  const last = state.lastChatId ? chats.find((c) => c.id === state.lastChatId) : null;
  if (last) loadChat(last);
  else {
    renderChat(null);
    els.topic.focus();
  }
  await handleShareHash();
  await maybeShowTutorial();
})();
