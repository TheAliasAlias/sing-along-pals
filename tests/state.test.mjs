import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createState, defaultState, sanitizeState } from "../js/state.js";
import { DEFAULT_VOICE_ID } from "../js/voices.js";

describe("sanitizeState", () => {
  it("falls back to defaults for missing/garbage input", () => {
    for (const bad of [undefined, null, 42, "nope", []]) {
      const { state } = sanitizeState(bad);
      assert.equal(state.tempo, 100);
      assert.equal(state.style, "sunny");
      assert.equal(state.performers[0].voiceId, DEFAULT_VOICE_ID);
      assert.ok(state.lines.length >= 1);
    }
  });

  it("clamps tempo and volumes into range", () => {
    const { state } = sanitizeState({ tempo: 999, voiceVol: 5, backingVol: -1 });
    assert.equal(state.tempo, 140);
    assert.equal(state.voiceVol, 1);
    assert.equal(state.backingVol, 0);
  });

  it("rejects unknown enum values", () => {
    const { state } = sanitizeState({
      style: "dubstep",
      granularity: "phonemes",
      key: "H",
      scale: "wholeTone",
    });
    assert.equal(state.style, "sunny");
    assert.equal(state.granularity, "syllable");
    assert.equal(state.key, "C");
    assert.equal(state.scale, "majorPent");
  });

  it("caps lines at 8 and total lyric characters at 200", () => {
    const lines = Array.from({ length: 12 }, () => ({ text: "x".repeat(50), performer: 0 }));
    const { state } = sanitizeState({ lines });
    assert.equal(state.lines.length, 8);
    const total = state.lines.reduce((n, l) => n + l.text.length, 0);
    assert.equal(total, 200);
  });

  it("falls back to the default voice with a notice for unknown voiceIds", () => {
    const { state, notices } = sanitizeState({
      performers: [{ voiceId: "gone-voice", character: { species: "dragon" } }],
    });
    assert.equal(state.performers[0].voiceId, DEFAULT_VOICE_ID);
    assert.equal(state.performers[0].character.species, "cat");
    assert.ok(notices.some((n) => n.includes("Unknown voice")));
  });

  it("clamps performer indexes and keeps 'all'", () => {
    const { state } = sanitizeState({
      lines: [
        { text: "a", performer: 7 },
        { text: "b", performer: "all" },
        { text: "c", performer: -1 },
      ],
    });
    assert.deepEqual(state.lines.map((l) => l.performer), [0, "all", 0]);
  });

  it("never persists transient playing state", () => {
    const { state } = sanitizeState({ playing: true });
    assert.equal(state.playing, false);
  });
});

describe("createState", () => {
  it("sanitizes on setState and notifies subscribers", () => {
    const store = createState(defaultState());
    let seen = null;
    const unsubscribe = store.subscribe((s) => {
      seen = s;
    });
    store.setState({ tempo: 80 });
    assert.equal(store.getState().tempo, 80);
    assert.equal(seen.tempo, 80);
    unsubscribe();
    store.setState({ tempo: 90 });
    assert.equal(seen.tempo, 80);
  });
});

describe("performer tuning", () => {
  it("keeps valid tuning and clamps out-of-range values", () => {
    const { state } = sanitizeState({
      performers: [
        {
          voiceId: "pip",
          character: { species: "cat" },
          tuning: { pitch: 5, chorus: 999, bogus: 1 },
        },
      ],
    });
    const tuning = state.performers[0].tuning;
    assert.equal(tuning.pitch, 5);
    assert.equal(tuning.chorus, 100);
    assert.equal(tuning.bogus, undefined);
  });

  it("drops empty tuning entirely", () => {
    const { state } = sanitizeState({ performers: [{ voiceId: "pip", tuning: {} }] });
    assert.equal(state.performers[0].tuning, undefined);
  });
});

describe("mode", () => {
  it("defaults to singing and validates the value", () => {
    assert.equal(sanitizeState({}).state.mode, "sing");
    assert.equal(sanitizeState({ mode: "speak" }).state.mode, "speak");
    assert.equal(sanitizeState({ mode: "shout" }).state.mode, "sing");
  });
});
