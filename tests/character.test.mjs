import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BODY_COLORS, NoteParticles, drawStage, layoutPerformers } from "../js/character.js";

// Minimal recording-free stub of CanvasRenderingContext2D.
function fakeCanvasCtx() {
  const noop = () => {};
  return {
    clearRect: noop,
    beginPath: noop,
    ellipse: noop,
    arc: noop,
    fill: noop,
    stroke: noop,
    moveTo: noop,
    lineTo: noop,
    closePath: noop,
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    fillRect: noop,
    fillText: noop,
    measureText: (text) => ({ width: String(text).length * 7 }),
  };
}

describe("character drawing", () => {
  it("offers 8 body colors", () => {
    assert.equal(BODY_COLORS.length, 8);
  });

  it("lays out 1..4 performers inside the stage", () => {
    for (const n of [1, 2, 3, 4]) {
      const spots = layoutPerformers(400, 300, n);
      assert.equal(spots.length, n);
      for (const spot of spots) {
        assert.ok(spot.x > 0 && spot.x < 400);
        assert.ok(spot.rx > 0 && spot.ry > 0);
      }
    }
  });

  it("draws every species/accessory/viseme without throwing", () => {
    const ctx = fakeCanvasCtx();
    const performers = [
      { voiceId: "bloop", character: { species: "cat", colorIndex: 0, accessory: "bow", name: "Pip" } },
      { voiceId: "songful", character: { species: "bunny", colorIndex: 3, accessory: "hat", name: "Momo" } },
      { voiceId: "baritone", character: { species: "bear", colorIndex: 6, accessory: "glasses", name: "Bruno" } },
      { voiceId: "beepo", character: { species: "bird", colorIndex: 4, accessory: "none", name: "Pippa" } },
    ];
    const visuals = [
      { openness: 1, vowel: "a", accent: "!", squint: false, tilt: 0, hopY: -8, singing: true },
      { openness: 0.6, vowel: "o", accent: "?", squint: true, tilt: -0.12, hopY: 0, singing: true },
      { openness: 0.3, vowel: "i", accent: null, squint: false, tilt: 0, hopY: 0, singing: false },
      { openness: 0, vowel: "u", accent: null, squint: false, tilt: 0, hopY: 0, singing: false },
    ];
    const mouths = drawStage(ctx, 400, 300, performers, visuals, 1.5, { reducedMotion: false });
    assert.equal(mouths.length, 4);
    for (const mouth of mouths) {
      assert.ok(Number.isFinite(mouth.mouthX) && Number.isFinite(mouth.mouthY));
      assert.ok(mouth.name.length > 0);
    }
    // Reduced-motion path also draws cleanly.
    const again = drawStage(ctx, 400, 300, performers, visuals, 2.0, { reducedMotion: true });
    assert.equal(again.length, 4);
  });

  it("particles spawn, drift, and expire", () => {
    const ctx = fakeCanvasCtx();
    const particles = new NoteParticles();
    particles.spawn(100, 100);
    assert.equal(particles.items.length, 1);
    for (let i = 0; i < 40; i++) particles.draw(ctx, 0.05);
    assert.equal(particles.items.length, 0);
  });
});
