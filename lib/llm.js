// Shared LLM helpers for both the Electron app and the web server.
// Pure Node (global fetch) - no Electron imports.

const FLAVORS = {
  any: '',
  startup: 'Ideas are startup / business concepts: something someone could build and sell.',
  story: 'Ideas are story seeds for fiction: a premise, a setting, a protagonist or a conflict.',
  product: 'Ideas are product concepts, possibly with a memorable product name.',
  game: 'Ideas are video game concepts: a core mechanic, a vibe, a hook.',
  name: 'Ideas are brand or project names (invented words are fine), each with a one-line meaning.',
  world: 'Ideas are worldbuilding concepts: a place, culture, magic or technology with internal logic.',
  feature: 'Ideas are concrete features for an app or website, each solving a real user need.',
  marketing: 'Ideas are marketing angles: campaigns, slogans or launch stunts for a product.'
};

const SYSTEM_PROMPT = [
  'You are Spark, a sharp, playful idea generator. You produce original, specific, non-generic ideas.',
  'Never repeat an idea. Each idea must be a single distinct concept.',
  'Output format: exactly one JSON object per line (JSONL). Each object has keys:',
  '"title" (max 8 words), "pitch" (2-3 sentences), "twist" (one surprising angle or next step).',
  'No array brackets, no code fences, no commentary. One object per line.'
].join(' ');

function systemContent(flavor) {
  return [SYSTEM_PROMPT, FLAVORS[flavor] || ''].filter(Boolean).join(' ');
}

// The user-facing request text for a first message.
function composeRequest({ topic, count, tone, audience, constraints }) {
  return [
    `Topic: ${topic}`,
    count ? `Number of ideas: ${count}` : '',
    tone ? `Tone: ${tone}` : '',
    audience ? `Audience: ${audience}` : '',
    constraints ? `Constraints: ${constraints}` : ''
  ]
    .filter(Boolean)
    .join('\n');
}

function buildPrompt({ topic, count, tone, audience, constraints, flavor }) {
  return [
    { role: 'system', content: systemContent(flavor) },
    { role: 'user', content: composeRequest({ topic, count, tone, audience, constraints }) }
  ];
}

// Fuse two ideas into one new concept.
function buildRemixPrompt({ ideaA, ideaB, flavor }) {
  const a = JSON.stringify({ title: ideaA.title, pitch: ideaA.pitch, twist: ideaA.twist });
  const b = JSON.stringify({ title: ideaB.title, pitch: ideaB.pitch, twist: ideaB.twist });
  return [
    { role: 'system', content: systemContent(flavor) },
    {
      role: 'user',
      content: [
        'Remix these two ideas into one new idea.',
        'Keep the strongest element of each, but make the result a single distinct concept - not a combination list.',
        `Idea A: ${a}`,
        `Idea B: ${b}`,
        'Give exactly one idea.'
      ].join('\n')
    }
  ];
}

// Expand one raw idea into a structured development.
function buildDevelopPrompt({ idea, flavor }) {
  const system = [
    'You are Spark, a sharp, playful idea developer. You take one raw idea and make it more concrete and honest.',
    'Respond ONLY with valid JSON (no markdown fences, no commentary) with exactly these keys:',
    '"name" (a punchier name, max 6 words), "pitch" (one-sentence elevator pitch),',
    '"audience" (who it is for), "strengths" (array of 3 short strings),',
    '"critique" (array of 3 honest weak points), "firstSteps" (array of 3-5 concrete next actions),',
    '"risks" (array of 2-3 short strings), "verdict" (one-line honest verdict).'
  ].join(' ');
  const input = JSON.stringify({ title: idea.title, pitch: idea.pitch, twist: idea.twist });
  return [
    { role: 'system', content: system },
    { role: 'user', content: `Idea: ${input}\nFlavor: ${flavor || 'any'}` }
  ];
}

