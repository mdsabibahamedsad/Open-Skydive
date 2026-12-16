import { test } from 'node:test';
import assert from 'node:assert/strict';

import { normalizeAction, parseJsonReply } from '../src/main/agent/parse';
import { DoubleEscapeDetector, SessionStateMachine, DOUBLE_ESC_WINDOW_MS } from '../src/main/agent/state';
import { assessConfirmAction, classifyIntent, riskMessage, shouldReviewRisk } from '../src/main/agent/risk';
import { AgentSession, CURSOR_MOVE_MS, resolveMoveMs, type AgentDeps, type ReviewGateOptions } from '../src/main/agent/agentLoop';
import { WindowsEscWatcher } from '../src/main/platform/keywatch/windows';
import { DEFAULT_CONFIG, coerceConfig } from '../src/shared/defaults';
import type { AgentEvent, AppConfig, Frame, SessionState } from '../src/shared/types';
import type { ChatRequest, ChatResult, ModelProvider } from '../src/main/models/types';
import type { InputAction, InputExecutor } from '../src/main/platform/input/types';

/* ------------------------------------------------------------------ */
/* Action parser: canonical tool schema and aliases                    */
/* ------------------------------------------------------------------ */

test('normalizeAction maps the runtime tool schema to canonical actions', () => {
  assert.deepEqual(normalizeAction({ type: 'move_cursor', x: 10, y: 20 }), { type: 'move', x: 10, y: 20 });
  assert.deepEqual(normalizeAction({ type: 'double_click', x: 5, y: 6 }), {
    type: 'click',
    x: 5,
    y: 6,
    button: 'left',
    count: 2,
  });
  assert.deepEqual(normalizeAction({ type: 'right_click', x: 7, y: 8 }), {
    type: 'click',
    x: 7,
    y: 8,
    button: 'right',
    count: 1,
  });
  assert.deepEqual(normalizeAction({ type: 'type_text', text: 'hello' }), { type: 'type', text: 'hello' });
  assert.deepEqual(normalizeAction({ type: 'press_key', keys: 'CTRL+L' }), { type: 'key', keys: 'CTRL+L' });
  assert.deepEqual(normalizeAction({ type: 'press_key', key: 'ENTER' }), { type: 'key', keys: 'ENTER' });
  assert.deepEqual(normalizeAction({ type: 'scroll', dy: -3 }), { type: 'scroll', dy: -3 });
  assert.deepEqual(normalizeAction({ type: 'speak_or_display', text: 'On screen', ttlMs: 5000 }), {
    type: 'respond',
    text: 'On screen',
    ttlMs: 5000,
  });
  assert.deepEqual(normalizeAction({ type: 'finish', summary: 'All done' }), { type: 'done', summary: 'All done' });
  assert.deepEqual(normalizeAction({ type: 'request_confirmation', category: 'shell', message: 'Run it?' }), {
    type: 'confirm',
    category: 'shell',
    message: 'Run it?',
  });

  // draw_annotation accepts a shapes list or one shape object.
  const drawList = normalizeAction({
    type: 'draw_annotation',
    shapes: [{ shape: 'circle', x: 1, y: 2, x2: 3, y2: 4 }],
  });
  assert.equal(drawList?.type, 'draw');
  assert.equal((drawList?.shapes as unknown[]).length, 1);
  const drawOne = normalizeAction({ type: 'draw_annotation', shape: 'arrow', x: 1, y: 2, x2: 3, y2: 4 });
  assert.equal(drawOne?.type, 'draw');
  assert.equal((drawOne?.shapes as unknown[]).length, 1);
});

test('normalizeAction rejects invalid required fields', () => {
  assert.equal(normalizeAction({ type: 'move_cursor', x: 'nope', y: 1 }), null);
  assert.equal(normalizeAction({ type: 'click', x: 1 }), null);
  assert.equal(normalizeAction({ type: 'type_text', text: '   ' }), null);
  assert.equal(normalizeAction({ type: 'press_key', keys: '' }), null);
  assert.equal(normalizeAction({ type: 'scroll' }), null);
  assert.equal(normalizeAction({ type: 'draw_annotation', shapes: [] }), null);
  assert.equal(normalizeAction({ type: 'speak_or_display' }), null);
  assert.equal(normalizeAction({ type: '' }), null);
});

test('parseJsonReply normalizes a reply with the new tool names', () => {
  const parsed = parseJsonReply(
    JSON.stringify({
      say: 'Working.',
      actions: [
        { type: 'move_cursor', x: 100, y: 200 },
        { type: 'type_text', text: 'hi' },
        { type: 'press_key', keys: 'ENTER' },
        { type: 'request_confirmation', category: 'shell', message: 'Run the command?' },
        { type: 'finish', summary: 'Done.' },
      ],
    })
  );
  assert.ok(parsed);
  assert.deepEqual(
    parsed.actions.map((a) => a.type),
    ['move', 'type', 'key', 'confirm', 'done']
  );
});

/* ------------------------------------------------------------------ */
/* Safety gate: shell commands and toggles                            */
/* ------------------------------------------------------------------ */

