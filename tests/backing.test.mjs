import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  generateBacking,
  getChord,
  playBass,
  playChord,
  playHat,
  playKick,
} from "../js/backing.js";
import { defaultState } from "../js/state.js";
import { makeFakeCtx } from "./fake-ctx.mjs";

describe("generateBacking (Sunny Town)", () => {
  const events = generateBacking(defaultState(), 8); // 2 bars

  it("emits kick/hat/bass/chord events per bar", () => {
    const count = (type) => events.filter((e) => e.type === type).length;
    assert.equal(count("kick"), 4); // 2 per bar
    assert.equal(count("hat"), 16); // 8ths: 8 per bar
    assert.equal(count("bass"), 6); // 3 per bar
    assert.equal(count("chord"), 4); // stabs on 1 and 3
  });

  it("keeps every event inside the timeline", () => {
    for (const e of events) assert.ok(e.beat >= 0 && e.beat < 8);
  });

  it("bar 1 chord is I (C E G) in key C; bar 2 is vi", () => {
    const barPcs = (bar) => getChord("sunny", "C", bar).pcs;
    assert.deepEqual([...barPcs(0)].sort((a, b) => a - b), [0, 4, 7]);
    assert.deepEqual([...barPcs(1)].sort((a, b) => a - b), [0, 4, 9]);
    const stab = events.find((e) => e.type === "chord");
    assert.deepEqual(
      stab.midis.map((m) => ((m % 12) + 12) % 12).sort((a, b) => a - b),
      [0, 4, 7],
    );
  });

  it("transposes with the key", () => {
    const gChord = getChord("sunny", "G", 0).pcs;
    assert.deepEqual([...gChord].sort((a, b) => a - b), [2, 7, 11]); // G B D
  });
});

describe("Lazy Lofi & Silly March (Phase 4 styles)", () => {
  it("lofi: ii-V-I-vi progression with long mellow chords and soft hats", () => {
    const state = { ...defaultState(), style: "lofi" };
    const pcs = [0, 1, 2, 3].map((bar) => [...getChord("lofi", "C", bar).pcs].sort((a, b) => a - b));
    assert.deepEqual(pcs, [[2, 5, 9], [2, 7, 11], [0, 4, 7], [0, 4, 9]]);
    const events = generateBacking(state, 4);
    const chords = events.filter((e) => e.type === "chord");
    assert.equal(chords.length, 2);
    assert.ok(chords.every((c) => c.durBeats === 1.8 && c.waveform === "triangle"));
    const hats = events.filter((e) => e.type === "hat");
    assert.ok(hats.every((h) => h.velocity <= 0.28), "brushed, quiet hats");
    assert.equal(events.filter((e) => e.type === "snare").length, 0);
  });

  it("march: snare on 1 & 3, oompah bass every beat, square chords", () => {
    const state = { ...defaultState(), style: "march" };
    const events = generateBacking(state, 4);
    const snares = events.filter((e) => e.type === "snare");
    assert.deepEqual(snares.map((e) => e.beat), [1, 3]);
    const bass = events.filter((e) => e.type === "bass");
    assert.deepEqual(bass.map((e) => e.beat), [0, 1, 2, 3]);
    assert.deepEqual(bass.map((e) => e.midi - bass[0].midi), [0, 7, 0, 7]);
    const chords = events.filter((e) => e.type === "chord");
    assert.ok(chords.length === 2 && chords.every((c) => c.waveform === "square"));
    // I-IV-I-V in C
    const prog = [0, 1, 2, 3].map((bar) => getChord("march", "C", bar).rootRel);
    assert.deepEqual(prog, [0, 5, 0, 7]);
  });

  it("unknown styles fall back to Sunny Town", () => {
    const a = generateBacking({ ...defaultState(), style: "sunny" }, 4);
    const b = generateBacking({ ...defaultState(), style: "bogus" }, 4);
    assert.deepEqual(
      b.map((e) => e.type),
      a.map((e) => e.type),
    );
  });

  it("march chord playback uses square-wave fundamentals", () => {
    const { ctx, oscillators } = makeFakeCtx();
    playChord(ctx, ctx.createGain(), 0, 0.4, [60, 64, 67], 0.5, "square");
    assert.equal(oscillators.filter((o) => o.type === "square").length, 3);
  });
});

describe("backing instruments", () => {
  it("kick starts/stops an oscillator with a pitch drop", () => {
    const { ctx, oscillators } = makeFakeCtx();
    playKick(ctx, ctx.createGain(), 1.0, 0.9);
    assert.equal(oscillators.length, 1);
    assert.equal(oscillators[0].startAt, 1.0);
    assert.ok(oscillators[0].stopAt > 1.0);
  });

  it("hat starts/stops a noise source", () => {
    const { ctx, noiseSources } = makeFakeCtx();
    playHat(ctx, ctx.createGain(), 0.5, 0.4);
    assert.equal(noiseSources.length, 1);
    assert.equal(noiseSources[0].startAt, 0.5);
    assert.ok(noiseSources[0].stopAt > 0.5);
  });

  it("bass plays one oscillator at pitch; chord plays pairs per note", () => {
    const { ctx, oscillators } = makeFakeCtx();
    const dest = ctx.createGain();
    playBass(ctx, dest, 0, 0.5, 36, 0.8);
    assert.equal(oscillators.length, 1);
    assert.ok(Math.abs(oscillators[0].frequency._value - 65.41) < 0.1); // C2
    playChord(ctx, dest, 1, 0.4, [60, 64, 67], 0.5);
    assert.equal(oscillators.length, 1 + 6); // fundamental + octave per note
  });
});