function parseDevelopment(text) {
  const cleaned = String(text)
    .trim()
    .replace(/```(?:json)?/gi, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('The model returned no development.');
  const obj = JSON.parse(cleaned.slice(start, end + 1));
  const list = (v) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
  return {
    name: String(obj.name || ''),
    pitch: String(obj.pitch || ''),
    audience: String(obj.audience || ''),
    strengths: list(obj.strengths),
    critique: list(obj.critique),
    firstSteps: list(obj.firstSteps),
    risks: list(obj.risks),
    verdict: String(obj.verdict || '')
  };
}

// Turn one idea into a tiny self-contained HTML prototype.
function buildPrototypePrompt({ idea, development }) {
  const system = [
    'You are Spark, a front-end prototyper. You turn one idea into a tiny, working, self-contained HTML prototype.',
    'Rules: output ONE complete HTML document; inline CSS and JS only; no external resources (no CDNs, no web fonts, no remote images - use emoji, CSS shapes or data URIs);',
    'keep it compact (roughly 150 lines or less); make it interactive (buttons, state, small interactions) and visually decent;',
    'include a small header with the idea name.',
    'Respond ONLY with the HTML document starting with <!doctype html>. No markdown fences, no commentary.'
  ].join(' ');
  const bits = [`Idea: ${JSON.stringify({ title: idea.title, pitch: idea.pitch, twist: idea.twist })}`];
  if (development) {
    bits.push(`Developed name: ${development.name || idea.title}`);
    if (development.pitch) bits.push(`Elevator pitch: ${development.pitch}`);
    if (development.audience) bits.push(`Audience: ${development.audience}`);
    if (development.firstSteps?.length) bits.push(`First steps: ${development.firstSteps.join('; ')}`);
  }
  return [
    { role: 'system', content: system },
    { role: 'user', content: bits.join('\n') }
  ];
}

// Improve an existing prototype on request.
function buildRefinePrompt({ idea, html, instruction }) {
  const system = [
    'You are Spark, a front-end prototyper. You improve an existing self-contained HTML prototype.',
    'Rules: output ONE complete HTML document; inline CSS and JS only; no external resources; keep it compact and interactive.',
    'Respond ONLY with the HTML document starting with <!doctype html>. No markdown fences, no commentary.'
  ].join(' ');
  return [
    { role: 'system', content: system },
    {
      role: 'user',
      content: [
        `Idea: ${JSON.stringify({ title: idea?.title || '', pitch: idea?.pitch || '' })}`,
        `Requested change: ${instruction}`,
        '',
        'Current prototype:',
        html
      ].join('\n')
    }
  ];
}

function parsePrototype(text) {
  let html = String(text).trim();
  const fence = html.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fence) html = fence[1].trim();
  const start = html.search(/<!doctype html|<html[\s>]/i);
  if (start > 0) html = html.slice(start);
  if (!/<html[\s>]|<body[\s>]/i.test(html)) throw new Error('The model returned no prototype.');
  if (!/^<!doctype/i.test(html)) html = `<!doctype html>\n${html}`;
  return html;
}

// Turn one idea into a compact storyboard.
function buildStoryboardPrompt({ idea, flavor }) {
  const system = [
    'You are Spark, a story developer. You turn one idea into a compact storyboard.',
    'Respond ONLY with valid JSON (no markdown fences, no commentary) with exactly these keys:',
    '"logline" (one sentence), "genre" (short), "tone" (short),',
    '"characters" (array of 3-4 objects with "name", "role", "arc"),',
    '"scenes" (array of 5-8 objects with "act" (1-3), "title", "beat"),',
    '"themes" (array of 2-3 short strings), "openingLine" (a first line of prose).'
  ].join(' ');
  return [
    { role: 'system', content: system },
    {
      role: 'user',
      content: `Idea: ${JSON.stringify({ title: idea.title, pitch: idea.pitch, twist: idea.twist })}\nFlavor: ${flavor || 'any'}`
    }
  ];
}

function parseStoryboard(text) {
  const cleaned = String(text)
    .trim()
    .replace(/```(?:json)?/gi, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('The model returned no storyboard.');
  const obj = JSON.parse(cleaned.slice(start, end + 1));
  const list = (v) => (Array.isArray(v) ? v : []);
  return {
    logline: String(obj.logline || ''),
    genre: String(obj.genre || ''),
    tone: String(obj.tone || ''),
    characters: list(obj.characters).map((c) => ({
      name: String(c?.name || ''),
      role: String(c?.role || ''),
      arc: String(c?.arc || '')
    })),
    scenes: list(obj.scenes).map((s) => ({
      act: Number(s?.act) || 1,
      title: String(s?.title || ''),
      beat: String(s?.beat || '')
    })),
    themes: list(obj.themes).map(String),
    openingLine: String(obj.openingLine || '')
  };
}

// Judge one tournament match.
function buildJudgePrompt({ ideaA, ideaB, flavor, preferences }) {
  const system = [
    'You are Spark, judging a match in an idea tournament.',
    'Favor what the user tends to like, but be honest about trade-offs.',
    'Respond ONLY with valid JSON (no fences, no commentary) with exactly these keys:',
    '"winner" ("A" or "B"), "reason" (one or two sentences), "compromise" (what the losing idea offered that the winner does not).'
  ].join(' ');
  const user = [
    preferences || '',
    `Idea A: ${JSON.stringify({ title: ideaA.title, pitch: ideaA.pitch, twist: ideaA.twist })}`,
    `Idea B: ${JSON.stringify({ title: ideaB.title, pitch: ideaB.pitch, twist: ideaB.twist })}`,
    `Flavor: ${flavor || 'any'}`
  ]
    .filter(Boolean)
    .join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ];
}

