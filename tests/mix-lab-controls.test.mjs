import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createAudioMixEngine } from '../lib/audio-engine.mjs';
import { createFilePlaybackLifecycle } from '../lib/file-playback-lifecycle.mjs';
import { finishAccountDeletion } from '../lib/account-deletion-cleanup.mjs';

// Exercise the real page handlers and engine together. File decoding, browser
// drawing, and account UI are separate adapters; no production auth is changed.
const source = (await readFile(new URL('../mix-lab.mjs', import.meta.url), 'utf8'))
  .replace(/^import .*;\r?\n/gm, '');
const flush = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
class Parameter {
  value = 0;
  setValueAtTime(value) { this.value = value; }
  linearRampToValueAtTime(value) { this.value = value; }
  setValueCurveAtTime() {}
  cancelScheduledValues() {}
}
class AudioNode {
  connect() {}
  disconnect() {}
}
class AudioContextFake extends EventTarget {
  currentTime = 10; sampleRate = 48000; state = 'running'; sources = []; resumeGate = null;
  destination = new AudioNode();
  async resume() { if (this.resumeGate) await this.resumeGate.promise; this.state = 'running'; }
  createGain() { return Object.assign(new AudioNode(), { gain: new Parameter() }); }
  createBiquadFilter() { return Object.assign(new AudioNode(), { frequency: new Parameter(), Q: new Parameter() }); }
  createDelay() { return Object.assign(new AudioNode(), { delayTime: new Parameter() }); }
  createBufferSource() {
    const node = Object.assign(new AudioNode(), { playbackRate: new Parameter(), starts: [], stops: [],
      start(time, offset) { this.starts.push({ time, offset }); }, stop(time) { this.stops.push(time); } });
    this.sources.push(node); return node;
  }
}
function decoded(file, { id, title }) {
  const bpm = file.name.includes('126') ? 126 : 114, duration = 96;
  return { id, title, buffer: { duration, sampleRate: 48000, getChannelData: () => new Float32Array(1) },
    analysis: { duration, bpm, confidence: .95, beatOffset: .12, beatInterval: 60 / bpm, peaks: new Float32Array(4096).fill(.2) } };
}
async function setup({ load = async (file, options) => decoded(file, options) } = {}) {
  const nodes = new Map();
  let nextFrame, accountOptions, waveOptions, appleSuspends = 0;
  const canvasContext = new Proxy({}, { get: () => () => {} });
  function node(id) {
    if (!nodes.has(id)) nodes.set(id, {
      id, textContent: '', disabled: ['demo-play', 'preview-mix', 'pause', 'stop'].includes(id), files: [], value: '', open: false,
      width: 660, height: 200, children: [], events: new Map(), attributes: {}, style: { setProperty() {} },
      addEventListener(name, callback) { this.events.set(name, callback); },
      async emit(name, extra = {}) { return this.events.get(name)?.({ target: this, currentTarget: this, ...extra }); },
      click() { if (!this.disabled) return this.emit('click'); },
      setAttribute(name, value) { this.attributes[name] = value; },
      replaceChildren(...children) { this.children = children; },
      getContext() { return canvasContext; }, close() { this.open = false; }, showModal() { this.open = true; },
    });
    return nodes.get(id);
  }
  const document = { baseURI: 'https://scyl.test/mix-lab.html', body: {}, documentElement: {}, hidden: false,
    events: new Map(), getElementById: node, createElement: type => node(Symbol(type)),
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener(name, callback) { this.events.set(name, callback); } };
  const sandbox = {
    document, window: { AudioContext: AudioContextFake }, console, URL, File, Blob, AbortController, DOMException, crypto,
    createAudioMixEngine, finishAccountDeletion, loadAudioFile: load,
    createFilePlaybackLifecycle: options => createFilePlaybackLifecycle({ ...options, isHidden: () => document.hidden, isNativePlatform: () => false }),
    createWaveformTransport(options) { waveOptions = options; return { cancel() {}, isSeeking: () => false }; },
    WAVEFORM_VIEW_SECONDS: 20,
    mountAccount(options) { accountOptions = options; return { require: () => true, canUse: () => true }; },
    mountAppleMusicPanel() { return { activate() {}, suspend() { appleSuspends++; }, clear() {} }; },
    MutationObserver: class { observe() {} },
    getComputedStyle: () => ({ getPropertyValue: () => '#30312D' }),
    requestAnimationFrame(callback) { nextFrame = callback; }, addEventListener() {},
    fetch: async () => ({ ok: true, blob: async () => new Blob(['synthetic MP4 fixture']) }),
  };
  vm.runInNewContext(`${source}\nglobalThis.inspect = () => ({engine, context, tracks, fileQueue, busy, wantsPlayback, sourceMode});`, sandbox, { filename: 'mix-lab.mjs' });
  await flush();
  return {
    node, document, inspect: sandbox.inspect, frame() { nextFrame(); },
    async files(...files) { node('audio-files').files = files; await node('audio-files').emit('change'); },
    get waveOptions() { return waveOptions; }, get appleSuspends() { return appleSuspends; },
    lock() { accountOptions.onLock(); },
    cleanup() { sandbox.inspect().engine?.dispose(); },
  };
}
const file = name => new File(['audio'], name, { type: 'video/mp4' });

