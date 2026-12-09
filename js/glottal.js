// Glottal pulse source (DESIGN §7b / Klatt-style formant synthesis).
//
// The single biggest reason a sawtooth "sounds like a synth": its harmonic
// spectrum falls off at only 6 dB/octave, so it stays buzzy right up to the
// top of the range. A real vocal-fold pulse is a *band-limited* excitation
// with a spectral zero near 1 kHz and a ~12 dB/octave rolloff above it, plus
// a gentle low-frequency bump. That rolloff is the "voice" timbre.
//
// We build the Rosenberg glottal-flow-derivative model analytically, take
// its Fourier series once, and hand the coefficients to createPeriodicWave —
// so the browser generates a band-limited, alias-free glottal source. No
// samples, no worklet, works identically live and offline. Cached per
// context and per open-quotient.

const cache = new WeakMap();

const TABLE_SIZE = 1024;

function glottalDerivative(openQuotient) {
  // Normalized period 1. Opening phase Tp, closing phase Tn (Rosenberg).
  const Tp = Math.min(0.7, Math.max(0.2, openQuotient)) * 0.72;
  const Tn = 0.16;
  const samples = new Float64Array(TABLE_SIZE);
  for (let i = 0; i < TABLE_SIZE; i++) {
    const t = i / TABLE_SIZE;
    if (t < Tp) {
      // Flow derivative while the folds open.
      samples[i] = (Math.PI / (2 * Tp)) * Math.sin((Math.PI * t) / Tp);
    } else if (t < Tp + Tn) {
      // Sharp negative spike during closure.
      samples[i] = -(Math.PI / (2 * Tn)) * Math.sin((Math.PI * (t - Tp)) / (2 * Tn));
    }
  }
  // Remove DC so the wave has no offset (would cause thumps in the filters).
  let mean = 0;
  for (let i = 0; i < TABLE_SIZE; i++) mean += samples[i];
  mean /= TABLE_SIZE;
  for (let i = 0; i < TABLE_SIZE; i++) samples[i] -= mean;
  return samples;
}

/**
 * A PeriodicWave for a glottal pulse. `harmonics` caps the bandwidth; 96
 * harmonics at a 200-500 Hz fundamental covers the speech range.
 */
export function glottalPeriodicWave(ctx, { openQuotient = 0.52, harmonics = 96 } = {}) {
  let perContext = cache.get(ctx);
  if (!perContext) {
    perContext = new Map();
    cache.set(ctx, perContext);
  }
  const key = `${openQuotient.toFixed(2)}:${harmonics}`;
  const cached = perContext.get(key);
  if (cached) return cached;

  const samples = glottalDerivative(openQuotient);
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  for (let k = 1; k <= harmonics; k++) {
    let re = 0;
    let im = 0;
    const w = (2 * Math.PI * k) / TABLE_SIZE;
    for (let n = 0; n < TABLE_SIZE; n++) {
      const a = w * n;
      re += samples[n] * Math.cos(a);
      im += samples[n] * Math.sin(a);
    }
    real[k] = (2 * re) / TABLE_SIZE;
    imag[k] = (2 * im) / TABLE_SIZE;
  }

  const wave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  perContext.set(key, wave);
  return wave;
}

/** Amplitude of harmonic k for a glottal pulse (used by tests/analysis). */
export function glottalHarmonicAmplitude(k, openQuotient = 0.52) {
  const samples = glottalDerivative(openQuotient);
  let re = 0;
  let im = 0;
  const w = (2 * Math.PI * k) / TABLE_SIZE;
  for (let n = 0; n < TABLE_SIZE; n++) {
    re += samples[n] * Math.cos(w * n);
    im += samples[n] * Math.sin(w * n);
  }
  return (2 * Math.hypot(re, im)) / TABLE_SIZE;
}
