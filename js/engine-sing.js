// Sing engine (DESIGN §7b): sustained vowel for the full note — sawtooth
// through 2 parallel formant bandpass filters, vibrato LFO fading in after
// a delay, pitch scoop at onset, breath noise. Tomodachi-style. Audio
// filters are allowed ("no filters" = no censorship, DESIGN §2 as
// confirmed). Accepts any BaseAudioContext; every node gets a stop time.
// Formants interpolate from the previous note's vowel over ~40 ms.

import { getNoiseBuffer } from "./noise.js";
import { midiToFreq } from "./engine-blip.js";

const DEFAULT_VOWELS = {
  a: [800, 1200],
  e: [400, 2000],
  i: [300, 2300],
  o: [500, 900],
  u: [350, 700],
};
const UH_FORMANTS = [450, 800]; // neutral vowel for letter-mode consonants

function formantsFor(voice, vowelKey, isConsonantLetter) {
  if (isConsonantLetter) return UH_FORMANTS;
  const table = voice?.vowels ?? DEFAULT_VOWELS;
  return table[vowelKey] ?? DEFAULT_VOWELS.a ?? UH_FORMANTS;
}

export function playSing(ctx, destination, startSec, durSec, noteEvent, voice) {
  const v = voice ?? {};
  const env = v.env ?? {};
  const attack = env.attack ?? 0.03;
  const decay = env.decay ?? 0.09;
  const sustain = Math.min(1, Math.max(0, env.sustain ?? 0.75));
  const release = env.release ?? 0.08;
  const glide = Math.max(0, v.glide ?? 0.03);
  const vibrato = v.vibrato ?? {};
  const formantScale = v.formantScale ?? 1;

  const unit = noteEvent.unit ?? {};
  const isConsonantLetter = unit.kind === "letter" && !unit.isVowel;
  const vowelKey = unit.vowel ?? "a";
  const formants = formantsFor(v, vowelKey, isConsonantLetter);
  const prevFormants = noteEvent.prevVowel
    ? formantsFor(v, noteEvent.prevVowel, false)
    : null;

  const dur = Math.max(0.05, durSec);
  const endSec = startSec + dur;

  const osc = ctx.createOscillator();
  osc.type = v.waveform ?? "sawtooth";
  const baseFreq = midiToFreq((noteEvent.midi ?? 60) + (v.transpose ?? 0));
  osc.frequency.setValueAtTime(baseFreq, startSec);

  // Pitch scoop: start slightly flat, glide into the note.
  if (glide > 0) {
    osc.detune.setValueAtTime(-45, startSec);
    osc.detune.linearRampToValueAtTime(0, startSec + glide);
  }

  // Vibrato: LFO into detune, depth fading in after `delay`.
  let lfo = null;
  if ((vibrato.depthCents ?? 0) > 0) {
    lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.setValueAtTime(vibrato.rate ?? 5.5, startSec);
    const lfoGain = ctx.createGain();
    const delay = vibrato.delay ?? 0.15;
    lfoGain.gain.setValueAtTime(0, startSec);
    if (delay > 0) lfoGain.gain.setValueAtTime(0, startSec + delay);
    lfoGain.gain.linearRampToValueAtTime(vibrato.depthCents, startSec + delay + 0.15);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.detune);
    lfo.start(startSec);
    lfo.stop(endSec + release + 0.05);
  }

  // Note gain: piecewise-linear ADSR that also works for very short notes.
  const noteGain = ctx.createGain();
  const peak = Math.max(0.001, Math.min(1, noteEvent.velocity ?? 0.9)) * 0.5;
  const tAttack = startSec + attack;
  const tDecayEnd = Math.min(tAttack + decay, Math.max(tAttack, endSec - release));
  const tRelease = Math.max(tDecayEnd, endSec - release);
  noteGain.gain.setValueAtTime(0.001, startSec);
  noteGain.gain.linearRampToValueAtTime(peak, tAttack);
  noteGain.gain.linearRampToValueAtTime(peak * sustain, tDecayEnd);
  if (tRelease > tDecayEnd) noteGain.gain.setValueAtTime(peak * sustain, tRelease);
  noteGain.gain.linearRampToValueAtTime(0.001, endSec + release);
  noteGain.gain.setValueAtTime(0.0001, endSec + release + 0.05);
  noteGain.connect(destination);

  // Detuned second oscillator for a fuller, choir-ish source.
  const osc2 = ctx.createOscillator();
  osc2.type = osc.type;
  osc2.frequency.setValueAtTime(baseFreq, startSec);
  if (glide > 0) {
    osc2.detune.setValueAtTime(-38, startSec);
    osc2.detune.linearRampToValueAtTime(7, startSec + glide);
  } else {
    osc2.detune.setValueAtTime(7, startSec);
  }
  // Dry buzz, quiet under the formants. (osc2 keeps a steady +7c offset —
  // chorus-like beating against the vibrato'd main oscillator.)
  const dry = ctx.createGain();
  dry.gain.value = 0.07;
  osc.connect(dry);
  osc2.connect(dry);
  dry.connect(noteGain);

  // Formant bands (F1, F2, plus a derived F3) with per-band gains. If
  // there is no previous vowel but the syllable starts with a consonant,
  // formants start at the neutral "uh" and shape into the vowel — the
  // consonant-to-vowel transition that makes it sound sung, not beeped.
  const onsetConsonant = unit.onset && !["a", "e", "i", "o", "u"].includes(unit.onset[0]);
  const startFormants = prevFormants ?? (onsetConsonant ? UH_FORMANTS : null);
  const allFormants = [...formants, Math.min(3400, formants[1] * 1.35)];
  const allStart = startFormants ? [...startFormants, Math.min(3400, startFormants[1] * 1.35)] : null;
  const bandLevels = [1, 0.6, 0.32];
  allFormants.forEach((formantHz, i) => {
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.setValueAtTime(9, startSec);
    const target = formantHz * formantScale;
    if (allStart && allStart[i]) {
      bp.frequency.setValueAtTime(allStart[i] * formantScale, startSec);
      bp.frequency.exponentialRampToValueAtTime(target, startSec + 0.05);
    } else {
      bp.frequency.setValueAtTime(target, startSec);
    }
    const bandGain = ctx.createGain();
    bandGain.gain.value = bandLevels[i] ?? 0.5;
    osc.connect(bp);
    osc2.connect(bp);
    bp.connect(bandGain);
    bandGain.connect(noteGain);
  });

  osc.start(startSec);
  osc.stop(endSec + release + 0.1);
  osc2.start(startSec);
  osc2.stop(endSec + release + 0.1);

  // Breath at onset, scaled by consonantNoise.
  const noiseLevel = (v.consonantNoise ?? 0.3) * 0.2;
  if (noiseLevel > 0) {
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1200, startSec);
    const g = ctx.createGain();
    g.gain.setValueAtTime(noiseLevel, startSec);
    g.gain.exponentialRampToValueAtTime(0.001, startSec + 0.05);
    src.connect(bp);
    bp.connect(g);
    g.connect(destination);
    src.start(startSec, Math.random() * 0.5);
    src.stop(startSec + 0.09);
  }
}
