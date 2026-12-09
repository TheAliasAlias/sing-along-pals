// Blip engine (DESIGN §7b): very short oscillator burst per unit — the
// Animalese effect. Pitch = melody note + voice transpose + per-vowel
// nudge + random jitter. Plosives get a ~10 ms noise click, sibilants a
// short noise burst, both scaled by voice.consonantNoise. Accepts any
// BaseAudioContext; every oscillator/noise source gets a stop time.

import { noiseBurst } from "./noise.js";

export function midiToFreq(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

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
  return null;
}

export function playBlip(ctx, destination, startSec, durSec, noteEvent, voice) {
  const v = voice ?? {};
  const env = v.env ?? {};
  const attack = env.attack ?? 0.005;
  const release = env.release ?? 0.02;

  const kind = noteEvent.unit?.kind ?? "syllable";
  const burstByKind = v.blipMs ?? { syllable: 90, letter: 45 };
  let capSec = ((kind === "letter" ? burstByKind.letter : burstByKind.syllable) ?? 90) / 1000;
  if (kind === "letter" && noteEvent.unit?.isVowel) capSec *= 1.4;
  const burstSec = Math.min(Math.max(0.02, durSec), capSec);

  const transpose = v.transpose ?? 0;
  const vowelNudge = v.vowelPitch?.[noteEvent.unit?.vowel] ?? 0;
  const jitterCents = (v.jitterCents ?? 0) !== 0
    ? (Math.random() * 2 - 1) * (v.jitterCents ?? 0)
    : 0;
  const freq = midiToFreq((noteEvent.midi ?? 60) + transpose + vowelNudge) * 2 ** (jitterCents / 1200);

  const osc = ctx.createOscillator();
  osc.type = v.waveform ?? "triangle";
  osc.frequency.setValueAtTime(freq, startSec);

  const gain = ctx.createGain();
  const peak = Math.max(0.001, Math.min(1, noteEvent.velocity ?? 0.9));
  gain.gain.setValueAtTime(0.0001, startSec);
  gain.gain.linearRampToValueAtTime(peak, startSec + attack);
  gain.gain.exponentialRampToValueAtTime(0.001, startSec + burstSec);

  osc.connect(gain);
  gain.connect(destination);
  osc.start(startSec);
  osc.stop(startSec + burstSec + release + 0.05);

  const noiseLevel = v.consonantNoise ?? 0.5;
  if (noiseLevel > 0) {
    const cKind = consonantKind(noteEvent);
    if (cKind === "plosive") {
      noiseBurst(ctx, destination, startSec, 0.01, {
        freq: 1500,
        type: "bandpass",
        peak: 0.18 * noiseLevel,
      });
    } else if (cKind === "sibilant") {
      noiseBurst(ctx, destination, startSec, 0.03, {
        freq: 5000,
        type: "highpass",
        peak: 0.1 * noiseLevel,
      });
    }
  }
}
