import test from 'node:test';
import assert from 'node:assert/strict';
import { planMix, equalPowerGains } from '../lib/mix-planner.mjs';
import { analyzeAudio } from '../lib/audio-analysis.mjs';

const current = { duration: 120, bpm: 120, beatOffset: .12, confidence: .93 };
const next = { duration: 100, bpm: 128, beatOffset: .31, confidence: .91 };
const near = (actual, expected, epsilon = 1e-8) => assert.ok(Math.abs(actual - expected) < epsilon, `${actual} should be near ${expected}`);
const onGrid = (position, track) => near((position - track.beatOffset) / (60 / track.bpm), Math.round((position - track.beatOffset) / (60 / track.bpm)));

test('percentage overlap starts at 90% of the whole file without tempo or phase adjustment', () => {
  for (const duration of [32, 180, 300, 720]) {
    const position = duration * .25;
    const plan = planMix({ current: { ...current, duration }, next, currentPosition: position, now: 5, overlapRatio: .1 });
    near(plan.outgoingPosition, duration * .9);
    near(plan.startTime, 5 + duration * .65);
    near(plan.endTime, 5 + duration * .75);
    near(plan.fadeDuration, duration * .1);
    assert.equal(plan.mode, 'crossfade'); assert.equal(plan.reason, 'percentage-overlap');
    assert.equal(plan.rate, 1); assert.equal(plan.offset, 0); assert.equal(plan.beatPeriod, null);
  }
});

test('percentage overlap retains the outgoing tail when the next file is short or prepared late', () => {
  const short = planMix({ current, next: { ...next, duration: 2 }, currentPosition: 80, now: 7, overlapRatio: .1 });
  assert.equal(short.reason, 'incoming-short');
  near(short.requestedFadeDuration, 12); near(short.fadeDuration, 2);
  near(short.outgoingPosition, 118); near(short.endTime, 47);
  const late = planMix({ current, next, currentPosition: 117, now: 7, overlapRatio: .1 });
  assert.equal(late.reason, 'late-start');
  near(late.startTime, 7); near(late.fadeDuration, 3); near(late.endTime, 10);
  near(late.rate, 1); near(late.offset, 0);
  for (const overlapRatio of [-.1, 1.1, NaN, Infinity]) {
    assert.throws(() => planMix({ current, next, currentPosition: 0, overlapRatio }), /ratio/);
  }
});

test('aligns both sources despite different BPM and beat phase', () => {
  const plan = planMix({ current, next, currentPosition: 90, now: 40, fadeDuration: 8 });
  assert.equal(plan.mode, 'beatmatched');
  near(plan.rate, 120 / 128);
  near(plan.offset, .31);
  near(plan.startTime, 40 + plan.delay);
  near(plan.outgoingPosition, 90 + plan.delay);
  assert.ok(plan.startTime >= 40 && plan.fadeDuration >= 2 * plan.beatPeriod);
  assert.ok(plan.endTime <= 40 + 30);
  assert.ok(plan.offset + plan.fadeDuration * plan.rate <= next.duration);
  for (let beat = 0; beat <= 2; beat++) {
    onGrid(plan.outgoingPosition + beat * plan.beatPeriod, current);
    onGrid(plan.offset + beat * plan.beatPeriod * plan.rate, next);
  }
});

test('uses effective outgoing tempo when the current source is already rate-adjusted', () => {
  const currentRate = 1.1;
  const plan = planMix({ current, next, currentPosition: 90, now: 9, currentRate });
  assert.equal(plan.mode, 'beatmatched');
  near(plan.rate * next.bpm, currentRate * current.bpm);
  near(plan.outgoingPosition, 90 + plan.delay * currentRate);
  onGrid(plan.outgoingPosition, current);
  onGrid(plan.outgoingPosition + plan.beatPeriod * currentRate, current);
  assert.ok(plan.endTime <= 9 + 30 / currentRate + 1e-8);
});

test('uncertain grids and incompatible tempos explicitly use unsynced crossfades', () => {
  for (const changed of [{ ...next, confidence: .2 }, { ...next, bpm: null }, { ...next, bpm: 70 }]) {
    const plan = planMix({ current, next: changed, currentPosition: 90, now: 40 });
    assert.equal(plan.mode, 'crossfade');
    assert.equal(plan.beatPeriod, null);
    assert.equal(plan.rate, 1);
    assert.equal(plan.offset, 0);
    near(plan.startTime, 62);
    near(plan.endTime, 70);
    near(plan.fadeDuration, 8);
  }
});

test('short remaining audio never schedules past either source or labels one beat as sync', () => {
  const plan = planMix({ current, next, currentPosition: 119.4, now: 7 });
  assert.equal(plan.mode, 'crossfade');
  near(plan.startTime, 7);
  near(plan.fadeDuration, .6);
  near(plan.endTime, 7.6);
  const tinyNext = planMix({ current, next: { ...next, duration: .8 }, currentPosition: 90, now: 0 });
  assert.equal(tinyNext.mode, 'crossfade');
  near(tinyNext.fadeDuration, .8);
  assert.ok(tinyNext.endTime <= 30);
});

test('an awkward late beat falls back instead of making an insufficient synchronized overlap', () => {
  const plan = planMix({ current: { duration: 5, bpm: 60, beatOffset: .99, confidence: .9 }, next: { duration: 20, bpm: 60, beatOffset: .1, confidence: .9 }, currentPosition: 3, now: 2, fadeDuration: 2 });
  assert.equal(plan.mode, 'crossfade');
  assert.equal(plan.reason, 'not-enough-aligned-beats');
  near(plan.fadeDuration, 2);
  near(plan.startTime, 2);
});

