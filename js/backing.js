// Backing music (DESIGN §8): event generation + synthesized instruments.
// All three styles are data objects below (Sunny Town, Lazy Lofi, Silly
// March) sharing the same generation/instrument code paths.
// Events are part of the compiled timeline like vocal events; the player
// routes them to a separate gain so backing can be muted independently.

import { KEY_ROOT_MIDI, KEY_PC } from "./melody.js?v=20261210a";
import { getNoiseBuffer } from "./noise.js?v=20261210a";

// Chord pitch classes are relative semitones from the key root, root first.
export const BACKING_STYLES = {
  sunny: {
    name: "Sunny Town",
    progression: [
      [0, 4, 7], // I
      [9, 0, 4], // vi
      [5, 9, 0], // IV
      [7, 11, 2], // V
    ],
    kickBeats: [0, 2],
    hatEvery: 0.5,
    bassPattern: [
      { beat: 0, rel: 0, durBeats: 0.9 },
      { beat: 2, rel: 0, durBeats: 0.9 },
      { beat: 3, rel: 7, durBeats: 0.8 },
    ],
    chordBeats: [1, 3],
    chordDurBeats: 0.45,
    chordWaveform: "triangle",
  },
  lofi: {
    name: "Lazy Lofi",
    // ii–V–I–vi, brushed hats, mellow sustained chords (§8).
    progression: [
      [2, 5, 9], // ii
      [7, 11, 2], // V
      [0, 4, 7], // I
      [9, 0, 4], // vi
    ],
    kickBeats: [0, 2],
    kickVelMul: 0.65,
    hatEvery: 0.5,
    hatVelMul: 0.55,
    bassPattern: [
      { beat: 0, rel: 0, durBeats: 1.8 },
      { beat: 2, rel: 0, durBeats: 1.1 },
      { beat: 3, rel: 7, durBeats: 0.8 },
    ],
    chordBeats: [0, 2],
    chordDurBeats: 1.8,
    chordWaveform: "triangle",
  },
  march: {
    name: "Silly March",
    // I–IV–I–V, oompah bass + snare, kazoo-ish square chords (§8).
    progression: [
      [0, 4, 7], // I
      [5, 9, 0], // IV
      [0, 4, 7], // I
      [7, 11, 2], // V
    ],
    kickBeats: [0, 2],
    kickVelMul: 1.05,
    hatEvery: 0.5,
    hatVelMul: 0.85,
    snareBeats: [1, 3],
    bassPattern: [
      { beat: 0, rel: 0, durBeats: 0.45 },
      { beat: 1, rel: 7, durBeats: 0.45 },
      { beat: 2, rel: 0, durBeats: 0.45 },
      { beat: 3, rel: 7, durBeats: 0.45 },
    ],
    chordBeats: [1, 3],
    chordDurBeats: 0.4,
    chordWaveform: "square",
  },
};

export function getChord(styleId, key, barIndex) {
  const style = BACKING_STYLES[styleId] ?? BACKING_STYLES.sunny;
  const rel = style.progression[((barIndex % style.progression.length) + style.progression.length) % style.progression.length];
  const keyPc = KEY_PC[key] ?? 0;
  return {
    rootRel: rel[0],
    pcs: rel.map((pc) => (keyPc + pc) % 12), // absolute pitch classes
  };
}

function chordVoicing(rootMidi, rootRel, pcs) {
  const base = rootMidi - 12 + rootRel;
  // Pitch classes relative to the chord root, ascending from the base note.
  return pcs
    .map((pc) => {
      const rootPc = (((base % 12) + 12) % 12);
      const rel = (((pc - rootPc) % 12) + 12) % 12;
      return base + rel;
    })
    .sort((a, b) => a - b);
}

