// "Mii-ify" voice bus — the character DSP that sits after the voice engine.
//
// Informed by measured analysis of the reference TTS project's real-clip
// targets. Two lessons from the last revision: (1) a hard 3.5 kHz muffle
// destroys sibilants, which are most of what makes speech intelligible, and
// (2) heavy chorus/echo smears consonants. So the defaults keep the high
// band alive and keep modulation light; the loud sliders are opt-in.
//
// Chain (per performer):
//   highpass 150 Hz   — rumble cut
//   peaking 900 Hz    — nasal "toy" resonance
//   ring mod (70 Hz)  — optional robot texture
//   3-voice chorus    — two modulated delay taps (light by default)
//   echo              — short slap-back (light by default)
//   high shelf 2.6k   — brightness
//   lowpass           — toy-radio muffle, driven by `crush`
//   tanh soft clip    — saturating, warm
//
// Independent implementation of a described technique; no code copied.

export const FX_DEFAULTS = {
  highpassHz: 150,
  nasal: 24, // 0-100 -> up to +12 dB at 900 Hz
  crush: 25, // 0-100 -> lowpass from 7.8 kHz down to 3.2 kHz
  chorus: 8, // 0-100
  echo: 5, // 0-100
  robot: 0, // 0-100 ring modulation
  brightness: 0, // -50..50 -> -5..+5 dB shelf at 2.6 kHz
  drive: 1.4,
  level: 1,
};

const MUFFLE_OPEN = 7800;
const MUFFLE_CLOSED = 3200;

export function muffleHzForCrush(crush) {
  const c = Math.max(0, Math.min(100, crush)) / 100;
  return MUFFLE_OPEN + (MUFFLE_CLOSED - MUFFLE_OPEN) * c;
}

function tanhCurve(amount = 1.4, samples = 2048) {
  const curve = new Float32Array(samples);
  const norm = Math.tanh(amount) || 1;
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / norm;
  }
  return curve;
}

/**
 * Build a per-performer voice bus. Returns { input, output, stop() }.
 */
export function createVoiceBus(ctx, voice) {
  const fx = { ...FX_DEFAULTS, ...(voice?.fx ?? {}) };
  const input = ctx.createGain();
  const output = ctx.createGain();
  output.gain.value = Math.max(0, Math.min(1.5, fx.level ?? 1));

  const highpass = ctx.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = fx.highpassHz;

  const nasal = ctx.createBiquadFilter();
  nasal.type = "peaking";
  nasal.frequency.value = 900;
  nasal.Q.value = 1.2;
  nasal.gain.value = (Math.max(0, Math.min(100, fx.nasal)) / 100) * 12;

  // Ring modulation (robot). Signals passes through a gain that is modulated
  // between (1-r) and 1, so r=1 gives full tremolo-to-zero.
  const ring = ctx.createGain();
  const robot = Math.max(0, Math.min(100, fx.robot)) / 100;
  ring.gain.value = 1 - robot;
  const modulators = [];
  if (robot > 0) {
    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 70;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = robot;
    lfo.connect(lfoGain);
    lfoGain.connect(ring.gain);
    modulators.push(lfo);
  }

  const sum = ctx.createGain();
  const chorusAmount = Math.max(0, Math.min(100, fx.chorus)) / 100;
  if (chorusAmount > 0) {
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
      ring.connect(delay);
      delay.connect(tapGain);
      tapGain.connect(sum);
      modulators.push(lfo);
    }
  }
  const dry = ctx.createGain();
  dry.gain.value = 1 - chorusAmount * 0.2;
  ring.connect(dry);
  dry.connect(sum);

  // Echo.
  const echoSum = ctx.createGain();
  sum.connect(echoSum);
  const echoAmount = Math.max(0, Math.min(100, fx.echo)) / 100;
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

  // Brightness shelf.
  const shelf = ctx.createBiquadFilter();
  shelf.type = "highshelf";
  shelf.frequency.value = 2600;
  shelf.gain.value = Math.max(-60, Math.min(60, fx.brightness ?? 0)) / 10;

  // Toy-radio muffle. Kept high enough that /s/ and /ʃ/ survive.
  const muffle = ctx.createBiquadFilter();
  muffle.type = "lowpass";
  muffle.frequency.value = muffleHzForCrush(fx.crush);
  muffle.Q.value = 0.6;

  const shaper = ctx.createWaveShaper();
  shaper.curve = tanhCurve(fx.drive);
  shaper.oversample = "2x";

  input.connect(highpass);
  highpass.connect(nasal);
  nasal.connect(ring);
  echoSum.connect(shelf);
  shelf.connect(muffle);
  muffle.connect(shaper);
  shaper.connect(output);

  return {
    input,
    output,
    stop() {
      for (const node of modulators) {
        try {
          node.stop();
        } catch {
          // already stopped
        }
      }
    },
  };
}
