import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_VOICE_ID, VOICES, getVoice, isKnownVoice } from "../js/voices.js";

describe("voice registry", () => {
  it("ships 10 uniquely-id'd voices with a studio voice as default", () => {
    assert.equal(VOICES.length, 10);
    const ids = VOICES.map((v) => v.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(DEFAULT_VOICE_ID, "islander");
    assert.equal(getVoice(DEFAULT_VOICE_ID).engine, "speak");
  });

  it("offers studio (eSpeak), formant and animalese voices", () => {
    const speak = VOICES.filter((v) => v.engine === "speak").map((v) => v.id);
    const sing = VOICES.filter((v) => v.engine === "sing").map((v) => v.id);
    assert.deepEqual(speak, ["islander", "tiny", "deep"]);
    assert.deepEqual(sing, ["pip", "momo", "baritone"]);
  });

  it("studio voices declare a valid eSpeak configuration", () => {
    for (const voice of VOICES.filter((v) => v.engine === "speak")) {
      assert.ok(voice.espeak, `${voice.id} espeak config`);
      assert.match(voice.espeak.variant, /^en(\+[fm]\d)?$/, `${voice.id} variant`);
      assert.ok(voice.espeak.pitchHz > 80 && voice.espeak.pitchHz < 500, `${voice.id} pitchHz`);
      assert.ok(voice.espeak.speed >= 100 && voice.espeak.speed <= 260, `${voice.id} speed`);
    }
  });

  it("formant voices define the synth parameters", () => {
    for (const voice of VOICES.filter((v) => v.engine === "sing")) {
      assert.ok(voice.formantScale > 0.6 && voice.formantScale < 1.6, `${voice.id} formantScale`);
      assert.ok(voice.vibrato.depthCents > 0, `${voice.id} vibrato`);
    }
    assert.ok(getVoice("baritone").formantScale < getVoice("pip").formantScale);
  });

  it("robot voice has no jitter and no consonant noise", () => {
    const beepo = getVoice("beepo");
    assert.equal(beepo.waveform, "square");
    assert.equal(beepo.jitterCents, 0);
    assert.equal(beepo.consonantNoise, 0);
  });

  it("unknown ids fall back to the default voice", () => {
    assert.equal(isKnownVoice(DEFAULT_VOICE_ID), true);
    assert.equal(isKnownVoice("nope"), false);
    assert.equal(getVoice("nope").id, DEFAULT_VOICE_ID);
  });
});
