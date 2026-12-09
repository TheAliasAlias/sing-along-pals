// Single state object + validation (DESIGN §12).
// Pure module: no DOM/window references, so Node tests can import it.
// All imported state (share links, song files, localStorage) passes through
// sanitizeState() before use — imported text is untrusted (§2, §11).

import { DEFAULT_VOICE_ID, isKnownVoice } from "./voices.js?v=20261210a";
import { sanitizeTuning } from "./tuning.js?v=20261210a";

export const LIMITS = {
  maxLines: 8,
  maxLyricChars: 200,
  maxPerformers: 4,
  tempoMin: 70,
  tempoMax: 140,
  maxNameChars: 24,
};

export const KEYS = ["C", "D", "F", "G", "A"];
export const SCALES = ["majorPent", "minorPent", "major"];
export const STYLES = ["sunny", "lofi", "march"];
export const GRANULARITIES = ["syllable", "letter"];
export const MODES = ["sing", "speak"];
export const SPECIES = ["cat", "bear", "bunny", "bird"];
export const ACCESSORIES = ["none", "bow", "hat", "glasses"];

export const EXAMPLE_LINES = [
  "Hello hello, sunny day!",
  "We sing and play all day",
  "La la loud and proud...",
];

function defaultCharacter() {
  return { species: "cat", colorIndex: 2, accessory: "none", name: "Pip" };
}

export function defaultState() {
  return {
    lines: EXAMPLE_LINES.map((text) => ({ text, performer: 0 })),
    performers: [{ voiceId: DEFAULT_VOICE_ID, character: defaultCharacter() }],
    mode: "sing",
    granularity: "syllable",
    seed: 12345,
    style: "sunny",
    tempo: 100,
    key: "C",
    scale: "majorPent",
    backingOn: true,
    backingVol: 0.6,
    voiceVol: 0.9,
    playing: false,
  };
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function oneOf(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function sanitizeCharacter(raw, notices) {
  const c = raw && typeof raw === "object" ? raw : {};
  return {
    species: oneOf(c.species, SPECIES, "cat"),
    colorIndex: Math.round(clampNumber(c.colorIndex, 0, 7, 2)),
    accessory: oneOf(c.accessory, ACCESSORIES, "none"),
    name: (typeof c.name === "string" && c.name.trim()
      ? c.name.trim()
      : "Pip"
    ).slice(0, LIMITS.maxNameChars),
  };
}

function sanitizePerformers(raw, notices) {
  const list = Array.isArray(raw) ? raw.slice(0, LIMITS.maxPerformers) : [];
  const performers = list.map((p) => {
    const performer = p && typeof p === "object" ? p : {};
    let voiceId = performer.voiceId;
    if (!isKnownVoice(voiceId)) {
      if (voiceId !== undefined) {
        notices.push(`Unknown voice "${String(voiceId).slice(0, 32)}" — using ${DEFAULT_VOICE_ID}.`);
      }
      voiceId = DEFAULT_VOICE_ID;
    }
    return {
      voiceId,
      character: sanitizeCharacter(performer.character, notices),
      tuning: sanitizeTuning(performer.tuning),
    };
  });
  if (performers.length === 0) {
    performers.push({ voiceId: DEFAULT_VOICE_ID, character: defaultCharacter() });
  }
  return performers;
}

function sanitizeLines(raw, performerCount) {
  const list = Array.isArray(raw) ? raw.slice(0, LIMITS.maxLines) : [];
  let budget = LIMITS.maxLyricChars;
  const lines = list.map((line, i) => {
    const entry = line && typeof line === "object" ? line : {};
    let text = typeof entry.text === "string" ? entry.text : "";
    if (text.length > budget) text = text.slice(0, Math.max(0, budget));
    budget -= text.length;
    let performer = entry.performer;
    if (performer !== "all") {
      const n = Number(performer);
      performer = Number.isInteger(n) && n >= 0 && n < performerCount ? n : 0;
    }
    return { text, performer };
  });
  return lines;
}

/**
 * Returns { state, notices } where state is a fully-validated copy.
 * Never throws on bad input; anything unusable falls back to defaults.
 */
export function sanitizeState(input) {
  const notices = [];
  const raw = input && typeof input === "object" ? input : {};
  const defaults = defaultState();
  const performers = sanitizePerformers(raw.performers, notices);

  const hasLines = Array.isArray(raw.lines) && raw.lines.length > 0;
  const lines = hasLines
    ? sanitizeLines(raw.lines, performers.length)
    : defaults.lines;

  const seedNumber = Number(raw.seed);
  const seed = Number.isFinite(seedNumber) ? Math.floor(seedNumber) : defaults.seed;

  return {
    notices,
    state: {
      lines,
      performers,
      mode: oneOf(raw.mode, MODES, defaults.mode),
      granularity: oneOf(raw.granularity, GRANULARITIES, defaults.granularity),
      seed,
      style: oneOf(raw.style, STYLES, defaults.style),
      tempo: Math.round(clampNumber(raw.tempo, LIMITS.tempoMin, LIMITS.tempoMax, defaults.tempo)),
      key: oneOf(raw.key, KEYS, defaults.key),
      scale: oneOf(raw.scale, SCALES, defaults.scale),
      backingOn: raw.backingOn !== undefined ? Boolean(raw.backingOn) : defaults.backingOn,
      backingVol: clampNumber(raw.backingVol, 0, 1, defaults.backingVol),
      voiceVol: clampNumber(raw.voiceVol, 0, 1, defaults.voiceVol),
      playing: false, // transient; never persisted or shared (§12)
    },
  };
}

/** Small pub/sub store. Mutations go through setState(), which re-validates. */
export function createState(initial) {
  let current = sanitizeState(initial ?? defaultState()).state;
  const listeners = new Set();
  return {
    getState() {
      return current;
    },
    setState(patch) {
      const merged = { ...current, ...(patch ?? {}) };
      current = sanitizeState(merged).state;
      for (const fn of listeners) fn(current);
      return current;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

/** State as it should be persisted/shared: no transient `playing`. */
export function toPersistable(state) {
  const { playing, ...rest } = state;
  return rest;
}
