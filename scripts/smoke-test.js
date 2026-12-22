// Smoke test: mock OpenAI-compatible server + lib/llm + lib/store + web endpoints.
// Run with: npm test
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');
const assert = require('node:assert');

const ROOT = path.join(__dirname, '..');
const {
  callLLM,
  makeLineParser,
  parseIdeas,
  buildPrompt,
  buildChatMessages,
  buildRemixPrompt,
  buildDevelopPrompt,
  parseDevelopment,
  parsePrototype,
  parseStoryboard,
  parseVerdict,
  buildRefinePrompt,
  friendlyError
} = require(path.join(ROOT, 'lib', 'llm.js'));
const { createStore } = require(path.join(ROOT, 'lib', 'store.js'));
const { mergeEntities } = require(path.join(ROOT, 'lib', 'cloud.js'));
const { selectFeedback, formatPreferences, selectCommunity, formatCommunity } = require(
  path.join(ROOT, 'lib', 'feedback.js')
);

const IDEAS = [
  {
    title: 'Moss Radio',
    pitch: 'A radio station that only plays sounds of growing plants.',
    twist: 'Listeners vote by watering a physical pot.'
  },
  {
    title: 'Leftover Lottery',
    pitch: 'A fridge app that turns leftovers into a weekly prize draw.',
    twist: 'Neighbors can swap ingredients.'
  },
  {
    title: 'Night Bus Bakery',
    pitch: 'A bakery that opens only for night-shift workers.',
    twist: 'Menu is set by the bus drivers.'
  }
];
const JSONL = IDEAS.map((i) => JSON.stringify(i)).join('\n') + '\n';

// ---------- Mock LLM ----------
const mock = http.createServer((req, res) => {
  if (req.url.endsWith('/models')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ data: [] }));
  }
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const reqJson = JSON.parse(body || '{}');
    if (!reqJson.stream) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (JSON.stringify(reqJson.messages || []).includes('idea developer')) {
        const dev = {
          name: 'Moss FM',
          pitch: 'Plant radio.',
          audience: 'Plant lovers',
          strengths: ['calm'],
          critique: ['niche'],
          firstSteps: ['prototype'],
          risks: ['hardware'],
          verdict: 'Worth a try.'
        };
        return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(dev) } }] }));
      }
      if (JSON.stringify(reqJson.messages || []).includes('front-end prototyper')) {
        const html =
          '```html\n<!doctype html><html><head><title>Proto</title></head><body><h1>Proto</h1><button>Click</button></body></html>\n```';
        return res.end(JSON.stringify({ choices: [{ message: { content: html } }] }));
      }
      if (JSON.stringify(reqJson.messages || []).includes('short title')) {
        return res.end(JSON.stringify({ choices: [{ message: { content: 'Mock Title' } }] }));
      }
      if (JSON.stringify(reqJson.messages || []).includes('story developer')) {
        const sb = {
          logline: 'L',
          genre: 'G',
          tone: 'T',
          characters: [{ name: 'N', role: 'R', arc: 'A' }],
          scenes: [{ act: 2, title: 'S', beat: 'B' }],
          themes: ['th'],
          openingLine: 'O'
        };
        return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(sb) } }] }));
      }
      if (JSON.stringify(reqJson.messages || []).includes('judging a match')) {
        const verdict = { winner: 'A', reason: 'R', compromise: 'C' };
        return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(verdict) } }] }));
      }
      return res.end(JSON.stringify({ choices: [{ message: { content: JSONL } }] }));
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    // Split the JSONL into awkward chunks to exercise buffering.
    const pieces = JSONL.match(/[\s\S]{1,17}/g);
    const frame = (text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
    for (const p of pieces) res.write(frame(p));
    res.write('data: [DONE]\n\n');
    res.end();
  });
});

