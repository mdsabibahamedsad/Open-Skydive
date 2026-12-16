import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseJsonReply } from '../src/main/agent/parse';
import { assessConfirmAction, classifyIntent, classifyKeys, riskMessage, shouldReviewRisk } from '../src/main/agent/risk';
import { AgentSession, sanitizeGuide, sanitizeShapes, sanitizeStyle, type AgentDeps, type ReviewGateOptions } from '../src/main/agent/agentLoop';
import { DEFAULT_CONFIG, DEFAULT_VISION, coerceConfig } from '../src/shared/defaults';
import type { AgentEvent, AppConfig, Frame } from '../src/shared/types';
import type { ChatMessage, ChatRequest, ChatResult, ModelProvider, TokenUsage } from '../src/main/models/types';
import type { InputAction, InputExecutor } from '../src/main/platform/input/types';

/* ------------------------------------------------------------------ */
/* parse / risk                                                        */
/* ------------------------------------------------------------------ */

test('parseJsonReply parses plain, fenced, and prose-wrapped JSON', () => {
  const plain = parseJsonReply('{"say":"hi","actions":[{"type":"click","x":1,"y":2}]}');
  assert.ok(plain);
  assert.equal(plain.say, 'hi');
  assert.equal(plain.actions.length, 1);
  assert.equal(plain.actions[0].type, 'click');

  const fenced = parseJsonReply('```json\n{"say":"ok","actions":[]}\n```');
  assert.ok(fenced);
  assert.equal(fenced.say, 'ok');
  assert.equal(fenced.actions.length, 0);

  const wrapped = parseJsonReply('Sure! Here is the action: {"actions":[{"type":"done","summary":"x"}]} Hope that helps.');
  assert.ok(wrapped);
  assert.equal(wrapped.actions[0].type, 'done');
  assert.equal(wrapped.say, undefined);
});

test('parseJsonReply rejects invalid replies and drops bad actions', () => {
  assert.equal(parseJsonReply('not json at all'), null);
  assert.equal(parseJsonReply(''), null);
  assert.equal(parseJsonReply(null), null);
  assert.equal(parseJsonReply('{"say":"only text"}')?.actions.length, 0);
  assert.equal(parseJsonReply('[1,2,3]'), null);
  const mixed = parseJsonReply('{"actions":[{"type":"move","x":1,"y":2},{"nope":true},{"type":""},null]}');
  assert.ok(mixed);
  assert.equal(mixed.actions.length, 1);
});

test('classifyKeys flags Delete and Enter keys', () => {
  assert.deepEqual(classifyKeys('DELETE').category, 'delete');
  assert.deepEqual(classifyKeys('CTRL+DEL').category, 'delete');
  assert.deepEqual(classifyKeys('ENTER').category, 'send');
  assert.deepEqual(classifyKeys('CTRL+RETURN').category, 'send');
  assert.equal(classifyKeys('CTRL+L').risky, false);
  assert.equal(classifyKeys('TAB').risky, false);
  assert.equal(classifyKeys('').risky, false);
});

test('classifyIntent finds payment, delete, and send intents', () => {
  assert.equal(classifyIntent('Place an order for the shoes').category, 'payment');
  assert.equal(classifyIntent('Please pay the invoice').category, 'payment');
  assert.equal(classifyIntent('Delete this file').category, 'delete');
  assert.equal(classifyIntent('Send the email to Sam').category, 'send');
  assert.equal(classifyIntent('Open the settings page').risky, false);
  assert.equal(classifyIntent('').risky, false);
});

test('shouldReviewRisk honors each safety toggle', () => {
  const toggles = { confirmDelete: true, confirmSend: false, confirmPayment: true, confirmShell: true, confirmModelRequest: false };
  assert.equal(shouldReviewRisk({ risky: true, category: 'delete' }, toggles), true);
  assert.equal(shouldReviewRisk({ risky: true, category: 'send' }, toggles), false);
  assert.equal(shouldReviewRisk({ risky: true, category: 'payment' }, toggles), true);
  assert.equal(shouldReviewRisk({ risky: true, category: 'shell' }, toggles), true);
  assert.equal(shouldReviewRisk({ risky: true, category: 'model' }, toggles), false);
  assert.equal(shouldReviewRisk({ risky: false }, toggles), false);
});

