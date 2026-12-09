// Voice registry — data only (DESIGN §7a). Adding a voice = adding one
// object here; the picker and engines pick it up with no other changes.
// `id` is permanent: it is stored in share links and song files.

export const DEFAULT_VOICE_ID = "bloop";

export const VOICES = [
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
    defaultCharacter: { species: "cat", colorIndex: 2 },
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
  },
  {
    id: "beepo",
    name: "Beepo",
    engine: "blip",
    waveform: "square",
    transpose: 12,
    jitterCents: 0, // robotic: perfectly steady pitch
    env: { attack: 0.002, decay: 0.03, sustain: 0, release: 0.01 },
    blipMs: { syllable: 60, letter: 35 },
    vibrato: { rate: 5.5, depthCents: 0, delay: 0.15 },
    vowelPitch: { a: 0, e: 0, i: 0, o: 0, u: 0 },
    vowels: { a: [800, 1200], e: [400, 2000], i: [300, 2300], o: [500, 900], u: [350, 700] },
    formantScale: 1.0,
    consonantNoise: 0,
    glide: 0,
    defaultCharacter: { species: "bird", colorIndex: 4 },
  },
  {
    id: "songful",
    name: "Songful",
    engine: "sing",
    waveform: "sawtooth",
    transpose: 12,
    jitterCents: 8,
    env: { attack: 0.03, decay: 0.09, sustain: 0.75, release: 0.08 },
    blipMs: { syllable: 90, letter: 45 },
    vibrato: { rate: 5.2, depthCents: 32, delay: 0.18 },
    vowelPitch: { a: 0, e: 0, i: 0, o: 0, u: 0 },
    vowels: { a: [850, 1250], e: [450, 2000], i: [320, 2300], o: [520, 900], u: [360, 700] },
    formantScale: 1.0,
    consonantNoise: 0.35,
    glide: 0.06,
    defaultCharacter: { species: "bunny", colorIndex: 3 },
  },
  {
    id: "baritone",
    name: "Baritone",
    engine: "sing",
    waveform: "sawtooth",
    transpose: 0,
    jitterCents: 6,
    env: { attack: 0.045, decay: 0.12, sustain: 0.7, release: 0.1 },
    blipMs: { syllable: 90, letter: 45 },
    vibrato: { rate: 4.8, depthCents: 22, delay: 0.25 },
    vowels: { a: [750, 1150], e: [400, 1800], i: [290, 2100], o: [470, 820], u: [330, 650] },
    formantScale: 0.78,
    consonantNoise: 0.3,
    glide: 0.08,
    defaultCharacter: { species: "bear", colorIndex: 6 },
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
  },
];

export function getVoice(id) {
  return VOICES.find((v) => v.id === id) ?? VOICES[0];
}

export function isKnownVoice(id) {
  return VOICES.some((v) => v.id === id);
}
