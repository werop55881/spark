// Cloud sync against Supabase (PostgREST + GoTrue) using plain fetch.
// The merge logic is pure and unit-tested in scripts/smoke-test.js.

// ---------- Merge ----------
// rows: [{ id, data, updated_at, deleted }]
// tombstones: [{ type, id, deletedAt }]
// Returns the merged local entities, the rows that must be pushed, and the
// tombstone list to keep.
function mergeEntities({ localList, remoteRows, tombstones = [], type }) {
  const local = new Map(localList.map((e) => [e.id, e]));
  const remote = new Map(remoteRows.map((r) => [r.id, r]));
  const tomb = new Map(tombstones.filter((t) => t.type === type).map((t) => [t.id, t]));
  const ids = new Set([...local.keys(), ...remote.keys(), ...tomb.keys()]);

  const merged = [];
  const toPush = [];
  const keptTombstones = tombstones.filter((t) => t.type !== type);

  for (const id of ids) {
    const l = local.get(id);
    const r = remote.get(id);
    const t = tomb.get(id);
    const lTs = Math.max(l?.updatedAt || 0, t?.deletedAt || 0);
    const rTs = r?.updated_at || 0;

    // Remote deletion is newer than anything local: drop it here too.
    if (r?.deleted && rTs >= lTs) {
      keptTombstones.push({ type, id, deletedAt: rTs });
      continue;
    }

    // Local deletion is newer: keep the tombstone and tell the server.
    if (t && t.deletedAt >= rTs) {
      keptTombstones.push(t);
      toPush.push({ id, deleted: true, updated_at: t.deletedAt, data: null });
      continue;
    }

    // Remote entity is newer: adopt it.
    if (r && !r.deleted && rTs > lTs) {
      merged.push(r.data);
      continue;
    }

    // Local wins (or only exists locally): keep and push.
    if (l) {
      merged.push(l);
      if (!r || lTs > rTs) toPush.push({ id, deleted: false, updated_at: lTs, data: l });
    }
  }

  return { merged, toPush, tombstones: keptTombstones };
}

// ---------- Supabase REST ----------
function baseUrl(url) {
  return String(url || '')
    .trim()
    .replace(/\/+$/, '');
}

function restHeaders(anonKey, accessToken) {
  return {
    apikey: anonKey,
    Authorization: `Bearer ${accessToken || anonKey}`,
    'Content-Type': 'application/json'
  };
}

async function readError(res) {
  const body = await res.text().catch(() => '');
  try {
    const json = JSON.parse(body);
    return json.error_description || json.msg || json.message || json.hint || `HTTP ${res.status}`;
  } catch {
    return body.slice(0, 200) || `HTTP ${res.status}`;
  }
}

async function signIn({ url, anonKey, email, password }) {
  const res = await fetch(`${baseUrl(url)}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  if (!res.ok) throw new Error(await readError(res));
  const data = await res.json();
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    userId: data.user?.id || '',
    email: data.user?.email || email
  };
}

async function signUp({ url, anonKey, email, password }) {
  const res = await fetch(`${baseUrl(url)}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  if (!res.ok) throw new Error(await readError(res));
  const data = await res.json();
  // With email confirmation enabled there is no session yet.
  if (!data.access_token) {
    return { needsConfirmation: true, message: 'Check your email to confirm the account, then sign in.' };
  }
  return {
    needsConfirmation: false,
    session: {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      userId: data.user?.id || '',
      email: data.user?.email || email
    }
  };
}

async function refreshSession({ url, anonKey, refreshToken }) {
  const res = await fetch(`${baseUrl(url)}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken })
  });
  if (!res.ok) throw new Error(await readError(res));
  const data = await res.json();
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    userId: data.user?.id || '',
    email: data.user?.email || ''
  };
}

async function pullRows({ url, anonKey, accessToken, table }) {
  const res = await fetch(`${baseUrl(url)}/rest/v1/${table}?select=id,data,updated_at,deleted`, {
    headers: restHeaders(anonKey, accessToken)
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

async function pushRows({ url, anonKey, accessToken, userId, table, rows }) {
  if (!rows.length) return;
  const res = await fetch(`${baseUrl(url)}/rest/v1/${table}`, {
    method: 'POST',
    headers: { ...restHeaders(anonKey, accessToken), Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify(
      rows.map((r) => ({
        id: r.id,
        user_id: userId,
        data: r.data,
        updated_at: r.updated_at,
        deleted: !!r.deleted
      }))
    )
  });
  if (!res.ok) throw new Error(await readError(res));
}

// ---------- Community feedback (opt-in) ----------
async function pushFeedback({ url, anonKey, accessToken, userId, row }) {
  const res = await fetch(`${baseUrl(url)}/rest/v1/idea_feedback`, {
    method: 'POST',
    headers: { ...restHeaders(anonKey, accessToken), Prefer: 'return=minimal' },
    body: JSON.stringify([
      { user_id: userId, flavor: row.flavor || 'any', rating: row.rating, idea: row.idea }
    ])
  });
  if (!res.ok) throw new Error(await readError(res));
}

async function pullFeedback({ url, anonKey, accessToken, flavor }) {
  const params = `select=flavor,rating,idea,created_at&order=created_at.desc&limit=200${
    flavor ? `&flavor=eq.${encodeURIComponent(flavor)}` : ''
  }`;
  const res = await fetch(`${baseUrl(url)}/rest/v1/idea_feedback?${params}`, {
    headers: restHeaders(anonKey, accessToken)
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

const cloudApi = {
  mergeEntities,
  signIn,
  signUp,
  refreshSession,
  pullRows,
  pushRows,
  pullFeedback,
  pushFeedback
};

// Works in Node (desktop, web server) and in the browser (web platform).
if (typeof module !== 'undefined' && module.exports) {
  module.exports = cloudApi;
} else if (typeof window !== 'undefined') {
  window.SparkCloud = cloudApi;
}
