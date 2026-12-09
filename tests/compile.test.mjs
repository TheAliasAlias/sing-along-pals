import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compileSong } from "../js/compile.js";
import { defaultState } from "../js/state.js";
import { DEFAULT_VOICE_ID } from "../js/voices.js";

const vocals = (t) => t.events.filter((e) => e.type === "vocal");

describe("compileSong (Phase 1)", () => {
  it("is deterministic: same state => identical timeline", () => {
    const state = defaultState();
    assert.deepEqual(compileSong(state), compileSong(state));
  });

  it("remixing the seed changes the melody but not the structure", () => {
    const state = defaultState();
    const a = compileSong(state);
    const b = compileSong({ ...state, seed: 777 });
    assert.notDeepEqual(vocals(a).map((v) => v.midi), vocals(b).map((v) => v.midi));
    assert.equal(a.totalBeats, b.totalBeats);
    assert.equal(vocals(a).length, vocals(b).length);
  });

  it("events are beat-sorted and totalBeats is a whole number of bars", () => {
    const timeline = compileSong(defaultState());
    const beats = timeline.events.map((e) => e.beat);
    assert.deepEqual(beats, [...beats].sort((x, y) => x - y));
    assert.equal(timeline.totalBeats % 4, 0);
    assert.ok(timeline.totalBeats >= 8);
  });

  it("includes Sunny Town backing events aligned to the timeline", () => {
    const timeline = compileSong(defaultState());
    const types = new Set(timeline.events.map((e) => e.type));
    for (const type of ["kick", "hat", "bass", "chord", "vocal", "cue"]) {
      assert.ok(types.has(type), `has ${type} events`);
    }
    for (const e of timeline.events) {
      if (e.type !== "cue") assert.ok(e.beat < timeline.totalBeats);
    }
  });

  it("honors tempo as bpm and transposes by key", () => {
    const state = defaultState();
    assert.equal(compileSong({ ...state, tempo: 120 }).bpm, 120);
    const rootPc = (t) => {
      // Lowest vocal midi modulo 12 is not the root in general; instead
      // compare with all else equal — G key shifts every note by +7 semis.
      return vocals(t).map((v) => v.midi);
    };
    const cNotes = rootPc(compileSong({ ...state, key: "C" }));
    const gNotes = rootPc(compileSong({ ...state, key: "G" }));
    assert.deepEqual(gNotes, cNotes.map((m) => m + 7));
  });

  it("letter mode produces one vocal note per letter", () => {
    const state = {
      ...defaultState(),
      granularity: "letter",
      lines: [{ text: "hi", performer: 0 }],
    };
    const timeline = compileSong(state);
    assert.equal(vocals(timeline).length, 2);
    assert.ok(vocals(timeline).every((v) => v.unit.kind === "letter"));
  });

  it("falls back to la units for empty lyrics", () => {
    const timeline = compileSong({
      ...defaultState(),
      lines: [{ text: "", performer: 0 }],
    });
    assert.ok(vocals(timeline).length >= 1);
    assert.ok(vocals(timeline).every((v) => v.unit.text === "la"));
  });

  it("falls back to the default voice for unknown voiceIds", () => {
    const state = defaultState();
    state.performers = [{ voiceId: "nope", character: state.performers[0].character }];
    const timeline = compileSong(state);
    assert.ok(vocals(timeline).every((v) => v.voiceId === DEFAULT_VOICE_ID));
  });

  it("cues carry what visuals need: line units and note envelopes", () => {
    const timeline = compileSong(defaultState());
    const lineStart = timeline.events.find((e) => e.type === "cue" && e.kind === "line-start");
    const unitStarts = timeline.events.filter((e) => e.type === "cue" && e.kind === "unit-start");
    assert.ok(Array.isArray(lineStart.units) && lineStart.units.length >= 1);
    assert.ok(unitStarts.length >= 1);
    for (const cue of unitStarts) {
      assert.ok(Number.isInteger(cue.unitIndex));
      assert.ok(cue.durBeats > 0 && cue.unit && typeof cue.unit.text === "string");
    }
    // Vocal events record the previous vowel for sing-engine formant glides.
    const line1Vocals = vocals(timeline).filter((v) => v.lineIndex === 1);
    if (line1Vocals.length > 1) {
      assert.equal(line1Vocals[1].prevVowel, line1Vocals[0].unit.vowel);
      assert.equal(line1Vocals[0].prevVowel, null);
      // Neighbour pitches let engines portamento between syllables.
      assert.equal(line1Vocals[1].prevMidi, line1Vocals[0].midi);
      assert.equal(line1Vocals[0].nextMidi, line1Vocals[1].midi);
      assert.equal(line1Vocals[0].prevMidi, null);
      assert.equal(line1Vocals.at(-1).nextMidi, null);
    }
  });

  it("'all' lines sing every performer, non-leads a third above the lead", () => {
    const state = defaultState();
    state.performers.push(
      { voiceId: "mumbly", character: state.performers[0].character },
      { voiceId: "momo", character: state.performers[0].character },
    );
    state.lines = [{ text: "hello sunny day", performer: "all" }];
    const timeline = compileSong(state);
    const lineVocals = vocals(timeline).filter((v) => v.lineIndex === 0);
    const byPerformer = [0, 1, 2].map((i) => lineVocals.filter((v) => v.performerIndex === i));
    assert.ok(byPerformer.every((list) => list.length > 0 && list.length === byPerformer[0].length));
    assert.deepEqual(byPerformer.map((l) => l[0].voiceId), [DEFAULT_VOICE_ID, "mumbly", "momo"]);
    // Harmony is +2 scale steps above lead on the same unit (major pent:
    // +2 steps from degree 0 is +4 semitones; check a positive interval
    // that stays on the C major pentatonic).
    const pent = new Set([0, 2, 4, 7, 9]);
    for (let i = 0; i < byPerformer[0].length; i++) {
      const lead = byPerformer[0][i].midi;
      const harm = byPerformer[1][i].midi;
      assert.ok(harm > lead, "harmony above lead");
      assert.ok(pent.has(((harm - 60) % 12 + 12) % 12), "harmony stays in scale");
    }
    // One unit-start cue per singer per unit, so every mouth animates.
    const cues = timeline.events.filter((e) => e.type === "cue" && e.kind === "unit-start");
    assert.equal(cues.length, lineVocals.length);
  });

  it("uses the performer's voice for their lines", () => {
    const state = defaultState();
    state.performers.push({ voiceId: "mumbly", character: state.performers[0].character });
    state.lines = [
      { text: "hello", performer: 0 },
      { text: "hello", performer: 1 },
    ];
    const timeline = compileSong(state);
    const byLine = [0, 1].map(
      (i) => vocals(timeline).find((v) => v.lineIndex === i)?.voiceId,
    );
    assert.deepEqual(byLine, [DEFAULT_VOICE_ID, "mumbly"]);
  });
});

