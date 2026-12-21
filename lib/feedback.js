// Turns like/dislike ratings into a short preference block for the prompt.
// Pure functions - unit-tested in scripts/smoke-test.js.

function words(str) {
  return new Set(
    String(str || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3)
  );
}

function similarity(a, b) {
  const wa = words(a);
  const wb = words(b);
  if (!wa.size || !wb.size) return 0;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  return shared / Math.min(wa.size, wb.size);
}

// Pick the most relevant rated ideas: same chat first, then same flavor,
// then similar topic, then recency.
function selectFeedback(entries, { chatId, flavor, topic, limit = 3 } = {}) {
  const score = (f) =>
    (f.chatId === chatId ? 4 : 0) +
    (f.flavor === flavor ? 2 : 0) +
    similarity(f.topic, topic) * 2 +
    Math.min((f.createdAt || 0) / 1e15, 1);
  const rank = (rating) =>
    entries
      .filter((f) => f.rating === rating)
      .sort((a, b) => score(b) - score(a))
      .slice(0, limit);
  return { likes: rank('like'), dislikes: rank('dislike') };
}

function formatPreferences(likes = [], dislikes = []) {
  if (!likes.length && !dislikes.length) return '';
  const line = (f) => `- "${f.idea?.title || ''}" - ${String(f.idea?.pitch || '').slice(0, 140)}`;
  return [
    "Learned preferences from the user's ratings (use as a taste guide; keep ideas fresh and do not copy them):",
    likes.length ? `Liked:\n${likes.map(line).join('\n')}` : '',
    dislikes.length ? `Disliked:\n${dislikes.map(line).join('\n')}` : ''
  ]
    .filter(Boolean)
    .join('\n');
}

// Community rows: [{ flavor, rating, idea, created_at }]
function selectCommunity(rows, { flavor, limit = 3 } = {}) {
  const inFlavor = rows.filter((r) => !flavor || r.flavor === flavor);
  const pool = inFlavor.length ? inFlavor : rows;
  const rank = (rating) => pool.filter((r) => r.rating === rating).slice(0, limit);
  return { likes: rank('like'), dislikes: rank('dislike') };
}

function formatCommunity(likes = [], dislikes = []) {
  if (!likes.length && !dislikes.length) return '';
  const line = (f) => `- "${f.idea?.title || ''}" - ${String(f.idea?.pitch || '').slice(0, 120)}`;
  return [
    "Community signals from other users (secondary to the user's own preferences; use only as a gentle hint):",
    likes.length ? `Popular:\n${likes.map(line).join('\n')}` : '',
    dislikes.length ? `Unpopular:\n${dislikes.map(line).join('\n')}` : ''
  ]
    .filter(Boolean)
    .join('\n');
}

module.exports = { selectFeedback, formatPreferences, selectCommunity, formatCommunity, similarity };
