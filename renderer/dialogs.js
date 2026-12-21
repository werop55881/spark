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

els.prototypeOpen.addEventListener('click', () => {
  if (!prototypeHtml) return;
  window.api.openPrototype({ html: prototypeHtml });
});

els.prototypeMax.addEventListener('click', () => {
  const maxed = els.prototypeDialog.classList.toggle('max');
  els.prototypeMax.textContent = maxed ? 'Shrink' : 'Maximize';
});

els.prototypeRefine.addEventListener('click', async () => {
  const instruction = els.prototypeRefineInput.value.trim();
  if (!instruction || !prototypeHtml || !prototypeTarget) return;
  els.prototypeRefine.disabled = true;
  const res = await window.api.refinePrototype({
    idea: prototypeTarget.idea,
    html: prototypeHtml,
    instruction
  });
  els.prototypeRefine.disabled = false;
  if (!res.ok) {
    toast(res.error || 'Refine failed', 'error');
    return;
  }
  prototypeTarget.prototype = res.html;
  await window.api.board.update({ id: prototypeTarget.id, patch: { prototype: res.html } });
  showPrototype(res.html);
  els.prototypeRefineInput.value = '';
  toast('Prototype updated');
});

els.prototypeRefineInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    els.prototypeRefine.click();
  }
});

// ---------- Storyboard ----------
let storyboardTarget = null;

function renderStoryboard(sb) {
  const section = (title, body) =>
    body ? `<section class="dev-section"><h4>${title}</h4>${body}</section>` : '';
  const chips = [sb.genre, sb.tone]
    .filter(Boolean)
    .map((x) => `<span class="tag" style="--h:${tagHue(x)}">${esc(x)}</span>`)
    .join('');
  const characters = sb.characters.length
    ? `<ul>${sb.characters
        .map(
          (c) =>
            `<li><strong>${esc(c.name)}</strong>${c.role ? ` - ${esc(c.role)}` : ''}${c.arc ? ` <em>(${esc(c.arc)})</em>` : ''}</li>`
        )
        .join('')}</ul>`
    : '';
  const scenes = sb.scenes.length
    ? sb.scenes
        .map(
          (s) =>
            `<div class="scene"><span class="scene-act">Act ${s.act}</span><strong>${esc(s.title)}</strong><p>${esc(s.beat)}</p></div>`
        )
        .join('')
    : '';
  els.storyboardBody.innerHTML = `
    ${sb.logline ? `<p class="dev-pitch">${esc(sb.logline)}</p>` : ''}
    ${chips ? `<div class="board-tags">${chips}</div>` : ''}
    ${section('Characters', characters)}
    ${section('Scenes', scenes)}
    ${section('Themes', sb.themes.length ? `<ul>${sb.themes.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '')}
    ${sb.openingLine ? `<blockquote class="opening-line">${esc(sb.openingLine)}</blockquote>` : ''}
  `;
}

async function storyboardItem(item, force = false) {
  storyboardTarget = item;
  els.storyboardTitle.textContent = item.idea.title;
  if (!els.storyboardDialog.open) els.storyboardDialog.showModal();
  if (item.storyboard && !force) {
    renderStoryboard(item.storyboard);
    return;
  }
  els.storyboardBody.innerHTML = '<p class="empty-state">Storyboarding…</p>';
  els.storyboardRedo.disabled = true;
  const res = await window.api.storyboard({ idea: item.idea, flavor: 'story' });
  els.storyboardRedo.disabled = false;
  if (!res.ok) {
    els.storyboardBody.innerHTML = `<p class="error">${esc(res.error)}</p>`;
    return;
  }
  item.storyboard = res.storyboard;
  await window.api.board.update({ id: item.id, patch: { storyboard: res.storyboard } });
  renderStoryboard(res.storyboard);
}

els.storyboardRedo.addEventListener('click', () => {
  if (storyboardTarget) storyboardItem(storyboardTarget, true);
});

els.storyboardClose.addEventListener('click', () => els.storyboardDialog.close());
