// Sing engine — source-filter (Klatt-style) formant synthesizer.
//
// Why it sounds like a voice and not a synth:
//  1. Excitation is a *glottal pulse* (glottal.js): band-limited, with the
//     ~12 dB/oct rolloff and spectral zero of real vocal folds. A sawtooth
//     rolls off at only 6 dB/oct, which is why it sounds buzzy/electronic.
//  2. The vocal tract is a *cascade* of four formant resonators (F1-F4)
//     with realistic bandwidths, driven by that pulse — the same structure
//     speech synthesizers use. Vowels differ by formant targets, not pitch.
//  3. Consonants are articulated: nasal murmurs (m/n), lateral/rhotic
//     loci (l/r/w/y), stop closures + bursts (p/t/k/b/d/g), fricative
//     noise (s/sh/f/h/v/z). The vowel glides out of the consonant's locus,
//     which is the consonant-to-vowel transition the ear listens for.
//  4. Pitch is continuous: legato portamento between syllables, vibrato
//     that fades in, slow intonation drift, and a tiny random jitter.
//  5. Breath noise, chest resonance and a lip-radiation tilt finish it.
//
// Everything is scheduled with absolute times on any BaseAudioContext, so
// live playback and offline WAV export are sample-identical. All sources
// get stop times; nothing leaks.

import { midiToFreq } from "./audio-math.js?v=20261210a";
import { glottalPeriodicWave } from "./glottal.js?v=20261210a";
import { applyFormantScale, onsetPlan, vowelFormants } from "./phonemes.js?v=20261210a";
import { noiseBurst, getNoiseBuffer } from "./noise.js?v=20261210a";

const SOURCE_GAIN = 0.42;
const FORMANT_GAINS_DB = [13, 10.5, 7.5, 4];
const LEVEL = 0.8;

const DEFAULTS = {
  env: { attack: 0.022, decay: 0.09, sustain: 0.82, release: 0.07 },
  vibrato: { rate: 5.2, depthCents: 18, delay: 0.14 },
  glide: 0.045,
  formantScale: 1.1,
  transpose: 12,
  openQuotient: 0.52,
  breathiness: 0.3,
  chestDb: 3,
  tiltHz: 4400,
};

function formantQ(formant) {
  return Math.max(1, Math.min(30, formant.freq / Math.max(30, formant.bw)));
}

// High notes need "formant tuning": if a vowel's F1 sits at or below the
// fundamental, the resonance can't be excited and the vowel turns into a
// hum (the classic soprano problem). Nudge the formants up above f0 while
// keeping them ordered — this is what real singers and speech synths do.
function tuneFormants(formants, f0) {
  const minF1 = Math.max(200, f0 * 1.2);
  const [f1, f2, f3, f4] = formants;
  const tuned1 = Math.max(f1.freq, minF1);
  const tuned2 = Math.max(f2.freq, tuned1 * 1.35);
  const tuned3 = Math.max(f3.freq, tuned2 * 1.25);
  const tuned4 = Math.max(f4.freq, tuned3 * 1.12);
  return [
    { ...f1, freq: tuned1 },
    { ...f2, freq: tuned2 },
    { ...f3, freq: tuned3 },
    { ...f4, freq: tuned4 },
  ];
}

/**
 * Build the vocal tract: 4 peaking resonators in series (formants), then a
 * chest low-shelf, a lip-radiation tilt and a rumble high-pass. Returns the
 * input node and the filter array so the caller can schedule formants.
 */
function buildTract(ctx, cfg) {
  const input = ctx.createGain();
  input.gain.value = SOURCE_GAIN;
  const filters = FORMANT_GAINS_DB.map((db) => {
    const f = ctx.createBiquadFilter();
    f.type = "peaking";
    f.gain.value = db;
    return f;
  });
  const chest = ctx.createBiquadFilter();
  chest.type = "lowshelf";
  chest.frequency.value = 320;
  chest.gain.value = cfg.chestDb ?? 0;
  const tilt = ctx.createBiquadFilter();
  tilt.type = "lowpass";
  tilt.frequency.value = cfg.tiltHz ?? 4800;
  tilt.Q.value = 0.6;
  const rumble = ctx.createBiquadFilter();
  rumble.type = "highpass";
  rumble.frequency.value = 110;

  const output = ctx.createGain();
  let node = input;
  for (const f of filters) {
    node.connect(f);
    node = f;
  }
  node.connect(chest);
  chest.connect(tilt);
  tilt.connect(rumble);
  rumble.connect(output);
  return { input, output, filters };
}

