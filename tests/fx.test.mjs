import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMixer } from "../js/mix.js";
import { createVoiceBus, FX_DEFAULTS, muffleHzForCrush } from "../js/voice-fx.js";
import { getVoice, VOICES } from "../js/voices.js";
import { makeFakeCtx } from "./fake-ctx.mjs";

describe("voice FX bus (Mii-ify chain)", () => {
  it("builds the character chain: highpass, nasal peak, muffle, chorus, echo, shaper", () => {
    const { ctx, filters } = makeFakeCtx();
    const bus = createVoiceBus(ctx, getVoice("pip"));
    const types = filters.map((f) => f.type);
    assert.ok(types.includes("highpass"), "rumble cut");
    assert.ok(types.includes("peaking"), "nasal formant");
    assert.ok(types.includes("lowpass"), "toy muffle / band limit");

    const hp = filters.find((f) => f.type === "highpass");
    assert.equal(hp.frequency.value, FX_DEFAULTS.highpassHz);

    const nasal = filters.find((f) => f.type === "peaking");
    assert.equal(nasal.frequency.value, 900);
    const fx = getVoice("pip").fx;
    assert.ok(Math.abs(nasal.gain.value - (fx.nasal / 100) * 12) < 1e-9);

    const muffle = filters.find((f) => f.type === "lowpass");
    // Muffle is driven by `crush`; keep it high enough for sibilants.
    assert.ok(Math.abs(muffle.frequency.value - muffleHzForCrush(fx.crush)) < 1e-6);
    assert.ok(muffle.frequency.value >= 3200 && muffle.frequency.value <= 7800);

    assert.ok(bus.input && bus.output);
  });

  it("creates two chorus taps and one echo delay by default", () => {
    const { ctx } = makeFakeCtx();
    const created = [];
    const original = ctx.createDelay;
    ctx.createDelay = (max) => {
      const d = original(max);
      created.push(d);
      return d;
    };
    createVoiceBus(ctx, getVoice("momo"));
    assert.equal(created.length, 3);
    assert.ok(created.every((d) => d.delayTime.value > 0));
  });

  it("omits chorus and echo when disabled", () => {
    const { ctx } = makeFakeCtx();
    let delays = 0;
    ctx.createDelay = () => {
      delays++;
      return { delayTime: { value: 0, setValueAtTime() {} }, connect() {} };
    };
    createVoiceBus(ctx, { fx: { chorus: 0, echo: 0 } });
    assert.equal(delays, 0);
  });

  it("soft-clips with a tanh curve", () => {
    const { ctx } = makeFakeCtx();
    const shapers = [];
    ctx.createWaveShaper = () => {
      const s = { curve: null, oversample: "none", connect() {} };
      shapers.push(s);
      return s;
    };
    createVoiceBus(ctx, getVoice("pip"));
    assert.equal(shapers.length, 1);
    assert.ok(shapers[0].curve instanceof Float32Array);
    assert.ok(Math.abs(shapers[0].curve[1023]) < 0.01, "curve crosses zero near the middle");
    assert.ok(shapers[0].curve[2047] > 0.9 && shapers[0].curve[2047] <= 1);
  });

  it("stops its LFOs", () => {
    const { ctx, oscillators } = makeFakeCtx();
    const bus = createVoiceBus(ctx, getVoice("pip"));
    const lfos = oscillators.filter((o) => o.type === "sine");
    assert.ok(lfos.length >= 2, "chorus LFOs");
    bus.stop();
    assert.ok(lfos.every((o) => o.stopAt !== null), "LFOs stopped");
  });
});

describe("mixer", () => {
  it("gives each performer its own bus and reuses it", () => {
    const { ctx } = makeFakeCtx();
    const mixer = createMixer(ctx);
    const a1 = mixer.voiceInputFor({ performerIndex: 0, voiceId: "pip" });
    const a2 = mixer.voiceInputFor({ performerIndex: 0, voiceId: "pip" });
    const b = mixer.voiceInputFor({ performerIndex: 1, voiceId: "baritone" });
    assert.equal(a1, a2, "same performer reuses its bus");
    assert.notEqual(a1, b, "different performers get different buses");
  });

  it("rebuilds a bus when the performer's voice changes", () => {
    const { ctx } = makeFakeCtx();
    const mixer = createMixer(ctx);
    const first = mixer.voiceInputFor({ performerIndex: 0, voiceId: "pip" });
    const second = mixer.voiceInputFor({ performerIndex: 0, voiceId: "baritone" });
    assert.notEqual(first, second);
  });

  it("applies voice/backing group gains and mute", () => {
    const { ctx } = makeFakeCtx();
    const mixer = createMixer(ctx);
    mixer.setVoiceGain(0.5);
    mixer.setBackingGain(0.7);
    assert.equal(mixer.voiceGroup.gain.value, 0.5);
    assert.equal(mixer.backingGroup.gain.value, 0.7);
    mixer.setBackingGain(0.7, true);
    assert.equal(mixer.backingGroup.gain.value, 0, "muted");
  });

  it("reset disconnects groups and stops buses", () => {
    const { ctx, oscillators } = makeFakeCtx();
    const mixer = createMixer(ctx);
    mixer.voiceInputFor({ performerIndex: 0, voiceId: "pip" });
    const lfos = oscillators.filter((o) => o.type === "sine");
    mixer.reset();
    assert.equal(mixer.voiceGroup.disconnected, true);
    assert.equal(mixer.backingGroup.disconnected, true);
    assert.ok(lfos.every((o) => o.stopAt !== null));
  });

  it("every shipped voice declares character FX", () => {
    for (const voice of VOICES) {
      assert.ok(voice.fx, `${voice.id} has fx`);
      assert.ok(voice.fx.crush >= 0 && voice.fx.crush <= 100, `${voice.id} crush`);
      assert.ok(voice.fx.chorus <= 20, `${voice.id} keeps chorus light for intelligibility`);
      assert.ok(voice.fx.nasal >= 0 && voice.fx.nasal <= 100, `${voice.id} nasal`);
    }
  });
});
