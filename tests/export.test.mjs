import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeWavToBlob } from "../js/export-wav.js";
import { scheduleEvent } from "../js/schedule.js";
import { isVideoRecordingSupported, pickVideoMimeType, videoFileExtension } from "../js/record.js";
import { makeFakeCtx } from "./fake-ctx.mjs";

function fakeBuffer(channelsData, sampleRate = 44100) {
  return {
    numberOfChannels: channelsData.length,
    sampleRate,
    length: channelsData[0].length,
    getChannelData: (ch) => channelsData[ch],
  };
}

describe("encodeWavToBlob", () => {
  it("writes a valid 16-bit PCM WAV header and interleaved samples", async () => {
    const left = new Float32Array([0, 0.5, -0.5, 1]);
    const right = new Float32Array([1, -1, 0.25, 0]);
    const blob = encodeWavToBlob(fakeBuffer([left, right]));
    assert.equal(blob.type, "audio/wav");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const ascii = (off, len) => String.fromCharCode(...bytes.subarray(off, off + len));

    assert.equal(ascii(0, 4), "RIFF");
    assert.equal(ascii(8, 4), "WAVE");
    assert.equal(ascii(12, 4), "fmt ");
    assert.equal(view.getUint16(20, true), 1); // PCM
    assert.equal(view.getUint16(22, true), 2); // stereo
    assert.equal(view.getUint32(24, true), 44100);
    assert.equal(view.getUint32(40, true), 4 * 2 * 2); // data size
    assert.equal(bytes.length, 44 + 16);

    // Interleaved L,R,L,R... sample 1: (0, 1); sample 2: (0.5*32767, -32767)
    assert.equal(view.getInt16(44, true), 0);
    assert.equal(view.getInt16(46, true), 32767);
    assert.equal(view.getInt16(48, true), Math.round(0.5 * 32767));
    assert.equal(view.getInt16(50, true), -32767);
  });

  it("clamps out-of-range samples and handles mono", async () => {
    const blob = encodeWavToBlob(fakeBuffer([new Float32Array([2, -2])]));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    assert.equal(view.getUint16(22, true), 1);
    assert.equal(view.getInt16(44, true), 32767);
    assert.equal(view.getInt16(46, true), -32767);
  });
});

describe("scheduleEvent (shared live/offline dispatch)", () => {
  it("routes sing voices to the sing engine and backing to its destination", () => {
    const { ctx, oscillators } = makeFakeCtx();
    const voiceDest = ctx.createGain();
    const backingDest = ctx.createGain();
    scheduleEvent(
      ctx,
      { type: "vocal", midi: 60, velocity: 0.9, voiceId: "momo", unit: { kind: "syllable", vowel: "a" } },
      0,
      0.5,
      { voiceDest, backingDest },
    );
    assert.ok(oscillators.some((o) => o.periodicWave), "sing engine (glottal pulse) used");

    const before = oscillators.length;
    scheduleEvent(ctx, { type: "kick", velocity: 0.9 }, 0, 0.2, { voiceDest, backingDest });
    assert.ok(oscillators.length > before, "kick scheduled");
  });

  it("routes snare events to a noise burst", () => {
    const { ctx, noiseSources } = makeFakeCtx();
    scheduleEvent(ctx, { type: "snare", velocity: 0.8 }, 0, 0.2, {
      voiceDest: ctx.createGain(),
      backingDest: ctx.createGain(),
    });
    assert.equal(noiseSources.length, 1);
  });

  it("ignores cues", () => {
    const { ctx, oscillators } = makeFakeCtx();
    scheduleEvent(ctx, { type: "cue", kind: "unit-start" }, 0, 0.5, {
      voiceDest: ctx.createGain(),
      backingDest: ctx.createGain(),
    });
    assert.equal(oscillators.length, 0);
  });
});

describe("record.js feature detection", () => {
  it("reports unsupported when MediaRecorder is absent", () => {
    const saved = globalThis.MediaRecorder;
    delete globalThis.MediaRecorder;
    try {
      assert.equal(isVideoRecordingSupported(), false);
      assert.equal(pickVideoMimeType(), null);
    } finally {
      if (saved) globalThis.MediaRecorder = saved;
    }
  });

  it("picks the first supported mime type and extension", () => {
    const saved = globalThis.MediaRecorder;
    globalThis.MediaRecorder = {
      isTypeSupported: (t) => t === "video/webm",
    };
    try {
      assert.equal(pickVideoMimeType(), "video/webm");
    } finally {
      if (saved) globalThis.MediaRecorder = saved;
      else delete globalThis.MediaRecorder;
    }
    assert.equal(videoFileExtension("video/mp4;codecs=avc1"), "mp4");
    assert.equal(videoFileExtension("video/webm"), "webm");
    assert.equal(videoFileExtension(null), "webm");
  });
});
