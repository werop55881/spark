// Tiny web server for Spark: serves the renderer UI and proxies idea
// generation to an OpenAI-compatible API. Zero dependencies.
//
// Config via environment variables:
//   SPARK_BASE_URL  (default https://api.openai.com/v1)
//   SPARK_API_KEY   (required)
//   SPARK_MODEL     (default gpt-4o-mini)
//   PORT            (default 3000)
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const {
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
  parseIdeas,
  makeLineParser,
  callLLM,
  friendlyError
} = require('../lib/llm');
const { selectFeedback, formatPreferences } = require('../lib/feedback');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, '..', 'renderer');
const cfg = {
  baseUrl: process.env.SPARK_BASE_URL || 'https://api.openai.com/v1',
  apiKey: process.env.SPARK_API_KEY || '',
  model: process.env.SPARK_MODEL || 'gpt-4o-mini'
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.json': 'application/json'
};

// Per-request provider from the browser (multi-user web); env config is the fallback.
const providerCfg = (provider) =>
  provider && provider.apiKey
    ? {
        baseUrl: provider.baseUrl || cfg.baseUrl,
        model: provider.model || cfg.model,
        apiKey: provider.apiKey
      }
    : cfg;

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (err) {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
}

async function handleChat(req, res) {
  const { messages, flavor, temperature, customPrompt, feedback, chatId, topic, provider } =
    await readBody(req);
  if (!Array.isArray(messages) || !messages.length) return sendJson(res, 400, { error: 'Missing messages.' });
  if (!cfg.apiKey && !provider?.apiKey)
    return sendJson(res, 500, {
      error: 'No API key - add one in Providers (or ask the server admin to set SPARK_API_KEY).'
    });

  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive'
  });

  let streamed = 0;
  const onDelta = makeLineParser((idea) => {
    streamed++;
    res.write(JSON.stringify({ type: 'idea', idea }) + '\n');
  });

  try {
    const selected =
      Array.isArray(feedback) && feedback.length ? selectFeedback(feedback, { chatId, flavor, topic }) : null;
    const preferences = selected ? formatPreferences(selected.likes, selected.dislikes) : '';
    const full = await callLLM(providerCfg(provider), {
      messages: buildChatMessages(messages, { flavor, extra: customPrompt, preferences }),
      temperature: Number(temperature) || 0.9,
      stream: true,
      onDelta
    });
    // If no complete lines streamed (e.g. the model ignored JSONL), parse the whole text.
    if (!streamed) {
      for (const idea of parseIdeas(full)) {
        res.write(JSON.stringify({ type: 'idea', idea }) + '\n');
      }
    }
    res.end();
  } catch (err) {
    res.write(JSON.stringify({ type: 'error', error: friendlyError(err, providerCfg(provider)) }) + '\n');
    res.end();
  }
}

async function handleReroll(req, res) {
  try {
    const { idea, flavor, provider } = await readBody(req);
    if (!idea?.title) return sendJson(res, 400, { error: 'Missing idea.' });
    const options = {
      topic: `${idea.title} - ${idea.pitch || ''}`,
      count: 1,
      flavor,
      constraints: 'Give a fresh alternative to this idea, not a variation of the same title.'
    };
    const full = await callLLM(providerCfg(provider), {
      messages: buildPrompt(options),
      temperature: 1.0,
      stream: false
    });
    const ideas = parseIdeas(full);
    if (!ideas.length) return sendJson(res, 502, { error: 'No replacement came back.' });
    sendJson(res, 200, { idea: ideas[0] });
  } catch (err) {
    sendJson(res, 500, { error: friendlyError(err, providerCfg(provider)) });
  }
}

async function handleRemix(req, res) {
  try {
    const { ideaA, ideaB, flavor, provider } = await readBody(req);
    if (!ideaA?.title || !ideaB?.title) return sendJson(res, 400, { error: 'Pick two ideas to remix.' });
    const full = await callLLM(providerCfg(provider), {
      messages: buildRemixPrompt({ ideaA, ideaB, flavor }),
      temperature: 1.0,
      stream: false
    });
    const ideas = parseIdeas(full);
    if (!ideas.length) return sendJson(res, 502, { error: 'The model returned no remix.' });
    sendJson(res, 200, { idea: ideas[0] });
  } catch (err) {
    sendJson(res, 500, { error: friendlyError(err, providerCfg(provider)) });
  }
}

async function handleDevelop(req, res) {
  try {
    const { idea, flavor, provider } = await readBody(req);
    if (!idea?.title) return sendJson(res, 400, { error: 'Missing idea.' });
    const full = await callLLM(providerCfg(provider), {
      messages: buildDevelopPrompt({ idea, flavor }),
      temperature: 0.7,
      stream: false
    });
    sendJson(res, 200, { development: parseDevelopment(full) });
  } catch (err) {
    sendJson(res, 500, { error: friendlyError(err, providerCfg(provider)) });
  }
}

