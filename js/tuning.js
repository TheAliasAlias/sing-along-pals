// Per-performer voice tuning.
//
// The control set is modelled on the reference TTS app's options, restricted
// to what makes sense for a *singing* toy (no speech rate, word gap or
// sentence lilt). Controls are absolute; unspecified values are inherited
// from the voice in the registry, so a fresh performer sounds like its voice.
//
// `age` is a macro in the spirit of the reference: it moves pitch and
// formant size along a child -> adult -> elder curve and adds roughness and
// vibrato with age.

const lerp = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const TUNING_CONTROLS = [
  { key: "age", label: "Age", min: 5, max: 90, step: 1, unit: " yr", hint: "Child voices are higher and brighter; elders waver." },
  { key: "pitch", label: "Pitch", min: -12, max: 12, step: 1, unit: " st", hint: "Moves this voice up or down in semitones." },
  { key: "size", label: "Vocal size", min: -40, max: 40, step: 1, hint: "Negative: small and bright. Positive: large and deep." },
  { key: "vibrato", label: "Vibrato", min: 0, max: 100, step: 1, unit: "%" },
  { key: "breath", label: "Breathiness", min: 0, max: 100, step: 1, unit: "%" },
  { key: "rough", label: "Roughness", min: 0, max: 100, step: 1, unit: "%" },
  { key: "nasal", label: "Nasal", min: 0, max: 100, step: 1, unit: "%" },
  { key: "bright", label: "Brightness", min: -50, max: 50, step: 1 },
  { key: "crush", label: "Muffle", min: 0, max: 100, step: 1, unit: "%" },
  { key: "chorus", label: "Chorus", min: 0, max: 100, step: 1, unit: "%" },
  { key: "echo", label: "Echo", min: 0, max: 100, step: 1, unit: "%" },
  { key: "robot", label: "Robot", min: 0, max: 100, step: 1, unit: "%" },
  { key: "volume", label: "Volume", min: 0, max: 100, step: 1, unit: "%" },
];

export const TUNING_KEYS = TUNING_CONTROLS.map((c) => c.key);

// Character presets adapted from the reference app's bank to our parameters.
export const VOICE_PRESETS = [
  { id: "islander", name: "Islander", tuning: { vibrato: 45, chorus: 20, nasal: 25 } },
  { id: "tiny", name: "Tiny neighbour", tuning: { age: 9, pitch: 4, size: -18, vibrato: 25, breath: 15, nasal: 30 } },
  { id: "robot", name: "Pocket robot", tuning: { pitch: -2, vibrato: 0, robot: 65, crush: 35, nasal: 45, bright: 8 } },
  { id: "deep", name: "Deep thinker", tuning: { age: 46, pitch: -5, size: 26, vibrato: 18, bright: -20, crush: 35 } },
  { id: "dream", name: "Daydreamer", tuning: { pitch: 2, size: -8, breath: 35, vibrato: 55, chorus: 30, echo: 15 } },
  { id: "arcade", name: "Arcade announcer", tuning: { pitch: 4, crush: 50, robot: 15, bright: 12 } },
  { id: "moon", name: "Moon visitor", tuning: { pitch: 6, size: 14, vibrato: 70, chorus: 55, robot: 30, echo: 20 } },
  { id: "grumpy", name: "Grumpy neighbour", tuning: { age: 58, pitch: -3, size: 18, rough: 30, vibrato: 12, bright: -15 } },
  { id: "bubbly", name: "Bubbly friend", tuning: { age: 22, pitch: 5, size: -12, vibrato: 40, echo: 12, breath: 18 } },
  { id: "sleepy", name: "Sleepyhead", tuning: { pitch: -2, size: 10, breath: 45, bright: -30, crush: 45, vibrato: 20 } },
  { id: "radio", name: "Tiny radio", tuning: { size: -18, nasal: 70, bright: 10, crush: 65, chorus: 0, echo: 0 } },
  { id: "elder", name: "Village elder", tuning: { age: 78, pitch: -4, size: 10, rough: 25, vibrato: 50, vibratoRate: 4, bright: -10 } },
];

