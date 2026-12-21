// Sharing: standalone HTML export and self-contained share links
// (the content is gzipped into the URL hash, so no server is needed).

let sharePayload = null;

function base64url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function encodeShare(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  if (typeof CompressionStream !== 'undefined') {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
    return 'g' + base64url(compressed);
  }
  return 'j' + base64url(bytes);
}

async function decodeShare(code) {
  const kind = code[0];
  let bytes = fromBase64url(code.slice(1));
  if (kind === 'g') {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

function buildShareHtml(payload) {
  const cards = payload.ideas
    .map(
      (i) => `
    <article class="card">
      <h2>${esc(i.title)}</h2>
      <p>${esc(i.pitch)}</p>
      ${i.twist ? `<p class="twist">↳ ${esc(i.twist)}</p>` : ''}
      ${i.status ? `<span class="chip">${esc(i.status)}</span>` : ''}
    </article>`
    )
    .join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(payload.title)} - Spark</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; font-family: 'Segoe UI', system-ui, sans-serif; background: #0e1116; color: #e8edf4; }
  header { padding: 40px 24px 16px; max-width: 820px; margin: 0 auto; }
  header h1 { margin: 0 0 6px; font-size: 26px; }
  header h1 .spark { color: #f5b942; }
  .meta { color: #8b97a8; font-size: 13px; margin: 0; }
  main { max-width: 820px; margin: 0 auto; padding: 8px 24px 48px; display: flex; flex-direction: column; gap: 14px; }
  .card { background: #161b23; border: 1px solid #2a3240; border-left: 3px solid #f5b942; border-radius: 14px; padding: 16px 20px; }
  .card h2 { margin: 0 0 6px; font-size: 17px; }
  .card p { margin: 0; color: #c3ccd9; font-size: 14px; line-height: 1.5; }
  .card .twist { margin-top: 8px; color: #ffd977; font-size: 13px; }
  .chip { display: inline-block; margin-top: 10px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; color: #8b97a8; border: 1px solid #2a3240; border-radius: 99px; padding: 1px 8px; }
  footer { text-align: center; color: #8b97a8; font-size: 12px; padding: 24px; }
</style>
</head>
<body>
<header>
  <h1><span class="spark">✦</span> ${esc(payload.title)}</h1>
  <p class="meta">Shared from Spark · ${new Date().toLocaleDateString()}</p>
</header>
<main>
${cards}
</main>
<footer>Made with Spark</footer>
</body>
</html>`;
}

function openShare(payload) {
  sharePayload = payload;
  document.getElementById('share-info').textContent =
    `${payload.ideas.length} idea${payload.ideas.length === 1 ? '' : 's'} from "${payload.title}"`;
  document.getElementById('share-status').textContent = '';
  document.getElementById('share-dialog').showModal();
}

function showShared(payload) {
  const body = document.getElementById('shared-body');
  body.innerHTML = payload.ideas
    .map(
      (i) => `
      <article class="idea-card">
        <h3>${esc(i.title)}</h3>
        <p>${esc(i.pitch)}</p>
        ${i.twist ? `<p class="twist">${esc(i.twist)}</p>` : ''}
      </article>`
    )
    .join('');
  document.getElementById('shared-title').textContent = payload.title || 'Shared ideas';
  const dialog = document.getElementById('shared-dialog');
  dialog.dataset.payload = JSON.stringify(payload);
  dialog.showModal();
}

// Read a #share=... link on startup.
async function handleShareHash() {
  const m = location.hash.match(/^#share=([A-Za-z0-9_-]+)$/);
  if (!m) return;
  try {
    showShared(await decodeShare(m[1]));
  } catch {
    toast('That share link could not be read', 'error');
  }
}

document.getElementById('share-chat').addEventListener('click', () => {
  const ideas = chatIdeas();
  if (!ideas.length) {
    toast('Nothing to share yet', 'error');
    return;
  }
  openShare({ title: activeChat?.title || 'Spark ideas', kind: 'chat', ideas });
});

document.getElementById('share-board').addEventListener('click', () => {
  if (!boardItems.length) {
    toast('The board is empty', 'error');
    return;
  }
  openShare({
    title: 'Idea Board',
    kind: 'board',
    ideas: boardItems.map((it) => ({ ...it.idea, status: it.status, tags: it.tags || [] }))
  });
});

document.getElementById('share-copy').addEventListener('click', async () => {
  const status = document.getElementById('share-status');
  if (!/^https?:/.test(location.protocol)) {
    status.textContent = 'Links only work from the web version - use "Save as HTML" here.';
    status.className = 'conn-status bad';
    return;
  }
  try {
    const code = await encodeShare(sharePayload);
    const link = `${location.origin}${location.pathname}#share=${code}`;
    await navigator.clipboard.writeText(link);
    status.textContent = `Link copied (${link.length} chars).`;
    status.className = 'conn-status ok';
  } catch {
    status.textContent = 'Could not create the link.';
    status.className = 'conn-status bad';
  }
});

document.getElementById('share-save').addEventListener('click', () => {
  exportAs('html', buildShareHtml(sharePayload), `spark-${slug(sharePayload.title)}.html`);
});

document.getElementById('share-close').addEventListener('click', () => {
  document.getElementById('share-dialog').close();
});

document.getElementById('shared-import').addEventListener('click', async () => {
  const dialog = document.getElementById('shared-dialog');
  const payload = JSON.parse(dialog.dataset.payload || '{}');
  let added = 0;
  for (const idea of payload.ideas || []) {
    const res = await window.api.board.add({ idea, chatTitle: `Shared: ${payload.title || 'ideas'}` });
    if (res.ok && !res.duplicate) added++;
  }
  toast(`${added} idea${added === 1 ? '' : 's'} added to the board`);
  dialog.close();
});

document.getElementById('shared-close').addEventListener('click', () => {
  document.getElementById('shared-dialog').close();
});
