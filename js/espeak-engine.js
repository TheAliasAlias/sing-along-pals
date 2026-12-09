// eSpeak NG (WASM) front-end: real grapheme-to-phoneme and articulation.
//
// The engine is the Emscripten CLI build, vendored byte-for-byte in
// js/vendor/espeak/ (see COPYING — eSpeak NG is GPL-3.0-or-later).
// We use it the way it is meant to be used: give it text and a voice
// variant, get its own synthesized pronunciation back.
//
// Singing from it: a syllable is synthesized once at a pitch near the
// song's melody, split out of a batched utterance, then replayed at
// `targetFreq / measuredF0` for each note. That keeps eSpeak's real
// consonant/vowel articulation while our timeline controls pitch and time.
//
// Batching matters: one module instance per syllable costs ~165 ms; one
// call for ~10 syllables costs ~240 ms total.

import { midiToFreq } from "./audio-math.js?v=20261210a";

const VENDOR_BASE = new URL("./vendor/espeak/", import.meta.url).href;

// Per-variant pitch mapping (measured): F0 at -p 30, and the growth per
// -p step. Used to synthesize near the song's pitch and keep the playback
// rate close to 1 so vowels stay intelligible.
// Measured by harmonic spacing on a sustained /a/ (two -p points each), and
// clamped to the range the engine actually reaches: roughly 70-160 Hz for the
// male variants, 145-330 Hz for the female ones. Notes outside that range
// must be resampled, which shifts formants — so studio voices sing in a range
// eSpeak can produce natively.
const PITCH_MAP = {
  "en": { atP30: 71, growth: 1.0117 },
  "en+m3": { atP30: 72, growth: 1.0117 },
  "en+f3": { atP30: 142, growth: 1.0112 },
  "en+f5": { atP30: 145, growth: 1.0119 },
};

let factoryPromise = null;

function loadFactory() {
  if (!factoryPromise) {
    factoryPromise = import(`${VENDOR_BASE}espeak-ng.js`).then((m) => m.default);
  }
  return factoryPromise;
}

export function isEspeakSupported() {
  return typeof WebAssembly === "object" && typeof fetch === "function";
}

/** -p value that makes this variant sing near `targetHz`. */
export function pitchForFrequency(variant, targetHz) {
  const map = PITCH_MAP[variant] ?? PITCH_MAP["en+f3"];
  const steps = Math.log(Math.max(60, targetHz) / map.atP30) / Math.log(map.growth);
  return Math.round(Math.max(10, Math.min(99, 30 + steps)));
}

function decodeWav(bytes) {
  const view = new DataView(bytes.buffer ?? bytes);
  const sampleRate = view.getUint32(24, true);
  const dataLen = view.getUint32(40, true);
  const samples = new Float32Array(dataLen / 2);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = view.getInt16(44 + i * 2, true) / 32768;
  }
  return { samples, sampleRate };
}

/**
 * Split a batched utterance into one segment per requested syllable.
 * Peak-relative threshold with short-gap merging, which survives stop
 * closures ("ta") and fricative onsets ("sa") without over-splitting.
 */
export function segmentSamples(samples, sampleRate, { threshold = 0.03, minDurSec = 0.06, mergeGapSec = 0.06 } = {}) {
  const frame = Math.max(1, Math.round(sampleRate * 0.01));
  const rms = [];
  let peak = 0;
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let sum = 0;
    for (let j = i; j < i + frame; j++) sum += samples[j] * samples[j];
    const r = Math.sqrt(sum / frame);
    rms.push(r);
    if (r > peak) peak = r;
  }
  const voiced = rms.map((r) => r > peak * threshold);
  const raw = [];
  let start = -1;
  for (let i = 0; i <= voiced.length; i++) {
    if (i < voiced.length && voiced[i]) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      raw.push([start, i]);
      start = -1;
    }
  }
  const merged = [];
  for (const [s, e] of raw) {
    const last = merged[merged.length - 1];
    if (last && (s - last[1]) * 0.01 < mergeGapSec) last[1] = e;
    else merged.push([s, e]);
  }
  return merged
    .filter(([s, e]) => (e - s) * 0.01 >= minDurSec)
    .map(([s, e]) => ({ start: s * frame, end: e * frame }));
}

