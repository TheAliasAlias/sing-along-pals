import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_VOICE_ID, VOICES, getVoice, isKnownVoice } from "../js/voices.js";

describe("voice registry", () => {
  it("ships 7 uniquely-id'd voices with the sung voice as default", () => {
    assert.equal(VOICES.length, 7);
    const ids = VOICES.map((v) => v.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(DEFAULT_VOICE_ID, "pip");
    assert.equal(getVoice(DEFAULT_VOICE_ID).engine, "sing");
  });

  it("offers sung formant voices and animalese/robot blips", () => {
    const sing = VOICES.filter((v) => v.engine === "sing").map((v) => v.id);
    const blip = VOICES.filter((v) => v.engine === "blip").map((v) => v.id);
    assert.deepEqual(sing, ["pip", "momo", "baritone"]);
    assert.deepEqual(blip, ["bloop", "mumbly", "beepo", "squeaks"]);
  });

  it("sung voices define the formant-synth parameters", () => {
    for (const voice of VOICES.filter((v) => v.engine === "sing")) {
      assert.ok(voice.formantScale > 0.6 && voice.formantScale < 1.6, `${voice.id} formantScale`);
      assert.ok(voice.openQuotient > 0.3 && voice.openQuotient < 0.8, `${voice.id} openQuotient`);
      assert.ok(voice.vibrato.depthCents > 0, `${voice.id} vibrato`);
      assert.ok(voice.breathiness >= 0, `${voice.id} breathiness`);
      assert.ok(voice.glide >= 0, `${voice.id} glide`);
    }
    // A deeper voice is built with smaller formants, not just lower pitch.
    assert.ok(getVoice("baritone").formantScale < getVoice("pip").formantScale);
  });

  it("robot voice has no jitter and no consonant noise", () => {
    const beepo = getVoice("beepo");
    assert.equal(beepo.waveform, "square");
    assert.equal(beepo.jitterCents, 0);
    assert.equal(beepo.consonantNoise, 0);
  });

  it("unknown ids fall back to the default voice", () => {
    assert.equal(isKnownVoice("pip"), true);
    assert.equal(isKnownVoice("nope"), false);
    assert.equal(getVoice("nope").id, "pip");
  });
});