async function handlePrototype(req, res) {
  try {
    const { idea, development, provider } = await readBody(req);
    if (!idea?.title) return sendJson(res, 400, { error: 'Missing idea.' });
    const full = await callLLM(providerCfg(provider), {
      messages: buildPrototypePrompt({ idea, development }),
      temperature: 0.8,
      stream: false
    });
    sendJson(res, 200, { html: parsePrototype(full) });
  } catch (err) {
    sendJson(res, 500, { error: friendlyError(err, providerCfg(provider)) });
  }
}

async function handleTitle(req, res) {
  try {
    const { firstMessage, ideas, provider } = await readBody(req);
    if (!cfg.apiKey && !provider?.apiKey)
      return sendJson(res, 500, {
        error: 'No API key - add one in Providers (or ask the server admin to set SPARK_API_KEY).'
      });
    const text = await callLLM(providerCfg(provider), {
      messages: [
        {
          role: 'system',
          content:
            'Reply with only a short title (2-6 words, no quotes, no trailing punctuation) for a conversation.'
        },
        {
          role: 'user',
          content: `First message: ${firstMessage || ''}\nIdeas: ${(ideas || []).slice(0, 3).join('; ')}`
        }
      ],
      temperature: 0.3,
      stream: false
    });
    const title = String(text)
      .trim()
      .replace(/^["'#\s]+|["'.\s]+$/g, '')
      .slice(0, 60);
    sendJson(res, 200, { title });
  } catch (err) {
    sendJson(res, 500, { error: friendlyError(err, providerCfg(provider)) });
  }
}

async function handleStoryboard(req, res) {
  try {
    const { idea, flavor, provider } = await readBody(req);
    if (!idea?.title) return sendJson(res, 400, { error: 'Missing idea.' });
    const full = await callLLM(providerCfg(provider), {
      messages: buildStoryboardPrompt({ idea, flavor }),
      temperature: 0.8,
      stream: false
    });
    sendJson(res, 200, { storyboard: parseStoryboard(full) });
  } catch (err) {
    sendJson(res, 500, { error: friendlyError(err, providerCfg(provider)) });
  }
}

async function handleJudge(req, res) {
  try {
    const { ideaA, ideaB, flavor, preferences, provider } = await readBody(req);
    if (!ideaA?.title || !ideaB?.title)
      return sendJson(res, 400, { error: 'Two ideas are needed for a match.' });
    const full = await callLLM(providerCfg(provider), {
      messages: buildJudgePrompt({ ideaA, ideaB, flavor, preferences }),
      temperature: 0.4,
      stream: false
    });
    sendJson(res, 200, { verdict: parseVerdict(full) });
  } catch (err) {
    sendJson(res, 500, { error: friendlyError(err, providerCfg(provider)) });
  }
}

async function handleRefine(req, res) {
  try {
    const { idea, html, instruction, provider } = await readBody(req);
    if (!html) return sendJson(res, 400, { error: 'No prototype to refine.' });
    if (!instruction?.trim()) return sendJson(res, 400, { error: 'Describe the change you want.' });
    const full = await callLLM(providerCfg(provider), {
      messages: buildRefinePrompt({ idea, html, instruction }),
      temperature: 0.7,
      stream: false
    });
    sendJson(res, 200, { html: parsePrototype(full) });
  } catch (err) {
    sendJson(res, 500, { error: friendlyError(err, cfg) });
  }
}

const server = http.createServer(async (req, res) => {
  try {
    // The browser build loads the shared Supabase client from here.
    if (req.method === 'GET' && req.url === '/cloud.js') {
      const file = path.join(__dirname, '..', 'lib', 'cloud.js');
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(file));
    }
    if (req.method === 'POST' && req.url === '/api/chat') return await handleChat(req, res);
    if (req.method === 'POST' && req.url === '/api/reroll') return await handleReroll(req, res);
    if (req.method === 'POST' && req.url === '/api/remix') return await handleRemix(req, res);
    if (req.method === 'POST' && req.url === '/api/develop') return await handleDevelop(req, res);
    if (req.method === 'POST' && req.url === '/api/prototype') return await handlePrototype(req, res);
    if (req.method === 'POST' && req.url === '/api/storyboard') return await handleStoryboard(req, res);
    if (req.method === 'POST' && req.url === '/api/judge') return await handleJudge(req, res);
    if (req.method === 'POST' && req.url === '/api/refine-prototype') return await handleRefine(req, res);
    if (req.method === 'POST' && req.url === '/api/title') return await handleTitle(req, res);
    if (req.method === 'GET') return serveStatic(req, res);
    res.writeHead(405);
    res.end('Method not allowed');
  } catch (err) {
    sendJson(res, 500, { error: friendlyError(err, providerCfg(provider)) });
  }
});

server.listen(PORT, () => {
  console.log(`Spark web running at http://localhost:${PORT}`);
  if (!cfg.apiKey) {
    console.warn('SPARK_API_KEY is not set - visitors need to bring their own API key in Providers.');
  }
});
