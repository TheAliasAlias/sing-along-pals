// Blip engine (DESIGN §7b) — Animalese-style voiced babble. This is NOT a
// steady beep: a sawtooth source runs through vowel formant filters that
// glide from the previous vowel, pitch scoops/portamentos between notes
// (speech-like continuity), a fast warble LFO squelches the pitch, the
// mouth-shaped formants swell mid-syllable, and consonant bursts sit at
// the onset. Syllables fill most of their rhythmic slot instead of leaving
// silence. The robot voice (square wave, zero jitter) stays a deliberate
// flat beep on a direct path. Accepts any BaseAudioContext; all nodes get
// stop times so nothing leaks.

import { noiseBurst } from "./noise.js";

export function midiToFreq(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

const DEFAULT_VOWELS = {
  a: [800, 1200],
  e: [400, 2000],
  i: [300, 2300],
  o: [500, 900],
  u: [350, 700],
};
const PLOSIVES = new Set(["p", "t", "k", "b", "d", "g"]);
const SIBILANT_ONSETS = new Set(["s", "f", "z"]);

function consonantKind(noteEvent) {
  const unit = noteEvent.unit ?? {};
  const onset = (unit.onset ?? unit.text ?? "").toLowerCase();
  if (PLOSIVES.has(onset[0])) return "plosive";
  if (
    SIBILANT_ONSETS.has(onset[0]) ||
    onset.startsWith("sh") ||
    onset.startsWith("ch") ||
    onset === "x"
  ) {
    return "sibilant";
  }
  if (unit.isVowel === false || (onset && !isVowelLetter(onset[0]))) return "voiced";
  return null;
}

function isVowelLetter(ch) {
  return ch === "a" || ch === "e" || ch === "i" || ch === "o" || ch === "u";
}

export function playBlip(ctx, destination, startSec, durSec, noteEvent, voice) {
  const v = voice ?? {};
  const env = v.env ?? {};
  const attack = env.attack ?? 0.005;
  const release = env.release ?? 0.02;
  const unit = noteEvent.unit ?? {};
  const kind = unit.kind ?? "syllable";
  const burstByKind = v.blipMs ?? { syllable: 90, letter: 45 };
  let capSec = ((kind === "letter" ? burstByKind.letter : burstByKind.syllable) ?? 90) / 1000;
  if (kind === "letter" && unit.isVowel) capSec *= 1.4;
  // Fill most of the slot: at least 75% of the note, never beyond 94%.
  // The blipMs cap sets the floor for short notes.
  const burstSec = Math.min(
    Math.max(0.03, durSec * 0.94),
    Math.max(capSec, durSec * 0.75),
  );

  const transpose = v.transpose ?? 0;
  const vowelNudge = v.vowelPitch?.[unit.vowel] ?? 0;
  const jitterCents = (v.jitterCents ?? 0) !== 0
    ? (Math.random() * 2 - 1) * (v.jitterCents ?? 0)
    : 0;
  const targetMidi = (noteEvent.midi ?? 60) + transpose + vowelNudge;
  const targetFreq = midiToFreq(targetMidi) * 2 ** (jitterCents / 1200);

  const noteGain = ctx.createGain();
  const peak = Math.max(0.001, Math.min(1, noteEvent.velocity ?? 0.9));
  noteGain.gain.setValueAtTime(0.0001, startSec);
  noteGain.gain.linearRampToValueAtTime(peak * 0.55, startSec + attack);
  noteGain.gain.linearRampToValueAtTime(peak * 0.4, startSec + burstSec * 0.35);
  noteGain.gain.linearRampToValueAtTime(peak * 0.5, startSec + burstSec * 0.55);
  noteGain.gain.linearRampToValueAtTime(peak * 0.16, startSec + burstSec);
  noteGain.gain.exponentialRampToValueAtTime(0.001, startSec + burstSec + release);
  noteGain.connect(destination);

  const isRobot = v.waveform === "square";
  const osc = ctx.createOscillator();
  osc.type = isRobot ? "square" : "sawtooth";

  // Pitch trajectory: from previous note (or slightly flat) scoop up to
  // target, small overshoot, then intonation drift toward the next note.
  const prevFreq = noteEvent.prevMidi != null
    ? midiToFreq(noteEvent.prevMidi + transpose)
    : targetFreq * 0.93;
  const tScoop = startSec + Math.min(0.05, burstSec * 0.35);
  const tOver = startSec + burstSec * 0.55;
  osc.frequency.setValueAtTime(Math.max(20, prevFreq), startSec);
  osc.frequency.exponentialRampToValueAtTime(targetFreq, tScoop);
  osc.frequency.exponentialRampToValueAtTime(targetFreq * 1.02, tOver);
  let endDrift = 0.99;
  if (noteEvent.nextMidi != null) {
    if (noteEvent.nextMidi > noteEvent.midi) endDrift = 1.04;
    else if (noteEvent.nextMidi < noteEvent.midi) endDrift = 0.95;
  }
  osc.frequency.exponentialRampToValueAtTime(targetFreq * endDrift, startSec + burstSec);

  if (isRobot) {
    osc.connect(noteGain);
  } else {
    // Voiced path: formant filters with articulation swell.
    const scale = v.formantScale ?? 1;
    const table = v.vowels ?? DEFAULT_VOWELS;
    const curr = table[unit.vowel] ?? DEFAULT_VOWELS.a;
    const prev = noteEvent.prevVowel ? (table[noteEvent.prevVowel] ?? curr) : curr;
    const bandLevels = [0.95, 0.5];
    curr.forEach((formantHz, i) => {
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.setValueAtTime(7, startSec);
      const target = formantHz * scale;
      bp.frequency.setValueAtTime(prev[i] * scale, startSec);
      bp.frequency.exponentialRampToValueAtTime(target, startSec + Math.min(0.045, burstSec * 0.3));
      if (i === 0) {
        // Mouth opens mid-syllable: F1 swells then settles.
        bp.frequency.exponentialRampToValueAtTime(target * 1.18, startSec + burstSec * 0.55);
        bp.frequency.exponentialRampToValueAtTime(target, startSec + burstSec);
      }
      const bandGain = ctx.createGain();
      bandGain.gain.value = bandLevels[i] ?? 0.5;
      osc.connect(bp);
      bp.connect(bandGain);
      bandGain.connect(noteGain);
    });
    // Gentle lowpassed buzz underneath.
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1100 * scale, startSec);
    const dry = ctx.createGain();
    dry.gain.value = 0.22;
    osc.connect(lp);
    lp.connect(dry);
    dry.connect(noteGain);

    // Fast warble (the animalese squelch), unless the voice is steady.
    if ((v.jitterCents ?? 0) > 0) {
      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.setValueAtTime(15 + Math.random() * 7, startSec);
      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(0, startSec);
      lfoGain.gain.linearRampToValueAtTime(26, startSec + burstSec * 0.3);
      lfoGain.gain.linearRampToValueAtTime(8, startSec + burstSec);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.detune);
      lfo.start(startSec);
      lfo.stop(startSec + burstSec + release + 0.05);
    }
  }

  osc.start(startSec);
  osc.stop(startSec + burstSec + release + 0.05);

  const noiseLevel = v.consonantNoise ?? 0.5;
  if (noiseLevel > 0 && !isRobot) {
    const cKind = consonantKind(noteEvent);
    if (cKind === "plosive") {
      noiseBurst(ctx, destination, startSec, 0.015, {
        freq: 1200,
        type: "bandpass",
        peak: 0.3 * noiseLevel,
      });
    } else if (cKind === "sibilant") {
      noiseBurst(ctx, destination, startSec, Math.min(0.07, burstSec * 0.5), {
        freq: 5000,
        type: "highpass",
        peak: 0.16 * noiseLevel,
      });
    } else if (cKind === "voiced") {
      noiseBurst(ctx, destination, startSec, 0.03, {
        freq: 900,
        type: "bandpass",
        peak: 0.07 * noiseLevel,
      });
    }
  }
}