test('assessConfirmAction uses explicit category, else infers, else model', () => {
  assert.equal(assessConfirmAction({ category: 'payment', message: 'anything' }).category, 'payment');
  assert.equal(assessConfirmAction({ message: 'Delete the selected rows' }).category, 'delete');
  assert.equal(assessConfirmAction({ message: 'Continue to the next step' }).category, 'model');
  assert.equal(assessConfirmAction({}).category, 'model');
  assert.ok(riskMessage('delete').length > 0);
  assert.ok(riskMessage('send', true).includes('Enter'));
  assert.ok(riskMessage(undefined).length > 0);
});

test('sanitizers clamp shapes, style, and guides', () => {
  const shapes = sanitizeShapes([
    { shape: 'circle', x: 2000, y: -50, x2: 'bad', color: '#abc' },
    { shape: 'bogus', x: 1, y: 1 },
    { shape: 'text', x: 10, y: 20, text: 'Hello' },
  ]);
  assert.equal(shapes.length, 2);
  assert.equal(shapes[0].x, 1000);
  assert.equal(shapes[0].y, 0);
  assert.equal(shapes[0].color, '#abc');
  assert.equal(shapes[0].x2, undefined);
  assert.equal(shapes[1].text, 'Hello');

  const style = sanitizeStyle({ text: '#ff0000', background: 'nope', opacity: 4, accent: '#0f0', fontSize: 999 });
  assert.equal(style.textColor, '#ff0000');
  assert.equal(style.backgroundColor, undefined);
  assert.equal(style.backgroundOpacity, 1);
  assert.equal(style.accentColor, '#0f0');
  assert.equal(style.fontSize, 48);

  const guide = sanitizeGuide({ title: 'Do it', steps: ['One', { text: 'Two', x: 1200, y: 50 }, { text: '' }] });
  assert.ok(guide);
  assert.equal(guide.title, 'Do it');
  assert.equal(guide.steps.length, 2);
  assert.equal(guide.steps[1].x, 1000);
  assert.equal(sanitizeGuide({ steps: [] }), null);
});

/* ------------------------------------------------------------------ */
/* Defaults and config coercion                                        */
/* ------------------------------------------------------------------ */

test('coerceConfig fills defaults, clamps ranges, and keeps valid colors', () => {
  const cfg = coerceConfig({
    provider: 'ollama',
    baseUrl: 'http://127.0.0.1:11434/v1/',
    model: '',
    vision: { fps: 99, scale: 0.01, diffThreshold: 5, maxWidth: 10, jpegQuality: 500, changeOnly: false },
    overlay: { textColor: '#ABC', backgroundColor: 'red', backgroundOpacity: 3, accentColor: '#123456', fontSize: 2 },
    reviewMs: -10,
    cursorSpeed: 'turbo',
    confirmPayment: false,
  });
  assert.equal(cfg.provider, 'ollama');
  assert.equal(cfg.baseUrl, 'http://127.0.0.1:11434/v1');
  assert.equal(cfg.model, 'qwen2.5vl:7b');
  assert.equal(cfg.vision.fps, 10);
  assert.equal(cfg.vision.scale, 0.2);
  assert.equal(cfg.vision.diffThreshold, 0.5);
  assert.equal(cfg.vision.maxWidth, 320);
  assert.equal(cfg.vision.jpegQuality, 95);
  assert.equal(cfg.vision.changeOnly, false);
  assert.equal(cfg.overlay.textColor, '#aabbcc');
  assert.equal(cfg.overlay.backgroundColor, DEFAULT_CONFIG.overlay.backgroundColor);
  assert.equal(cfg.overlay.backgroundOpacity, 1);
  assert.equal(cfg.overlay.accentColor, '#123456');
  assert.equal(cfg.overlay.fontSize, 10);
  assert.equal(cfg.reviewMs, 0);
  assert.equal(cfg.cursorSpeed, 'default');
  assert.equal(cfg.confirmPayment, false);
  assert.equal(cfg.confirmDelete, true);
});

test('coerceConfig with no input returns defaults and does not mutate them', () => {
  const cfg = coerceConfig(null);
  assert.deepEqual(cfg, DEFAULT_CONFIG);
  cfg.vision.fps = 7;
  assert.equal(DEFAULT_VISION.fps, 3);
  assert.equal(DEFAULT_CONFIG.vision.fps, 3);
});

/* ------------------------------------------------------------------ */
/* AgentSession with fake dependencies                                 */
/* ------------------------------------------------------------------ */

interface FakeHarness {
  session: AgentSession;
  config: AppConfig;
  events: AgentEvent[];
  reviews: ReviewGateOptions[];
  actions: InputAction[];
  requests: ChatRequest[];
  setReply(content: string, usage?: TokenUsage | null): void;
  setReviewAnswer(ok: boolean): void;
  setOnChat(fn: (session: AgentSession, request: ChatRequest, turn: number) => void): void;
  cursor: { x: number; y: number };
}

