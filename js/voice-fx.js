// "Mii-ify" voice bus — the character DSP that sits after the voice engine.
//
// Informed by the measured targets in the reference TTS project: real
// Tomodachi Life output is Nuance Vocalizer + a Nintendo layer that adds
// echo, a 3-voice chorus, pitch modulation and smoothing, band-limited to
// 16 kHz. Measured against real clips, its spectral centroid is ~417 Hz and
// energy above 4 kHz is ~0.0007 — i.e. a dark, nasal, toy-like voice. Our
// formant synth was much brighter; this chain moves it toward that target.
//
// Chain (all Web Audio, per performer):
//   highpass 170 Hz      — remove rumble
//   peaking 900 Hz       — the nasal "toy" resonance
//   lowpass ~4.2 kHz     — toy-radio muffle / band limit
//   3-voice chorus       — two modulated delay taps (the game's chorus)
//   echo                 — short slap-back
//   tanh soft clip       — saturating, warm
//
// This is an independent implementation of a described technique; no code
// from the GPL project is copied.

export const FX_DEFAULTS = {
  highpassHz: 170,
  nasal: 30, // 0-100 -> up to +12 dB at 900 Hz
  muffleHz: 4200,
  chorus: 18, // 0-100
  echo: 10, // 0-100
  drive: 1.5,
  level: 1,
};

function tanhCurve(amount = 1.5, samples = 2048) {
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

/**
 * Build a per-performer voice bus. Returns { input, output, stop() }.
 * `input` takes the raw engine output; `output` feeds the mixer.
 */
export function createVoiceBus(ctx, voice) {
  const fx = { ...FX_DEFAULTS, ...(voice?.fx ?? {}) };
  const input = ctx.createGain();
  const output = ctx.createGain();
  output.gain.value = fx.level ?? 1;

  const highpass = ctx.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = fx.highpassHz;

  const nasal = ctx.createBiquadFilter();
  nasal.type = "peaking";
  nasal.frequency.value = 900;
  nasal.Q.value = 1.2;
  nasal.gain.value = (Math.max(0, Math.min(100, fx.nasal)) / 100) * 12;

  const muffle = ctx.createBiquadFilter();
  muffle.type = "lowpass";
  muffle.frequency.value = fx.muffleHz;
  muffle.Q.value = 0.7;

  const sum = ctx.createGain();
  const lfos = [];

  const chorusAmount = Math.max(0, Math.min(100, fx.chorus)) / 100;
  if (chorusAmount > 0) {
    // Two detuned, slowly modulated taps against the dry signal give the
    // "3-voice chorus" the game's post-processor applies.
    const taps = [
      { base: 0.019, rate: 0.8, depth: 0.004, gain: 0.55 },
      { base: 0.027, rate: 1.27, depth: 0.003, gain: 0.4 },
    ];
    for (const tap of taps) {
      const delay = ctx.createDelay(0.2);
      delay.delayTime.value = tap.base;
      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.value = tap.rate;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = tap.depth;
      lfo.connect(lfoGain);
      lfoGain.connect(delay.delayTime);
      const tapGain = ctx.createGain();
      tapGain.gain.value = chorusAmount * tap.gain;
      muffle.connect(delay);
      delay.connect(tapGain);
      tapGain.connect(sum);
      lfos.push(lfo);
    }
  }
  // Dry path (slightly reduced as chorus increases).
  const dry = ctx.createGain();
  dry.gain.value = 1 - chorusAmount * 0.25;
  muffle.connect(dry);
  dry.connect(sum);

  // Short slap-back echo.
  const echoAmount = Math.max(0, Math.min(100, fx.echo)) / 100;
  const echoSum = ctx.createGain();
  sum.connect(echoSum);
  if (echoAmount > 0) {
    const delay = ctx.createDelay(0.5);
    delay.delayTime.value = 0.055;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.16 * echoAmount;
    const wet = ctx.createGain();
    wet.gain.value = echoAmount * 0.35;
    sum.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(echoSum);
  }

  // Saturating soft clip.
  const shaper = ctx.createWaveShaper();
  shaper.curve = tanhCurve(fx.drive);
  shaper.oversample = "2x";

  input.connect(highpass);
  highpass.connect(nasal);
  nasal.connect(muffle);
  echoSum.connect(shaper);
  shaper.connect(output);

  return {
    input,
    output,
    stop() {
      for (const lfo of lfos) {
        try {
          lfo.stop();
        } catch {
          // already stopped
        }
      }
    },
  };
}