function parseVerdict(text) {
  const cleaned = String(text)
    .trim()
    .replace(/```(?:json)?/gi, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('The judge gave no verdict.');
  const obj = JSON.parse(cleaned.slice(start, end + 1));
  const winner = String(obj.winner || '')
    .trim()
    .toUpperCase()
    .startsWith('A')
    ? 'A'
    : 'B';
  return {
    winner,
    reason: String(obj.reason || ''),
    compromise: String(obj.compromise || '')
  };
}

// Turn a stored chat's messages into an LLM conversation.
// messages: [{ role: 'user', content, controls? } | { role: 'assistant', ideas }]
// extra: optional house-style instructions appended to the system prompt.
// preferences: optional learned-taste block appended to the system prompt.
function buildChatMessages(messages, { flavor, extra, preferences } = {}) {
  const system = [
    systemContent(flavor),
    extra ? `Additional instructions from the user: ${extra}` : '',
    preferences || ''
  ]
    .filter(Boolean)
    .join('\n');
  const out = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'user') {
      const content = m.controls ? composeRequest({ topic: m.content, ...m.controls }) : m.content;
      out.push({ role: 'user', content });
    } else if (m.role === 'assistant') {
      const lines = (m.ideas || []).map((i) =>
        JSON.stringify({ title: i.title, pitch: i.pitch, twist: i.twist })
      );
      out.push({ role: 'assistant', content: lines.join('\n') || m.content || '' });
    }
  }
  return out;
}

function normalizeIdea(o) {
  return {
    title: String(o.title || 'Untitled idea').slice(0, 140),
    pitch: String(o.pitch || ''),
    twist: o.twist ? String(o.twist) : ''
  };
}

// Parse a full model response: JSON array, JSONL, or loose objects.
function parseIdeas(text) {
  const cleaned = String(text)
    .trim()
    .replace(/```(?:json)?/gi, '')
    .trim();

  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start !== -1 && end > start) {
    try {
      const arr = JSON.parse(cleaned.slice(start, end + 1));
      if (Array.isArray(arr)) return arr.filter(Boolean).map(normalizeIdea);
    } catch {
      // fall through to line parsing
    }
  }

  const ideas = [];
  for (const raw of cleaned.split('\n')) {
    const line = raw.trim().replace(/,$/, '');
    if (!line || line === '[' || line === ']') continue;
    try {
      const o = JSON.parse(line);
      if (o && typeof o === 'object' && o.title) ideas.push(normalizeIdea(o));
    } catch {
      // not a complete object on this line - ignore
    }
  }
  if (ideas.length) return ideas;

  // Last resort: grab {...} blobs that contain a title.
  const matches = cleaned.match(/\{[\s\S]*?\}(?=\s*[,\]\n]|$)/g) || [];
  for (const m of matches) {
    try {
      const o = JSON.parse(m);
      if (o && o.title) ideas.push(normalizeIdea(o));
    } catch {
      // ignore
    }
  }
  return ideas;
}

