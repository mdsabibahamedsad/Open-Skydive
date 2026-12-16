import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedCellFraction, computeSignature, frameDifference, SIGNATURE_GRID } from '../src/main/vision/frameDiff';
import { FrameStream, type CapturedImage, type ScreenCapture } from '../src/main/vision/frameStream';
import { DEFAULT_VISION } from '../src/shared/defaults';

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function solidImage(width: number, height: number, gray: number): CapturedImage {
  const bgra = new Uint8Array(width * height * 4);
  for (let i = 0; i < bgra.length; i += 4) {
    bgra[i] = gray;
    bgra[i + 1] = gray;
    bgra[i + 2] = gray;
    bgra[i + 3] = 255;
  }
  return {
    width,
    height,
    bgra,
    encodeJpeg: (quality) => ({ dataUrl: `data:image/jpeg;base64,G${gray}Q${quality}`, width, height }),
  };
}

function fakeCapture(gray: () => number, encodes?: { count: number }): ScreenCapture {
  return {
    getDisplay: () => ({ bounds: { x: 0, y: 0, width: 1280, height: 720 }, scaleFactor: 1 }),
    async capture() {
      const img = solidImage(32, 18, gray());
      const encode = img.encodeJpeg;
      img.encodeJpeg = (q) => {
        if (encodes) encodes.count += 1;
        return encode(q);
      };
      return img;
    },
    cursorPoint: () => ({ x: 10, y: 10 }),
  };
}

test('frameDiff: identical frames have zero difference', () => {
  const a = solidImage(16, 16, 100).bgra;
  const sigA = computeSignature(a, 16, 16);
  const sigB = computeSignature(solidImage(16, 16, 100).bgra, 16, 16);
  assert.equal(sigA.length, SIGNATURE_GRID * SIGNATURE_GRID);
  assert.equal(frameDifference(sigA, sigB), 0);
  assert.equal(changedCellFraction(sigA, sigB), 0);
});

test('frameDiff: a bright frame differs fully from a dark frame', () => {
  const dark = computeSignature(solidImage(16, 16, 0).bgra, 16, 16);
  const light = computeSignature(solidImage(16, 16, 255).bgra, 16, 16);
  assert.ok(frameDifference(dark, light) > 0.95);
  assert.equal(changedCellFraction(dark, light), 1);
  assert.equal(changedCellFraction(dark, light, 1000), 0);
});

test('frameDiff: empty input is safe', () => {
  const empty = computeSignature(new Uint8Array(0), 0, 0);
  assert.equal(frameDifference(empty, empty), 0);
  assert.equal(changedCellFraction(new Float32Array(0), new Float32Array(0)), 0);
});

test('FrameStream delivers changed frames, drops unchanged ones, and sends a heartbeat', async () => {
  let gray = 20;
  const stream = new FrameStream({
    capture: fakeCapture(() => gray),
    getVision: () => ({ ...DEFAULT_VISION, fps: 10, changeOnly: true }),
    heartbeatMs: 240,
  });
  stream.reset();
  stream.start();
  try {
    const first = await stream.waitForFrame({ afterSeq: 0, timeoutMs: 1000 });
    assert.ok(first, 'first frame should arrive');
    assert.equal(first.seq, 1);
    assert.equal(first.changed, true);
    assert.equal(first.diff, 1);

    // Static screen: at least one tick is dropped without a JPEG encode.
    await delay(170);
    assert.ok(stream.stats().droppedUnchanged >= 1, 'unchanged frames should be dropped');
    assert.equal(stream.latest()?.seq, 1);

    // A screen change is delivered with a high difference score.
    gray = 235;
    const second = await stream.waitForFrame({ afterSeq: 1, timeoutMs: 1000 });
    assert.ok(second, 'changed frame should arrive');
    assert.equal(second.seq, 2);
    assert.equal(second.changed, true);
    assert.ok(second.diff > 0.5);

    // Static screen again: the next delivered frame is a heartbeat.
    const third = await stream.waitForFrame({ afterSeq: 2, timeoutMs: 1500 });
    assert.ok(third, 'heartbeat frame should arrive');
    assert.equal(third.seq, 3);
    assert.equal(third.changed, false);
  } finally {
    stream.stop();
  }
  assert.equal(await stream.waitForFrame({ afterSeq: 3, timeoutMs: 50 }), null);
});

test('FrameStream with changeOnly=false delivers every tick and only encodes delivered frames', async () => {
  const encodes = { count: 0 };
  const stream = new FrameStream({
    capture: fakeCapture(() => 50, encodes),
    getVision: () => ({ ...DEFAULT_VISION, fps: 20, changeOnly: false, jpegQuality: 55 }),
    heartbeatMs: 10_000,
  });
  stream.reset();
  stream.start();
  try {
    const a = await stream.waitForFrame({ afterSeq: 0, timeoutMs: 1000 });
    const b = await stream.waitForFrame({ afterSeq: a ? a.seq : 0, timeoutMs: 1000 });
    assert.ok(a && b);
    assert.equal(a.changed, true);
    assert.equal(b.changed, false);
    assert.equal(b.diff, 0);
    assert.ok(a.dataUrl.includes('Q55'));
    assert.equal(encodes.count, stream.stats().delivered);
    assert.equal(stream.stats().droppedUnchanged, 0);
  } finally {
    stream.stop();
  }
});

test('FrameStream reports capture errors and keeps running', async () => {
  let fail = true;
  const errors: string[] = [];
  const capture: ScreenCapture = {
    getDisplay: () => ({ bounds: { x: 0, y: 0, width: 800, height: 600 }, scaleFactor: 1 }),
    async capture() {
      if (fail) throw new Error('no screen');
      return solidImage(16, 16, 120);
    },
    cursorPoint: () => ({ x: 0, y: 0 }),
  };
  const stream = new FrameStream({
    capture,
    getVision: () => ({ ...DEFAULT_VISION, fps: 20 }),
    onError: (err) => errors.push(err.message),
    heartbeatMs: 10_000,
  });
  stream.start();
  try {
    await delay(90);
    assert.ok(errors.length >= 1);
    assert.equal(errors[0], 'no screen');
    fail = false;
    const frame = await stream.waitForFrame({ afterSeq: 0, timeoutMs: 1000 });
    assert.ok(frame);
    assert.equal(errors.length, 1, 'repeated identical errors are not spammed');
  } finally {
    stream.stop();
  }
});
