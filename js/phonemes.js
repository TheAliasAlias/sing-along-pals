// Phonetics tables (DESIGN §7b). Vowel formant targets and consonant
// articulation plans for the formant synthesizer. Formants are the
// resonance peaks of the vocal tract; the exact numbers decide whether a
// voice reads as /a/ vs /u/ and as a *voice* vs a filter sweep.
//
// Frequencies are roughly adult-female (small-creature) targets; each
// voice scales them with formantScale. Bandwidths matter as much as
// centers: narrow peaks sound whistly, so they stay in the 60-200 Hz range
// a real vocal tract produces.

const F = (freq, bw) => ({ freq, bw });

export const VOWELS = {
  //        F1              F2               F3               F4
  a: [F(800, 70), F(1200, 90), F(2800, 120), F(3500, 180)],
  e: [F(500, 70), F(1900, 90), F(2600, 130), F(3400, 180)],
  i: [F(300, 60), F(2300, 90), F(3000, 140), F(3600, 190)],
  o: [F(550, 70), F(900, 90), F(2600, 130), F(3400, 180)],
  u: [F(350, 60), F(800, 90), F(2500, 130), F(3300, 180)],
  // Neutral "uh" — used for unstressed consonants and letter-mode noises.
  uh: [F(500, 70), F(1500, 90), F(2500, 130), F(3400, 180)],
};

export function applyFormantScale(formants, scale = 1) {
  const s = Math.max(0.5, Math.min(2, scale));
  return formants.map((f) => ({ freq: f.freq * s, bw: f.bw * Math.max(0.8, s) }));
}

const NASAL_LOCUS = [F(260, 80), F(1100, 120), F(2400, 200), F(3300, 250)];
const L_LOCUS = [F(360, 80), F(1200, 110), F(2600, 200), F(3300, 250)];
const R_LOCUS = [F(400, 80), F(1100, 110), F(1500, 180), F(3300, 250)];
const W_LOCUS = [F(320, 80), F(650, 110), F(2200, 200), F(3300, 250)];
const Y_LOCUS = [F(280, 70), F(2200, 110), F(3000, 180), F(3400, 220)];
const NEUTRAL_LOCUS = [F(500, 80), F(1500, 110), F(2500, 180), F(3400, 240)];
const ALVEOLAR_LOCUS = [F(320, 80), F(1700, 110), F(2600, 190), F(3300, 250)];
const VELAR_LOCUS = [F(320, 80), F(1800, 110), F(2400, 190), F(3300, 250)];
const LABIAL_LOCUS = [F(300, 80), F(900, 110), F(2200, 190), F(3300, 250)];

const plan = (kind, extra) => ({ kind, voiced: false, locus: NEUTRAL_LOCUS, noise: null, ...extra });

/**
 * How a syllable's onset consonant is articulated before the vowel.
 * Returns null for vowel-initial syllables.
 *   kind:   nasal | liquid | stop | fricative | affricate
 *   locus:  formants the vowel glides *from* (the consonant's resonance)
 *   noise:  { type, freq, q, gain, durSec } burst for unvoiced air
 *   voiced: whether the glottal source runs during the consonant
 */
export function onsetPlan(onset) {
  const s = String(onset ?? "").toLowerCase();
  if (!s) return null;
  const ch = s[0];
  if ("aeiou".includes(ch)) return null;

  if (ch === "m" || ch === "n") {
    return plan("nasal", { voiced: true, locus: NASAL_LOCUS });
  }
  if (ch === "l") return plan("liquid", { voiced: true, locus: L_LOCUS });
  if (ch === "r") return plan("liquid", { voiced: true, locus: R_LOCUS });
  if (ch === "w") return plan("liquid", { voiced: true, locus: W_LOCUS });
  if (ch === "y") return plan("liquid", { voiced: true, locus: Y_LOCUS });

  if (ch === "p" || ch === "b") {
    return plan("stop", {
      voiced: ch === "b",
      locus: LABIAL_LOCUS,
      noise: { type: "bandpass", freq: 900, q: 1.2, gain: 0.3, durSec: 0.02 },
      closureSec: 0.025,
    });
  }
  if (ch === "t" || ch === "d") {
    return plan("stop", {
      voiced: ch === "d",
      locus: ALVEOLAR_LOCUS,
      noise: { type: "bandpass", freq: 3800, q: 1.4, gain: 0.34, durSec: 0.018 },
      closureSec: 0.025,
    });
  }
  if (ch === "k" || ch === "g" || ch === "c" || ch === "q") {
    return plan("stop", {
      voiced: ch === "g",
      locus: VELAR_LOCUS,
      noise: { type: "bandpass", freq: 2200, q: 1.6, gain: 0.32, durSec: 0.022 },
      closureSec: 0.028,
    });
  }

  if (ch === "s" || ch === "z") {
    return plan("fricative", {
      voiced: ch === "z",
      locus: ALVEOLAR_LOCUS,
      noise: { type: "highpass", freq: 6200, q: 0.8, gain: 0.32, durSec: s.startsWith("sh") ? 0.06 : 0.075 },
    });
  }
  if (s.startsWith("sh") || s.startsWith("zh") || s.startsWith("ch") || s.startsWith("j")) {
    return plan("fricative", {
      voiced: ch === "j",
      locus: [F(340, 80), F(1900, 110), F(2400, 190), F(3300, 250)],
      noise: { type: "bandpass", freq: 2800, q: 1.5, gain: 0.27, durSec: 0.065 },
    });
  }
  if (ch === "f" || ch === "v") {
    return plan("fricative", {
      voiced: ch === "v",
      locus: LABIAL_LOCUS,
      noise: { type: "bandpass", freq: 1500, q: 1.0, gain: 0.16, durSec: 0.06 },
    });
  }
  if (ch === "h") {
    return plan("fricative", {
      locus: NEUTRAL_LOCUS,
      noise: { type: "bandpass", freq: 900, q: 0.7, gain: 0.16, durSec: 0.05 },
    });
  }
  if (ch === "x") {
    return plan("affricate", {
      locus: VELAR_LOCUS,
      noise: { type: "bandpass", freq: 3000, q: 1.2, gain: 0.16, durSec: 0.05 },
    });
  }

  // Everything else (b, d, g handled; odd letters) — a soft voiced onset.
  return plan("liquid", { voiced: true, locus: NEUTRAL_LOCUS });
}

/** Formants for a vowel key, scaled for the voice. */
export function vowelFormants(vowelKey, scale = 1) {
  return applyFormantScale(VOWELS[vowelKey] ?? VOWELS.a, scale);
}