// Incremental JSONL parser: feed it deltas, get complete ideas out.
function makeLineParser(onIdea) {
  let buf = '';
  return (delta) => {
    buf += delta;
    let idx;
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).trim().replace(/,$/, '');
      buf = buf.slice(idx + 1);
      if (!line || line === '[' || line === ']' || line.startsWith('```')) continue;
      try {
        const o = JSON.parse(line);
        if (o && typeof o === 'object' && o.title) onIdea(normalizeIdea(o));
      } catch {
        // partial or non-JSON line - skip
      }
    }
  };
}

// Call an OpenAI-compatible /chat/completions endpoint.
// cfg: { baseUrl, apiKey, model }
// opts: { messages, temperature, stream, onDelta }
async function callLLM(cfg, { messages, temperature = 0.9, stream = false, onDelta }) {
  if (!cfg.apiKey) throw new Error('No API key set. Open Settings and paste your key.');
  const url = `${String(cfg.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '')}/chat/completions`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`
    },
    body: JSON.stringify({ model: cfg.model, messages, temperature, stream })
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    let providerMessage = '';
    try {
      providerMessage = JSON.parse(body)?.error?.message || '';
    } catch {
      providerMessage = '';
    }
    const err = new Error(providerMessage || `HTTP ${res.status} from ${url}`);
    err.status = res.status;
    err.providerMessage = providerMessage;
    err.url = url;
    throw err;
  }

  if (!stream) {
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error('The model returned an empty response.');
    return text;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const json = JSON.parse(payload);
        const delta = json.choices?.[0]?.delta?.content;
        if (delta) {
          full += delta;
          if (onDelta) onDelta(delta);
        }
      } catch {
        // keep-alive or partial chunk - ignore
      }
    }
  }
  return full;
}

// ---------- Friendly error messages ----------
function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return String(url || 'the provider');
  }
}

function mismatchAdvice(baseUrl, apiKey) {
  const base = String(baseUrl || '');
  const key = String(apiKey || '');
  if (key.startsWith('gsk_') && /api\.openai\.com/.test(base)) {
    return 'Your key looks like a Groq key (starts with gsk_), but the Base URL is OpenAI. Open Providers, edit this provider and set Base URL to https://api.groq.com/openai/v1 - or use an OpenAI key.';
  }
  if (key.startsWith('sk-') && !key.startsWith('sk-ant') && /api\.groq\.com/.test(base)) {
    return 'Your key looks like an OpenAI key (starts with sk-), but the Base URL is Groq. Open Providers and set Base URL to https://api.openai.com/v1 - or use a Groq key.';
  }
  return '';
}

// Turn an API/network error into a sentence that says what to do next.
function friendlyError(err, cfg = {}) {
  const status = err?.status;
  const providerMessage = String(err?.providerMessage || '');
  const base = String(cfg?.baseUrl || '');
  const key = String(cfg?.apiKey || '');

  const mismatch = mismatchAdvice(base, key);
  if (mismatch) return mismatch;

  if (status === 401 || status === 403) {
    return `The API key was rejected by ${hostOf(base)}. Check the key in Providers - it may be wrong, expired, or from another provider.`;
  }
  if (status === 404) {
    if (/model/i.test(providerMessage)) {
      return 'That model does not exist for this provider. Open Providers, click Test connection and pick a model from the suggestions.';
    }
    return `The endpoint was not found at ${base}. Check the Base URL in Providers.`;
  }
  if (status === 429) {
    return 'The provider is rate-limiting you (too many requests). Wait a few seconds and try again.';
  }
  if (status >= 500) {
    return 'The provider had a server error. Try again in a moment.';
  }
  if (status) {
    return providerMessage ? `The provider said: ${providerMessage}` : `The request failed (HTTP ${status}).`;
  }
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i.test(err?.message || '')) {
    return `Could not reach ${hostOf(base)}. Check your internet connection and the Base URL in Providers.`;
  }
  return err?.message || 'Something went wrong.';
}

module.exports = {
  FLAVORS,
  SYSTEM_PROMPT,
  buildPrompt,
  buildRemixPrompt,
  buildDevelopPrompt,
  parseDevelopment,
  buildPrototypePrompt,
  parsePrototype,
  buildRefinePrompt,
  buildStoryboardPrompt,
  parseStoryboard,
  buildJudgePrompt,
  parseVerdict,
  buildChatMessages,
  composeRequest,
  normalizeIdea,
  parseIdeas,
  makeLineParser,
  callLLM,
  friendlyError
};
