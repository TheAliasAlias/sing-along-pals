import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { playBlip } from "../js/engine-blip.js";
import { Player } from "../js/player.js";
import { getVoice } from "../js/voices.js";
import { makeFakeCtx, sleep } from "./fake-ctx.mjs";

describe("engine-blip", () => {
  it("schedules a short burst at the transposed pitch and always stops", () => {
    const { ctx, oscillators } = makeFakeCtx();
    playBlip(
      ctx,
      ctx.createGain(),
      1.0,
      0.5,
      { midi: 60, velocity: 0.9, unit: { kind: "syllable", vowel: "i", onset: "h" } },
      getVoice("bloop"),
    );
    const osc = oscillators[0];
    assert.equal(osc.type, "sawtooth"); // voiced carrier, not a plain beep
    assert.equal(osc.startAt, 1.0);
    // Pitch scoops from ~0.93×target up to midi74 ≈ 587 Hz (jitter ±20c):
    // initial freq is the scoop start, ramps reach the target.
    assert.ok(osc.frequency._value > 500 && osc.frequency._value < 587.33);
    assert.ok(
      osc.frequency.ramps.some((r) => Math.abs(r.value - 587.33) / 587.33 < 0.02),
      "pitch ramp reaches the target note",
    );
    // Syllable fills much of its 0.5 s slot (voiced), then stops.
    assert.ok(osc.stopAt > osc.startAt + 0.3 && osc.stopAt < 1.6, "burst fills slot and stops");
  });

  it("adds a consonant noise burst for plosives, none when consonantNoise is 0", () => {
    const note = { midi: 60, velocity: 0.9, unit: { kind: "syllable", vowel: "a", onset: "p", text: "pa" } };
    const a = makeFakeCtx();
    playBlip(a.ctx, a.ctx.createGain(), 0, 0.3, note, getVoice("bloop"));
    assert.ok(a.noiseSources.length >= 1, "plosive click scheduled");

    const b = makeFakeCtx();
    playBlip(b.ctx, b.ctx.createGain(), 0, 0.3, note, { ...getVoice("bloop"), consonantNoise: 0 });
    assert.equal(b.noiseSources.length, 0);
  });
});