function clampControl(key, value) {
  const control = TUNING_CONTROLS.find((c) => c.key === key);
  if (!control) return value;
  return clamp(Number(value), control.min, control.max);
}

/** Keep only known, in-range numeric values. Unknown values are dropped. */
export function sanitizeTuning(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out = {};
  for (const key of TUNING_KEYS) {
    const value = raw[key];
    if (value === undefined || value === null || value === "") continue;
    const n = Number(value);
    if (!Number.isFinite(n)) continue;
    out[key] = clampControl(key, n);
  }
  return Object.keys(out).length ? out : undefined;
}

/** Values a slider should show: the performer's override or the voice's own. */
export function resolveTuning(voice, tuning) {
  const t = tuning ?? {};
  const fx = voice?.fx ?? {};
  const vibratoDefault = clamp(Math.round(((voice?.vibrato?.depthCents ?? 18) / 40) * 100), 0, 100);
  const breathDefault = clamp(Math.round((voice?.breathiness ?? 0.3) * 100), 0, 100);
  return {
    age: t.age ?? 30, // 30 is neutral in the age curve
    pitch: t.pitch ?? 0,
    size: t.size ?? 0,
    vibrato: t.vibrato ?? vibratoDefault,
    breath: t.breath ?? breathDefault,
    rough: t.rough ?? 0, // additive on top of the voice's own jitter
    nasal: t.nasal ?? (fx.nasal ?? 24),
    bright: t.bright ?? (fx.brightness ?? 0),
    crush: t.crush ?? (fx.crush ?? 25),
    chorus: t.chorus ?? (fx.chorus ?? 8),
    echo: t.echo ?? (fx.echo ?? 5),
    robot: t.robot ?? (fx.robot ?? 0),
    volume: t.volume ?? 100,
    vibratoRate: t.vibratoRate ?? (voice?.vibrato?.rate ?? 5.2),
  };
}

/** Apply resolved tuning to a registry voice, returning a synth-ready copy. */
export function applyTuning(voice, tuning) {
  const t = resolveTuning(voice, tuning);
  let pitch = t.pitch;
  let formantMul = 1;
  let vibratoMul = 1;
  let roughAdd = 0;

  {
    const age = clamp(t.age, 5, 90);
    const agePitch = age <= 30 ? lerp(1.35, 1, (age - 5) / 25) : lerp(1, 0.86, (age - 30) / 60);
    pitch += 12 * Math.log2(agePitch);
    formantMul *= age <= 30 ? lerp(1.24, 1, (age - 5) / 25) : lerp(1, 0.93, (age - 30) / 60);
    roughAdd += age <= 45 ? 0 : lerp(0, 10, (age - 45) / 45);
    vibratoMul *= age <= 40 ? 1 : lerp(1, 1.7, (age - 40) / 50);
  }
  formantMul *= 1 + t.size / 100;

  return {
    ...voice,
    transpose: (voice?.transpose ?? 0) + pitch,
    formantScale: (voice?.formantScale ?? 1.1) * formantMul,
    breathiness: t.breath / 100,
    jitterCents: (voice?.jitterCents ?? 0) + roughAdd + t.rough * 0.4,
    vibrato: {
      rate: t.vibratoRate,
      depthCents: (t.vibrato / 100) * 40 * vibratoMul,
      delay: voice?.vibrato?.delay ?? 0.14,
    },
    fx: {
      ...(voice?.fx ?? {}),
      nasal: t.nasal,
      crush: t.crush,
      chorus: t.chorus,
      echo: t.echo,
      robot: t.robot,
      brightness: t.bright,
      level: t.volume / 100,
    },
  };
}

/** Voice object for a compiled vocal event (voiceId + performer tuning). */
export function voiceForEvent(event, getVoice) {
  return applyTuning(getVoice(event.voiceId), event.tuning);
}
