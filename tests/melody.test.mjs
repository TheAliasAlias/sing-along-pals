import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { unitsForLine } from "../js/lyrics.js";
import {
  degreeToMidi,
  letterOffsetSteps,
  melodyForLine,
  mulberry32,
} from "../js/melody.js";

const relPc = (midi, root = 60) => ((midi - root) % 12 + 12) % 12;

function melodyFor(text, seed, opts = {}) {
  const units = unitsForLine(text, opts.granularity ?? "syllable");
  return melodyForLine(units, {
    rand: mulberry32(seed),
    scale: opts.scale ?? "majorPent",
    rootMidi: 60,
    startBar: 0,
    chordPcsAtBar: opts.chordPcsAtBar ?? (() => null),
  });
}

describe("melodyForLine", () => {
  it("is deterministic for the same seed, different for another", () => {
    const long = "banana banana hello happy sunny day singing";
    const a = melodyFor(long, 42);
    const b = melodyFor(long, 42);
    assert.deepEqual(a.notes, b.notes);
    const c = melodyFor(long, 7);
    assert.notDeepEqual(
      a.notes.map((n) => n.midi),
      c.notes.map((n) => n.midi),
    );
  });

  it("keeps notes in range (root .. root+octave+fifth) and on the scale", () => {
    const { notes } = melodyFor("hello there sunny banana world sing along", 99);
    const pent = new Set([0, 2, 4, 7, 9]);
    for (const note of notes) {
      assert.ok(note.midi >= 60 && note.midi <= 60 + 19, `midi ${note.midi} in range`);
      assert.ok(pent.has(relPc(note.midi)), `midi ${note.midi} on major pentatonic`);
    }
  });

  it("phrase length is a whole number of bars, minimum 2 bars", () => {
    assert.equal(melodyFor("hi", 1).phraseBeats, 8);
    const long = melodyFor("banana banana banana banana banana banana banana banana", 1);
    assert.equal(long.phraseBeats % 4, 0);
    assert.ok(long.phraseBeats >= 8);
  });

  it("notes never overlap the next onset", () => {
    const { notes } = melodyFor("hello happy banana, sunny day!", 5);
    for (let i = 0; i < notes.length - 1; i++) {
      assert.ok(notes[i].beat + notes[i].durBeats <= notes[i + 1].beat + 1e-9);
    }
  });

  it("resolves phrase endings to tonic or fifth pitch classes", () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const { notes } = melodyFor("hello sunny day", seed);
      assert.ok([0, 7].includes(relPc(notes.at(-1).midi)), `seed ${seed} ending pc`);
    }
  });

  it("question endings land on second or fifth", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { notes } = melodyFor("are you coming?", seed);
      assert.ok([2, 7].includes(relPc(notes.at(-1).midi)), `seed ${seed} ? ending pc`);
    }
  });

  it("snaps downbeat notes to chord tones", () => {
    const { notes } = melodyFor("banana banana banana banana banana", 11, {
      chordPcsAtBar: () => [0, 4, 7], // C major pitch classes
    });
    const downbeats = notes.filter((n) => n.beat % 4 === 0);
    assert.ok(downbeats.length >= 2);
    for (const note of downbeats) {
      assert.ok([0, 4, 7].includes(relPc(note.midi)), `downbeat midi ${note.midi} is a chord tone`);
    }
  });

  it("excited units are louder", () => {
    const calm = melodyFor("wow", 3).notes[0].velocity;
    const excited = melodyFor("wow!", 3).notes[0].velocity;
    assert.ok(excited > calm);
  });

  it("letter mode stays on scale and uses fixed letter offsets", () => {
    assert.equal(letterOffsetSteps("a"), -2);
    assert.equal(letterOffsetSteps("b"), -1);
    assert.equal(letterOffsetSteps("c"), 0);
    assert.equal(letterOffsetSteps("f"), -2); // repeats every 5 letters
    const { notes } = melodyFor("hello", 21, { granularity: "letter" });
    const pent = new Set([0, 2, 4, 7, 9]);
    assert.equal(notes.length, 5);
    for (const note of notes) assert.ok(pent.has(relPc(note.midi)));
    // 16th-note grid: onsets are quarter-beat multiples.
    for (const note of notes) assert.equal(note.beat % 0.25, 0);
  });

  it("degreeToMidi maps degrees across octaves", () => {
    assert.equal(degreeToMidi(60, "majorPent", 0), 60);
    assert.equal(degreeToMidi(60, "majorPent", 5), 72);
    assert.equal(degreeToMidi(60, "majorPent", 7), 76);
  });
});