async function main() {
  await new Promise((r) => mock.listen(4123, r));
  const cfg = { baseUrl: 'http://localhost:4123/v1', apiKey: 'test', model: 'mock' };

  // 1. Streaming + line parser
  const streamed = [];
  const onDelta = makeLineParser((idea) => streamed.push(idea));
  const full = await callLLM(cfg, {
    messages: buildPrompt({ topic: 'test', count: 3 }),
    stream: true,
    onDelta
  });
  assert.strictEqual(streamed.length, 3, `expected 3 streamed ideas, got ${streamed.length}`);
  assert.strictEqual(streamed[0].title, 'Moss Radio');
  assert.ok(full.includes('Night Bus Bakery'));
  console.log('ok - streaming JSONL parse');

  // 2. Non-streaming + full parse
  const text = await callLLM(cfg, { messages: buildPrompt({ topic: 'test', count: 3 }), stream: false });
  assert.strictEqual(parseIdeas(text).length, 3);
  console.log('ok - non-streaming parse');

  // 3. Array-style response still parses
  assert.strictEqual(parseIdeas('```json\n' + JSON.stringify(IDEAS) + '\n```').length, 3);
  console.log('ok - JSON array fallback');

  // 3b. Chat prompt building
  const chatMsgs = buildChatMessages(
    [
      { role: 'user', content: 'topic', controls: { count: 3 } },
      { role: 'assistant', ideas: IDEAS }
    ],
    { flavor: 'startup' }
  );
  assert.strictEqual(chatMsgs[0].role, 'system');
  assert.ok(chatMsgs[0].content.includes('startup'));
  assert.ok(chatMsgs[1].content.includes('Number of ideas: 3'));
  assert.ok(chatMsgs[2].content.includes('Moss Radio'));
  const withExtra = buildChatMessages([{ role: 'user', content: 'hi' }], { extra: 'Be brief.' });
  assert.ok(withExtra[0].content.includes('Be brief.'));
  console.log('ok - chat prompt building');

  // 3c. Remix prompt
  const remixMsgs = buildRemixPrompt({ ideaA: IDEAS[0], ideaB: IDEAS[1] });
  assert.strictEqual(remixMsgs[0].role, 'system');
  assert.ok(remixMsgs[1].content.includes('Moss Radio'));
  assert.ok(remixMsgs[1].content.includes('Leftover Lottery'));
  console.log('ok - remix prompt');

  // 3d. Develop prompt + parse
  const devMsgs = buildDevelopPrompt({ idea: IDEAS[0] });
  assert.strictEqual(devMsgs[0].role, 'system');
  const dev = parseDevelopment(
    '```json\n' +
      JSON.stringify({
        name: 'N',
        pitch: 'P',
        audience: 'A',
        strengths: ['x'],
        critique: [],
        firstSteps: ['y'],
        risks: [],
        verdict: 'V'
      }) +
      '\n```'
  );
  assert.strictEqual(dev.name, 'N');
  assert.deepStrictEqual(dev.firstSteps, ['y']);
  console.log('ok - develop prompt + parse');

  // 3e. Prototype parse
  const proto = parsePrototype('```html\n<html><body><h1>Hi</h1></body></html>\n```');
  assert.ok(proto.startsWith('<!doctype html>'));
  assert.ok(proto.includes('<h1>Hi</h1>'));
  assert.throws(() => parsePrototype('no html here'), /no prototype/);
  console.log('ok - prototype parse');

  // 3f. Storyboard parse
  const sb = parseStoryboard(
    '```json\n' +
      JSON.stringify({
        logline: 'L',
        genre: 'G',
        tone: 'T',
        characters: [{ name: 'N', role: 'R', arc: 'A' }],
        scenes: [{ act: 2, title: 'S', beat: 'B' }],
        themes: ['th'],
        openingLine: 'O'
      }) +
      '\n```'
  );
  assert.strictEqual(sb.characters[0].name, 'N');
  assert.strictEqual(sb.scenes[0].act, 2);
  assert.deepStrictEqual(sb.themes, ['th']);
  console.log('ok - storyboard parse');

  // 3g. Judge verdict parse
  const verdict = parseVerdict(
    '```json\n' + JSON.stringify({ winner: 'a', reason: 'R', compromise: 'C' }) + '\n```'
  );
  assert.strictEqual(verdict.winner, 'A');
  assert.strictEqual(verdict.compromise, 'C');
  console.log('ok - judge verdict parse');

  // 3h. Refine prompt
  const refineMsgs = buildRefinePrompt({
    idea: IDEAS[0],
    html: '<html><body>old</body></html>',
    instruction: 'add a reset button'
  });
  assert.ok(refineMsgs[1].content.includes('add a reset button'));
  assert.ok(refineMsgs[1].content.includes('old'));
  console.log('ok - refine prompt');

  // 3f. Friendly errors
  const mismatch = friendlyError(
    { status: 401, providerMessage: 'Incorrect API key' },
    { baseUrl: 'https://api.openai.com/v1', apiKey: 'gsk_test' }
  );
  assert.ok(mismatch.includes('Groq key'), mismatch);
  assert.ok(friendlyError({ status: 429 }, {}).includes('rate-limiting'));
  assert.ok(
    friendlyError(new Error('fetch failed'), { baseUrl: 'http://localhost:9/v1' }).includes('Could not reach')
  );
  console.log('ok - friendly errors');

  // 3g. Cloud merge
  const local = (id, updatedAt) => ({ id, updatedAt, title: id });
  const remote = (id, updated_at, deleted = false) => ({
    id,
    updated_at,
    deleted,
    data: deleted ? null : { id, updatedAt: updated_at, title: id }
  });

  // local newer -> kept + pushed
  let mr = mergeEntities({ localList: [local('a', 10)], remoteRows: [remote('a', 5)], type: 'chat' });
  assert.strictEqual(mr.merged.length, 1);
  assert.strictEqual(mr.toPush.length, 1);
  assert.strictEqual(mr.toPush[0].deleted, false);

  // remote newer -> adopted, not pushed
  mr = mergeEntities({ localList: [local('a', 5)], remoteRows: [remote('a', 10)], type: 'chat' });
  assert.strictEqual(mr.merged[0].updatedAt, 10);
  assert.strictEqual(mr.toPush.length, 0);

  // remote deletion newer -> dropped locally, tombstone kept
  mr = mergeEntities({ localList: [local('a', 5)], remoteRows: [remote('a', 10, true)], type: 'chat' });
  assert.strictEqual(mr.merged.length, 0);
  assert.strictEqual(mr.tombstones.length, 1);

  // local tombstone newer -> deletion pushed
  mr = mergeEntities({
    localList: [],
    remoteRows: [remote('a', 5)],
    tombstones: [{ type: 'chat', id: 'a', deletedAt: 10 }],
    type: 'chat'
  });
  assert.strictEqual(mr.merged.length, 0);
  assert.strictEqual(mr.toPush[0].deleted, true);

  // local resurrection: entity newer than a remote deletion
  mr = mergeEntities({
    localList: [local('a', 12)],
    remoteRows: [remote('a', 10, true)],
    tombstones: [{ type: 'chat', id: 'a', deletedAt: 8 }],
    type: 'chat'
  });
  assert.strictEqual(mr.merged.length, 1);
  assert.ok(mr.toPush.some((p) => p.deleted === false));
  assert.strictEqual(mr.tombstones.length, 0);

  // other types' tombstones pass through untouched
  mr = mergeEntities({
    localList: [],
    remoteRows: [],
    tombstones: [{ type: 'board', id: 'x', deletedAt: 1 }],
    type: 'chat'
  });
  assert.strictEqual(mr.tombstones[0].id, 'x');
  console.log('ok - cloud merge');

  // 3h. Feedback preferences
  const fbEntries = [
    {
      rating: 'like',
      chatId: 'c1',
      flavor: 'game',
      topic: 'cozy games',
      idea: { title: 'Liked A', pitch: 'a' },
      createdAt: 2
    },
    {
      rating: 'like',
      chatId: 'c2',
      flavor: 'game',
      topic: 'racing games',
      idea: { title: 'Liked B', pitch: 'b' },
      createdAt: 3
    },
    {
      rating: 'dislike',
      chatId: 'c1',
      flavor: 'game',
      topic: 'cozy games',
      idea: { title: 'Bad A', pitch: 'bad' },
      createdAt: 1
    }
  ];
  const picked = selectFeedback(fbEntries, { chatId: 'c1', flavor: 'game', topic: 'cozy games' });
  assert.strictEqual(picked.likes[0].idea.title, 'Liked A'); // same chat beats a newer entry
  assert.strictEqual(picked.dislikes[0].idea.title, 'Bad A');
  const prefs = formatPreferences(picked.likes, picked.dislikes);
  assert.ok(prefs.includes('Liked A'));
  assert.ok(prefs.includes('Disliked'));
  assert.strictEqual(formatPreferences([], []), '');
  console.log('ok - feedback preferences');

  // 3i. Community feedback (opt-in)
  const communityRows = [
    { flavor: 'game', rating: 'like', idea: { title: 'Popular game', pitch: 'p' } },
    { flavor: 'game', rating: 'dislike', idea: { title: 'Unpopular game', pitch: 'q' } },
    { flavor: 'story', rating: 'like', idea: { title: 'Story hit', pitch: 's' } }
  ];
  const community = selectCommunity(communityRows, { flavor: 'game' });
  assert.strictEqual(community.likes[0].idea.title, 'Popular game');
  assert.strictEqual(community.dislikes[0].idea.title, 'Unpopular game');
  assert.ok(formatCommunity(community.likes, community.dislikes).includes('Community signals'));
  // falls back to all flavors when the flavor has no rows
  const fallback = selectCommunity(communityRows, { flavor: 'name' });
  assert.strictEqual(fallback.likes[0].idea.title, 'Popular game');
  console.log('ok - community feedback');

  // 4. Store round-trip + migration
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spark-store-'));
  const store = createStore(path.join(tmp, 'app'));
  assert.deepStrictEqual(store.readConfig().profiles, []);
  store.writeConfig({
    profiles: [{ id: 'p1', name: 'Groq', baseUrl: 'http://x/v1', model: 'm', apiKey: 'k' }],
    activeProfileId: 'p1',
    theme: 'light',
    streaming: false,
    defaults: { count: 8, flavor: 'game' },
    historyLimit: 50
  });
  const written = store.readConfig();
  assert.strictEqual(written.profiles[0].model, 'm');
  assert.strictEqual(written.profiles[0].apiKey, 'k');
  assert.strictEqual(written.activeProfileId, 'p1');
  assert.strictEqual(written.theme, 'light');
  assert.strictEqual(written.streaming, false);
  assert.strictEqual(written.defaults.count, 8);
  assert.strictEqual(written.defaults.flavor, 'game');
  assert.strictEqual(written.defaults.tone, '');
  assert.strictEqual(written.historyLimit, 50);

  // Legacy single-provider configs become the first profile.
  const legacyCfgDir = path.join(tmp, 'legacy-cfg');
  fs.mkdirSync(legacyCfgDir, { recursive: true });
  fs.writeFileSync(
    path.join(legacyCfgDir, 'config.json'),
    JSON.stringify({ baseUrl: 'http://legacy/v1', apiKey: 'old', model: 'old-model' })
  );
  const legacyCfg = createStore(legacyCfgDir).readConfig();
  assert.strictEqual(legacyCfg.profiles[0].apiKey, 'old');
  assert.strictEqual(legacyCfg.profiles[0].model, 'old-model');
  assert.strictEqual(legacyCfg.activeProfileId, 'default');
  store.writeHistory([{ id: 'a', topic: 'legacy topic', createdAt: 1, ideas: [{ title: 'Old idea' }] }]);
  const migrated = store.readHistory()[0];
  assert.strictEqual(migrated.id, 'a');
  assert.strictEqual(migrated.title, 'legacy topic');
  assert.strictEqual(migrated.messages.length, 2);
  assert.strictEqual(migrated.messages[1].ideas[0].title, 'Old idea');
  store.writeHistory(
    [
      { id: 'a', messages: [] },
      { id: 'b', messages: [] }
    ],
    1
  );
  assert.strictEqual(store.readHistory().length, 1);
  store.writeState({ lastChatId: 'x', window: { width: 800 } });
  assert.strictEqual(store.readState().lastChatId, 'x');
  assert.strictEqual(store.readState().window.width, 800);
  store.writeBoard([{ id: 'p1', idea: { title: 'Board idea' }, status: 'spark', notes: '' }]);
  assert.strictEqual(store.readBoard()[0].idea.title, 'Board idea');
  store.writeFeedback([{ id: 'f1', rating: 'like', idea: { title: 'T' } }]);
  assert.strictEqual(store.readFeedback()[0].rating, 'like');
  const oldDir = path.join(tmp, 'old');
  fs.mkdirSync(oldDir, { recursive: true });
  fs.writeFileSync(path.join(oldDir, 'config.json'), JSON.stringify({ apiKey: 'legacy' }));
  const store2 = createStore(path.join(tmp, 'app2'));
  assert.strictEqual(store2.migrateConfigFrom(path.join(oldDir, 'config.json')), true);
  assert.strictEqual(store2.readConfig().profiles[0].apiKey, 'legacy');
  assert.strictEqual(store2.migrateConfigFrom(path.join(oldDir, 'config.json')), false);
  console.log('ok - store round-trip + migration');

  // 5. Web server end-to-end
  const web = spawn(process.execPath, [path.join(ROOT, 'web', 'server.js')], {
    env: {
      ...process.env,
      PORT: '4124',
      SPARK_BASE_URL: 'http://localhost:4123/v1',
      SPARK_API_KEY: 'test',
      SPARK_MODEL: 'mock'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await new Promise((r) => setTimeout(r, 700));

  const pageRes = await fetch('http://localhost:4124/');
  assert.strictEqual(pageRes.status, 200);
  assert.ok((await pageRes.text()).includes('<title>Spark</title>'));
  console.log('ok - web serves UI');

  const cloudRes = await fetch('http://localhost:4124/cloud.js');
  assert.strictEqual(cloudRes.status, 200);
  assert.ok((await cloudRes.text()).includes('mergeEntities'));
  console.log('ok - web serves cloud module');

  const manifestRes = await fetch('http://localhost:4124/manifest.webmanifest');
  assert.strictEqual(manifestRes.status, 200);
  assert.strictEqual((await manifestRes.json()).short_name, 'Spark');
  assert.strictEqual((await fetch('http://localhost:4124/sw.js')).status, 200);
  assert.strictEqual((await fetch('http://localhost:4124/icon-192.png')).status, 200);
  console.log('ok - web PWA assets');

  const genRes = await fetch('http://localhost:4124/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'test' }], temperature: 0.9 })
  });
  assert.strictEqual(genRes.status, 200);
  const msgs = (await genRes.text())
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  const gotIdeas = msgs.filter((m) => m.type === 'idea');
  assert.strictEqual(gotIdeas.length, 3, `web stream gave ${gotIdeas.length} ideas`);
  assert.strictEqual(gotIdeas[2].idea.title, 'Night Bus Bakery');
  console.log('ok - web streaming generate');

  const rerollRes = await fetch('http://localhost:4124/api/reroll', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idea: IDEAS[0], flavor: 'any' })
  });
  const rerollData = await rerollRes.json();
  assert.ok(rerollData.idea?.title);
  console.log('ok - web reroll');

  const remixRes = await fetch('http://localhost:4124/api/remix', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ideaA: IDEAS[0], ideaB: IDEAS[1] })
  });
  const remixData = await remixRes.json();
  assert.ok(remixData.idea?.title);
  console.log('ok - web remix');

  const devRes = await fetch('http://localhost:4124/api/develop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idea: IDEAS[0] })
  });
  const devData = await devRes.json();
  assert.strictEqual(devData.development.name, 'Moss FM');
  console.log('ok - web develop');

  const protoRes = await fetch('http://localhost:4124/api/prototype', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idea: IDEAS[0] })
  });
  const protoData = await protoRes.json();
  assert.ok(protoData.html?.includes('<h1>Proto</h1>'));
  console.log('ok - web prototype');

  const sbRes = await fetch('http://localhost:4124/api/storyboard', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idea: IDEAS[0] })
  });
  const sbData = await sbRes.json();
  assert.strictEqual(sbData.storyboard.logline, 'L');
  console.log('ok - web storyboard');

  const judgeRes = await fetch('http://localhost:4124/api/judge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ideaA: IDEAS[0], ideaB: IDEAS[1] })
  });
  const judgeData = await judgeRes.json();
  assert.strictEqual(judgeData.verdict.winner, 'A');
  console.log('ok - web judge');

  const refineRes = await fetch('http://localhost:4124/api/refine-prototype', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idea: IDEAS[0], html: '<html><body>x</body></html>', instruction: 'add a button' })
  });
  const refineData = await refineRes.json();
  assert.ok(refineData.html?.includes('<h1>Proto</h1>'));
  console.log('ok - web refine prototype');

  const titleRes = await fetch('http://localhost:4124/api/title', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ firstMessage: 'cozy games', ideas: ['Moss Radio'] })
  });
  const titleData = await titleRes.json();
  assert.strictEqual(titleData.title, 'Mock Title');
  console.log('ok - web title');

  // A browser-supplied provider overrides the server's own config.
  const web2 = spawn(process.execPath, [path.join(ROOT, 'web', 'server.js')], {
    env: {
      ...process.env,
      PORT: '4125',
      SPARK_BASE_URL: 'http://localhost:9/v1',
      SPARK_API_KEY: 'nope',
      SPARK_MODEL: 'nope'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await new Promise((r) => setTimeout(r, 700));
  const provRes = await fetch('http://localhost:4125/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'hi' }],
      provider: { baseUrl: 'http://localhost:4123/v1', model: 'mock', apiKey: 'test' }
    })
  });
  const provMsgs = (await provRes.text())
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.strictEqual(provMsgs.filter((m) => m.type === 'idea').length, 3);
  web2.kill();
  console.log('ok - web provider override');

  // The server must start and answer even without SPARK_API_KEY.
  const web3 = spawn(process.execPath, [path.join(ROOT, 'web', 'server.js')], {
    env: { ...process.env, PORT: '4126', SPARK_API_KEY: '', SPARK_BASE_URL: 'http://localhost:4123/v1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await new Promise((r) => setTimeout(r, 700));
  const noKeyPage = await fetch('http://localhost:4126/');
  assert.strictEqual(noKeyPage.status, 200);
  const noKeyChat = await fetch('http://localhost:4126/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] })
  });
  assert.strictEqual(noKeyChat.status, 500);
  web3.kill();
  console.log('ok - web without server key');

  web.kill();
  mock.close();
  console.log('\nALL SMOKE TESTS PASSED');
}

main().catch((err) => {
  console.error('FAILED:', err.message);
  process.exit(1);
});
