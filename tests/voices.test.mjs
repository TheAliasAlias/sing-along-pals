import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { VOICES, getVoice, isKnownVoice } from "../js/voices.js";

describe("voice registry (Phase 2: 6 voices)", () => {
  it("ships 6 uniquely-id'd voices", () => {
    assert.equal(VOICES.length, 6);
    const ids = VOICES.map((v) => v.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(ids, ["bloop", "mumbly", "beepo", "songful", "baritone", "squeaks"]);
  });

  it("mixes blip and sing engines", () => {
    const engines = VOICES.map((v) => v.engine);
    assert.ok(engines.filter((e) => e === "blip").length >= 3);
    assert.ok(engines.filter((e) => e === "sing").length >= 2);
  });

  it("every sing voice defines formants for all vowels", () => {
    for (const voice of VOICES.filter((v) => v.engine === "sing")) {
      for (const vowel of ["a", "e", "i", "o", "u"]) {
        const formants = voice.vowels?.[vowel];
        assert.ok(Array.isArray(formants) && formants.length === 2, `${voice.id} ${vowel}`);
        assert.ok(formants.every((f) => f > 0 && f < 4000));
      }
      assert.ok(voice.vibrato && voice.vibrato.depthCents > 0, `${voice.id} vibrato`);
      assert.ok(voice.glide >= 0, `${voice.id} glide`);
    }
  });

  it("robotic voice has no jitter and no consonant noise", () => {
    const beepo = getVoice("beepo");
    assert.equal(beepo.waveform, "square");
    assert.equal(beepo.jitterCents, 0);
    assert.equal(beepo.consonantNoise, 0);
  });

  it("unknown ids fall back to the default voice", () => {
    assert.equal(isKnownVoice("bloop"), true);
    assert.equal(isKnownVoice("nope"), false);
    assert.equal(getVoice("nope").id, "bloop");
  });
});