/**
 * Fundamental frequency by normalized autocorrelation, preferring the
 * shortest lag that is nearly as good as the best (avoids octave errors).
 */
export function estimateF0(samples, sampleRate, { minHz = 70, maxHz = 500 } = {}) {
  const minLag = Math.max(2, Math.ceil(sampleRate / maxHz));
  const maxLag = Math.min(Math.floor(sampleRate / minHz), samples.length - 2);
  if (maxLag <= minLag) return 0;
  const n = Math.min(samples.length - maxLag, Math.floor(sampleRate * 0.12));
  if (n < 32) return 0;
  const corr = (lag) => {
    let num = 0;
    let d1 = 0;
    let d2 = 0;
    for (let i = 0; i < n; i++) {
      const a = samples[i];
      const b = samples[i + lag];
      num += a * b;
      d1 += a * a;
      d2 += b * b;
    }
    return num / Math.sqrt(d1 * d2 || 1);
  };
  let bestLag = 0;
  let best = 0;
  for (let lag = minLag; lag < maxLag; lag++) {
    const r = corr(lag);
    if (r > best) {
      best = r;
      bestLag = lag;
    }
  }
  if (!bestLag || best < 0.35) return 0;
  for (let lag = minLag; lag < bestLag; lag++) {
    if (corr(lag) > best * 0.92) return sampleRate / lag;
  }
  return sampleRate / bestLag;
}

// Module-level cache: `variant|pitch|speed|text` -> { samples, sampleRate, f0 }.
const sampleCache = new Map();

function cacheKey(variant, pitch, speed, text) {
  return `${variant}|${pitch}|${speed}|${text}`;
}

/**
 * Synthesize a batch of syllables in one engine call and split them.
 * Returns [{ samples, sampleRate, f0 }] in the same order as `texts`.
 */
export async function synthesizeBatch(texts, { variant = "en+f3", pitch = 85, speed = 150, gap = 15 } = {}) {
  const clean = texts.map((t) => (String(t ?? "").trim() || "la"));
  if (clean.length === 0) return [];

  const cached = clean.map((t) => sampleCache.get(cacheKey(variant, pitch, speed, t)));
  if (cached.every(Boolean)) return cached;

  const factory = await loadFactory();
  const text = `${clean.join(", ")}.`;
  let mod;
  try {
    mod = await factory({
      arguments: [
        "-v", variant,
        "-p", String(pitch),
        "-P", "0", // flat intonation: we supply the melody
        "-s", String(speed),
        "-g", String(gap),
        "-k", "0",
        "-w", "/out.wav",
        "--", text,
      ],
      locateFile: (path) => `${VENDOR_BASE}${path}`,
      print: () => {},
      printErr: () => {},
    });
  } catch (err) {
    throw new Error(`The speech engine failed to start (${err?.message ?? err}).`);
  }

  let wav;
  try {
    wav = mod.FS.readFile("/out.wav");
  } catch {
    throw new Error("The speech engine returned no audio.");
  }
  const { samples, sampleRate } = decodeWav(wav);
  const segments = segmentSamples(samples, sampleRate);
  if (segments.length !== clean.length) {
    throw new Error(`Couldn't split the synthesized phrase (${segments.length} of ${clean.length}).`);
  }
  const out = segments.map(({ start, end }) => {
    const slice = samples.slice(start, end);
    return { samples: slice, sampleRate, f0: estimateF0(slice, sampleRate) };
  });
  clean.forEach((t, i) => sampleCache.set(cacheKey(variant, pitch, speed, t), out[i]));
  return out;
}

/**
 * Build a bank for a song: one entry per unique syllable per studio voice.
 * onProgress(0..1) is called between batches.
 */
/** The -p value used to synthesize a given note for this voice. */
export function speakPitchFor(event, voice) {
  const config = voice?.espeak ?? {};
  if (config.pitch != null) return config.pitch;
  const variant = config.variant ?? "en+f3";
  const hz = midiToFreq((event.midi ?? 60) + (voice?.transpose ?? 0));
  return pitchForFrequency(variant, hz);
}

