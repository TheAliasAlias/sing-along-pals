// Voice registry — data only (DESIGN §7a). Adding a voice = adding one
// object here; the picker and engines pick it up with no other changes.
// `id` is permanent: it is stored in share links and song files.
//
// Engines:
//   "sing"  — source-filter formant synth (glottal pulse + F1-F4 cascade,
//             consonant articulation). The human/Tomodachi-like voices.
//   "blip"  — Animalese-style short voiced babble.
//   square-wave blip is the deliberate robot.

export const DEFAULT_VOICE_ID = "pip";

export const VOICES = [
  {
    // The default: a small, bright sung voice. Cute-creature formant
    // scaling (1.15) keeps it in Tomodachi territory without chipmunking.
    id: "pip",
    name: "Pip",
    engine: "sing",
    waveform: "glottal",
    transpose: 0,
    jitterCents: 6,
    env: { attack: 0.018, decay: 0.08, sustain: 0.85, release: 0.06 },
    blipMs: { syllable: 120, letter: 60 },
    vibrato: { rate: 5.4, depthCents: 22, delay: 0.12 },
    formantScale: 1.34,
    openQuotient: 0.5,
    breathiness: 0.38,
    chestDb: 2,
    tiltHz: 5600,
    glide: 0.05,
    consonantNoise: 0.3,
    defaultCharacter: { species: "cat", colorIndex: 2 },
    fx: { nasal: 32, muffleHz: 3500, chorus: 22, echo: 12, drive: 1.5 },
  },
  {
    id: "momo",
    name: "Momo",
    engine: "sing",
    waveform: "glottal",
    transpose: 0,
    jitterCents: 5,
    env: { attack: 0.03, decay: 0.1, sustain: 0.8, release: 0.08 },
    vibrato: { rate: 4.9, depthCents: 16, delay: 0.2 },
    formantScale: 1.16,
    openQuotient: 0.56,
    breathiness: 0.3,
    chestDb: 4,
    tiltHz: 4200,
    glide: 0.06,
    consonantNoise: 0.28,
    defaultCharacter: { species: "bunny", colorIndex: 3 },
    fx: { nasal: 26, muffleHz: 3900, chorus: 28, echo: 14, drive: 1.45 },
  },
  {
    id: "baritone",
    name: "Baritone",
    engine: "sing",
    waveform: "glottal",
    transpose: -12,
    jitterCents: 4,
    env: { attack: 0.045, decay: 0.14, sustain: 0.75, release: 0.1 },
    vibrato: { rate: 4.6, depthCents: 12, delay: 0.26 },
    formantScale: 0.9,
    openQuotient: 0.6,
    breathiness: 0.26,
    chestDb: 7,
    tiltHz: 3800,
    glide: 0.07,
    consonantNoise: 0.26,
    defaultCharacter: { species: "bear", colorIndex: 6 },
    fx: { nasal: 18, muffleHz: 3300, chorus: 16, echo: 10, drive: 1.4 },
  },
  {
    id: "bloop",
    name: "Bloop",
    engine: "blip",
    waveform: "sawtooth",
    transpose: 12,
    jitterCents: 20,
    env: { attack: 0.005, decay: 0.06, sustain: 0, release: 0.02 },
    blipMs: { syllable: 160, letter: 80 },
    vibrato: { rate: 5.5, depthCents: 0, delay: 0.15 },
    vowelPitch: { a: 0, e: 1, i: 2, o: -1, u: -2 },
    vowels: { a: [800, 1200], e: [400, 2000], i: [300, 2300], o: [500, 900], u: [350, 700] },
    formantScale: 1.0,
    consonantNoise: 0.8,
    glide: 0.03,
    defaultCharacter: { species: "cat", colorIndex: 0 },
    fx: { nasal: 22, muffleHz: 5200, chorus: 8, echo: 5, drive: 1.3 },
  },
  {
    id: "mumbly",
    name: "Mumbly",
    engine: "blip",
    waveform: "sawtooth",
    transpose: 0,
    jitterCents: 25,
    env: { attack: 0.008, decay: 0.1, sustain: 0, release: 0.03 },
    blipMs: { syllable: 180, letter: 90 },
    vibrato: { rate: 5.5, depthCents: 0, delay: 0.15 },
    vowelPitch: { a: 0, e: 0, i: 1, o: -1, u: -1 },
    vowels: { a: [800, 1200], e: [400, 2000], i: [300, 2300], o: [500, 900], u: [350, 700] },
    formantScale: 0.85,
    consonantNoise: 0.55,
    glide: 0.03,
    defaultCharacter: { species: "bear", colorIndex: 5 },
    fx: { nasal: 24, muffleHz: 4600, chorus: 6, echo: 4, drive: 1.3 },
  },
  {
    id: "beepo",
    name: "Beepo",
    engine: "blip",
    waveform: "square",
    transpose: 12,
    jitterCents: 0, // robotic: perfectly steady pitch
    env: { attack: 0.002, decay: 0.03, sustain: 0, release: 0.01 },
    blipMs: { syllable: 90, letter: 45 },
    vibrato: { rate: 5.5, depthCents: 0, delay: 0.15 },
    vowelPitch: { a: 0, e: 0, i: 0, o: 0, u: 0 },
    vowels: { a: [800, 1200], e: [400, 2000], i: [300, 2300], o: [500, 900], u: [350, 700] },
    formantScale: 1.0,
    consonantNoise: 0,
    glide: 0,
    defaultCharacter: { species: "bird", colorIndex: 4 },
    fx: { nasal: 28, muffleHz: 6500, chorus: 0, echo: 6, drive: 1.9 },
  },
  {
    id: "squeaks",
    name: "Squeaks",
    engine: "blip",
    waveform: "sawtooth",
    transpose: 24,
    jitterCents: 45,
    env: { attack: 0.004, decay: 0.04, sustain: 0, release: 0.015 },
    blipMs: { syllable: 120, letter: 60 },
    vibrato: { rate: 6.5, depthCents: 0, delay: 0.15 },
    vowelPitch: { a: 1, e: 2, i: 3, o: 0, u: -1 },
    vowels: { a: [800, 1200], e: [400, 2000], i: [300, 2300], o: [500, 900], u: [350, 700] },
    formantScale: 1.25,
    consonantNoise: 0.6,
    glide: 0.02,
    defaultCharacter: { species: "cat", colorIndex: 1 },
    fx: { nasal: 20, muffleHz: 6000, chorus: 6, echo: 4, drive: 1.35 },
  },
];

export function getVoice(id) {
  return VOICES.find((v) => v.id === id) ?? VOICES[0];
}

export function isKnownVoice(id) {
  return VOICES.some((v) => v.id === id);
}
