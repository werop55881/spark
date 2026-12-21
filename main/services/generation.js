// Idea generation: chats, reroll/remix/develop/prototype/storyboard/refine/judge,
// plus the like/dislike feedback that steers them.
const crypto = require('node:crypto');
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
} = require('../../lib/llm');
const { selectFeedback, formatPreferences, selectCommunity, formatCommunity } = require('../../lib/feedback');
const { pullFeedback, pushFeedback } = require('../../lib/cloud');

function createGeneration({ store, ipcMain, providers, cloud }) {
  const { activeConfig } = providers;
  const { cloudConfig, cloudSession } = cloud;

  function saveChat(chat) {
    const chats = store.readHistory();
    const idx = chats.findIndex((c) => c.id === chat.id);
    if (idx === -1) chats.unshift(chat);
    else chats[idx] = chat;
    store.writeHistory(chats, store.readConfig().historyLimit);
  }

  // ---------- Preferences ----------
  // Learned taste from likes/dislikes, as a block for the system prompt.
  function feedbackPreferences({ chatId, flavor, topic }) {
    const entries = store.readFeedback();
    if (!entries.length) return '';
    const { likes, dislikes } = selectFeedback(entries, { chatId, flavor, topic });
    return formatPreferences(likes, dislikes);
  }

  // Opt-in: community signals, cached per flavor for 10 minutes.
  const communityCache = new Map();

  async function communityPreferences({ flavor }) {
    const cfg = store.readConfig();
    if (!cfg.communityFeedback) return '';
    const { url, anonKey } = cloudConfig();
    if (!url || !anonKey) return '';
    const session = await cloudSession();
    if (!session) return '';

    const cacheKey = flavor || 'any';
    const cached = communityCache.get(cacheKey);
    let rows = cached && Date.now() - cached.at < 10 * 60 * 1000 ? cached.rows : null;
    if (!rows) {
      try {
        rows = await pullFeedback({ url, anonKey, accessToken: session.accessToken, flavor });
        communityCache.set(cacheKey, { rows, at: Date.now() });
      } catch {
        return '';
      }
    }
    const picked = selectCommunity(rows, { flavor });
    return formatCommunity(picked.likes, picked.dislikes);
  }

  // Personal taste always comes first; community is only a secondary hint.
  async function promptPreferences({ chatId, flavor, topic }) {
    const personal = feedbackPreferences({ chatId, flavor, topic });
    const community = await communityPreferences({ flavor });
    return [personal, community].filter(Boolean).join('\n\n');
  }

  // ---------- Chat ----------
  async function streamAssistant(cfg, messages, controls, onIdea) {
    const streamed = [];
    const onDelta = makeLineParser((idea) => {
      streamed.push(idea);
      if (onIdea) onIdea(idea, streamed.length - 1);
    });

    const full = await callLLM(cfg, {
      messages,
      temperature: Number(controls.temperature) || 0.9,
      stream: true,
      onDelta
    });

    let ideas = streamed;
    if (!ideas.length) ideas = parseIdeas(full);
    if (!ideas.length) throw new Error('The model returned no ideas.');
    return ideas;
  }

  async function sendMessage({ chatId, text, controls = {} }, onIdea) {
    const cfg = await activeConfig();
    const chats = store.readHistory();
    let chat = chats.find((c) => c.id === chatId);
    if (!chat) {
      chat = {
        id: crypto.randomUUID(),
        title: text.slice(0, 80) || 'New chat',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: []
      };
    }

    const isFirst = chat.messages.length === 0;
    const userMsg = {
      role: 'user',
      content: text,
      ...(isFirst
        ? {
            controls: {
              count: Number(controls.count) || 5,
              tone: controls.tone || '',
              audience: controls.audience || '',
              constraints: controls.constraints || ''
            }
          }
        : {})
    };
    const messages = buildChatMessages([...chat.messages, userMsg], {
      flavor: controls.flavor,
      extra: controls.customPrompt,
      preferences: await promptPreferences({ chatId: chat.id, flavor: controls.flavor, topic: chat.title })
    });
    const ideas = await streamAssistant(cfg, messages, controls, onIdea);

    chat.messages.push(userMsg);
    chat.messages.push({
      role: 'assistant',
      content: '',
      ideas: ideas.map((i) => ({ ...i, favorite: false }))
    });
    chat.updatedAt = Date.now();
    saveChat(chat);
    const title = await maybeGenerateTitle(chat);

    return {
      chatId: chat.id,
      messageIndex: chat.messages.length - 1,
      ideas: chat.messages[chat.messages.length - 1].ideas,
      title
    };
  }

  // After the first exchange, replace the raw first line with a short AI title.
  async function maybeGenerateTitle(chat) {
    if (chat.messages.length !== 2) return chat.title;
    try {
      const cfg = await activeConfig();
      const first = chat.messages[0].content;
      const ideaTitles = (chat.messages[1].ideas || []).map((i) => i.title).slice(0, 3);
      const text = await callLLM(cfg, {
        messages: [
          {
            role: 'system',
            content:
              'Reply with only a short title (2-6 words, no quotes, no trailing punctuation) for a conversation.'
          },
          { role: 'user', content: `First message: ${first}\nIdeas: ${ideaTitles.join('; ')}` }
        ],
        temperature: 0.3,
        stream: false
      });
      const title = String(text)
        .trim()
        .replace(/^["'#\s]+|["'.\s]+$/g, '')
        .slice(0, 60);
      if (title) {
        chat.title = title;
        saveChat(chat);
        return title;
      }
    } catch {
      // keep the existing title
    }
    return chat.title;
  }

  // Re-run the last user message, replacing the trailing assistant answer.
  async function regenerateChat({ chatId, controls = {} }, onIdea) {
    const cfg = await activeConfig();
    const chats = store.readHistory();
    const chat = chats.find((c) => c.id === chatId);
    if (!chat) throw new Error('Chat not found.');
    while (chat.messages.length && chat.messages[chat.messages.length - 1].role === 'assistant') {
      chat.messages.pop();
    }
    if (!chat.messages.length || chat.messages[chat.messages.length - 1].role !== 'user') {
      throw new Error('Nothing to regenerate.');
    }
    const messages = buildChatMessages(chat.messages, {
      flavor: controls.flavor,
      extra: controls.customPrompt,
      preferences: await promptPreferences({ chatId: chat.id, flavor: controls.flavor, topic: chat.title })
    });
    const ideas = await streamAssistant(cfg, messages, controls, onIdea);
    chat.messages.push({
      role: 'assistant',
      content: '',
      ideas: ideas.map((i) => ({ ...i, favorite: false }))
    });
    chat.updatedAt = Date.now();
    saveChat(chat);

    return {
      chatId: chat.id,
      messageIndex: chat.messages.length - 1,
      ideas: chat.messages[chat.messages.length - 1].ideas
    };
  }

  async function reroll(payload) {
    const { idea, flavor, chatId, messageIndex, ideaIndex } = payload;
    const cfg = await activeConfig();
    const options = {
      topic: `${idea.title} - ${idea.pitch}`,
      count: 1,
      flavor,
      constraints: 'Give a fresh alternative to this idea, not a variation of the same title.'
    };
    const full = await callLLM(cfg, { messages: buildPrompt(options), temperature: 1.0, stream: false });
    const ideas = parseIdeas(full);
    if (!ideas.length) throw new Error('No replacement came back.');
    const replacement = ideas[0];

    // Keep the stored chat in sync when the reroll came from a card.
    if (chatId != null && messageIndex != null && ideaIndex != null) {
      const chats = store.readHistory();
      const chat = chats.find((c) => c.id === chatId);
      const msg = chat?.messages?.[messageIndex];
      if (msg?.ideas?.[ideaIndex]) {
        const favorite = msg.ideas[ideaIndex].favorite;
        msg.ideas[ideaIndex] = { ...replacement, favorite };
        chat.updatedAt = Date.now();
        store.writeHistory(chats, cfg.historyLimit);
      }
    }
    return replacement;
  }

  // Turn any API/network error into a friendly result.
  async function errorResult(err) {
    const cfg = await activeConfig().catch(() => null);
    return { ok: false, error: friendlyError(err, cfg) };
  }

  // ---------- IPC: chat ----------
  ipcMain.handle('chat:send', async (event, payload) => {
    const sender = event.sender;
    try {
      const result = await sendMessage(payload, (idea, index) => {
        if (!sender.isDestroyed()) sender.send('ideas:idea', { idea, index });
      });
      return { ok: true, ...result };
    } catch (err) {
      return errorResult(err);
    }
  });

  ipcMain.handle('chat:regenerate', async (event, payload) => {
    const sender = event.sender;
    try {
      const result = await regenerateChat(payload, (idea, index) => {
        if (!sender.isDestroyed()) sender.send('ideas:idea', { idea, index });
      });
      return { ok: true, ...result };
    } catch (err) {
      return errorResult(err);
    }
  });

  ipcMain.handle('ideas:reroll', async (_e, payload) => {
    try {
      return { ok: true, idea: await reroll(payload) };
    } catch (err) {
      return errorResult(err);
    }
  });

  // Fuse two ideas into one.
  ipcMain.handle('ideas:remix', async (_e, { ideaA, ideaB, flavor } = {}) => {
    try {
      if (!ideaA?.title || !ideaB?.title) throw new Error('Pick two ideas to remix.');
      const cfg = await activeConfig();
      const full = await callLLM(cfg, {
        messages: buildRemixPrompt({ ideaA, ideaB, flavor }),
        temperature: 1.0,
        stream: false
      });
      const ideas = parseIdeas(full);
      if (!ideas.length) throw new Error('The model returned no remix.');
      return { ok: true, idea: ideas[0] };
    } catch (err) {
      return errorResult(err);
    }
  });

  // Expand one idea into a structured development.
  ipcMain.handle('ideas:develop', async (_e, { idea, flavor } = {}) => {
    try {
      if (!idea?.title) throw new Error('Missing idea.');
      const cfg = await activeConfig();
      const full = await callLLM(cfg, {
        messages: buildDevelopPrompt({ idea, flavor }),
        temperature: 0.7,
        stream: false
      });
      return { ok: true, development: parseDevelopment(full) };
    } catch (err) {
      return errorResult(err);
    }
  });

  // Build a small self-contained HTML prototype for an idea.
  ipcMain.handle('ideas:prototype', async (_e, { idea, development } = {}) => {
    try {
      if (!idea?.title) throw new Error('Missing idea.');
      const cfg = await activeConfig();
      const full = await callLLM(cfg, {
        messages: buildPrototypePrompt({ idea, development }),
        temperature: 0.8,
        stream: false
      });
      return { ok: true, html: parsePrototype(full) };
    } catch (err) {
      return errorResult(err);
    }
  });

  // Expand an idea into a storyboard.
  ipcMain.handle('ideas:storyboard', async (_e, { idea, flavor } = {}) => {
    try {
      if (!idea?.title) throw new Error('Missing idea.');
      const cfg = await activeConfig();
      const full = await callLLM(cfg, {
        messages: buildStoryboardPrompt({ idea, flavor }),
        temperature: 0.8,
        stream: false
      });
      return { ok: true, storyboard: parseStoryboard(full) };
    } catch (err) {
      return errorResult(err);
    }
  });

  // Refine an existing prototype with a follow-up instruction.
  ipcMain.handle('ideas:refine-prototype', async (_e, { idea, html, instruction } = {}) => {
    try {
      if (!html) throw new Error('No prototype to refine.');
      if (!instruction?.trim()) throw new Error('Describe the change you want.');
      const cfg = await activeConfig();
      const full = await callLLM(cfg, {
        messages: buildRefinePrompt({ idea, html, instruction }),
        temperature: 0.7,
        stream: false
      });
      return { ok: true, html: parsePrototype(full) };
    } catch (err) {
      return errorResult(err);
    }
  });

  // Judge one tournament match, weighing the user's learned preferences.
  ipcMain.handle('ideas:judge', async (_e, { ideaA, ideaB, flavor } = {}) => {
    try {
      if (!ideaA?.title || !ideaB?.title) throw new Error('Two ideas are needed for a match.');
      const cfg = await activeConfig();
      const preferences = feedbackPreferences({ flavor, topic: `${ideaA.title} ${ideaB.title}` });
      const full = await callLLM(cfg, {
        messages: buildJudgePrompt({ ideaA, ideaB, flavor, preferences }),
        temperature: 0.4,
        stream: false
      });
      return { ok: true, verdict: parseVerdict(full) };
    } catch (err) {
      return errorResult(err);
    }
  });

  // ---------- IPC: feedback (likes / dislikes) ----------
  ipcMain.handle(
    'feedback:rate',
    async (_e, { idea, rating, chatId, messageIndex, ideaIndex, flavor, topic } = {}) => {
      if (!idea?.title || !chatId) return { ok: false, error: 'Missing idea.' };
      const entries = store.readFeedback();
      const rest = entries.filter(
        (f) => !(f.chatId === chatId && f.messageIndex === messageIndex && f.ideaIndex === ideaIndex)
      );
      let saved = null;
      if (rating === 'like' || rating === 'dislike') {
        saved = {
          id: crypto.randomUUID(),
          rating,
          idea: {
            title: String(idea.title),
            pitch: String(idea.pitch || ''),
            twist: String(idea.twist || '')
          },
          chatId,
          messageIndex,
          ideaIndex,
          flavor: flavor || 'any',
          topic: String(topic || '').slice(0, 200),
          createdAt: Date.now()
        };
        rest.unshift(saved);
      }
      store.writeFeedback(rest);

      // Opt-in: share the rating anonymously with the community table.
      let shared = false;
      if (saved && store.readConfig().communityFeedback) {
        const { url, anonKey } = cloudConfig();
        const session = url && anonKey ? await cloudSession() : null;
        if (session) {
          try {
            await pushFeedback({
              url,
              anonKey,
              accessToken: session.accessToken,
              userId: session.userId,
              row: saved
            });
            shared = true;
          } catch {
            // sharing is best effort
          }
        }
      }
      return { ok: true, rating: saved?.rating || null, shared };
    }
  );

  ipcMain.handle('feedback:list', () =>
    store.readFeedback().map(({ chatId, messageIndex, ideaIndex, rating }) => ({
      chatId,
      messageIndex,
      ideaIndex,
      rating
    }))
  );
}

module.exports = { createGeneration };
