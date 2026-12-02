const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const positive = value => Number.isFinite(value) && value > 0;

function localEnergy(track, time) {
  const envelope = track.energyEnvelope;
  if (!envelope || !positive(envelope.step) || envelope.step > 1 || !envelope.values?.length) return null;
  const first = Math.max(0, Math.floor((time - .18) / envelope.step));
  const last = Math.min(envelope.values.length - 1, Math.floor((time + .18) / envelope.step));
  if (last < first) return null;
  let energy = 0;
  for (let index = first; index <= last; index++) {
    const value = envelope.values[index];
    if (!Number.isFinite(value) || value < 0) return null;
    energy += value ** 2;
  }
  return Math.sqrt(energy / (last - first + 1));
}

// Search only the next two seconds, so a quiet break elsewhere in a song cannot
// move a one-minute transition far away from the user's requested boundary.
// A reliable beat grid constrains every candidate to an actual estimated beat.
function transitionCue(track, target, latest, period = null) {
  const first = period ? track.beatOffset + Math.max(0, Math.ceil((target - track.beatOffset) / period - 1e-9)) * period : target;
  const fallback = { kind: period ? 'beat' : 'timed', position: first, targetPosition: target };
  const baseline = localEnergy(track, first);
  if (baseline === null || baseline < 1e-6) return fallback;
  const end = Math.min(latest, target + 2), step = period || .1;
  let selected = first, level = baseline;
  for (let position = first + step; position <= end + 1e-9; position += step) {
    const candidate = localEnergy(track, position);
    // Require a meaningful dip, not ordinary numerical variation between beats.
    if (candidate !== null && candidate < baseline * .65 && candidate < level * .95) {
      selected = position; level = candidate;
    }
  }
  return selected === first ? fallback : { kind: period ? 'quiet-beat' : 'quiet-region', position: selected, targetPosition: target, energyRatio: level / baseline };
}

/** Equal-power gains for an overlap: progress 0 = outgoing, 1 = incoming. */
export function equalPowerGains(progress) {
  if (!Number.isFinite(progress)) throw new TypeError('Crossfade progress must be finite.');
  const fraction = clamp(progress, 0, 1);
  if (fraction === 0) return { outgoing: 1, incoming: 0 };
  if (fraction === 1) return { outgoing: 0, incoming: 1 };
  return { outgoing: Math.cos(fraction * Math.PI / 2), incoming: Math.sin(fraction * Math.PI / 2) };
}

/**
 * Plans decoded PCM sources, not YouTube players.
 * currentPosition / offset / outgoingPosition are source-file seconds.
 * now / startTime / endTime use the AudioContext clock; delay and fadeDuration
 * are wall-clock seconds. rate is the incoming source playbackRate.
 * beatmatched requires reliable grids, a bounded tempo adjustment, and at least
 * two beats of overlap. Otherwise the result explicitly says crossfade or cut.
 * overlapRatio selects a full-track percentage crossfade at the original
 * incoming speed, independently of beat detection. A short next file or late
 * preparation reduces the overlap rather than cutting off the outgoing tail.
 */
export function planMix({ current, next, currentPosition, now = 0, currentRate = 1, fadeDuration = 8, overlapRatio, minConfidence = .55, minRate = .85, maxRate = 1.18 } = {}) {
  if (!current || !next || !positive(current.duration) || !positive(next.duration)) throw new RangeError('Both tracks need a positive duration.');
  if (!Number.isFinite(currentPosition) || !Number.isFinite(now) || now < 0 || !positive(currentRate)) throw new RangeError('Playback position, clock and rate must be valid.');
  if (!Number.isFinite(fadeDuration) || fadeDuration < 0 || !positive(minRate) || !positive(maxRate) || minRate > 1 || maxRate < 1 || minRate > maxRate || !Number.isFinite(minConfidence) || minConfidence < 0 || minConfidence > 1) throw new RangeError('Invalid mix settings.');
  if (overlapRatio !== undefined && (!Number.isFinite(overlapRatio) || overlapRatio < 0 || overlapRatio > 1)) throw new RangeError('Overlap ratio must be between 0 and 1.');
  const position = clamp(currentPosition, 0, current.duration);
  const remaining = Math.max(0, (current.duration - position) / currentRate);
  const finish = (mode, reason, delay, offset, rate, overlap, beatPeriod = null) => {
    const startTime = now + Math.max(0, delay);
    return { mode, reason, startTime, delay: Math.max(0, delay), offset, rate, fadeDuration: overlap, endTime: startTime + overlap, outgoingPosition: clamp(position + delay * currentRate, 0, current.duration), beatPeriod };
  };
  const fallback = reason => {
    const overlap = Math.max(0, Math.min(fadeDuration, remaining, next.duration));
    const target = position + (remaining - overlap) * currentRate;
    // Fixed-percentage mode deliberately keeps its exact requested timing.
    const cue = overlapRatio === undefined && overlap > .5
      ? transitionCue(current, target, current.duration - Math.min(overlap, .5) * currentRate)
      : { kind: 'timed', position: target, targetPosition: target };
    const delay = Math.max(0, (cue.position - position) / currentRate);
    return { ...finish(overlap > 0 ? 'crossfade' : 'cut', reason, delay, 0, 1, Math.max(0, Math.min(overlap, remaining - delay))), cue };
  };
  if (overlapRatio !== undefined) {
    // Use the whole current file, not the remainder after a seek or promotion.
    fadeDuration = current.duration * overlapRatio / currentRate;
    const reason = !remaining ? 'outgoing-ended' : !fadeDuration ? 'zero-fade'
      : next.duration < Math.min(fadeDuration, remaining) ? 'incoming-short'
      : remaining < fadeDuration ? 'late-start' : 'percentage-overlap';
    return { ...fallback(reason), overlapRatio, requestedFadeDuration: fadeDuration };
  }
  if (!remaining || !fadeDuration) return fallback(!remaining ? 'outgoing-ended' : 'zero-fade');
  const reliable = track => positive(track.bpm) && track.bpm >= 60 && track.bpm <= 180 && Number.isFinite(track.beatOffset) && track.beatOffset >= 0 && track.beatOffset < track.duration && Number.isFinite(track.confidence) && track.confidence >= minConfidence;
  if (!reliable(current) || !reliable(next)) return fallback('uncertain-beat-grid');
  const rate = current.bpm * currentRate / next.bpm;
  if (rate < minRate || rate > maxRate) return fallback('tempo-ratio-out-of-range');
  const period = 60 / (current.bpm * currentRate);
  const incomingAvailable = (next.duration - next.beatOffset) / rate;
  const maximumOverlap = Math.min(fadeDuration, remaining, incomingAvailable);
  if (maximumOverlap + 1e-9 < period * 2) return fallback('not-enough-beats');

  // Start on the first outgoing beat at or after the desired overlap boundary.
  // Starting later shortens the fade rather than scheduling past the track end.
  const desiredPosition = position + Math.max(0, remaining - maximumOverlap) * currentRate;
  const sourcePeriod = 60 / current.bpm;
  const cue = transitionCue(current, desiredPosition, current.duration - 2 * sourcePeriod, sourcePeriod);
  const startPosition = cue.position;
  const delay = Math.max(0, (startPosition - position) / currentRate);
  const available = Math.min(remaining - delay, incomingAvailable, fadeDuration);
  const beats = Math.floor((available + 1e-9) / period);
  if (beats < 2 || delay > remaining) return fallback('not-enough-aligned-beats');
  const overlap = beats * period;
  return { ...finish('beatmatched', 'aligned-beats', delay, next.beatOffset, rate, overlap, period), cue };
}