function makeHarness(options: { replies: string[]; reviewOk?: boolean; config?: Partial<AppConfig> }): FakeHarness {
  const config: AppConfig = { ...DEFAULT_CONFIG, apiKey: 'test', ...(options.config ?? {}) };
  const events: AgentEvent[] = [];
  const reviews: ReviewGateOptions[] = [];
  const actions: InputAction[] = [];
  const requests: ChatRequest[] = [];
  const replies = [...options.replies];
  let reviewOk = options.reviewOk !== false;
  let onChat: ((session: AgentSession, request: ChatRequest, turn: number) => void) | null = null;
  let frameSeq = 0;
  const cursor = { x: 0, y: 0 };
  let session: AgentSession;

  const provider: ModelProvider = {
    kind: 'fake',
    baseUrl: 'http://fake.local/v1',
    async chat(request: ChatRequest): Promise<ChatResult> {
      requests.push(request);
      const turn = requests.length;
      if (onChat) onChat(session, request, turn);
      const content = replies.length > 1 ? (replies.shift() as string) : replies[0] ?? '{"actions":[{"type":"done","summary":"Done."}]}';
      return { content, usage: null };
    },
    async transcribe(): Promise<string> {
      return '';
    },
  };

  const input: InputExecutor = {
    backend: 'fake',
    async start() {},
    async run(action: InputAction) {
      actions.push(action);
      if (action.type === 'move' || action.type === 'click') cursor.x = action.x, cursor.y = action.y;
      if (action.type === 'drag') cursor.x = action.x2, cursor.y = action.y2;
      if (action.type === 'click' || action.type === 'move') {
        // Mirror the real input: the cursor lands on the clicked point.
        cursor.x = action.x;
        cursor.y = action.y;
      }
    },
    stop() {},
  };

  const deps: AgentDeps = {
    getConfig: () => config,
    getProvider: () => provider,
    frames: {
      async waitForFrame(opts) {
        const frame: Frame = {
          seq: ++frameSeq,
          dataUrl: 'data:image/jpeg;base64,AAAA',
          width: 800,
          height: 600,
          capturedAt: Date.now(),
          diff: 1,
          changed: true,
        };
        if (opts && opts.afterSeq != null && frame.seq <= opts.afterSeq) return null;
        return frame;
      },
      latest: () => null,
      stats: () => ({
        captured: frameSeq,
        delivered: frameSeq,
        droppedUnchanged: 0,
        fps: 3,
        lastDiff: 1,
        lastFrameAt: Date.now(),
        capturing: false,
      }),
    },
    input,
    emit: (evt) => {
      events.push(evt);
      if (evt.type === 'status' && evt.state === 'paused' && evt.reason === 'cancelled' && session) {
        queueMicrotask(() => session.resume());
      }
      if (evt.type === 'status' && evt.state === 'paused' && evt.reason === 'review' && session) {
        setTimeout(() => session.resume(), 0);
      }
    },
    requestReview: async (opts) => {
      reviews.push(opts);
      return reviewOk;
    },
    onUsage: () => true,
    getDisplay: () => ({ bounds: { x: 0, y: 0, width: 2000, height: 1000 }, scaleFactor: 1 }),
    getCursor: () => ({ ...cursor }),
    sleep: async () => undefined,
  };

  session = new AgentSession(deps);
  return {
    session,
    config,
    events,
    reviews,
    actions,
    requests,
    setReply(content: string, usage: TokenUsage | null = null) {
      replies.length = 0;
      replies.push(content);
      void usage;
    },
    setReviewAnswer(ok: boolean) {
      reviewOk = ok;
    },
    setOnChat(fn) {
      onChat = fn;
    },
    cursor,
  };
}

