// First-run tutorial: a short wizard, shown only on a fresh install and
// reopenable from Settings.

const TUTORIAL_STEPS = [
  {
    title: 'Welcome to Spark ✦',
    body: `<p>Spark turns a topic into a batch of ideas - then helps you keep, shape and build the good ones.</p>
      <p class="muted">Everything stays on this machine unless you turn on cloud sync.</p>`
  },
  {
    title: 'Connect a model',
    body: `<p>Spark needs an AI provider to generate ideas.</p>
      <ul>
        <li>Open <strong>Providers</strong></li>
        <li>Add a Base URL, e.g. <code>https://api.groq.com/openai/v1</code></li>
        <li>Pick a model and paste your API key - keys are encrypted on this machine</li>
      </ul>`,
    action: { label: 'Open Providers', run: () => switchView('providers') }
  },
  {
    title: 'Generate ideas',
    body: `<p>On <strong>Chats</strong>, type a topic and hit <strong>Send</strong>.</p>
      <ul>
        <li>Follow up in the same thread: <em>"make #2 cozier"</em></li>
        <li><strong>Enter</strong> sends, <strong>Shift+Enter</strong> makes a new line</li>
        <li><strong>Ctrl+N</strong> starts a new chat</li>
      </ul>`
  },
  {
    title: 'Organize on the Board',
    body: `<p>Click 📌 on any idea to pin it to the <strong>Board</strong>.</p>
      <ul>
        <li>Drag cards between <em>Spark → Exploring → Building → Parked</em></li>
        <li>Tag, search and leave notes on each card</li>
        <li>Double-click a title or pitch to edit it</li>
      </ul>`
  },
  {
    title: 'Go deeper',
    body: `<p>Each board card can grow:</p>
      <ul>
        <li>✎ develop it into a plan</li>
        <li>🎬 storyboard it</li>
        <li>⚡ build a working prototype, then refine it</li>
        <li>Select two cards to <strong>Remix</strong> them, or run a <strong>Tournament</strong> - with an optional AI judge</li>
      </ul>`
  },
  {
    title: 'Keep and share',
    body: `<p>Your ideas are yours:</p>
      <ul>
        <li>★ favorites and search in the sidebar</li>
        <li>Share a chat or board as HTML or a link</li>
        <li>Back up or import everything in Settings</li>
        <li>Cloud sync across devices (optional)</li>
      </ul>
      <p class="muted">Reopen this tour anytime from Settings.</p>`
  }
];

let tutorialStep = 0;

function renderTutorial() {
  const step = TUTORIAL_STEPS[tutorialStep];
  els.tutorialTitle.textContent = step.title;
  els.tutorialBody.innerHTML =
    step.body +
    (step.action ? `<button id="tutorial-action" class="ghost-btn small">${step.action.label}</button>` : '');
  if (step.action) {
    els.tutorialBody.querySelector('#tutorial-action').addEventListener('click', () => {
      els.tutorialDialog.close();
      step.action.run();
    });
  }
  els.tutorialDots.innerHTML = TUTORIAL_STEPS.map(
    (_, i) => `<span class="dot${i === tutorialStep ? ' on' : ''}"></span>`
  ).join('');
  els.tutorialBack.disabled = tutorialStep === 0;
  els.tutorialNext.textContent = tutorialStep === TUTORIAL_STEPS.length - 1 ? 'Start creating' : 'Next';
}

function openTutorial() {
  tutorialStep = 0;
  renderTutorial();
  if (!els.tutorialDialog.open) els.tutorialDialog.showModal();
}

async function finishTutorial() {
  els.tutorialDialog.close();
  await window.api.setState({ onboarded: true });
  els.topic.focus();
}

els.tutorialNext.addEventListener('click', () => {
  if (tutorialStep >= TUTORIAL_STEPS.length - 1) {
    finishTutorial();
    return;
  }
  tutorialStep++;
  renderTutorial();
});

els.tutorialBack.addEventListener('click', () => {
  if (tutorialStep === 0) return;
  tutorialStep--;
  renderTutorial();
});

els.tutorialSkip.addEventListener('click', () => finishTutorial());

els.showTutorial.addEventListener('click', () => {
  els.settingsDialog.close();
  openTutorial();
});

// Show it only on a truly fresh install.
async function maybeShowTutorial() {
  const state = await window.api.getState();
  if (state.onboarded === true) return;
  const boardCount = (await window.api.board.list()).length;
  if (chats.length || boardCount) return;
  openTutorial();
}