/** Backing events for totalBeats (multiple of 4), bars aligned to phrases. */
export function generateBacking(state, totalBeats) {
  const style = BACKING_STYLES[state.style] ?? BACKING_STYLES.sunny;
  const rootMidi = KEY_ROOT_MIDI[state.key] ?? 60;
  const events = [];
  const bars = Math.round(totalBeats / 4);

  for (let bar = 0; bar < bars; bar++) {
    const barStart = bar * 4;
    const chord = getChord(state.style, state.key, bar);
    const bassRoot = rootMidi - 24 + chord.rootRel;

    for (const beat of style.kickBeats) {
      events.push({
        type: "kick",
        beat: barStart + beat,
        velocity: (beat === 0 ? 0.9 : 0.7) * (style.kickVelMul ?? 1),
      });
    }
    for (const beat of style.snareBeats ?? []) {
      events.push({ type: "snare", beat: barStart + beat, velocity: 0.8 });
    }
    for (let b = 0; b < 4; b += style.hatEvery) {
      events.push({
        type: "hat",
        beat: barStart + b,
        velocity: (b % 1 === 0 ? 0.5 : 0.28) * (style.hatVelMul ?? 1),
      });
    }
    for (const note of style.bassPattern) {
      events.push({
        type: "bass",
        beat: barStart + note.beat,
        durBeats: note.durBeats,
        midi: bassRoot + note.rel,
        velocity: 0.8,
      });
    }
    const midis = chordVoicing(rootMidi, chord.rootRel, chord.pcs);
    for (const beat of style.chordBeats) {
      events.push({
        type: "chord",
        beat: barStart + beat,
        durBeats: style.chordDurBeats ?? 0.45,
        midis,
        velocity: 0.5,
        waveform: style.chordWaveform ?? "triangle",
      });
    }
  }
  return events;
}

// --- Instruments (all synthesized; Phase 4 styles reuse these) ------------

export function playKick(ctx, destination, startSec, velocity = 0.9) {
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(120, startSec);
  osc.frequency.exponentialRampToValueAtTime(40, startSec + 0.11);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0.001, velocity), startSec);
  gain.gain.exponentialRampToValueAtTime(0.001, startSec + 0.18);

  osc.connect(gain);
  gain.connect(destination);
  osc.start(startSec);
  osc.stop(startSec + 0.22);
}

export function playHat(ctx, destination, startSec, velocity = 0.4) {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  src.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.setValueAtTime(7000, startSec);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0.001, velocity * 0.22), startSec);
  gain.gain.exponentialRampToValueAtTime(0.001, startSec + 0.05);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  src.start(startSec, Math.random() * 0.5);
  src.stop(startSec + 0.09);
}

export function playSnare(ctx, destination, startSec, velocity = 0.7) {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  src.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(1800, startSec);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0.001, velocity * 0.5), startSec);
  gain.gain.exponentialRampToValueAtTime(0.001, startSec + 0.12);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  src.start(startSec, Math.random() * 0.5);
  src.stop(startSec + 0.16);
}

export function playBass(ctx, destination, startSec, durSec, midi, velocity = 0.8) {
  const osc = ctx.createOscillator();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(440 * 2 ** ((midi - 69) / 12), startSec);

  const gain = ctx.createGain();
  const peak = Math.max(0.001, velocity * 0.55);
  gain.gain.setValueAtTime(0.001, startSec);
  gain.gain.linearRampToValueAtTime(peak, startSec + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.001, startSec + Math.max(0.08, durSec));

  osc.connect(gain);
  gain.connect(destination);
  osc.start(startSec);
  osc.stop(startSec + Math.max(0.08, durSec) + 0.05);
}

export function playChord(ctx, destination, startSec, durSec, midis, velocity = 0.5, waveform = "triangle") {
  const dur = Math.max(0.08, durSec);
  for (const midi of midis) {
    for (const [mult, level] of [[1, 1], [2, 0.35]]) {
      const osc = ctx.createOscillator();
      osc.type = mult === 1 ? waveform : "sine";
      osc.frequency.setValueAtTime(440 * 2 ** ((midi - 69) / 12) * mult, startSec);

      const gain = ctx.createGain();
      const peak = Math.max(0.001, velocity * 0.16 * level);
      gain.gain.setValueAtTime(0.001, startSec);
      gain.gain.linearRampToValueAtTime(peak, startSec + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, startSec + dur);

      osc.connect(gain);
      gain.connect(destination);
      osc.start(startSec);
      osc.stop(startSec + dur + 0.05);
    }
  }
}
