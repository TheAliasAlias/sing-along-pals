import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  TUNING_CONTROLS,
  VOICE_PRESETS,
  applyTuning,
  resolveTuning,
  sanitizeTuning,
  voiceForEvent,
} from "../js/tuning.js";
import { getVoice } from "../js/voices.js";

describe("sanitizeTuning", () => {
  it("drops unknown keys and non-numbers", () => {
    const t = sanitizeTuning({ pitch: 5, bogus: 3, chorus: "abc", echo: null });
    assert.deepEqual(t, { pitch: 5 });
  });

  it("clamps every control to its range", () => {
    for (const control of TUNING_CONTROLS) {
      const t = sanitizeTuning({ [control.key]: 9999 });
      assert.equal(t[control.key], control.max, `${control.key} clamped to max`);
      const low = sanitizeTuning({ [control.key]: -9999 });
      assert.equal(low[control.key], control.min, `${control.key} clamped to min`);
    }
  });

  it("returns undefined for empty or invalid input", () => {
    assert.equal(sanitizeTuning(undefined), undefined);
    assert.equal(sanitizeTuning({}), undefined);
    assert.equal(sanitizeTuning("nope"), undefined);
    assert.equal(sanitizeTuning([]), undefined);
  });

  it("every shipped preset is valid tuning", () => {
    for (const preset of VOICE_PRESETS) {
      const clean = sanitizeTuning(preset.tuning);
      assert.ok(clean, `${preset.id} sanitizes`);
      for (const key of Object.keys(clean)) {
        assert.ok(TUNING_CONTROLS.some((c) => c.key === key), `${preset.id} unknown key ${key}`);
      }
    }
  });
});

describe("resolveTuning", () => {
  it("inherits the voice's own values when nothing is overridden", () => {
    const voice = getVoice("pip");
    const t = resolveTuning(voice, undefined);
    assert.equal(t.pitch, 0);
    assert.equal(t.size, 0);
    assert.equal(t.age, 30); // neutral
    assert.equal(t.nasal, voice.fx.nasal);
    assert.equal(t.chorus, voice.fx.chorus);
    assert.equal(t.volume, 100);
    assert.ok(Math.abs(t.breath - voice.breathiness * 100) <= 1);
  });
});

describe("applyTuning", () => {
  it("is a near no-op with default tuning", () => {
    const voice = getVoice("pip");
    const out = applyTuning(voice, undefined);
    assert.equal(out.transpose, voice.transpose);
    assert.ok(Math.abs(out.formantScale - voice.formantScale) < 1e-9);
    assert.equal(out.fx.nasal, voice.fx.nasal);
  });

  it("pitch shifts the voice and size rescales the tract", () => {
    const voice = getVoice("pip");
    const out = applyTuning(voice, { pitch: 5, size: 20 });
    assert.equal(out.transpose, voice.transpose + 5);
    assert.ok(Math.abs(out.formantScale - voice.formantScale * 1.2) < 1e-9);
  });

  it("age macro: children higher and brighter, elders lower and rougher", () => {
    const voice = getVoice("pip");
    const child = applyTuning(voice, { age: 9 });
    const neutral = applyTuning(voice, { age: 30 });
    const elder = applyTuning(voice, { age: 78 });
    assert.ok(child.transpose > neutral.transpose, "child higher");
    assert.ok(child.formantScale > neutral.formantScale, "child smaller tract");
    assert.ok(elder.transpose < neutral.transpose, "elder lower");
    assert.ok(elder.jitterCents > neutral.jitterCents, "elder rougher");
    assert.ok(elder.vibrato.depthCents > neutral.vibrato.depthCents, "elder wavering");
  });

  it("maps sliders onto engine and FX fields", () => {
    const voice = getVoice("pip");
    const out = applyTuning(voice, {
      vibrato: 100,
      breath: 80,
      nasal: 60,
      crush: 50,
      chorus: 30,
      echo: 20,
      robot: 40,
      bright: -20,
      volume: 50,
      rough: 50,
    });
    assert.ok(Math.abs(out.vibrato.depthCents - 40) < 1e-9);
    assert.ok(Math.abs(out.breathiness - 0.8) < 1e-9);
    assert.equal(out.fx.nasal, 60);
    assert.equal(out.fx.crush, 50);
    assert.equal(out.fx.chorus, 30);
    assert.equal(out.fx.echo, 20);
    assert.equal(out.fx.robot, 40);
    assert.equal(out.fx.brightness, -20);
    assert.equal(out.fx.level, 0.5);
    assert.ok(out.jitterCents >= 20);
  });

  it("voiceForEvent resolves registry voice plus tuning", () => {
    const voice = voiceForEvent({ voiceId: "momo", tuning: { pitch: 3 } }, getVoice);
    assert.equal(voice.transpose, getVoice("momo").transpose + 3);
  });
});
