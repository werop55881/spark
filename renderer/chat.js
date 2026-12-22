// Chat view: idea cards and their actions, chat rendering, sending,
// regeneration, the chats sidebar and export.

// ---------- Cards ----------
function cardEl(idea, messageIndex, ideaIndex) {
  const card = document.createElement('article');
  card.className = 'idea-card';
  card.dataset.msg = messageIndex;
  card.dataset.idea = ideaIndex;
  const pending = messageIndex === 'pending';
  const rating = pending ? null : feedbackMap.get(`${activeChat?.id}:${messageIndex}:${ideaIndex}`);
  card.innerHTML = `
    <div class="card-head">
      <h3>${esc(idea.title)}</h3>
      <div class="card-tools">
        <button class="icon-btn star ${idea.favorite ? 'on' : ''}" data-act="star" title="Favorite" aria-label="Favorite">${idea.favorite ? '★' : '☆'}</button>
        <button class="icon-btn like ${rating === 'like' ? 'on' : ''}" data-act="like" title="Good idea" aria-label="Like this idea" ${pending ? 'disabled' : ''}>👍</button>
        <button class="icon-btn dislike ${rating === 'dislike' ? 'on' : ''}" data-act="dislike" title="Not for me" aria-label="Dislike this idea" ${pending ? 'disabled' : ''}>👎</button>
        <button class="icon-btn" data-act="pin" title="Pin to board" aria-label="Pin to board">📌</button>
        <button class="icon-btn" data-act="reroll" title="Reroll this idea" aria-label="Reroll this idea">⟳</button>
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
  const star =
    btn ||
    els.results.querySelector(
      `.idea-card[data-msg="${messageIndex}"][data-idea="${ideaIndex}"] [data-act="star"]`
    );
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

async function doRate(messageIndex, ideaIndex, kind) {
  if (!activeChat || messageIndex === 'pending') return;
  const idea = ideaAt(messageIndex, ideaIndex);
  if (!idea) return;
  const key = `${activeChat.id}:${messageIndex}:${ideaIndex}`;
  const rating = feedbackMap.get(key) === kind ? null : kind;
  const res = await window.api.feedback.rate({
    idea,
    rating,
    chatId: activeChat.id,
    messageIndex: Number(messageIndex),
    ideaIndex: Number(ideaIndex),
    flavor: els.flavor.value,
    topic: activeChat.title
  });
  if (!res.ok) {
    toast(res.error || 'Could not save feedback', 'error');
    return;
  }
  if (res.rating) feedbackMap.set(key, res.rating);
  else feedbackMap.delete(key);
  const card = els.results.querySelector(`.idea-card[data-msg="${messageIndex}"][data-idea="${ideaIndex}"]`);
  if (card) {
    card.querySelector('[data-act="like"]').classList.toggle('on', res.rating === 'like');
    card.querySelector('[data-act="dislike"]').classList.toggle('on', res.rating === 'dislike');
  }
  toast(
    res.rating === 'like'
      ? 'Noted - more like this'
      : res.rating === 'dislike'
        ? 'Noted - less like this'
        : 'Rating cleared'
  );
}

function dispatchCardAction(act, messageIndex, ideaIndex, btn) {
  if (act === 'copy') doCopy(messageIndex, ideaIndex);
  else if (act === 'more') doMore(messageIndex, ideaIndex);
  else if (act === 'star') doStar(messageIndex, ideaIndex, btn);
  else if (act === 'pin') doPin(messageIndex, ideaIndex);
  else if (act === 'like') doRate(messageIndex, ideaIndex, 'like');
  else if (act === 'dislike') doRate(messageIndex, ideaIndex, 'dislike');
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
  const last = els.results.lastElementChild;
  if (last) last.scrollIntoView({ block: 'end' });
  else els.results.scrollTop = els.results.scrollHeight;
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
    temperature: temperature(),
    customPrompt: config?.customPrompt || ''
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
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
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
    if (
      favOnly &&
      !entry.messages.some((m) => m.role === 'assistant' && (m.ideas || []).some((i) => i.favorite))
    ) {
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
      <button class="icon-btn history-del" data-del="${entry.id}" title="Delete" aria-label="Delete chat">×</button>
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
  const entry = chats.find((h) => h.id === id);
  await window.api.history.delete(id);
  if (activeChat && activeChat.id === id) {
    activeChat = null;
    renderChat(null);
    els.topic.placeholder = FIRST_PLACEHOLDER;
    window.api.setLastChat('');
  }
  await refreshHistory();
  if (entry) {
    toast('Chat deleted', 'info', {
      label: 'Undo',
      onClick: async () => {
        await window.api.history.restore(entry);
        await refreshHistory();
        toast('Chat restored');
      }
    });
  }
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
  return JSON.stringify(
    { chat: activeChat?.title, exportedAt: new Date().toISOString(), ideas: chatIdeas() },
    null,
    2
  );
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