test('AgentSession runs actions from model replies and finishes on done', async () => {
  const h = makeHarness({
    replies: [
      JSON.stringify({ say: 'Clicking the button.', actions: [{ type: 'click', x: 500, y: 500 }] }),
      JSON.stringify({ say: 'All set.', actions: [{ type: 'done', summary: 'Clicked the button.' }] }),
    ],
  });
  await h.session.run('Click the button');

  assert.equal(h.requests.length, 2);
  assert.equal(h.actions.length, 1);
  assert.deepEqual(h.actions[0], { type: 'click', x: 1000, y: 500, ms: 420, right: false, count: 1 });
  const done = h.events.find((e) => e.type === 'done');
  assert.ok(done && done.type === 'done' && done.summary === 'Clicked the button.');
  assert.ok(h.events.some((e) => e.type === 'say' && e.text === 'Clicking the button.'));
  assert.ok(h.events.some((e) => e.type === 'step' && e.text.includes('Click at 500, 500')));
  // System prompt and first user goal are sent on every turn.
  const first = h.requests[0].messages;
  assert.equal(first[0].role, 'system');
  assert.equal(first[1].content, 'Click the button');
  const lastTurn = h.requests[1].messages[h.requests[1].messages.length - 1];
  assert.ok(Array.isArray(lastTurn.content));
  assert.equal(lastTurn.content[0].type, 'text');
  assert.equal(lastTurn.content[1].type, 'image_url');
});

test('AgentSession adds mid-task instructions to the next frame text (newest wins)', async () => {
  const h = makeHarness({
    replies: [
      JSON.stringify({ say: 'Waiting.', actions: [{ type: 'move', x: 100, y: 100 }] }),
      JSON.stringify({ say: 'Second.', actions: [{ type: 'done', summary: 'ok' }] }),
    ],
  });
  h.setOnChat((session, _req, turn) => {
    if (turn === 1) {
      session.addInstruction('Actually open Settings');
      session.addInstruction('Open Settings and click Appearance');
    }
  });
  await h.session.run('Open the menu');

  assert.equal(h.requests.length, 2);
  const secondTurn = h.requests[1].messages[h.requests[1].messages.length - 1];
  assert.ok(Array.isArray(secondTurn.content));
  const text = secondTurn.content[0].type === 'text' ? secondTurn.content[0].text : '';
  assert.ok(text.includes('New user instruction: Actually open Settings | Open Settings and click Appearance'));
  assert.ok(h.events.some((e) => e.type === 'user' && e.text === 'Open Settings and click Appearance'));
});

test('AgentSession pauses for Delete key review; a rejected review does not press the key', async () => {
  const h = makeHarness({
    reviewOk: false,
    replies: [
      JSON.stringify({ say: 'Deleting.', actions: [{ type: 'key', keys: 'DELETE' }] }),
      JSON.stringify({ say: 'Okay, I stopped.', actions: [{ type: 'done', summary: 'Cancelled.' }] }),
    ],
  });
  await h.session.run('Delete the file');

  assert.equal(h.reviews.length, 1);
  assert.equal(h.reviews[0].category, 'delete');
  assert.equal(h.reviews[0].ms, 4000);
  assert.ok(h.reviews[0].message.includes('deleting'));
  // x/y default to the cursor position, normalized to 0..1000.
  assert.equal(h.reviews[0].x, 0);
  assert.equal(h.reviews[0].y, 0);
  assert.equal(h.actions.length, 0, 'Delete key must not run after a rejected review');
  assert.ok(h.events.some((e) => e.type === 'status' && e.state === 'paused' && e.reason === 'cancelled'));
  assert.ok(h.events.some((e) => e.type === 'log' && e.text.includes('cancelled at the review')));
});

test('AgentSession runs the key after an approved review and asks before Enter after typing', async () => {
  const h = makeHarness({
    reviewOk: true,
    replies: [
      JSON.stringify({
        say: 'Typing and sending.',
        actions: [
          { type: 'type', text: 'hello' },
          { type: 'key', keys: 'ENTER' },
          { type: 'key', keys: 'CTRL+A' },
        ],
      }),
      JSON.stringify({ say: 'Sent.', actions: [{ type: 'done', summary: 'Sent.' }] }),
    ],
  });
  await h.session.run('Send hello');

  assert.equal(h.reviews.length, 1, 'only Enter is reviewed');
  assert.equal(h.reviews[0].category, 'send');
  assert.ok(h.reviews[0].message.includes('what was typed'));
  assert.deepEqual(
    h.actions.map((a) => a.type),
    ['type', 'key', 'key']
  );
  assert.deepEqual(h.actions[1], { type: 'key', keys: 'ENTER' });
  assert.deepEqual(h.actions[2], { type: 'key', keys: 'CTRL+A' });
});

