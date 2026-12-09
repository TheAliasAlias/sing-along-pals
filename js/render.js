// Offline render (DESIGN §11): the whole compiled timeline scheduled into
// an OfflineAudioContext through the same schedule.js dispatch the live
// player uses, so exports match live playback note-for-note (§13).
// Progress is reported via OfflineAudioContext.suspend() slices every
// 0.5 s; setting token.cancelled = true stops the render (the pending
// startRendering() promise is simply abandoned).

import { sanitizeState } from "./state.js?v=20261210a";
import { compileSong } from "./compile.js?v=20261210a";
import { scheduleEvent } from "./schedule.js?v=20261210a";
import { createMixer } from "./mix.js?v=20261210a";
import { prepareSpeakBank, prepareSpeechBank } from "./espeak-engine.js?v=20261210a";
import { applyTuning } from "./tuning.js?v=20261210a";
import { getVoice } from "./voices.js?v=20261210a";
import { encodeWavToBlob } from "./export-wav.js?v=20261210a";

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

  // Studio voices need their syllables synthesized before scheduling.
  const voicesById = new Map(
    state.performers.map((p) => [p.voiceId, applyTuning(getVoice(p.voiceId), p.tuning)]),
  );
  const speakBank = state.mode === "speak"
    ? await prepareSpeechBank({
        lines: state.lines,
        voicesById,
        onProgress: (p) => onProgress?.(p * 0.6),
      })
    : await prepareSpeakBank({
        vocalEvents: timeline.events.filter((e) => e.type === "vocal"),
        voicesById,
        onProgress: (p) => onProgress?.(p * 0.6),
      });

  // Same mixer/FX graph as the live player, so exports match playback.
  const mixer = createMixer(ctx);
  mixer.setVoiceGain(state.voiceVol ?? 0.9);
  mixer.setBackingGain(state.backingVol ?? 0.6, state.backingOn === false);

  for (const event of timeline.events) {
    if (event.type === "cue") continue;
    const atSec = event.beat * secPerBeat;
    const durSec = (event.durBeats ?? 0.5) * secPerBeat;
    scheduleEvent(ctx, event, atSec, durSec, {
      voiceDestFor: (e) => mixer.voiceInputFor(e),
      backingDest: mixer.backingGroup,
      speakBank,
    });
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
