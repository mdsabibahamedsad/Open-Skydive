import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isModelInstalled, ollamaBaseUrl, recommendLocalModel } from '../src/main/localModels';
import { coerceConfig, DEFAULT_CONFIG, PROVIDER_KINDS, PROVIDER_PRESETS } from '../src/shared/defaults';

test('recommendLocalModel picks a model that fits the memory', () => {
  assert.equal(recommendLocalModel({ totalRamGb: 8 }).model, 'qwen2.5vl:3b');
  assert.equal(recommendLocalModel({ totalRamGb: 12 }).model, 'qwen2.5vl:7b');
  assert.equal(recommendLocalModel({ totalRamGb: 16 }).model, 'gemma3:12b');
  assert.equal(recommendLocalModel({ totalRamGb: 32 }).model, 'qwen2.5vl:32b');
  assert.equal(recommendLocalModel({ totalRamGb: 8, vramGb: 24 }).model, 'qwen2.5vl:32b');
});

test('isModelInstalled matches Ollama latest tag forms', () => {
  assert.equal(isModelInstalled('gemma3:12b', ['gemma3:12b']), true);
  assert.equal(isModelInstalled('gemma3', ['gemma3:latest']), true);
  assert.equal(isModelInstalled('qwen2.5vl:7b', ['qwen2.5vl:3b']), false);
});

test('ollamaBaseUrl strips /v1 only for local hosts', () => {
  assert.equal(ollamaBaseUrl('http://127.0.0.1:11434/v1'), 'http://127.0.0.1:11434');
  assert.equal(ollamaBaseUrl('http://localhost:11434/v1'), 'http://localhost:11434');
  assert.equal(ollamaBaseUrl('https://api.openai.com/v1'), 'http://127.0.0.1:11434');
});

test('every provider kind has a preset and hosted presets need a key', () => {
  for (const kind of PROVIDER_KINDS) {
    const p = PROVIDER_PRESETS[kind];
    assert.ok(p.label && p.baseUrl && p.model, kind);
    if (kind !== 'custom' && p.baseUrl.startsWith('https://')) assert.equal(p.needsKey, true, kind);
  }
  const saved = coerceConfig({ provider: 'groq' }, DEFAULT_CONFIG);
  assert.equal(saved.provider, 'groq');
  assert.match(saved.baseUrl, /api\.groq\.com/);
});
