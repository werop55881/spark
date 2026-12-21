// Providers tab: manage saved API profiles (add, edit, test, activate, delete).
const isWeb = !window.api.openDataFolder;
let editingProfileId = null;

function ensureProfiles() {
  if (!Array.isArray(config.profiles)) config.profiles = [];
  if (!config.profiles.length) {
    config.profiles.push({
      id: crypto.randomUUID(),
      name: 'Default',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      hasKey: false
    });
    config.activeProfileId = config.profiles[0].id;
    persistConfig();
  }
  if (!config.profiles.some((p) => p.id === config.activeProfileId)) {
    config.activeProfileId = config.profiles[0].id;
  }
}

function activeProfile() {
  return config.profiles.find((p) => p.id === config.activeProfileId) || config.profiles[0] || null;
}

function providerFormHtml(p) {
  const keyPlaceholder = isWeb
    ? 'Managed by the server (SPARK_API_KEY)'
    : p.hasKey
      ? '•••••• saved - type to replace'
      : 'API key';
  return `
    <div class="provider-form">
      <input class="pf-name" type="text" placeholder="Name (e.g. Groq - fast)" value="${esc(p.name || '')}" />
      <input class="pf-base" type="text" placeholder="Base URL (https://api.openai.com/v1)" value="${esc(p.baseUrl || '')}" />
      <input class="pf-model" type="text" placeholder="Model (gpt-4o-mini)" list="model-list" value="${esc(p.model || '')}" autocomplete="off" />
      <input class="pf-key" type="password" placeholder="${keyPlaceholder}" autocomplete="off" ${isWeb ? 'disabled' : ''} />
      <div class="provider-actions">
        <button class="mini-btn" data-save>Save</button>
        <button class="mini-btn" data-cancel>Cancel</button>
        <button class="mini-btn" data-test>Test connection</button>
        <span class="conn-status pf-status"></span>
      </div>
    </div>
  `;
}

function renderProviders() {
  els.providersList.innerHTML = '';
  for (const p of config.profiles) {
    const card = document.createElement('article');
    card.className = `provider-card${p.id === config.activeProfileId ? ' active' : ''}`;
    card.dataset.id = p.id;
    if (p.id === editingProfileId) {
      card.innerHTML = providerFormHtml(p);
    } else {
      card.innerHTML = `
        <div class="provider-head">
          <span class="provider-name">${esc(p.name)}</span>
          ${p.id === config.activeProfileId ? '<span class="badge">ACTIVE</span>' : ''}
        </div>
        <div class="provider-meta">
          ${esc(p.baseUrl || '(no URL)')} · ${esc(p.model || '(no model)')} · ${p.hasKey ? 'key saved' : 'no key'}
        </div>
        <div class="provider-actions">
          ${p.id !== config.activeProfileId ? '<button class="mini-btn" data-use>Use</button>' : ''}
          <button class="mini-btn" data-edit>Edit</button>
          <button class="mini-btn" data-remove>Delete</button>
        </div>
      `;
    }
    els.providersList.appendChild(card);
  }
}

// Fix a key/Base URL mismatch inside an open edit form.
function reconcileProviderFields(card) {
  const base = card.querySelector('.pf-base');
  const model = card.querySelector('.pf-model');
  const key = card.querySelector('.pf-key').value.trim();
  const isOpenAI = !base.value.trim() || /^https?:\/\/api\.openai\.com/.test(base.value.trim());
  const isGroq = /^https?:\/\/api\.groq\.com/.test(base.value.trim());
  if (key.startsWith('gsk_') && isOpenAI) {
    base.value = 'https://api.groq.com/openai/v1';
    if (!model.value || model.value === 'gpt-4o-mini') model.value = 'llama-3.3-70b-versatile';
    return 'Base URL switched to Groq to match the gsk_ key. ';
  }
  if (key.startsWith('sk-') && !key.startsWith('sk-ant') && isGroq) {
    base.value = 'https://api.openai.com/v1';
    if (model.value === 'llama-3.3-70b-versatile') model.value = 'gpt-4o-mini';
    return 'Base URL switched to OpenAI to match the sk- key. ';
  }
  return '';
}

function providerFromForm(p) {
  const card = els.providersList.querySelector(`.provider-card[data-id="${CSS.escape(p.id)}"]`);
  const get = (sel) => card.querySelector(sel)?.value.trim() || '';
  const out = {
    ...p,
    name: get('.pf-name') || 'Provider',
    baseUrl: get('.pf-base') || 'https://api.openai.com/v1',
    model: get('.pf-model') || 'gpt-4o-mini'
  };
  const key = get('.pf-key');
  if (key && !isWeb) out.apiKey = key;
  return out;
}