function scheduleFormants(filters, from, to, atSec, glideSec) {
  filters.forEach((filter, i) => {
    const target = to[i];
    const start = from?.[i] ?? target;
    const t = Math.max(0, glideSec);
    filter.frequency.setValueAtTime(start.freq, atSec);
    filter.Q.setValueAtTime(formantQ(start), atSec);
    if ((Math.abs(start.freq - target.freq) > 1 || Math.abs(start.bw - target.bw) > 1) && t > 0) {
      filter.frequency.exponentialRampToValueAtTime(target.freq, atSec + t);
      filter.Q.linearRampToValueAtTime(formantQ(target), atSec + t);
    }
  });
}

export function playSing(ctx, destination, startSec, durSec, noteEvent, voice) {
  const cfg = { ...DEFAULTS, ...(voice ?? {}) };
  const env = { ...DEFAULTS.env, ...(cfg.env ?? {}) };
  const vib = { ...DEFAULTS.vibrato, ...(cfg.vibrato ?? {}) };
  const unit = noteEvent.unit ?? {};

  const isLetterConsonant = unit.kind === "letter" && unit.isVowel === false;
  const vowelKey = isLetterConsonant ? "uh" : (unit.vowel ?? "a");
  const scale = cfg.formantScale ?? 1.1;
  const baseMidi = (noteEvent.midi ?? 60) + (cfg.transpose ?? 0);
  const baseFreq = midiToFreq(baseMidi);
  const targetFormants = tuneFormants(vowelFormants(vowelKey, scale), baseFreq);
  const prevFormants = !isLetterConsonant && noteEvent.prevVowel
    ? tuneFormants(vowelFormants(noteEvent.prevVowel, scale), baseFreq)
    : null;

  const articulation = unit.kind === "letter" ? null : onsetPlan(unit.onset);

  const dur = Math.max(0.05, durSec);
  const noteEnd = startSec + dur;
  // Consonant artifacts take a slice from the front of the note rather than
  // delaying it, so the rhythm never drifts.
  const maxLead = articulation?.kind === "stop" ? 0.055 : 0.07;
  const leadSec = articulation ? Math.min(maxLead, Math.max(0.02, dur * 0.32)) : 0;
  const vowelStart = startSec + leadSec;

  // --- Excitation: glottal pulse ------------------------------------------
  const osc = ctx.createOscillator();
  osc.setPeriodicWave(glottalPeriodicWave(ctx, { openQuotient: cfg.openQuotient ?? 0.52 }));

  const prevFreq = noteEvent.prevMidi != null
    ? midiToFreq(noteEvent.prevMidi + (cfg.transpose ?? 0))
    : null;

  // Roughness: a small random pitch offset per note (also ages the voice).
  const jitterCents = (cfg.jitterCents ?? 0) > 0
    ? (Math.random() * 2 - 1) * cfg.jitterCents
    : 0;
  osc.detune.setValueAtTime(jitterCents, startSec);

  const glideSec = Math.max(0.008, cfg.glide ?? 0.045);
  if (prevFreq && Math.abs(prevFreq / baseFreq - 1) < 2) {
    // Legato portamento: slide from the previous syllable's pitch.
    osc.frequency.setValueAtTime(prevFreq, startSec);
    osc.frequency.exponentialRampToValueAtTime(baseFreq, startSec + Math.min(glideSec, dur * 0.5));
  } else {
    // Fresh onset: start slightly flat and scoop up (the "wobbly-cute" feel).
    osc.frequency.setValueAtTime(baseFreq * 0.94, startSec);
    osc.frequency.exponentialRampToValueAtTime(baseFreq, startSec + Math.min(glideSec * 1.4, dur * 0.6));
  }

  // --- Vibrato and drift ---------------------------------------------------
  const lfoGain = ctx.createGain();
  lfoGain.gain.setValueAtTime(0, startSec);
  const delay = Math.max(0, vib.delay ?? 0.14);
  lfoGain.gain.setValueAtTime(0, startSec + delay);
  lfoGain.gain.linearRampToValueAtTime(vib.depthCents ?? 0, startSec + delay + 0.18);
  lfoGain.connect(osc.detune);
  const lfo = ctx.createOscillator();
  lfo.type = "sine";
  lfo.frequency.setValueAtTime(vib.rate ?? 5.2, startSec);
  lfo.connect(lfoGain);
  lfo.start(startSec);

  // Slow intonation drift (singers never hold a perfectly flat pitch).
  const driftGain = ctx.createGain();
  driftGain.gain.value = 6;
  driftGain.connect(osc.detune);
  const drift = ctx.createOscillator();
  drift.type = "sine";
  drift.frequency.setValueAtTime(0.5 + Math.random() * 0.4, startSec);
  drift.connect(driftGain);
  drift.start(startSec);

  // --- Vocal tract ---------------------------------------------------------
  const tract = buildTract(ctx, cfg);

  const noteGain = ctx.createGain();
  tract.output.connect(noteGain);
  noteGain.connect(destination);

  const peak = Math.max(0.001, Math.min(1.2, noteEvent.velocity ?? 0.9)) * LEVEL;
  const attack = Math.max(0.006, env.attack ?? 0.022);
  const decay = Math.max(0.01, env.decay ?? 0.09);
  const sustain = Math.min(1, Math.max(0.05, env.sustain ?? 0.82));
  const release = Math.max(0.01, env.release ?? 0.07);
  const attackEnd = vowelStart + attack;
  const decayEnd = Math.min(attackEnd + decay, Math.max(attackEnd, noteEnd - release));
  const releaseStart = Math.max(decayEnd, noteEnd - release);

  noteGain.gain.setValueAtTime(0.0001, startSec);
  if (articulation && !articulation.voiced) {
    // Unvoiced onset: keep the tract quiet until the vowel begins.
    noteGain.gain.setValueAtTime(0.0001, vowelStart);
  } else if (articulation?.voiced) {
    // Voiced consonant: a softer murmur leading into the vowel.
    noteGain.gain.linearRampToValueAtTime(peak * 0.28, Math.min(vowelStart, startSec + 0.02));
  }
  noteGain.gain.linearRampToValueAtTime(peak, attackEnd);
  noteGain.gain.linearRampToValueAtTime(peak * sustain, decayEnd);
  // Human notes swell and relax rather than sitting flat.
  const swellAt = decayEnd + (releaseStart - decayEnd) * 0.45;
  noteGain.gain.linearRampToValueAtTime(peak * sustain * 1.06, swellAt);
  noteGain.gain.linearRampToValueAtTime(peak * sustain * 0.94, releaseStart);
  noteGain.gain.linearRampToValueAtTime(0.0001, noteEnd + release);

  // --- Formant trajectory --------------------------------------------------
  const from =
    (articulation ? tuneFormants(applyFormantScale(articulation.locus, scale), baseFreq) : null) ??
    prevFormants ?? // or out of the previous vowel
    null;
  if (articulation && !articulation.voiced) {
    // No sound during the consonant, so place the formants at the locus and
    // move them into the vowel exactly as voicing starts.
    scheduleFormants(tract.filters, from, targetFormants, vowelStart, Math.max(0.02, cfg.glide ?? 0.045));
  } else if (from) {
    scheduleFormants(tract.filters, from, targetFormants, startSec, Math.max(0.02, cfg.glide ?? 0.045));
  } else {
    scheduleFormants(tract.filters, null, targetFormants, startSec, 0);
  }

  osc.connect(tract.input);
  osc.start(startSec);
  osc.stop(noteEnd + release + 0.05);
  lfo.stop(noteEnd + release + 0.05);
  drift.stop(noteEnd + release + 0.05);

  // --- Breath --------------------------------------------------------------
  const breathiness = Math.max(0, cfg.breathiness ?? 0.3);
  if (breathiness > 0) {
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(2200, vowelStart);
    bp.Q.value = 0.8;
    const g = ctx.createGain();
    const breathPeak = 0.014 * breathiness;
    g.gain.setValueAtTime(0.0001, startSec);
    g.gain.linearRampToValueAtTime(breathPeak, attackEnd);
    g.gain.linearRampToValueAtTime(breathPeak * 0.6, releaseStart);
    g.gain.linearRampToValueAtTime(0.0001, noteEnd + release);
    src.connect(bp);
    bp.connect(g);
    g.connect(destination);
    src.start(startSec, Math.random() * 0.4);
    src.stop(noteEnd + release + 0.05);
  }

  // --- Consonant articulation ----------------------------------------------
  if (articulation?.noise) {
    const n = articulation.noise;
    const noiseAt = articulation.kind === "stop"
      ? startSec + Math.min(articulation.closureSec ?? 0.025, leadSec * 0.6)
      : startSec;
    noiseBurst(ctx, destination, noiseAt, n.durSec, {
      type: n.type,
      freq: n.freq,
      peak: n.gain,
    });
    // Voiced stops/fricatives get a low-frequency buzz under the noise.
    if (articulation.voiced) {
      const buzz = ctx.createOscillator();
      buzz.setPeriodicWave(glottalPeriodicWave(ctx, { openQuotient: 0.6 }));
      buzz.frequency.setValueAtTime(baseFreq * 0.9, startSec);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0001, startSec);
      bg.gain.linearRampToValueAtTime(peak * 0.18, Math.min(startSec + 0.015, vowelStart));
      bg.gain.linearRampToValueAtTime(0.0001, vowelStart);
      buzz.connect(bg);
      bg.connect(destination);
      buzz.start(startSec);
      buzz.stop(vowelStart + 0.02);
    }
  }
}