test('shell and terminal commands are classified for review', () => {
  assert.equal(classifyIntent('Run this command in Terminal').category, 'shell');
  assert.equal(classifyIntent('Open PowerShell and run the script').category, 'shell');
  assert.equal(classifyIntent('Use sudo to install the package').category, 'shell');
  assert.equal(classifyIntent('Open the settings page').risky, false);
  assert.equal(assessConfirmAction({ category: 'shell', message: 'anything' }).category, 'shell');
  assert.equal(assessConfirmAction({ message: 'Execute the command in bash' }).category, 'shell');
  assert.ok(riskMessage('shell').includes('terminal'));

  const on = { confirmDelete: true, confirmSend: true, confirmPayment: true, confirmShell: true, confirmModelRequest: true };
  assert.equal(shouldReviewRisk({ risky: true, category: 'shell' }, on), true);
  assert.equal(shouldReviewRisk({ risky: true, category: 'shell' }, { ...on, confirmShell: false }), false);
  assert.equal(coerceConfig(null).confirmShell, true);
  assert.equal(coerceConfig({ confirmShell: false }).confirmShell, false);
});

/* ------------------------------------------------------------------ */
/* Session state machine and double-Escape abort                       */
/* ------------------------------------------------------------------ */

test('session state machine allows only valid lifecycle transitions', () => {
  const m = new SessionStateMachine();
  assert.equal(m.state, 'idle');
  assert.equal(m.transition('listening'), 'listening');
  assert.equal(m.transition('observing'), 'observing');
  assert.equal(m.transition('acting'), 'acting');
  assert.equal(m.transition('awaiting_confirmation'), 'awaiting_confirmation');
  assert.equal(m.transition('acting'), 'acting');
  assert.equal(m.transition('completed'), 'completed');
  assert.equal(m.isTerminal, true);
  assert.equal(m.transition('idle'), 'idle');
  assert.equal(m.transition('listening'), 'listening');
  assert.equal(m.transition('aborted'), 'aborted');
  assert.throws(() => m.transition('observing'), /Invalid session transition: aborted -> observing/);
});

test('double-Escape detector fires inside the 500 ms window and resets outside it', () => {
  assert.equal(DOUBLE_ESC_WINDOW_MS, 500);
  let t = 1000;
  const d = new DoubleEscapeDetector(500, () => t);
  assert.equal(d.press(), false);
  t += 300;
  assert.equal(d.press(), true, 'second press within 500 ms aborts');
  assert.equal(d.press(), false, 'detector resets after firing');
  t += 600;
  assert.equal(d.press(), false, 'gap over 500 ms restarts the count');
  t += 500;
  assert.equal(d.press(), true, 'exactly 500 ms still counts');
});

test('WindowsEscWatcher.press uses the double-Escape window', () => {
  let t = 0;
  const watcher = new WindowsEscWatcher('missing-keywatch.ps1', { now: () => t, windowMs: 500 });
  assert.equal(watcher.press(), false);
  t = 200;
  assert.equal(watcher.press(), true);
  t = 1000;
  assert.equal(watcher.press(), false);
  t = 1600;
  assert.equal(watcher.press(), false);
});

/* ------------------------------------------------------------------ */
/* Cursor speed pacing                                                 */
/* ------------------------------------------------------------------ */

test('cursor speed sets movement time and legacy fast maps to fastest', () => {
  assert.deepEqual(CURSOR_MOVE_MS, { slow: 900, default: 420, fastest: 140 });
  assert.equal(resolveMoveMs('slow'), 900);
  assert.equal(resolveMoveMs('default'), 420);
  assert.equal(resolveMoveMs('fastest'), 140);
  assert.equal(resolveMoveMs('fastest', 250), 250, 'explicit ms overrides the speed');
  assert.equal(resolveMoveMs('fastest', 0), 140);
  assert.equal(coerceConfig({ cursorSpeed: 'fast' }).cursorSpeed, 'fastest');
  assert.equal(coerceConfig({ cursorSpeed: 'fastest' }).cursorSpeed, 'fastest');
  assert.equal(coerceConfig({ cursorSpeed: 'slow' }).cursorSpeed, 'slow');
});

/* ------------------------------------------------------------------ */
/* Agent loop integration: tools, states, pacing, shell confirmation   */
/* ------------------------------------------------------------------ */

interface Harness {
  session: AgentSession;
  events: AgentEvent[];
  reviews: ReviewGateOptions[];
  actions: InputAction[];
}