async function saveProviderCard(p, { test = false } = {}) {
  const card = els.providersList.querySelector(`.provider-card[data-id="${CSS.escape(p.id)}"]`);
  if (!card) return;
  const note = test ? reconcileProviderFields(card) : '';
  const updated = providerFromForm(p);
  config.profiles = config.profiles.map((x) => (x.id === p.id ? updated : x));
  config.activeProfileId = p.id;
  await persistConfig();

  if (!test) {
    config = await window.api.getConfig();
    editingProfileId = null;
    renderProviders();
    toast('Provider saved');
    return;
  }

  const status = card.querySelector('.pf-status');
  status.textContent = `${note}Testing…`;
  status.className = 'conn-status pf-status';
  const res = await window.api.testConnection();
  if (res.ok && Array.isArray(res.models) && res.models.length) {
    document.getElementById('model-list').innerHTML = res.models
      .map((m) => `<option value="${esc(m)}"></option>`)
      .join('');

    // A datalist filters by the current text, which makes it look empty when
    // the field already contains a model id from another provider. Add a plain
    // select as well so every model is always reachable.
    const modelInput = card.querySelector('.pf-model');
    let select = card.querySelector('.pf-model-select');
    if (!select) {
      select = document.createElement('select');
      select.className = 'pf-model-select';
      select.addEventListener('change', () => {
        if (select.value) modelInput.value = select.value;
      });
      modelInput.insertAdjacentElement('afterend', select);
    }
    select.innerHTML =
      '<option value="">Pick a model…</option>' +
      res.models.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('');
    const current = modelInput.value.trim();
    if (res.models.includes(current)) select.value = current;
    else {
      status.textContent = `Connection OK. "${current || '(empty)'}" isn't a model here - pick one from the list under the Model field.`;
      status.className = 'conn-status pf-status bad';
      return;
    }
  }
  status.textContent = res.ok ? res.message || 'OK' : res.error || 'Failed';
  status.className = `conn-status pf-status ${res.ok ? 'ok' : 'bad'}`;
}

els.providersList.addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const card = btn.closest('.provider-card');
  const p = config.profiles.find((x) => x.id === card.dataset.id);
  if (!p) return;

  if (btn.hasAttribute('data-use')) {
    config.activeProfileId = p.id;
    await persistConfig();
    renderProviders();
    toast(`Provider: ${p.name}`);
  } else if (btn.hasAttribute('data-edit')) {
    editingProfileId = p.id;
    renderProviders();
    els.providersList.querySelector(`.provider-card[data-id="${CSS.escape(p.id)}"] .pf-name`)?.focus();
  } else if (btn.hasAttribute('data-cancel')) {
    // Drop the card if it was a brand-new provider that was never saved.
    const persisted = (await window.api.getConfig()).profiles.map((x) => x.id);
    if (!persisted.includes(p.id)) {
      config.profiles = config.profiles.filter((x) => x.id !== p.id);
      if (config.activeProfileId === p.id && config.profiles.length) {
        config.activeProfileId = config.profiles[0].id;
      }
    }
    editingProfileId = null;
    renderProviders();
  } else if (btn.hasAttribute('data-save')) {
    await saveProviderCard(p);
  } else if (btn.hasAttribute('data-test')) {
    await saveProviderCard(p, { test: true });
  } else if (btn.hasAttribute('data-remove')) {
    if (config.profiles.length <= 1) {
      toast('Keep at least one provider', 'error');
      return;
    }
    const removed = { ...p };
    const wasActive = config.activeProfileId === p.id;
    config.profiles = config.profiles.filter((x) => x.id !== p.id);
    if (wasActive) config.activeProfileId = config.profiles[0].id;
    editingProfileId = null;
    await persistConfig();
    renderProviders();
    toast('Provider deleted', 'info', {
      label: 'Undo',
      onClick: async () => {
        const cfg = await window.api.getConfig();
        cfg.profiles.unshift(removed);
        if (wasActive) cfg.activeProfileId = removed.id;
        await window.api.setConfig(cfg);
        config = await window.api.getConfig();
        renderProviders();
        toast('Provider restored');
      }
    });
  }
});

els.providerAdd.addEventListener('click', () => {
  const id = crypto.randomUUID();
  config.profiles.push({ id, name: 'New provider', baseUrl: '', model: '', hasKey: false });
  editingProfileId = id;
  renderProviders();
  els.providersList.querySelector(`.provider-card[data-id="${CSS.escape(id)}"] .pf-name`)?.focus();
});
