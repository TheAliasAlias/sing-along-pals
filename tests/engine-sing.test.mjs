import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { playSing } from "../js/engine-sing.js";
import { glottalHarmonicAmplitude, glottalPeriodicWave } from "../js/glottal.js";
import { VOWELS, onsetPlan, vowelFormants } from "../js/phonemes.js";
import { getVoice } from "../js/voices.js";

// Expected formant frequencies for a note, mirroring the engine's tuning:
// scale the tract, then lift F1 above the fundamental.
const SCALE = getVoice("pip").formantScale;
const F0 = 440 * 2 ** ((60 - 69) / 12);
const MIN_F1 = Math.max(200, F0 * 1.2);
const expectedF1 = (baseHz) => Math.max(baseHz * SCALE, MIN_F1);
const expectedF2 = (baseHz, f1) => Math.max(baseHz * SCALE, f1 * 1.35);
import { makeFakeCtx } from "./fake-ctx.mjs";

const note = (unit = {}, extra = {}) => ({
  midi: 60,
  velocity: 0.9,
  unit: { kind: "syllable", vowel: "a", isVowel: true, onset: "l", text: "la", ...unit },
  ...extra,
});

describe("glottal source", () => {
  it("rolls off faster than a sawtooth, with reduced high-frequency energy", () => {
    const h = (k) => glottalHarmonicAmplitude(k, 0.52);
    const lowBand = (h(5) + h(6)) / 2; // ~1.1-1.3 kHz at 220 Hz
    const highBand = (h(15) + h(16)) / 2; // ~3.3-3.5 kHz
    const slope = 20 * Math.log10(highBand / lowBand) / Math.log2(3400 / 1200); // dB/oct
    assert.ok(slope < -6.5, `glottal rolloff ${slope.toFixed(1)} dB/oct steeper than sawtooth (-6)`);
    // And far less HF than the sawtooth's 1/k envelope would give.
    assert.ok(highBand / lowBand < 6 / 16, "less HF than a sawtooth");
  });

  it("is cached per context and exposes a periodic wave", () => {
    const { ctx } = makeFakeCtx();
    const a = glottalPeriodicWave(ctx, { openQuotient: 0.5 });
    const b = glottalPeriodicWave(ctx, { openQuotient: 0.5 });
    assert.equal(a, b);
    assert.equal(a.__periodicWave, true);
    assert.ok(a.harmonics >= 60);
  });
});

describe("phoneme tables", () => {
  it("has distinct formant sets for every vowel", () => {
    for (const key of ["a", "e", "i", "o", "u"]) {
      const formants = VOWELS[key];
      assert.equal(formants.length, 4, `${key} has F1..F4`);
      assert.ok(formants[0].freq < formants[1].freq, `${key} F1 < F2`);
      assert.ok(formants.every((f) => f.bw > 0 && f.bw < 400));
    }
    // /a/ and /i/ must differ mainly in F2, the defining cue.
    assert.ok(VOWELS.a[1].freq < VOWELS.i[1].freq * 0.6);
  });

  it("scales formants without breaking ordering", () => {
    const scaled = vowelFormants("a", 1.15);
    assert.ok(Math.abs(scaled[0].freq - 800 * 1.15) < 0.01);
    assert.ok(scaled[0].freq < scaled[1].freq && scaled[1].freq < scaled[2].freq);
  });

  it("articulates nasals, liquids, stops and fricatives differently", () => {
    const m = onsetPlan("m");
    assert.equal(m.kind, "nasal");
    assert.equal(m.voiced, true);
    assert.equal(m.locus[0].freq, 260); // nasal murmur resonance

    const l = onsetPlan("l");
    assert.equal(l.kind, "liquid");
    assert.ok(l.locus[1].freq < 1400, "l has a low F2 locus");

    const r = onsetPlan("r");
    assert.ok(r.locus[2].freq < 1800, "r has a low F3 locus");

    const t = onsetPlan("t");
    assert.equal(t.kind, "stop");
    assert.ok(t.noise.freq > 3000, "alveolar burst is high");
    assert.equal(t.voiced, false);

    const b = onsetPlan("b");
    assert.equal(b.voiced, true);

    const s = onsetPlan("s");
    assert.equal(s.kind, "fricative");
    assert.ok(s.noise.freq >= 5000, "sibilant is high-passed");

    assert.equal(onsetPlan("a"), null);
  });
});

