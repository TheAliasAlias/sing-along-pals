// Offline render (DESIGN §11): the whole compiled timeline scheduled into
// an OfflineAudioContext through the same schedule.js dispatch the live
// player uses, so exports match live playback note-for-note (§13).
// Progress is reported via OfflineAudioContext.suspend() slices every
// 0.5 s; setting token.cancelled = true stops the render (the pending
// startRendering() promise is simply abandoned).

import { sanitizeState } from "./state.js";
import { compileSong } from "./compile.js";
import { scheduleEvent } from "./schedule.js";
import { encodeWavToBlob } from "./export-wav.js";

export const RENDER_SAMPLE_RATE = 44100;
export const RENDER_TAIL_SEC = 1;

export async function renderSongWav(inputState, { onProgress = null, token = null } = {}) {
  const timeline = compileSong(inputState);
  const { state } = sanitizeState(inputState);
  const secPerBeat = 60 / timeline.bpm;
  const songSec = timeline.totalBeats * secPerBeat;
  const totalSec = songSec + RENDER_TAIL_SEC;

  const ctx = new OfflineAudioContext(
    2,
    Math.ceil(RENDER_SAMPLE_RATE * totalSec),
    RENDER_SAMPLE_RATE,
  );

  // Same master chain shape as the live player.
  const master = ctx.createGain();
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.knee.value = 6;
  compressor.ratio.value = 14;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.22;
  master.connect(compressor);
  compressor.connect(ctx.destination);

  const voiceDest = ctx.createGain();
  voiceDest.gain.value = state?.voiceVol ?? 0.9;
  voiceDest.connect(master);
  const backingDest = ctx.createGain();
  backingDest.gain.value = state?.backingOn === false ? 0 : (state?.backingVol ?? 0.6);
  backingDest.connect(master);

  for (const event of timeline.events) {
    if (event.type === "cue") continue;
    const atSec = event.beat * secPerBeat;
    const durSec = (event.durBeats ?? 0.5) * secPerBeat;
    scheduleEvent(ctx, event, atSec, durSec, { voiceDest, backingDest });
  }

  // Progress/cancel slices. suspend() must be scheduled before rendering.
  if (onProgress || token) {
    let slice = 0;
    for (let t = 0.5; t < totalSec; t += 0.5) {
      const at = t;
      const key = `progress-${slice++}`;
      ctx.suspend(at).then(() => {
        if (token?.cancelled) return; // abandon: never resume
        onProgress?.(Math.min(1, at / totalSec));
        ctx.resume();
      }).catch(() => {});
    }
  }

  const audioBuffer = await ctx.startRendering();
  if (token?.cancelled) return null;
  onProgress?.(1);
  return {
    blob: encodeWavToBlob(audioBuffer),
    durationSec: totalSec,
    timeline,
  };
}