function makeHarness(options: { replies: string[]; reviewOk?: boolean; config?: Partial<AppConfig> }): Harness {
  const config: AppConfig = { ...DEFAULT_CONFIG, apiKey: 'test', ...(options.config ?? {}) };
  const events: AgentEvent[] = [];
  const reviews: ReviewGateOptions[] = [];
  const actions: InputAction[] = [];
  const replies = [...options.replies];
  const reviewOk = options.reviewOk !== false;
  let frameSeq = 0;
  let cursor = { x: 0, y: 0 };
  let session: AgentSession;

  const provider: ModelProvider = {
    kind: 'fake',
    baseUrl: '',
    async chat(_request: ChatRequest): Promise<ChatResult> {
      const content = replies.length > 1 ? (replies.shift() as string) : (replies[0] ?? '{"actions":[{"type":"finish","summary":"Done."}]}');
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
      if (action.type === 'move' || action.type === 'click') {
        cursor = { x: action.x, y: action.y };
      } else if (action.type === 'drag') {
        cursor = { x: action.x2, y: action.y2 };
      }
    },
    stop() {},
  };
  const deps: AgentDeps = {
    getConfig: () => config,
    getProvider: () => provider,
    frames: {
      async waitForFrame() {
        return { seq: ++frameSeq, dataUrl: 'data:image/jpeg;base64,AAAA', width: 800, height: 600, capturedAt: Date.now(), diff: 1, changed: true } as Frame;
      },
      latest: () => null,
      stats: () => ({ captured: frameSeq, delivered: frameSeq, droppedUnchanged: 0, fps: 3, lastDiff: 1, lastFrameAt: Date.now(), capturing: false }),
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
    getDisplay: () => ({ bounds: { x: 0, y: 0, width: 1000, height: 1000 }, scaleFactor: 1 }),
    getCursor: () => cursor,
    sleep: async () => undefined,
  };
  session = new AgentSession(deps);
  return { session, events, reviews, actions };
}

function stateSequence(events: AgentEvent[]): SessionState[] {
  return events.filter((e) => e.type === 'state').map((e) => (e as { type: 'state'; state: SessionState }).state);
}

test('AgentSession runs the new tool schema end to end and visits the lifecycle states', async () => {
  const h = makeHarness({
    config: { cursorSpeed: 'fastest' },
    replies: [
      JSON.stringify({
        say: 'Doing it.',
        actions: [
          { type: 'move_cursor', x: 100, y: 100 },
          { type: 'double_click', x: 300, y: 300 },
          { type: 'right_click', x: 300, y: 300 },
          { type: 'type_text', text: 'hello' },
          { type: 'press_key', keys: 'CTRL+L' },
          { type: 'draw_annotation', shapes: [{ shape: 'circle', x: 10, y: 20, x2: 30, y2: 40 }] },
          { type: 'speak_or_display', text: 'Look here', ttlMs: 2500 },
          { type: 'finish', summary: 'Finished the schema test.' },
        ],
      }),
    ],
  });
  await h.session.run('Run the schema');
  assert.equal(h.session.state, 'completed');
  assert.deepEqual(stateSequence(h.events).slice(0, 3), ['listening', 'observing', 'acting']);
  assert.equal(stateSequence(h.events).at(-1), 'completed');

  assert.deepEqual(
    h.actions.map((a) => a.type),
    ['move', 'click', 'click', 'type', 'key']
  );
  assert.equal(h.actions[0].type === 'move' ? h.actions[0].ms : 0, 140, 'fastest cursor speed paces moves at 140 ms');
  const firstClick = h.actions[1];
  assert.ok(firstClick.type === 'click' && firstClick.count === 2 && firstClick.y === 300);
  const secondClick = h.actions[2];
  assert.ok(secondClick.type === 'click' && secondClick.right === true && secondClick.count === 1);
  assert.ok(h.events.some((e) => e.type === 'annotations'));
  const resp = h.events.find((e) => e.type === 'response');
  assert.ok(resp && resp.type === 'response' && resp.text === 'Look here' && resp.ttlMs === 2500);
  const done = h.events.find((e) => e.type === 'done');
  assert.ok(done && done.type === 'done' && done.summary === 'Finished the schema test.');
});

test('AgentSession asks for shell confirmation and pauses at awaiting_confirmation', async () => {
  const h = makeHarness({
    reviewOk: false,
    replies: [
      JSON.stringify({
        actions: [
          { type: 'request_confirmation', category: 'shell', message: 'Run the install command in Terminal?' },
          { type: 'type_text', text: 'must not run' },
        ],
      }),
      JSON.stringify({ actions: [{ type: 'finish', summary: 'Cancelled.' }] }),
    ],
  });
  h.session.addInstruction('abort the command');
  await h.session.run('Install the package');
  assert.equal(h.reviews.length, 1);
  assert.equal(h.reviews[0].category, 'shell');
  assert.equal(h.reviews[0].message, 'Run the install command in Terminal?');
  assert.equal(h.actions.length, 0, 'no action runs after a cancelled shell review');
  assert.ok(stateSequence(h.events).includes('awaiting_confirmation'));
  assert.equal(h.session.state, 'completed');
});

test('AgentSession state is aborted after stop() mid-run', async () => {
  const h = makeHarness({
    replies: [JSON.stringify({ actions: [{ type: 'wait', ms: 300 }] }), JSON.stringify({ actions: [{ type: 'finish' }] })],
  });
  (h.session as unknown as { sleep: (ms: number) => Promise<void> }).sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const run = h.session.run('wait');
  await new Promise((r) => setTimeout(r, 10));
  h.session.stop();
  await run;
  assert.equal(h.session.state, 'aborted');
  assert.ok(stateSequence(h.events).includes('aborted'));
});