describe("speak mode", () => {
  const speakState = () => ({ ...defaultState(), mode: "speak" });

  it("emits one speech event per line and no sung notes", () => {
    const timeline = compileSong(speakState());
    const speak = timeline.events.filter((e) => e.type === "speak");
    assert.equal(speak.length, 3);
    assert.equal(vocals(timeline).length, 0);
    assert.ok(speak.every((e) => e.text.length > 0 && e.durBeats >= 8));
    assert.ok(speak.every((e) => e.voiceId));
  });

  it("keeps backing and line cues so karaoke and music still work", () => {
    const timeline = compileSong(speakState());
    const types = new Set(timeline.events.map((e) => e.type));
    for (const t of ["speak", "cue", "kick", "bass", "chord"]) assert.ok(types.has(t), t);
    const starts = timeline.events.filter((e) => e.type === "cue" && e.kind === "line-start");
    assert.equal(starts.length, 3);
    assert.ok(starts.every((c) => Array.isArray(c.units) && c.units.length > 0));
  });

  it("lays lines end to end without overlapping", () => {
    const timeline = compileSong(speakState());
    const speak = timeline.events.filter((e) => e.type === "speak").sort((a, b) => a.beat - b.beat);
    for (let i = 0; i < speak.length - 1; i++) {
      assert.ok(speak[i].beat + speak[i].durBeats <= speak[i + 1].beat + 1e-9);
    }
    assert.ok(timeline.totalBeats <= speak.at(-1).beat + speak.at(-1).durBeats + 4);
  });

  it("sing mode is unaffected", () => {
    const timeline = compileSong({ ...defaultState(), mode: "sing" });
    assert.equal(timeline.events.filter((e) => e.type === "speak").length, 0);
    assert.ok(vocals(timeline).length > 0);
  });
});
