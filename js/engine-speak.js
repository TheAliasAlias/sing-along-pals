// "Speak" engine — sings eSpeak NG syllables.
//
// The bank holds decoded samples (Float32 + sample rate + measured F0) from
// espeak-engine.js. Here we turn a sample into an AudioBuffer in the target
// context and replay it at the note's pitch. Because the sample already
// contains real consonants and vowel transitions, articulation comes from
// eSpeak; our timeline only chooses pitch and duration.

import { midiToFreq } from "./audio-math.js?v=20261210a";

// One AudioBuffer per (context, sample) — building a buffer per note would
// be wasteful, and contexts can't share buffers.
const bufferCache = new WeakMap();

function bufferFor(ctx, sample) {
  let perContext = bufferCache.get(ctx);
  if (!perContext) {
    perContext = new WeakMap();
    bufferCache.set(ctx, perContext);
  }
  let buffer = perContext.get(sample);
  if (!buffer) {
    buffer = ctx.createBuffer(1, Math.max(1, sample.samples.length), sample.sampleRate);
    buffer.copyToChannel(sample.samples, 0);
    perContext.set(sample, buffer);
  }
  return buffer;
}

/** Play one sung syllable. Returns false when it had to be skipped. */
export function playSpeak(ctx, destination, startSec, durSec, noteEvent, voice, sample) {
  if (!sample || !sample.samples?.length) return false;

  const buffer = bufferFor(ctx, sample);
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const transpose = voice?.transpose ?? 0;
  const targetFreq = midiToFreq((noteEvent.midi ?? 60) + transpose);
  const baseFreq = sample.f0 > 0 ? sample.f0 : targetFreq;
  // Keep the shift moderate: big ratios turn vowels into chirps.
  const rate = Math.max(0.5, Math.min(2.4, targetFreq / baseFreq));
  source.playbackRate.value = rate;

  const naturalDur = (sample.samples.length / sample.sampleRate) / rate;
  const holdSec = Math.max(0.06, Math.min(durSec + 0.05, naturalDur));

  const gain = ctx.createGain();
  const peak = Math.max(0.001, Math.min(1.1, noteEvent.velocity ?? 0.9)) * 0.9;
  const attack = 0.008;
  const release = Math.min(0.06, holdSec * 0.3);
  gain.gain.setValueAtTime(0.0001, startSec);
  gain.gain.linearRampToValueAtTime(peak, startSec + attack);
  gain.gain.setValueAtTime(peak, Math.max(startSec + attack, startSec + holdSec - release));
  gain.gain.linearRampToValueAtTime(0.0001, startSec + holdSec);

  source.connect(gain);
  gain.connect(destination);
  source.start(startSec);
  source.stop(startSec + holdSec + 0.02);
  return true;
}

/**
 * Play a whole spoken line at natural pitch. If the utterance is longer than
 * its slot we speed it up gently (up to 1.35x) so lines don't collide;
 * otherwise it simply finishes early.
 */
export function playSpeech(ctx, destination, startSec, durSec, noteEvent, voice, sample) {
  if (!sample || !sample.samples?.length) return false;
  const buffer = bufferFor(ctx, sample);
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const natural = sample.samples.length / sample.sampleRate;
  const slot = Math.max(0.5, durSec);
  const rate = Math.max(1, Math.min(1.35, natural / slot));
  source.playbackRate.value = rate;

  const holdSec = natural / rate;
  const gain = ctx.createGain();
  const peak = Math.max(0.001, Math.min(1.1, noteEvent.velocity ?? 1)) * 0.95;
  const fade = Math.min(0.03, holdSec * 0.2);
  gain.gain.setValueAtTime(0.0001, startSec);
  gain.gain.linearRampToValueAtTime(peak, startSec + 0.01);
  gain.gain.setValueAtTime(peak, Math.max(startSec + 0.01, startSec + holdSec - fade));
  gain.gain.linearRampToValueAtTime(0.0001, startSec + holdSec);

  source.connect(gain);
  gain.connect(destination);
  source.start(startSec);
  source.stop(startSec + holdSec + 0.02);
  return true;
}
