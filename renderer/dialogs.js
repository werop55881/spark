// Dialogs that expand an idea: Develop (structured plan) and Prototype (HTML preview).

// ---------- Develop idea ----------
let developTarget = null;

function renderDevelopment(d) {
  const section = (title, body) =>
    body ? `<section class="dev-section"><h4>${title}</h4>${body}</section>` : '';
  const list = (arr, ordered = false) => {
    if (!arr || !arr.length) return '';
    const items = arr.map((x) => `<li>${esc(x)}</li>`).join('');
    return ordered ? `<ol>${items}</ol>` : `<ul>${items}</ul>`;
  };
  els.developBody.innerHTML = `
    ${d.name ? `<h3 class="dev-name">${esc(d.name)}</h3>` : ''}
    ${d.pitch ? `<p class="dev-pitch">${esc(d.pitch)}</p>` : ''}
    ${section('Audience', d.audience ? `<p>${esc(d.audience)}</p>` : '')}
    ${section('Strengths', list(d.strengths))}
    ${section('Critique', list(d.critique))}
    ${section('First steps', list(d.firstSteps, true))}
    ${section('Risks', list(d.risks))}
    ${d.verdict ? `<p class="dev-verdict">${esc(d.verdict)}</p>` : ''}
  `;
}

async function developItem(item, force = false) {
  developTarget = item;
  els.developTitle.textContent = item.idea.title;
  if (!els.developDialog.open) els.developDialog.showModal();
  if (item.development && !force) {
    renderDevelopment(item.development);
    return;
  }
  els.developBody.innerHTML = '<p class="empty-state">Developing…</p>';
  els.developRedo.disabled = true;
  const res = await window.api.develop({ idea: item.idea, flavor: 'any' });
  els.developRedo.disabled = false;
  if (!res.ok) {
    els.developBody.innerHTML = `<p class="error">${esc(res.error)}</p>`;
    return;
  }
  item.development = res.development;
  await window.api.board.update({ id: item.id, patch: { development: res.development } });
  renderDevelopment(res.development);
}

els.developRedo.addEventListener('click', () => {
  if (developTarget) developItem(developTarget, true);
});

els.developClose.addEventListener('click', () => els.developDialog.close());

// ---------- Prototype ----------
let prototypeTarget = null;
let prototypeHtml = '';

// Keep the LLM-written page from reaching the network or the parent window.
// (The iframe is sandboxed without allow-same-origin as well.)
function safePrototype(html) {
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:;">`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + csp);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (m) => m + csp);
  return csp + html;
}

function showPrototype(html) {
  prototypeHtml = html;
  els.prototypeFrame.srcdoc = safePrototype(html);
}

async function buildPrototype(item, force = false) {
  prototypeTarget = item;
  els.prototypeTitle.textContent = item.idea.title;
  if (!els.prototypeDialog.open) els.prototypeDialog.showModal();
  if (item.prototype && !force) {
    showPrototype(item.prototype);
    return;
  }
  els.prototypeFrame.srcdoc =
    '<p style="font-family:sans-serif;padding:20px;color:#555">Building prototype…</p>';
  els.prototypeRebuild.disabled = true;
  const res = await window.api.prototype({ idea: item.idea, development: item.development || null });
  els.prototypeRebuild.disabled = false;
  if (!res.ok) {
    els.prototypeFrame.srcdoc = `<p style="font-family:sans-serif;padding:20px;color:#b00020">${esc(res.error)}</p>`;
    return;
  }
  item.prototype = res.html;
  await window.api.board.update({ id: item.id, patch: { prototype: res.html } });
  showPrototype(res.html);
}

els.prototypeRebuild.addEventListener('click', () => {
  if (prototypeTarget) buildPrototype(prototypeTarget, true);
});

els.prototypeClose.addEventListener('click', () => {
  els.prototypeDialog.close();
  els.prototypeFrame.srcdoc = '';
});

els.prototypeSave.addEventListener('click', () => {
  if (!prototypeHtml) return;
  exportAs('html', prototypeHtml, `spark-${slug(prototypeTarget?.idea.title || 'prototype')}.html`);
});
