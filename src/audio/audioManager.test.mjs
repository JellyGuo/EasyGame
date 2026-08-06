/**
 * Self-test for the audio subsystem. Runs under plain Node with mocked Web
 * Audio API + event target, so no browser is required.
 *
 *   node src/audio/audioManager.test.mjs
 *
 * Verifies: loading/decoding, mute is immediate, autoplay unlock starts BGM
 * only after the first user gesture, and SFX playback.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

import { AudioManager } from './AudioManager.js';
import { BGM, SFX, SFX_SOURCES } from './sounds.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '..', '..', 'public');

/* ---------------------------------------------------------------- mocks -- */

class MockGainNode {
  constructor() {
    this.gain = { value: 1 };
    this.connections = [];
  }
  connect(dest) {
    this.connections.push(dest);
  }
}

class MockBufferSource {
  constructor() {
    this.buffer = null;
    this.loop = false;
    this.started = false;
    this.stopped = false;
    this.connections = [];
    this.onended = null;
  }
  connect(dest) {
    this.connections.push(dest);
  }
  start() {
    this.started = true;
  }
  stop() {
    if (this.stopped) throw new Error('already stopped');
    this.stopped = true;
  }
}

class MockAudioContext {
  constructor() {
    this.state = 'suspended';
    this.destination = { name: 'destination' };
    this.resumeCalls = 0;
    this.createdSources = [];
    this.decodedCount = 0;
  }
  createGain() {
    return new MockGainNode();
  }
  createBufferSource() {
    const s = new MockBufferSource();
    this.createdSources.push(s);
    return s;
  }
  decodeAudioData(arrayBuffer, onSuccess) {
    this.decodedCount += 1;
    const buffer = { byteLength: arrayBuffer.byteLength, __decoded: true };
    // emulate async promise-style API
    return Promise.resolve(buffer).then((b) => {
      if (onSuccess) onSuccess(b);
      return b;
    });
  }
  resume() {
    this.resumeCalls += 1;
    this.state = 'running';
    return Promise.resolve();
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
}

class MockTarget {
  constructor() {
    this.listeners = new Map();
  }
  addEventListener(type, cb) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(cb);
  }
  removeEventListener(type, cb) {
    this.listeners.get(type)?.delete(cb);
  }
  dispatch(type) {
    for (const cb of this.listeners.get(type) || []) cb({ type });
  }
  count(type) {
    return this.listeners.get(type)?.size || 0;
  }
}

// fetch that serves the real files from public/ (proves assets exist & load)
async function mockFetch(url) {
  const filePath = path.join(publicDir, url);
  const buf = await readFile(filePath);
  return {
    ok: true,
    async arrayBuffer() {
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    },
  };
}

/* --------------------------------------------------------------- runner -- */

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ok - ${name}`);
}

function newManager() {
  const ctx = new MockAudioContext();
  const target = new MockTarget();
  const mgr = new AudioManager({
    audioContextFactory: () => ctx,
    target,
    fetch: mockFetch,
  });
  return { mgr, ctx, target };
}

/** Flush pending microtasks so async resume()->startBgm chains settle. */
async function flush() {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

async function main() {
  await test('load() decodes BGM + all SFX from public/audio', async () => {
    const { mgr, ctx } = newManager();
    await mgr.load();
    assert.equal(mgr.isLoaded, true);
    // 1 BGM + N SFX buffers decoded
    assert.equal(ctx.decodedCount, 1 + Object.keys(SFX_SOURCES).length);
    assert.ok(mgr._buffers.has(BGM.key), 'bgm buffer present');
    for (const key of Object.values(SFX)) {
      assert.ok(mgr._buffers.has(key), `sfx buffer present: ${key}`);
    }
  });

  await test('BGM does NOT start before first user gesture (autoplay policy)', async () => {
    const { mgr, ctx } = newManager();
    await mgr.load();
    mgr.unlock();
    mgr.playBGM(); // requested, but not unlocked yet
    assert.equal(mgr.isUnlocked, false);
    assert.equal(ctx.resumeCalls, 0);
    assert.equal(mgr._bgmSource, null, 'no BGM source before gesture');
  });

  await test('SFX are ignored before unlock', async () => {
    const { mgr, ctx } = newManager();
    await mgr.load();
    mgr.unlock();
    mgr.play(SFX.JUMP);
    assert.equal(ctx.createdSources.length, 0, 'no source created pre-unlock');
  });

  await test('first gesture unlocks: resumes context and starts looping BGM', async () => {
    const { mgr, ctx, target } = newManager();
    await mgr.load();
    mgr.unlock();
    mgr.playBGM();
    target.dispatch('keydown'); // first user gesture
    await flush();
    assert.equal(mgr.isUnlocked, true);
    assert.equal(ctx.resumeCalls, 1, 'AudioContext.resume() called once');
    assert.ok(mgr._bgmSource, 'BGM source created after gesture');
    assert.equal(mgr._bgmSource.loop, true, 'BGM loops');
    assert.equal(mgr._bgmSource.started, true, 'BGM started');
  });

  await test('unlock listeners are removed after first gesture (idempotent)', async () => {
    const { mgr, target } = newManager();
    await mgr.load();
    mgr.unlock();
    assert.ok(target.count('keydown') > 0, 'listener registered');
    target.dispatch('pointerdown');
    await flush();
    assert.equal(target.count('keydown'), 0, 'listeners removed after unlock');
    assert.equal(target.count('pointerdown'), 0);
  });

  await test('SFX play after unlock creates a connected source', async () => {
    const { mgr, ctx, target } = newManager();
    await mgr.load();
    mgr.unlock();
    target.dispatch('pointerdown');
    await flush();
    const before = ctx.createdSources.length;
    mgr.play(SFX.JUMP);
    mgr.play(SFX.HIT);
    assert.equal(ctx.createdSources.length, before + 2, 'two SFX sources created');
    const last = ctx.createdSources[ctx.createdSources.length - 1];
    assert.equal(last.started, true);
    assert.ok(last.connections.length === 1, 'sfx connected to sfx gain');
  });

  await test('mute switch is immediate (master gain toggles 1<->0)', async () => {
    const { mgr, target } = newManager();
    await mgr.load();
    mgr.unlock();
    mgr.playBGM();
    target.dispatch('keydown');
    await flush();
    assert.equal(mgr.muted, false);
    assert.equal(mgr._master.gain.value, 1);
    assert.equal(mgr.toggleMute(), true);
    assert.equal(mgr._master.gain.value, 0, 'muted -> gain 0 instantly');
    assert.equal(mgr.toggleMute(), false);
    assert.equal(mgr._master.gain.value, 1, 'unmuted -> gain 1 instantly');
    // audio keeps playing while muted (BGM source not stopped)
    assert.ok(mgr._bgmSource && !mgr._bgmSource.stopped);
  });

  await test('setMuted before context still applies once created', async () => {
    const { mgr, target } = newManager();
    mgr.setMuted(true);
    await mgr.load(); // creates context
    mgr.unlock();
    target.dispatch('keydown');
    await flush();
    assert.equal(mgr._master.gain.value, 0, 'pre-set mute honored on ctx create');
  });

  await test('stopBGM stops the BGM source', async () => {
    const { mgr, target } = newManager();
    await mgr.load();
    mgr.unlock();
    mgr.playBGM();
    target.dispatch('keydown');
    await flush();
    const src = mgr._bgmSource;
    assert.ok(src);
    mgr.stopBGM();
    assert.equal(src.stopped, true);
    assert.equal(mgr._bgmSource, null);
  });

  console.log(`\nAll ${passed} audio tests passed.`);
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
