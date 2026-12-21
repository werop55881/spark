// Core: element references, shared state and helpers.
// Loaded first; every other renderer script builds on these globals.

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
  cfgCount: $('#cfg-count'),
  cfgFlavor: $('#cfg-flavor'),
  cfgTone: $('#cfg-tone'),
  cfgStreaming: $('#cfg-streaming'),
  cfgCommunity: $('#cfg-community'),
  cfgHistoryLimit: $('#cfg-history-limit'),
  cfgPrompt: $('#cfg-prompt'),
  openData: $('#open-data'),
  exportData: $('#export-data'),
  importData: $('#import-data'),
  clearData: $('#clear-data'),
  cloudSection: $('#cloud-section'),
  cfgCloudUrl: $('#cfg-cloud-url'),
  cfgCloudKey: $('#cfg-cloud-key'),
  cfgCloudEmail: $('#cfg-cloud-email'),
  cfgCloudPass: $('#cfg-cloud-pass'),
  cloudSignin: $('#cloud-signin'),
  cloudSignup: $('#cloud-signup'),
  cloudSync: $('#cloud-sync'),
  cloudSignout: $('#cloud-signout'),
  cloudStatus: $('#cloud-status'),
  saveSettings: $('#save-settings'),
  showTutorial: $('#show-tutorial'),
  tutorialDialog: $('#tutorial-dialog'),
  tutorialTitle: $('#tutorial-title'),
  tutorialBody: $('#tutorial-body'),
  tutorialDots: $('#tutorial-dots'),
  tutorialBack: $('#tutorial-back'),
  tutorialNext: $('#tutorial-next'),
  tutorialSkip: $('#tutorial-skip'),
  shortcutsDialog: $('#shortcuts-dialog'),
  shortcutsClose: $('#shortcuts-close'),
  viewChats: $('#view-chats'),
  viewBoard: $('#view-board'),
  viewProviders: $('#view-providers'),
  chatView: $('#chat-view'),
  boardView: $('#board-view'),
  providersView: $('#providers-view'),
  providersList: $('#providers-list'),
  providerAdd: $('#provider-add'),
  boardColumns: $('#board-columns'),
  boardCount: $('#board-count'),
  boardSearch: $('#board-search'),
  boardRemix: $('#board-remix'),
  boardTournament: $('#board-tournament'),
  tournamentDialog: $('#tournament-dialog'),
  tournamentMatch: $('#tournament-match'),
  tournamentProgress: $('#tournament-progress'),
  tournamentAi: $('#tournament-ai'),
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
  prototypeOpen: $('#prototype-open'),
  prototypeMax: $('#prototype-max'),
  prototypeRefineInput: $('#prototype-refine-input'),
  prototypeRefine: $('#prototype-refine'),
  prototypeClose: $('#prototype-close'),
  storyboardDialog: $('#storyboard-dialog'),
  storyboardTitle: $('#storyboard-title'),
  storyboardBody: $('#storyboard-body'),
  storyboardRedo: $('#storyboard-redo'),
  storyboardClose: $('#storyboard-close')
};

const FIRST_PLACEHOLDER = 'e.g. cozy video games, sustainable packaging, sci-fi short stories…';
const FOLLOWUP_PLACEHOLDER = 'Follow-up: "make #2 cozier", "more like the bakery one", "3 wilder ones"…';

// ---------- State ----------
let chats = [];
let activeChat = null;
let pendingIdeas = [];
let feedbackMap = new Map();
let boardItems = [];
let selectedBoardIds = new Set();
let tournament = null;
let currentView = 'chats';
let favOnly = false;
let busy = false;
let config = null;

// ---------- Helpers ----------
function esc(str) {
  return String(str).replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      })[c]
  );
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
  return (
    String(str)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'ideas'
  );
}

function toast(message, kind = 'info', action = null) {
  if (!els.toasts) return;
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  if (action) {
    const btn = document.createElement('button');
    btn.className = 'toast-action';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      action.onClick();
      el.remove();
    });
    el.appendChild(btn);
  }
  els.toasts.appendChild(el);
  setTimeout(
    () => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 250);
    },
    action ? 6000 : 2400
  );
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

// Draggable sidebar width.
function setupSidebarResize() {
  const handle = $('#sidebar-resize');
  const root = document.documentElement;
  let dragging = false;

  const applyWidth = (w) => {
    const clamped = Math.min(Math.max(w, 180), 480);
    root.style.setProperty('--sidebar-width', `${clamped}px`);
    return clamped;
  };

  handle.addEventListener('mousedown', (e) => {
    e.preventDefault();
    dragging = true;
    handle.classList.add('dragging');
    document.body.classList.add('resizing');
  });
  window.addEventListener('mousemove', (e) => {
    if (dragging) applyWidth(e.clientX);
  });
  window.addEventListener('mouseup', async () => {
    if (!dragging) return;
    dragging = false;
    handle.classList.remove('dragging');
    document.body.classList.remove('resizing');
    const w = parseInt(root.style.getPropertyValue('--sidebar-width'), 10);
    if (w) await window.api.setState({ sidebarWidth: w });
  });
}

// Little pop animation on every button click.
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  btn.classList.remove('clicked');
  void btn.offsetWidth; // restart the animation
  btn.classList.add('clicked');
  btn.addEventListener('animationend', () => btn.classList.remove('clicked'), { once: true });
});