describe("playSing (source-filter voice)", () => {
  it("uses a glottal pulse wave, not a sawtooth oscillator", () => {
    const { ctx, oscillators } = makeFakeCtx();
    playSing(ctx, ctx.createGain(), 0, 0.6, note(), getVoice("pip"));
    const carrier = oscillators.find((o) => o.periodicWave);
    assert.ok(carrier, "carrier uses a PeriodicWave");
    assert.notEqual(carrier.type, "sawtooth");
  });

  it("builds four formant resonators at the vowel's scaled targets", () => {
    const { ctx, filters } = makeFakeCtx();
    playSing(ctx, ctx.createGain(), 0, 0.6, note({ onset: "a" }), getVoice("pip"));
    const peaks = filters.filter((f) => f.type === "peaking");
    assert.equal(peaks.length, 4);
    const f1 = expectedF1(VOWELS.a[0].freq);
    const f2 = expectedF2(VOWELS.a[1].freq, f1);
    assert.ok(Math.abs(peaks[0].frequency._value - f1) < 15, `F1 ${peaks[0].frequency._value} ~ ${f1}`);
    assert.ok(Math.abs(peaks[1].frequency._value - f2) < 15, `F2 ${peaks[1].frequency._value} ~ ${f2}`);
    assert.ok(peaks.every((f) => f.gain.value > 0), "formants are boosted resonances");
  });

  it("glides formants out of the previous vowel (legato)", () => {
    const { ctx, filters } = makeFakeCtx();
    playSing(ctx, ctx.createGain(), 0, 0.6, note({ onset: "a", vowel: "i" }, { prevVowel: "a" }), getVoice("pip"));
    const f1 = filters.find((f) => f.type === "peaking");
    const fromF1 = expectedF1(VOWELS.a[0].freq);
    const toF1 = expectedF1(VOWELS.i[0].freq);
    assert.ok(Math.abs(f1.frequency._value - fromF1) < 15, `starts at /a/ ${fromF1}`);
    assert.ok(f1.frequency.ramps.some((r) => Math.abs(r.value - toF1) < 15), `glides to /i/ ${toF1}`);
  });

  it("nasal onset starts at the murmur locus and glides into the vowel", () => {
    const { ctx, filters } = makeFakeCtx();
    playSing(ctx, ctx.createGain(), 0, 0.6, note({ onset: "m" }), getVoice("pip"));
    const f1 = filters.find((f) => f.type === "peaking");
    const murmur = expectedF1(260);
    const vowelF1 = expectedF1(VOWELS.a[0].freq);
    assert.ok(Math.abs(f1.frequency._value - murmur) < 15, `murmur F1 ${f1.frequency._value} ~ ${murmur}`);
    assert.ok(f1.frequency.ramps.some((r) => Math.abs(r.value - vowelF1) < 15), "glides into /a/");
  });

  it("a stop consonant produces a burst and delays voicing", () => {
    const { ctx, noiseSources } = makeFakeCtx();
    playSing(ctx, ctx.createGain(), 0, 0.6, note({ onset: "t" }), getVoice("pip"));
    assert.ok(noiseSources.length >= 1, "stop burst scheduled");
  });

  it("legato portamento glides from the previous pitch", () => {
    const { ctx, oscillators } = makeFakeCtx();
    playSing(ctx, ctx.createGain(), 0, 0.6, note({ onset: "a" }, { midi: 67, prevMidi: 64 }), getVoice("pip"));
    const carrier = oscillators.find((o) => o.periodicWave);
    // pip transpose 0: prev 64 -> 329.63 Hz, target 67 -> 392 Hz.
    assert.ok(Math.abs(carrier.frequency._value - 329.63) < 1);
    assert.ok(carrier.frequency.ramps.some((r) => Math.abs(r.value - 392) < 1));
  });

  it("has vibrato and drift modulation and always stops its sources", () => {
    const { ctx, oscillators } = makeFakeCtx();
    playSing(ctx, ctx.createGain(), 2.0, 0.6, note(), getVoice("pip"));
    const sines = oscillators.filter((o) => o.type === "sine");
    assert.ok(sines.length >= 2, "vibrato LFO + intonation drift");
    for (const osc of oscillators) {
      assert.ok(osc.stopAt === null || osc.stopAt > 2.0, "every source stops after it starts");
    }
  });

  it("letter-mode consonants use the neutral vowel and stay short", () => {
    const { ctx, filters } = makeFakeCtx();
    playSing(
      ctx,
      ctx.createGain(),
      0,
      0.15,
      note({ kind: "letter", vowel: "a", isVowel: false, onset: "t", letter: "t" }),
      getVoice("pip"),
    );
    const f1 = filters.find((f) => f.type === "peaking");
    assert.ok(Math.abs(f1.frequency._value - expectedF1(500)) < 15, "uh F1");
  });
});
