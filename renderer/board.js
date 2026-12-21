// Idea board: columns, selection, drag-and-drop, remix and tournament.

// ---------- Idea board ----------
const BOARD_STATUSES = [
  { key: 'spark', label: '✦ Spark' },
  { key: 'exploring', label: 'Exploring' },
  { key: 'building', label: 'Building' },
  { key: 'parked', label: 'Parked' }
];

async function switchView(view) {
  currentView = ['board', 'providers'].includes(view) ? view : 'chats';
  els.chatView.hidden = currentView !== 'chats';
  els.boardView.hidden = currentView !== 'board';
  els.providersView.hidden = currentView !== 'providers';
  els.viewChats.classList.toggle('active', currentView === 'chats');
  els.viewBoard.classList.toggle('active', currentView === 'board');
  els.viewProviders.classList.toggle('active', currentView === 'providers');
  const shown =
    currentView === 'chats' ? els.chatView : currentView === 'board' ? els.boardView : els.providersView;
  shown.classList.remove('view-enter');
  void shown.offsetWidth; // restart the animation
  shown.classList.add('view-enter');
  if (currentView === 'board') await loadBoard();
  else if (currentView === 'providers') renderProviders();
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
        <button class="icon-btn" data-develop title="Develop this idea" aria-label="Develop this idea">✎</button>
        <button class="icon-btn" data-story title="Storyboard this idea" aria-label="Storyboard this idea">🎬</button>
        <button class="icon-btn" data-build title="Build a prototype" aria-label="Build a prototype">⚡</button>
        <button class="icon-btn" data-del title="Remove from board" aria-label="Remove from board">×</button>
      </div>
    </div>
    <p class="board-pitch">${esc(item.idea.pitch)}</p>
    ${item.idea.twist ? `<p class="twist">${esc(item.idea.twist)}</p>` : ''}
    ${item.sourceTitle ? `<span class="board-source">from “${esc(item.sourceTitle)}”</span>` : ''}
    <div class="board-tags">
      ${(item.tags || []).map((t) => `<span class="tag" style="--h:${tagHue(t)}">${esc(t)}</span>`).join('')}
    </div>
    <input class="board-tag-input" type="text" placeholder="+ tags" value="${esc((item.tags || []).join(', '))}" />
    <textarea class="board-notes" rows="1" placeholder="Notes…">${esc(item.notes || '')}</textarea>
  `;
  return card;
}

function tagHue(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360;
  return h;
}

function renderBoard() {
  els.boardColumns.innerHTML = '';
  const query = els.boardSearch.value.trim().toLowerCase();
  const matches = (it) => {
    if (!query) return true;
    const hay = [it.idea.title, it.idea.pitch, it.notes || '', ...(it.tags || [])].join(' ').toLowerCase();
    return hay.includes(query);
  };
  els.boardCount.textContent = query
    ? `${boardItems.filter(matches).length} of ${boardItems.length} ideas`
    : `${boardItems.length} idea${boardItems.length === 1 ? '' : 's'}`;
  let shownIndex = 0;
  for (const status of BOARD_STATUSES) {
    const items = boardItems.filter((it) => it.status === status.key && matches(it));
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
    for (const item of items) {
      const card = boardCardEl(item);
      card.style.animationDelay = `${Math.min(shownIndex++ * 30, 300)}ms`;
      body.appendChild(card);
    }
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
  const story = e.target.closest('[data-story]');
  if (story) {
    const card = story.closest('.board-card');
    const item = boardItems.find((it) => it.id === card.dataset.id);
    if (item) storyboardItem(item);
    return;
  }
  const del = e.target.closest('[data-del]');
  if (del) {
    const card = del.closest('.board-card');
    const item = boardItems.find((it) => it.id === card.dataset.id);
    await window.api.board.delete(card.dataset.id);
    loadBoard();
    if (item) {
      toast('Removed from board', 'info', {
        label: 'Undo',
        onClick: async () => {
          await window.api.board.restore(item);
          loadBoard();
          toast('Idea restored');
        }
      });
    }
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
const shuffle = (arr) =>
  arr
    .map((v) => [Math.random(), v])
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v);

let aiJudge = false;
let judging = false;
let currentVerdict = null;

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
  judging = false;
  currentVerdict = null;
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
  currentVerdict = null;
  judging = false;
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
      .addEventListener('click', () =>
        copyText(`${c.idea.title}\n\n${c.idea.pitch}${c.idea.twist ? `\n\nTwist: ${c.idea.twist}` : ''}`)
      );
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

  let judgeHtml = '';
  if (aiJudge) {
    if (judging) {
      judgeHtml = '<div class="judge-box muted">🤖 Judging…</div>';
    } else if (currentVerdict) {
      const winner = currentVerdict.winner === 'A' ? a : b;
      judgeHtml = `
        <div class="judge-box">
          <div class="judge-pick">🤖 Picks <strong>${esc(winner.idea.title)}</strong></div>
          ${currentVerdict.reason ? `<p>${esc(currentVerdict.reason)}</p>` : ''}
          ${currentVerdict.compromise ? `<p class="judge-compromise">Trade-off: ${esc(currentVerdict.compromise)}</p>` : ''}
          <div class="judge-actions">
            <button class="mini-btn" data-accept>Accept</button>
            <button class="mini-btn" data-override>Pick the other one</button>
          </div>
        </div>
      `;
    }
  }
  els.tournamentMatch.innerHTML = `${contender(a, 0)}<div class="vs">VS</div>${contender(b, 1)}${judgeHtml}`;
  maybeJudge();
}

// Ask the model to judge the current match (weighing learned preferences).
async function maybeJudge() {
  if (!aiJudge || !tournament?.match || judging || currentVerdict) return;
  judging = true;
  renderTournament();
  const [a, b] = tournament.match;
  const res = await window.api.judge({ ideaA: a.idea, ideaB: b.idea, flavor: els.flavor.value });
  judging = false;
  if (res.ok) currentVerdict = res.verdict;
  else toast(res.error || 'The judge failed', 'error');
  renderTournament();
}

els.tournamentAi.addEventListener('change', () => {
  aiJudge = els.tournamentAi.checked;
  if (tournament) {
    renderTournament();
    maybeJudge();
  }
});

els.tournamentMatch.addEventListener('click', (e) => {
  if (!tournament?.match) return;
  const pick = e.target.closest('[data-pick]');
  const accept = e.target.closest('[data-accept]');
  const override = e.target.closest('[data-override]');
  let side = null;
  if (pick) side = Number(pick.dataset.pick);
  else if (accept && currentVerdict) side = currentVerdict.winner === 'A' ? 0 : 1;
  else if (override && currentVerdict) side = currentVerdict.winner === 'A' ? 1 : 0;
  if (side === null) return;
  tournament.winners.push(tournament.match[side]);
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
  if (notes) {
    const card = notes.closest('.board-card');
    const item = boardItems.find((it) => it.id === card.dataset.id);
    if (!item || item.notes === notes.value) return;
    await window.api.board.update({ id: item.id, patch: { notes: notes.value } });
    item.notes = notes.value;
    return;
  }
  const tagInput = e.target.closest('.board-tag-input');
  if (!tagInput) return;
  const card = tagInput.closest('.board-card');
  const item = boardItems.find((it) => it.id === card.dataset.id);
  if (!item) return;
  const tags = tagInput.value
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  if (JSON.stringify(tags) === JSON.stringify(item.tags || [])) return;
  await window.api.board.update({ id: item.id, patch: { tags } });
  item.tags = tags;
  renderBoard();
});

// Double-click a board card title or pitch to edit it.
async function saveIdeaPatch(item, patch) {
  const res = await window.api.board.update({ id: item.id, patch: { idea: patch } });
  if (res.ok) {
    Object.assign(item.idea, patch);
    toast('Idea updated');
  }
  loadBoard();
}

function inlineEdit(el, value, commit, multiline = false) {
  const input = document.createElement(multiline ? 'textarea' : 'input');
  if (multiline) input.rows = 3;
  input.className = 'inline-edit';
  input.value = value;
  el.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    const val = input.value.trim();
    if (save && val && val !== value) commit(val);
    else renderBoard();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !multiline) finish(true);
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

els.boardColumns.addEventListener('dblclick', (e) => {
  const card = e.target.closest('.board-card');
  if (!card) return;
  const item = boardItems.find((it) => it.id === card.dataset.id);
  if (!item) return;
  if (e.target.closest('.board-card-head h4')) {
    inlineEdit(e.target.closest('.board-card-head h4'), item.idea.title, (val) =>
      saveIdeaPatch(item, { title: val })
    );
  } else if (e.target.closest('.board-pitch')) {
    inlineEdit(
      e.target.closest('.board-pitch'),
      item.idea.pitch,
      (val) => saveIdeaPatch(item, { pitch: val }),
      true
    );
  }
});

els.boardSearch.addEventListener('input', renderBoard);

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
els.viewProviders.addEventListener('click', () => switchView('providers'));