test('AgentSession model confirm action uses its category and skips review when the toggle is off', async () => {
  const h = makeHarness({
    reviewOk: true,
    replies: [
      JSON.stringify({
        say: 'Ready to buy.',
        actions: [{ type: 'confirm', category: 'payment', message: 'Buy the item for $20?', ms: 1500, x: 400, y: 300 }],
      }),
      JSON.stringify({ say: 'Done.', actions: [{ type: 'done', summary: 'ok' }] }),
    ],
  });
  await h.session.run('Buy it');
  assert.equal(h.reviews.length, 1);
  assert.equal(h.reviews[0].category, 'payment');
  assert.equal(h.reviews[0].message, 'Buy the item for $20?');
  assert.equal(h.reviews[0].ms, 1500);
  assert.equal(h.reviews[0].x, 400);

  const off = makeHarness({
    config: { confirmPayment: false },
    replies: [
      JSON.stringify({ actions: [{ type: 'confirm', category: 'payment', message: 'Pay?' }] }),
      JSON.stringify({ actions: [{ type: 'done', summary: 'ok' }] }),
    ],
  });
  await off.session.run('Pay');
  assert.equal(off.reviews.length, 0, 'payment review is disabled');
});

test('AgentSession emits overlay events: draw, guide, style, respond, clear', async () => {
  const h = makeHarness({
    replies: [
      JSON.stringify({
        actions: [
          { type: 'draw', shapes: [{ shape: 'circle', x: 10, y: 20, x2: 30, y2: 40 }] },
          { type: 'guide', title: 'Steps', steps: [{ text: 'First', x: 50, y: 60 }] },
          { type: 'style', text: '#ff0000', opacity: 0.5 },
          { type: 'respond', text: 'Big answer', ttlMs: 3000 },
          { type: 'clear' },
        ],
      }),
      JSON.stringify({ actions: [{ type: 'done', summary: 'ok' }] }),
    ],
  });
  await h.session.run('Draw');
  const types = h.events.map((e) => e.type);
  assert.ok(types.includes('annotations'));
  assert.ok(types.includes('guide'));
  assert.ok(types.includes('style'));
  assert.ok(types.includes('response'));
  assert.ok(types.includes('clear-annotations'));
  const resp = h.events.find((e) => e.type === 'response');
  assert.ok(resp && resp.type === 'response' && resp.ttlMs === 3000);
  const style = h.events.find((e) => e.type === 'style');
  assert.ok(style && style.type === 'style' && style.style.textColor === '#ff0000' && style.style.backgroundOpacity === 0.5);
});

test('AgentSession recovers from invalid JSON with a correction message', async () => {
  const h = makeHarness({
    replies: ['I think we should click there.', JSON.stringify({ say: 'Now valid.', actions: [{ type: 'done', summary: 'ok' }] })],
  });
  await h.session.run('Go');
  assert.equal(h.requests.length, 2);
  const correction = h.requests[1].messages.find(
    (m) => m.role === 'user' && typeof m.content === 'string' && m.content.includes('not valid JSON')
  );
  assert.ok(correction, 'the next turn should include a JSON correction message');
  assert.ok(h.requests[1].messages[h.requests[1].messages.length - 1].content instanceof Array);
  assert.ok(h.events.some((e) => e.type === 'log' && e.text.includes('not valid JSON')));
});

test('AgentSession stop() aborts a run that is waiting for a frame', async () => {
  let release: ((frame: Frame | null) => void) | null = null;
  const events: AgentEvent[] = [];
  let session: AgentSession;
  const provider: ModelProvider = {
    kind: 'fake',
    baseUrl: '',
    async chat(): Promise<ChatResult> {
      return { content: '{"actions":[]}', usage: null };
    },
    async transcribe(): Promise<string> {
      return '';
    },
  };
  const deps: AgentDeps = {
    getConfig: () => ({ ...DEFAULT_CONFIG, apiKey: 'k' }),
    getProvider: () => provider,
    frames: {
      waitForFrame: () => new Promise<Frame | null>((resolve) => (release = resolve)),
      latest: () => null,
      stats: () => ({ captured: 0, delivered: 0, droppedUnchanged: 0, fps: 0, lastDiff: 0, lastFrameAt: null, capturing: false }),
    },
    input: { backend: 'fake', async start() {}, async run() {}, stop() {} },
    emit: (e) => events.push(e),
    requestReview: async () => true,
    onUsage: () => true,
    getDisplay: () => ({ bounds: { x: 0, y: 0, width: 100, height: 100 }, scaleFactor: 1 }),
    getCursor: () => ({ x: 0, y: 0 }),
    sleep: async () => undefined,
  };
  session = new AgentSession(deps);
  const runPromise = session.run('wait');
  await new Promise((r) => setTimeout(r, 20));
  session.stop();
  assert.equal(session.isStopped, true);
  if (release) (release as (f: Frame | null) => void)(null);
  await runPromise;
  assert.equal(events.some((e) => e.type === 'done'), false);
});