test('ended tracks and zero-fade settings produce concrete nonnegative cut schedules', () => {
  const ended = planMix({ current, next, currentPosition: 121, now: 7 });
  assert.equal(ended.mode, 'cut');
  near(ended.startTime, 7); near(ended.endTime, 7); near(ended.outgoingPosition, 120);
  const cut = planMix({ current, next, currentPosition: 90, now: 7, fadeDuration: 0 });
  assert.equal(cut.mode, 'cut');
  near(cut.startTime, 37); near(cut.endTime, 37);
  assert.throws(() => planMix({ current, next, currentPosition: 0, currentRate: 0 }), /valid/);
  assert.throws(() => planMix({ current, next, currentPosition: 0, fadeDuration: -1 }), /settings/);
});

test('equal-power fades have silent endpoints, continuous direction, and unit summed power', () => {
  assert.deepEqual(equalPowerGains(0), { outgoing: 1, incoming: 0 });
  assert.deepEqual(equalPowerGains(1), { outgoing: 0, incoming: 1 });
  assert.deepEqual(equalPowerGains(-1), { outgoing: 1, incoming: 0 });
  assert.deepEqual(equalPowerGains(2), { outgoing: 0, incoming: 1 });
  let previous = equalPowerGains(0);
  for (let step = 1; step <= 100; step++) {
    const gains = equalPowerGains(step / 100);
    near(gains.outgoing ** 2 + gains.incoming ** 2, 1);
    assert.ok(gains.outgoing <= previous.outgoing && gains.incoming >= previous.incoming);
    previous = gains;
  }
  assert.throws(() => equalPowerGains(NaN), /finite/);
});

function measuredTrack(bpm, phase, quiet = null) {
  const sampleRate = 8000, duration = 180;
  const samples = new Float32Array(duration * sampleRate);
  for (let beat = phase; beat < duration; beat += 60 / bpm) {
    const amplitude = quiet && beat >= quiet[0] && beat < quiet[1] ? .04 : .7;
    const start = Math.round(beat * sampleRate);
    for (let index = 0; index < .04 * sampleRate && start + index < samples.length; index++) {
      const time = index / sampleRate;
      samples[start + index] = amplitude * Math.exp(-time * 100) * Math.sin(2 * Math.PI * 880 * time);
    }
  }
  return analyzeAudio({ channels: [samples], sampleRate });
}

test('different measured BPMs overlap about a minute before the end and stay aligned throughout', () => {
  const outgoing = measuredTrack(120, .12, [121, 122]);
  const incoming = measuredTrack(132, .31);
  const plan = planMix({ current: outgoing, next: incoming, currentPosition: 30, now: 4, fadeDuration: 60 });
  assert.equal(plan.mode, 'beatmatched');
  assert.equal(plan.cue.kind, 'quiet-beat');
  assert.ok(plan.cue.energyRatio < .2);
  assert.ok(plan.outgoingPosition >= 120 && plan.outgoingPosition <= 122);
  assert.ok(plan.outgoingPosition >= 121 && plan.outgoingPosition < 122, 'Use the measured quieter passage');
  assert.ok(plan.fadeDuration >= 57 && plan.fadeDuration <= 60);
  assert.ok(Math.abs(plan.rate - 120 / 132) < .001);
  for (let beat = 0; beat * plan.beatPeriod <= plan.fadeDuration; beat++) {
    onGrid(plan.outgoingPosition + beat * plan.beatPeriod, outgoing);
    onGrid(plan.offset + beat * plan.beatPeriod * plan.rate, incoming);
  }
  assert.ok(plan.endTime <= 4 + 150);
  assert.ok(plan.offset + plan.fadeDuration * plan.rate <= incoming.duration);
});

test('quiet regions outside the two-second window do not shift the requested one-minute boundary', () => {
  const outgoing = measuredTrack(120, .12, [130, 138]);
  const incoming = measuredTrack(132, .31);
  const plan = planMix({ current: outgoing, next: incoming, currentPosition: 0, fadeDuration: 60 });
  assert.equal(plan.cue.kind, 'beat');
  assert.ok(plan.outgoingPosition >= 120 && plan.outgoingPosition < 121);
  assert.ok(plan.fadeDuration > 59);
  const exact = planMix({ current: outgoing, next: incoming, currentPosition: 0, overlapRatio: .1 });
  near(exact.outgoingPosition, 162); near(exact.fadeDuration, 18);
});

test('one-minute request remains safe for short sources, late preparation and unusable energy', () => {
  for (const pair of [
    { a: { ...current, duration: 12 }, b: { ...next, duration: 9 }, position: 0 },
    { a: current, b: next, position: 117 },
    { a: { ...current, energyEnvelope: { step: .1, values: new Float32Array(1200).fill(NaN) } }, b: next, position: 0 },
  ]) {
    const plan = planMix({ current: pair.a, next: pair.b, currentPosition: pair.position, fadeDuration: 60 });
    assert.ok(plan.delay >= 0 && plan.fadeDuration >= 0);
    assert.ok(plan.endTime <= pair.a.duration - pair.position + 1e-8);
    assert.ok(plan.offset + plan.fadeDuration * plan.rate <= pair.b.duration + 1e-8);
  }
});
