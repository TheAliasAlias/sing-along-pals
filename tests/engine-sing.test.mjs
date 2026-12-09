import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { playSing } from "../js/engine-sing.js";
import { getVoice } from "../js/voices.js";
import { makeFakeCtx } from "./fake-ctx.mjs";

const note = (extra = {}) => ({
  midi: 60,
  velocity: 0.9,
  unit: { kind: "syllable", vowel: "a", isVowel: true, onset: "l" },
  ...extra,
});

describe("playSing", () => {
  it("sustains a sawtooth for the full note with formant filters and vibrato", () => {
    const { ctx, oscillators, filters } = makeFakeCtx();
    playSing(ctx, ctx.createGain(), 1.0, 1.2, note(), getVoice("songful"));
    const saw = oscillators.find((o) => o.type === "sawtooth");
    assert.ok(saw, "sawtooth carrier");
    assert.equal(saw.startAt, 1.0);
    assert.ok(saw.stopAt > 1.0 + 1.2 && saw.stopAt < 1.0 + 1.2 + 0.3, "stops after note + release");
    // Songful transpose +12: midi 60 -> 72.
    assert.ok(Math.abs(saw.frequency._value - 523.25) < 0.1);
    // Pitch scoop: detune starts flat.
    assert.equal(saw.detune._value, -45);
    assert.ok(saw.detune.ramps.some((r) => r.value === 0), "detune scoops to pitch");

    const bandpasses = filters.filter((f) => f.type === "bandpass");
    assert.ok(bandpasses.length >= 3, "formant bandpasses (F1, F2, derived F3)");
    // Note onset is consonant "l": F1 starts at neutral uh (450) and ramps
    // to Songful vowel a F1 (850).
    assert.equal(bandpasses[0].frequency._value, 450);
    assert.ok(bandpasses[0].frequency.ramps.some((r) => r.value === 850));

    // Vibrato LFO present (sine) for a depthCents > 0 voice.
    assert.ok(oscillators.some((o) => o.type === "sine"), "vibrato LFO");
  });

  it("interpolates formants from the previous vowel", () => {
    const { ctx, filters } = makeFakeCtx();
    playSing(ctx, ctx.createGain(), 0, 0.8, note({ prevVowel: "e" }), getVoice("songful"));
    const first = filters.find((f) => f.type === "bandpass");
    // Starts at Songful 'e' F1 (450) and ramps to 'a' F1 (850).
    assert.equal(first.frequency._value, 450);
    assert.ok(first.frequency.ramps.some((r) => r.value === 850 && Math.abs(r.time - 0.05) < 1e-9));
  });

  it("letter-mode consonants use the neutral uh formant", () => {
    const { ctx, filters } = makeFakeCtx();
    playSing(
      ctx,
      ctx.createGain(),
      0,
      0.2,
      note({ unit: { kind: "letter", vowel: "a", isVowel: false, letter: "t", onset: "t" } }),
      getVoice("songful"),
    );
    const first = filters.find((f) => f.type === "bandpass");
    assert.equal(first.frequency._value, 450); // uh F1, not 'a' 850
  });

  it("scales formants for deep voices", () => {
    const { ctx, filters } = makeFakeCtx();
    playSing(ctx, ctx.createGain(), 0, 0.8, note(), getVoice("baritone"));
    const first = filters.find((f) => f.type === "bandpass");
    // Consonant onset "l": starts at uh F1 scaled (450*0.78), ramps to a F1 scaled.
    assert.ok(Math.abs(first.frequency._value - 450 * 0.78) < 0.01);
    assert.ok(first.frequency.ramps.some((r) => Math.abs(r.value - 750 * 0.78) < 0.01));
  });

  it("very short notes still schedule a stop and no negative times", () => {
    const { ctx, oscillators } = makeFakeCtx();
    playSing(ctx, ctx.createGain(), 2.0, 0.06, note(), getVoice("baritone"));
    const saw = oscillators.find((o) => o.type === "sawtooth");
    assert.ok(saw.stopAt > saw.startAt);
  });
});
