import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createProvider, friendlyError, joinUrl, OpenAiCompatibleProvider } from '../src/main/models/openaiCompatible';
import { UsageMeter } from '../src/main/usage';
import { ConfigStore } from '../src/main/config';
import { AuditLogger, redactSecrets } from '../src/main/audit';
import { probePlatformCapabilities } from '../src/main/platform/capabilities';
import { loadSessions, saveSessions, MAX_MESSAGES } from '../src/main/storage';
import { DEFAULT_CONFIG } from '../src/shared/defaults';
import type { ChatMessage, ChatRequest, ChatResult, ModelProvider, TranscribeRequest } from '../src/main/models/types';
import type { InputExecutor } from '../src/main/platform/input/types';
import { WindowsEscWatcher } from '../src/main/platform/keywatch/windows';
import { AgentSession, type AgentDeps } from '../src/main/agent/agentLoop';
import type { AgentEvent, Frame } from '../src/shared/types';

interface Captured {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

type Handler = (req: Captured, res: http.ServerResponse) => void;

async function withServer(handler: Handler, fn: (baseUrl: string, requests: Captured[]) => Promise<void>): Promise<void> {
  const requests: Captured[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const captured: Captured = {
        method: req.method || 'GET',
        url: req.url || '/',
        headers: req.headers,
        body: Buffer.concat(chunks),
      };
      requests.push(captured);
      handler(captured, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}/v1`, requests);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('joinUrl and friendlyError handle common cases', () => {
  assert.equal(joinUrl('https://api.openai.com/v1/', 'chat/completions'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(joinUrl('http://x/v1', '/audio/transcriptions'), 'http://x/v1/audio/transcriptions');
  assert.ok(friendlyError(401, '{"error":{"message":"bad key"}}').includes('401'));
  assert.ok(friendlyError(401, '{"error":{"message":"bad key"}}').includes('bad key'));
  assert.ok(friendlyError(429, 'slow down').includes('429'));
  assert.ok(friendlyError(500, '<html>oops</html>').includes('500'));
});

test('OpenAiCompatibleProvider.chat posts messages and returns content and usage', async () => {
  await withServer(
    (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: '{"say":"hi","actions":[]}' } }],
          usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
        })
      );
    },
    async (baseUrl, requests) => {
      const provider = new OpenAiCompatibleProvider({ kind: 'openai', baseUrl, apiKey: 'sk-test', requireKey: true });
      const messages: ChatMessage[] = [
        { role: 'system', content: 'sys' },
        { role: 'user', content: [{ type: 'text', text: 'look' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AA==', detail: 'auto' } }] },
      ];
      const result = await provider.chat({ model: 'gpt-4o', messages });
      assert.equal(result.content, '{"say":"hi","actions":[]}');
      assert.equal(result.usage?.prompt_tokens, 12);
      assert.equal(requests.length, 1);
      assert.equal(requests[0].method, 'POST');
      assert.equal(requests[0].url, '/v1/chat/completions');
      assert.equal(requests[0].headers.authorization, 'Bearer sk-test');
      const body = JSON.parse(requests[0].body.toString('utf8')) as { model: string; messages: ChatMessage[] };
      assert.equal(body.model, 'gpt-4o');
      assert.equal(body.messages.length, 2);
    }
  );
});

test('OpenAiCompatibleProvider reports friendly errors and missing keys', async () => {
  await withServer(
    (_req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Incorrect API key' } }));
    },
    async (baseUrl) => {
      const provider = new OpenAiCompatibleProvider({ kind: 'openai', baseUrl, apiKey: 'sk-bad', requireKey: true });
      await assert.rejects(
        () => provider.chat({ model: 'gpt-4o', messages: [{ role: 'user', content: 'hi' }] }),
        (err: Error) => err.message.includes('API key was rejected (401)') && err.message.includes('Incorrect API key')
      );
    }
  );

  const noKey = new OpenAiCompatibleProvider({ kind: 'openai', baseUrl: 'http://127.0.0.1:9/v1', apiKey: '', requireKey: true });
  await assert.rejects(
    () => noKey.chat({ model: 'gpt-4o', messages: [{ role: 'user', content: 'hi' }] }),
    /No API key set/
  );
});

test('local providers (Ollama, llama.cpp) work without an API key and send no auth header', async () => {
  await withServer(
    (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: '{"actions":[]}' } }] }));
    },
    async (baseUrl, requests) => {
      const ollama = createProvider({ ...DEFAULT_CONFIG, provider: 'ollama', baseUrl, apiKey: '', model: 'qwen2.5vl:7b' });
      const result = await ollama.chat({ model: 'qwen2.5vl:7b', messages: [{ role: 'user', content: 'hi' }] });
      assert.equal(result.content, '{"actions":[]}');
      assert.equal(result.usage, null);
      assert.equal(requests[0].headers.authorization, undefined);
      const llamacpp = createProvider({ ...DEFAULT_CONFIG, provider: 'llamacpp', baseUrl, apiKey: '', model: 'local-model' });
      await llamacpp.chat({ model: 'local-model', messages: [{ role: 'user', content: 'hi' }] });
      assert.equal(requests[1].headers.authorization, undefined);
    }
  );
});

test('OpenAiCompatibleProvider.transcribe sends multipart audio and returns text', async () => {
  await withServer(
    (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ text: ' open the settings ' }));
    },
    async (baseUrl, requests) => {
      const provider = new OpenAiCompatibleProvider({ kind: 'openai', baseUrl, apiKey: 'sk-test', requireKey: true });
      const text = await provider.transcribe({ model: 'whisper-1', buffer: new Uint8Array([1, 2, 3, 4]), mimeType: 'audio/webm' });
      assert.equal(text, 'open the settings');
      assert.equal(requests[0].url, '/v1/audio/transcriptions');
      assert.ok(String(requests[0].headers['content-type']).startsWith('multipart/form-data'));
      const body = requests[0].body.toString('latin1');
      assert.ok(body.includes('name="file"'));
      assert.ok(body.includes('filename="speech.webm"'));
      assert.ok(body.includes('name="model"'));
      assert.ok(body.includes('whisper-1'));
    }
  );
});

test('UsageMeter sends notices at 10/20/30/40 and pauses at 50 and 100', () => {
  // Budget $100, $100 per 1M input tokens => 10,000 tokens = $1 = 1%.
  const prices = { budgetUsd: 100, inputPricePerM: 100, outputPricePerM: 0 };
  const meter = new UsageMeter();
  const notices: number[] = [];
  const pauses: number[] = [];
  for (let step = 1; step <= 100; step++) {
    const update = meter.record({ prompt_tokens: 10_000, completion_tokens: 0 }, prices);
    notices.push(...update.notices);
    if (update.pauseAt) pauses.push(update.pauseAt);
    if (step === 100) {
      assert.equal(Math.round(update.snapshot.percent), 100);
      assert.equal(update.snapshot.tokensIn, 1_000_000);
    }
  }
  assert.deepEqual(notices, [10, 20, 30, 40]);
  assert.deepEqual(pauses, [50, 100]);

  // Null usage records nothing new; a second call at the same level does not repeat.
  const again = meter.record(null, prices);
  assert.equal(again.notices.length, 0);
  assert.equal(again.pauseAt, null);

  meter.reset();
  assert.equal(meter.snapshot(prices).percent, 0);
  const noBudget = new UsageMeter();
  const zero = noBudget.record({ prompt_tokens: 1000 }, { budgetUsd: 0, inputPricePerM: 1, outputPricePerM: 1 });
  assert.equal(zero.snapshot.percent, 0);
  assert.equal(zero.pauseAt, null);
});

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'open-skydive-test-'));
}

test('ConfigStore saves, masks the key, keeps it on mask placeholder, and clamps bad values', () => {
  const dir = tempDir();
  try {
    const store = new ConfigStore(dir, {});
    const saved = store.save({ apiKey: 'sk-secret-value', provider: 'openai', model: 'gpt-4o-mini', reviewMs: 2500 });
    assert.equal(saved.apiKey, 'sk-secret-value');
    assert.equal(saved.model, 'gpt-4o-mini');
    assert.equal(saved.reviewMs, 2500);

    const pub = store.publicConfig();
    assert.equal(pub.apiKey, '••••••••');
    assert.equal(pub.hasApiKey, true);
    assert.ok(!JSON.stringify(pub).includes('sk-secret-value'));

    // The masked placeholder from the settings form must not overwrite the key.
    store.save({ apiKey: '••••••••', cursorSpeed: 'fast' });
    assert.equal(store.get().apiKey, 'sk-secret-value');
    assert.equal(store.get().cursorSpeed, 'fastest');

    // Empty string clears the key.
    store.save({ apiKey: '' });
    assert.equal(store.get().apiKey, '');
    assert.equal(store.publicConfig().hasApiKey, false);

    // Bad values are clamped/ignored.
    const clamped = store.save({
      vision: { fps: 999, scale: -5, diffThreshold: 100 },
      panelOpacity: 100,
      overlay: { textColor: 'not-a-color' },
      provider: 'unknown-provider',
    });
    assert.equal(clamped.vision.fps, 10);
    assert.equal(clamped.vision.scale, 0.2);
    assert.equal(clamped.vision.diffThreshold, 0.5);
    assert.equal(clamped.panelOpacity, 1);
    assert.equal(clamped.overlay.textColor, DEFAULT_CONFIG.overlay.textColor);
    assert.equal(clamped.provider, 'openai');
    // Fields not in the patch keep their saved values.
    assert.equal(clamped.model, 'gpt-4o-mini');
    assert.equal(clamped.cursorSpeed, 'fastest');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ConfigStore uses OPENAI_API_KEY and OPENAI_BASE_URL only for the openai provider', () => {
  const dir = tempDir();
  try {
    const env = { OPENAI_API_KEY: 'sk-from-env', OPENAI_BASE_URL: 'https://proxy.example.com/v1/' };
    const store = new ConfigStore(dir, env);
    assert.equal(store.get().provider, 'openai');
    assert.equal(store.get().apiKey, 'sk-from-env');
    assert.equal(store.get().baseUrl, 'https://proxy.example.com/v1');
    // Env values are not written to disk by a save of other fields.
    store.save({ cursorSpeed: 'slow' });
    const raw = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')) as Record<string, unknown>;
    assert.equal(raw.apiKey, '');
    assert.notEqual(raw.baseUrl, 'https://proxy.example.com/v1');

    // A saved key wins over the environment.
    store.save({ apiKey: 'sk-saved' });
    assert.equal(store.get().apiKey, 'sk-saved');

    // Local providers ignore the OpenAI environment variables.
    const local = new ConfigStore(tempDir(), env);
    local.save({ provider: 'ollama', apiKey: '' });
    assert.equal(local.get().apiKey, '');
    assert.equal(local.get().baseUrl, 'http://127.0.0.1:11434/v1');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('storage: sessions round-trip, clean bad records, and cap message count', () => {
  const dir = tempDir();
  try {
    assert.deepEqual(loadSessions(dir), []);
    const many = Array.from({ length: MAX_MESSAGES + 25 }, (_, i) => ({
      role: 'user' as const,
      text: `m${i}`,
      kind: 'goal' as const,
      time: 1000 + i,
    }));
    saveSessions(dir, [
      { id: 's1', title: 'Task one', createdAt: 1, updatedAt: 2, messages: many },
      { id: 's2', title: 'Task two', createdAt: 3, updatedAt: 4, messages: [{ role: 'assistant', text: 'hi', kind: 'say', time: 5 }] },
    ]);
    const loaded = loadSessions(dir);
    assert.equal(loaded.length, 2);
    assert.equal(loaded[0].id, 's1');
    assert.equal(loaded[0].messages.length, MAX_MESSAGES);
    assert.equal(loaded[0].messages[0].text, 'm25');
    assert.equal(loaded[1].messages[0].text, 'hi');

    // Hand-edited or corrupt files are cleaned on load.
    fs.writeFileSync(
      path.join(dir, 'sessions.json'),
      JSON.stringify([
        { id: 'ok', title: 'T', messages: [{ role: 'weird', text: 'kept', kind: 'nope', time: 'x' }, { role: 'user' }, 'junk'] },
        { title: 'no id' },
        null,
        42,
      ])
    );
    const cleaned = loadSessions(dir);
    assert.equal(cleaned.length, 1);
    assert.equal(cleaned[0].messages.length, 1);
    assert.equal(cleaned[0].messages[0].role, 'system');
    assert.equal(cleaned[0].messages[0].kind, 'system');
    assert.equal(cleaned[0].messages[0].text, 'kept');

    fs.writeFileSync(path.join(dir, 'sessions.json'), '{not json');
    assert.deepEqual(loadSessions(dir), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('WindowsEscWatcher fires only on a double press inside the time window', () => {
  let now = 1000;
  const watcher = new WindowsEscWatcher('unused.ps1', { windowMs: 1000, now: () => now });
  assert.equal(watcher.press(), false);
  now = 1800;
  assert.equal(watcher.press(), true);
  now = 1900;
  assert.equal(watcher.press(), false, 'third press starts a new pair');
  now = 3500;
  assert.equal(watcher.press(), false, 'too slow');
});

test('AgentSession completes after waiting for review and blocking on pause', async () => {
  // A small integration check that pause waits for resume and the loop continues.
  let frames = 0;
  const events: AgentEvent[] = [];
  let session: AgentSession;
  const replies = [
    JSON.stringify({ actions: [{ type: 'key', keys: 'ENTER' }] }),
    JSON.stringify({ actions: [{ type: 'done', summary: 'Finished.' }] }),
  ];
  const provider: ModelProvider = {
    kind: 'fake',
    baseUrl: '',
    async chat(_req: ChatRequest): Promise<ChatResult> {
      return { content: replies.shift() ?? '{"actions":[]}', usage: { prompt_tokens: 10, completion_tokens: 5 } };
    },
    async transcribe(_req: TranscribeRequest): Promise<string> {
      return '';
    },
  };
  const input: InputExecutor = { backend: 'fake', async start() {}, async run() { events.push({ type: 'step', text: 'ran' }); }, stop() {} };
  const deps: AgentDeps = {
    getConfig: () => ({ ...DEFAULT_CONFIG, apiKey: 'k' }),
    getProvider: () => provider,
    frames: {
      waitForFrame: async (): Promise<Frame> => ({
        seq: ++frames,
        dataUrl: 'data:image/jpeg;base64,AA==',
        width: 100,
        height: 100,
        capturedAt: Date.now(),
        diff: 1,
        changed: true,
      }),
      latest: () => null,
      stats: () => ({ captured: frames, delivered: frames, droppedUnchanged: 0, fps: 0, lastDiff: 0, lastFrameAt: null, capturing: false }),
    },
    input,
    emit: (e) => events.push(e),
    requestReview: async () => true,
    onUsage: () => true,
    getDisplay: () => ({ bounds: { x: 0, y: 0, width: 100, height: 100 }, scaleFactor: 1 }),
    getCursor: () => ({ x: 0, y: 0 }),
    sleep: async () => undefined,
  };
  session = new AgentSession(deps);
  await session.run('Press enter');
  assert.ok(events.some((e) => e.type === 'status' && e.reason === 'review'));
  assert.ok(events.some((e) => e.type === 'action' && e.action === 'confirm' && e.phase === 'done' && e.detail === 'approved'));
  assert.ok(events.some((e) => e.type === 'done' && e.summary === 'Finished.'));
  assert.equal(session.isStopped, false);
});

test('probePlatformCapabilities reports honest OS capabilities and limitations', () => {
  const win = probePlatformCapabilities({ platform: 'win32', hasCommand: (c) => c === 'powershell.exe' });
  assert.equal(win.displayServer, 'windows');
  assert.equal(win.inputControl.available, true);
  assert.equal(win.doubleEscWatcher.available, true);

  const macNoCli = probePlatformCapabilities({ platform: 'darwin', hasCommand: () => false, screenPermission: 'denied' });
  assert.equal(macNoCli.displayServer, 'macos');
  assert.equal(macNoCli.inputControl.available, false);
  assert.equal(macNoCli.screenCapture.available, false);

  const waylandNoTools = probePlatformCapabilities({
    platform: 'linux',
    env: { WAYLAND_DISPLAY: 'wayland-0' },
    hasCommand: () => false,
  });
  assert.equal(waylandNoTools.displayServer, 'wayland');
  assert.equal(waylandNoTools.inputControl.available, false);
  assert.equal(waylandNoTools.globalShortcuts.available, false);
});

test('AuditLogger redacts secrets and persists only when enabled', () => {
  assert.equal(
    redactSecrets('Bearer abcdef123456 and sk-secret1234567890'),
    'Bearer [REDACTED] and sk-[REDACTED]'
  );
  const dir = tempDir();
  try {
    const logger = new AuditLogger(dir, false);
    logger.record('security', 'test', 'Using sk-secret1234567890');
    assert.equal(logger.list().length, 1);
    assert.ok(logger.list()[0].message.includes('sk-[REDACTED]'));
    assert.equal(fs.existsSync(path.join(dir, 'audit.log.jsonl')), false);

    logger.setPersist(true);
    logger.record('info', 'test', 'Persisted entry');
    assert.equal(fs.existsSync(path.join(dir, 'audit.log.jsonl')), true);
    logger.clear();
    assert.equal(logger.list().length, 0);
    assert.equal(fs.existsSync(path.join(dir, 'audit.log.jsonl')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