/**
 * Build a bank for a song. Notes are grouped by synthesis pitch so each
 * syllable is rendered by eSpeak at (very nearly) the pitch it will be sung
 * at — playback then needs almost no resampling, which is what preserves the
 * formants and keeps vowels intelligible.
 */
export async function prepareSpeakBank({ vocalEvents, voicesById, onProgress = null }) {
  const bank = new Map();
  const groups = new Map(); // `${voiceId}|${pitch}` -> { voiceId, voice, pitch, texts:Set }
  for (const event of vocalEvents) {
    const voice = voicesById.get(event.voiceId);
    if (!voice || voice.engine !== "speak") continue;
    const text = String(event.unit?.text ?? "").trim();
    if (!text) continue;
    const pitch = speakPitchFor(event, voice);
    const key = `${event.voiceId}|${pitch}`;
    if (!groups.has(key)) {
      groups.set(key, { voiceId: event.voiceId, voice, pitch, texts: new Set() });
    }
    groups.get(key).texts.add(text);
  }

  const totalTexts = [...groups.values()].reduce((n, g) => n + g.texts.size, 0);
  if (totalTexts === 0) return bank;

  let done = 0;
  for (const { voiceId, voice, pitch, texts } of groups.values()) {
    const config = voice.espeak ?? {};
    const variant = config.variant ?? "en+f3";
    const speed = config.speed ?? 150;
    const list = [...texts];
    const BATCH = 8;
    for (let i = 0; i < list.length; i += BATCH) {
      const chunk = list.slice(i, i + BATCH);
      const results = await synthesizeBatch(chunk, { variant, pitch, speed });
      chunk.forEach((text, j) => bank.set(`${voiceId}|${pitch}|${text}`, results[j]));
      done += chunk.length;
      onProgress?.(Math.min(1, done / totalTexts));
    }
  }
  return bank;
}

// Whole-line speech cache/keys are separate from syllable samples.
const speechCache = new Map();

/**
 * Speak mode: synthesize each lyric line as one utterance with the engine's
 * own prosody (intonation on), which is how the reference generator sounds.
 */
export async function prepareSpeechBank({ lines, voicesById, onProgress = null }) {
  const bank = new Map();
  const jobs = [];
  for (const [voiceId, voice] of voicesById) {
    if (!voice || voice.engine !== "speak") continue;
    const config = voice.espeak ?? {};
    const variant = config.variant ?? "en+f3";
    const speed = config.speed ?? 150;
    const pitch = config.speechPitch ?? 60;
    lines.forEach((line, lineIndex) => {
      const text = String(line.text ?? "").trim();
      if (!text) return;
      jobs.push({ voiceId, variant, speed, pitch, text, lineIndex });
    });
  }
  if (jobs.length === 0) return bank;

  const factory = await loadFactory();
  let done = 0;
  for (const job of jobs) {
    const key = `${job.variant}|${job.speed}|${job.pitch}|line:${job.text}`;
    let sample = speechCache.get(key);
    if (!sample) {
      const mod = await factory({
        arguments: [
          "-v", job.variant,
          "-p", String(job.pitch),
          "-P", "50", // natural intonation
          "-s", String(job.speed),
          "-k", "0",
          "-w", "/out.wav",
          "--", job.text,
        ],
        locateFile: (path) => `${VENDOR_BASE}${path}`,
        print: () => {},
        printErr: () => {},
      });
      let wav;
      try {
        wav = mod.FS.readFile("/out.wav");
      } catch {
        throw new Error("The speech engine returned no audio.");
      }
      const { samples, sampleRate } = decodeWav(wav);
      sample = { samples, sampleRate, f0: estimateF0(samples, sampleRate) };
      speechCache.set(key, sample);
    }
    bank.set(`${job.voiceId}|line:${job.lineIndex}`, sample);
    done += 1;
    onProgress?.(Math.min(1, done / jobs.length));
  }
  return bank;
}

export function lookupSpeechSample(bank, voiceId, lineIndex) {
  return bank?.get(`${voiceId}|line:${lineIndex}`);
}

/** Raw samples for a note, or undefined. */
export function lookupSample(bank, voiceId, pitch, text) {
  return bank?.get(`${voiceId}|${pitch}|${String(text ?? "").trim()}`);
}