test('pause then preview updates real playback and all control labels; stop and replay remain usable', async () => {
  const h = await setup();
  await h.node('demo-load').click();
  assert.equal(h.inspect().engine.snapshot().state, 'playing');
  await h.node('pause').click();
  assert.equal(h.node('demo-play').textContent, '이 위치에서 재생');
  await h.node('preview-mix').click();
  assert.equal(h.inspect().engine.snapshot().state, 'playing');
  assert.equal(h.node('demo-play').textContent, '현재 곡 처음부터');
  assert.equal(h.node('pause').textContent, '일시정지');
  await h.node('stop').click();
  assert.equal(h.node('pause').disabled, true);
  assert.equal(h.node('demo-play').disabled, false);
  await h.node('demo-play').click();
  assert.equal(h.inspect().engine.snapshot().state, 'playing');
  assert.ok(h.inspect().engine.snapshot().plan.delay > 30, 'Replay starts the full current track, not another preview');
  assert.equal(h.inspect().engine.snapshot().decks[0].position, 0);
  h.cleanup();
});

test('one file gets a playable state without promising a two-track mix; cancelled selection preserves it', async () => {
  const h = await setup();
  await h.files(file('solo.mp4'));
  assert.equal(h.node('demo-play').textContent, '재생');
  assert.equal(h.node('pause').disabled, true);
  assert.equal(h.node('preview-mix').disabled, true);
  assert.match(h.node('engine-message').textContent, /한 곡이 준비/);
  await h.node('demo-play').click();
  const previous = h.inspect().engine;
  await h.files();
  assert.equal(h.inspect().engine, previous);
  assert.equal(previous.snapshot().state, 'playing');
  h.cleanup();
});

test('invalid files are removed, all-invalid selection clears controls, and the next demo recovers', async () => {
  const h = await setup({ load: async (entry, options) => {
    if (entry.name.startsWith('bad')) throw new Error('오디오를 읽지 못했습니다.');
    return decoded(entry, options);
  } });
  await h.files(file('bad-one.mp4'), file('good-126.mp4'));
  assert.equal(h.inspect().tracks.length, 1);
  assert.equal(h.node('file-queue').children.length, 1);
  await h.files(file('bad-one.mp4'), file('bad-two.mp4'));
  assert.equal(h.inspect().tracks.length, 0);
  assert.equal(h.node('file-queue').children.length, 0);
  assert.equal(h.node('demo-play').disabled, true);
  assert.equal(h.node('preview-mix').disabled, true);
  await h.node('demo-load').click();
  assert.equal(h.inspect().engine.snapshot().state, 'playing');
  h.cleanup();
});

test('replacing a loading selection rejects its late result without overwriting the new tracks', async () => {
  const pending = deferred();
  const h = await setup({ load: async (entry, options) => {
    if (entry.name === 'slow.mp4') await pending.promise;
    return decoded(entry, options);
  } });
  const old = h.files(file('slow.mp4'));
  await flush();
  await h.files(file('new-114.mp4'), file('new-126.mp4'));
  const currentEngine = h.inspect().engine;
  pending.resolve(); await old;
  assert.equal(h.inspect().engine, currentEngine);
  assert.deepEqual(Array.from(h.inspect().tracks, track => track.title), ['new-114', 'new-126']);
  assert.equal(h.inspect().busy, false);
  assert.equal(h.node('demo-play').disabled, false);
  h.cleanup();
});

test('stop and account lock invalidate a delayed preview resume without restarting sources', async () => {
  for (const action of ['stop', 'lock']) {
    const h = await setup(); await h.node('demo-load').click(); await h.node('pause').click();
    const { context, engine } = h.inspect();
    context.resumeGate = deferred();
    const request = h.node('preview-mix').click(); await flush();
    const count = context.sources.length;
    if (action === 'stop') await h.node('stop').click(); else h.lock();
    context.resumeGate.resolve(); await request;
    assert.notEqual(engine.snapshot().state, 'playing');
    assert.equal(context.sources.length, count);
    h.cleanup();
  }
});

test('queue advancement keeps the live source, final completion disables pause, and demo can reload', async () => {
  const h = await setup();
  await h.files(file('A-114.mp4'), file('B-126.mp4'), file('C-114.mp4'));
  await h.node('demo-play').click();
  let { context, engine } = h.inspect();
  const retained = context.sources[1];
  context.currentTime = engine.snapshot().plan.endTime + .02; h.frame(); await flush();
  assert.equal(h.inspect().tracks[0].title, 'B-126');
  assert.equal(h.inspect().tracks[1].title, 'C-114');
  assert.equal(retained.starts.length, 1);
  context.currentTime = engine.snapshot().plan.endTime + .02; h.frame(); await flush();
  assert.equal(h.inspect().tracks[0].title, 'C-114');
  context.currentTime += 200; h.frame();
  assert.equal(engine.snapshot().state, 'ended');
  assert.equal(h.node('pause').disabled, true);
  assert.equal(h.node('demo-play').textContent, '현재 곡 처음부터');
  await h.node('demo-play').click();
  assert.equal(engine.snapshot().state, 'playing');
  await h.node('demo-load').click();
  assert.equal(h.inspect().tracks.length, 2);
  assert.equal(h.node('demo-play').textContent, '현재 곡 처음부터');
  h.cleanup();
});

test('closing the Apple Music disclosure suspends its playback adapter', async () => {
  const h = await setup();
  const before = h.appleSuspends;
  h.node('apple-music-tools').open = true; await h.node('apple-music-tools').emit('toggle');
  assert.equal(h.appleSuspends, before);
  h.node('apple-music-tools').open = false; await h.node('apple-music-tools').emit('toggle');
  assert.equal(h.appleSuspends, before + 1);
  h.cleanup();
});
