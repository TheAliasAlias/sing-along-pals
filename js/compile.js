// compileSong(state) -> timeline. Pure: same state + seed => same timeline
// (DESIGN §4). Pipeline: lines -> units (lyrics.js) -> notes (melody.js,
// seeded from a hash of the lyrics + state.seed) + backing events
// (backing.js), merged into one beat-sorted event list. Backing events are
// always included; muting/volume is a player-side gain, so live playback
// and offline export route identically.

import { sanitizeState } from "./state.js?v=20261210a";
import { textToLineUnits, unitsForLine } from "./lyrics.js?v=20261210a";
import {
  KEY_ROOT_MIDI,
  degreeToMidi,
  hashString,
  melodyForLine,
  mulberry32,
} from "./melody.js?v=20261210a";
import { generateBacking, getChord } from "./backing.js?v=20261210a";

/**
 * Speak mode: each line is one eSpeak utterance with natural prosody, played
 * over the same backing. No melody, so no pitch shifting.
 */
function compileSpeak(state) {
  const events = [];
  let phraseStartBeat = 0;
  state.lines.forEach((line, lineIndex) => {
    const units = unitsForLine(line.text, "syllable", lineIndex);
    const performerIndex = line.performer === "all" ? 0 : line.performer;
    const performer = state.performers[performerIndex] ?? state.performers[0];
    const bars = Math.max(2, Math.ceil((units.length * 1.1) / 4));
    const phraseBeats = bars * 4;

    events.push({
      type: "cue",
      kind: "line-start",
      beat: phraseStartBeat,
      lineIndex,
      text: line.text,
      units,
    });
    events.push({
      type: "speak",
      beat: phraseStartBeat,
      durBeats: phraseBeats,
      text: line.text,
      lineIndex,
      performerIndex,
      voiceId: performer.voiceId,
      tuning: performer.tuning,
      units,
    });
    events.push({
      type: "cue",
      kind: "speak-start",
      beat: phraseStartBeat,
      lineIndex,
      performerIndex,
      durBeats: phraseBeats,
    });
    phraseStartBeat += phraseBeats;
  });

  const totalBeats = Math.max(8, phraseStartBeat);
  events.push(...generateBacking(state, totalBeats));
  events.sort((a, b) => a.beat - b.beat);
  return { bpm: state.tempo, countInBeats: 0, totalBeats, events };
}

export function compileSong(inputState) {
  const { state } = sanitizeState(inputState);
  if (state.mode === "speak") return compileSpeak(state);
  const rootMidi = KEY_ROOT_MIDI[state.key] ?? 60;

  const linesText = state.lines.map((l) => l.text).join("\n");
  const rand = mulberry32((hashString(linesText) ^ Math.imul(state.seed | 0, 2654435761)) >>> 0);

  const lineUnits = textToLineUnits(state.lines, state.granularity);
  if (lineUnits.length === 0) {
    lineUnits.push({ text: "", performer: 0, units: [] });
  }

  const events = [];
  let phraseStartBeat = 0;
  let startBar = 0;

  for (const [lineIndex, line] of lineUnits.entries()) {
    const performerIndex = line.performer === "all" ? 0 : line.performer;
    const performer = state.performers[performerIndex] ?? state.performers[0];

    const { notes, phraseBeats } = melodyForLine(line.units, {
      rand,
      scale: state.scale,
      rootMidi,
      startBar,
      chordPcsAtBar: (absBar) => getChord(state.style, state.key, absBar).pcs,
    });

    events.push({
      type: "cue",
      kind: "line-start",
      beat: phraseStartBeat,
      lineIndex,
      text: line.text,
      units: line.units,
    });
    // "all" lines: every performer sings; non-lead voices harmonize a
    // scale third (+2 scale steps) above the lead (§7c). Other lines are
    // sung only by their assigned performer.
    const isAll = line.performer === "all";
    const singerIndexes = isAll
      ? state.performers.map((_, idx) => idx)
      : [performerIndex];

    const midiFor = (singerIndex, noteIndex) => {
      const n = notes[noteIndex];
      if (!n) return null;
      return singerIndex === performerIndex
        ? n.midi
        : degreeToMidi(rootMidi, state.scale, n.degree + 2); // a third above
    };

    notes.forEach((note, unitIndex) => {
      const beat = phraseStartBeat + note.beat;
      const prevVowel = unitIndex > 0 ? (notes[unitIndex - 1].unit.vowel ?? null) : null;
      for (const singerIndex of singerIndexes) {
        const singer = state.performers[singerIndex] ?? performer;
        const tuning = singer.tuning;
        const midi = midiFor(singerIndex, unitIndex);
        const prevMidi = midiFor(singerIndex, unitIndex - 1);
        const nextMidi = midiFor(singerIndex, unitIndex + 1);
        events.push({
          type: "vocal",
          beat,
          durBeats: note.durBeats,
          midi,
          velocity: note.velocity,
          performerIndex: singerIndex,
          voiceId: singer.voiceId,
          unit: note.unit,
          lineIndex,
          accent: note.unit.accent ?? null,
          prevVowel,
          prevMidi,
          nextMidi,
          tuning,
        });
        events.push({
          type: "cue",
          kind: "unit-start",
          beat,
          lineIndex,
          performerIndex: singerIndex,
          unit: note.unit,
          unitIndex,
          durBeats: note.durBeats,
          velocity: note.velocity,
          midi,
          accent: note.unit.accent ?? null,
        });
      }
    });

    phraseStartBeat += phraseBeats;
    startBar += phraseBeats / 4;
  }

  const totalBeats = Math.max(8, phraseStartBeat);
  events.push(...generateBacking(state, totalBeats));
  events.sort((a, b) => a.beat - b.beat);

  return {
    bpm: state.tempo,
    countInBeats: 0,
    totalBeats,
    events,
  };
}
