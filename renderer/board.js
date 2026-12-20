// Idea board: columns, selection, drag-and-drop, remix and tournament.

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
const shuffle = (arr) =>
  arr
    .map((v) => [Math.random(), v])
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v);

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