describe("Player", () => {
  const timeline = {
    bpm: 100,
    totalBeats: 4,
    events: [
      { type: "vocal", beat: 0, durBeats: 0.5, midi: 60, velocity: 0.9, voiceId: "bloop", unit: { kind: "syllable", vowel: "a", onset: "h" } },
      { type: "vocal", beat: 1, durBeats: 0.5, midi: 62, velocity: 0.9, voiceId: "bloop", unit: { kind: "syllable", vowel: "a", onset: "h" } },
    ],
  };

  it("schedules ahead on the audio clock", async () => {
    const { ctx, oscillators } = makeFakeCtx();
    const player = new Player(ctx);
    await player.play(timeline);
    assert.equal(player.playing, true);
    // Only beat 0 within the 120 ms horizon: one carrier (+ warble LFO osc).
    assert.equal(oscillators.filter((o) => o.type === "sawtooth").length, 1);
    ctx.currentTime = 1.0; // advance the fake audio clock past beat 1 (0.66 s)
    await sleep(60); // let the 25 ms scheduler tick run
    assert.ok(oscillators.length >= 2, "second note scheduled after clock advanced");
    player.stop();
    assert.equal(player.playing, false);
  });

  it("swaps in a fresh timeline at the loop boundary", async () => {
    const { ctx, oscillators } = makeFakeCtx();
    const player = new Player(ctx);
    const loopA = {
      bpm: 100,
      totalBeats: 1,
      events: [{ type: "vocal", beat: 0, durBeats: 0.5, midi: 60, velocity: 0.9, voiceId: "bloop", unit: { kind: "syllable" } }],
    };
    const loopB = {
      bpm: 100,
      totalBeats: 1,
      events: [{ type: "vocal", beat: 0, durBeats: 0.5, midi: 72, velocity: 0.9, voiceId: "bloop", unit: { kind: "syllable" } }],
    };
    let swaps = 0;
    await player.play(loopA, {
      getNextTimeline: () => {
        swaps += 1;
        return loopB;
      },
    });
    ctx.currentTime = 5; // jump far ahead: several loop boundaries pass
    await sleep(60);
    assert.ok(swaps >= 1, "getNextTimeline consulted at a loop boundary");
    // loopB midi 72 + transpose 12 = 84 => ~1046.5 Hz must be reached by a ramp.
    assert.ok(
      oscillators.some((o) =>
        Math.abs(o.frequency._value - 1046.5) < 12 ||
        o.frequency.ramps.some((r) => Math.abs(r.value - 1046.5) < 12),
      ),
      "swapped-in timeline notes were scheduled",
    );
    player.stop();
  });

  it("routes backing events to the backing session and honors mute", async () => {
    const { ctx, oscillators, noiseSources } = makeFakeCtx();
    const player = new Player(ctx);
    const withBacking = {
      bpm: 100,
      totalBeats: 4,
      events: [
        { type: "kick", beat: 0, velocity: 0.9 },
        { type: "hat", beat: 0, velocity: 0.4 },
        { type: "bass", beat: 0, durBeats: 0.5, midi: 36, velocity: 0.8 },
        { type: "chord", beat: 0, durBeats: 0.4, midis: [48, 52, 55], velocity: 0.5 },
      ],
    };
    await player.play(withBacking, { backingOn: false, backingVol: 0.6 });
    assert.equal(player.backingSession.gain.value, 0); // muted
    assert.ok(oscillators.length >= 1 + 1 + 6, "kick + bass + chord oscillators scheduled");
    assert.ok(noiseSources.length >= 1, "hat noise scheduled");
    player.setVolumes({ backingOn: true });
    assert.equal(player.backingSession.gain.value, 0.6);
    player.stop();
  });

  it("pollCues() delivers cues only once their audio time arrives, and stop clears them", async () => {
    const { ctx } = makeFakeCtx();
    const player = new Player(ctx);
    const withCues = {
      bpm: 100,
      totalBeats: 4,
      events: [
        { type: "cue", kind: "line-start", beat: 0, lineIndex: 0 },
        { type: "cue", kind: "unit-start", beat: 1, lineIndex: 0, performerIndex: 0, unitIndex: 0 },
        { type: "vocal", beat: 2, durBeats: 0.5, midi: 60, velocity: 0.9, voiceId: "bloop", unit: { kind: "syllable" } },
      ],
    };
    await player.play(withCues);
    // At t=0 only the beat-0 cue (queued, time ~0.06) is due after clock ticks.
    ctx.currentTime = 0.5; // beat 1 is at 0.66 s — not due yet
    let due = player.pollCues();
    assert.deepEqual(due.map((d) => d.event.kind), ["line-start"]);
    ctx.currentTime = 0.7; // past 0.66
    await sleep(40); // next scheduler tick queues the beat-1 cue
    due = player.pollCues();
    assert.deepEqual(due.map((d) => d.event.kind), ["unit-start"]);
    assert.ok(Math.abs(due[0].time - 0.66) < 0.01);

    // Queue the beat-2 vocal's following cues by advancing, then stop clears.
    ctx.currentTime = 3;
    await sleep(40);
    player.stop();
    assert.deepEqual(player.pollCues(), []);
  });

  it("one-pass mode stops at the end and fires onEnded (for recording)", async () => {
    const { ctx } = makeFakeCtx();
    const player = new Player(ctx);
    let ended = false;
    const oneBar = {
      bpm: 100,
      totalBeats: 1,
      events: [{ type: "vocal", beat: 0, durBeats: 0.5, midi: 60, velocity: 0.9, voiceId: "bloop", unit: { kind: "syllable" } }],
    };
    await player.play(oneBar, { loop: false, onEnded: () => { ended = true; } });
    ctx.currentTime = 5; // past the single bar + horizon
    await sleep(60);
    assert.equal(ended, true);
    assert.equal(player.playing, false);
  });

  it("stop() disconnects both sessions so scheduled audio goes silent", async () => {
    const { ctx } = makeFakeCtx();
    const player = new Player(ctx);
    await player.play(timeline);
    const voiceSession = player.voiceSession;
    const backingSession = player.backingSession;
    player.stop();
    assert.equal(voiceSession.disconnected, true);
    assert.equal(backingSession.disconnected, true);
    // Rapid toggle: play again after stop must work with fresh sessions.
    await player.play(timeline);
    assert.equal(player.playing, true);
    assert.notEqual(player.voiceSession, voiceSession);
    player.stop();
  });
});
