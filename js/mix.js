// Mixer: master limiter, a voice group, a backing group, and one FX bus per
// performer. Shared by the live player and the offline renderer so the two
// paths are identical (DESIGN §4).
//
// Structure:
//   voice bus (performer) ─┐
//   voice bus (performer) ─┼─> voiceGroup ─┐
//                          │                ├─> master ─> limiter ─> out
//   backing ───────────────────────────────┘
//
// The limiter is deliberate: four singers plus full backing at maximum
// volume must not clip.

import { getVoice } from "./voices.js";
import { createVoiceBus } from "./voice-fx.js";

export function createMixer(ctx) {
  const master = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -18;
  limiter.knee.value = 6;
  limiter.ratio.value = 14;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.22;
  master.connect(limiter);
  limiter.connect(ctx.destination);

  const voiceGroup = ctx.createGain();
  const backingGroup = ctx.createGain();
  voiceGroup.connect(master);
  backingGroup.connect(master);

  const buses = new Map(); // performerIndex -> { voiceId, bus }
  let stopped = false;

  return {
    master,
    voiceGroup,
    backingGroup,
    setVoiceGain(value) {
      voiceGroup.gain.value = Math.max(0, Math.min(1, value));
    },
    setBackingGain(value, muted = false) {
      backingGroup.gain.value = muted ? 0 : Math.max(0, Math.min(1, value));
    },
    /** Destination for a vocal event's performer, creating its bus lazily. */
    voiceInputFor(event) {
      if (stopped) return voiceGroup; // defensive: silent after stop
      const key = event.performerIndex ?? 0;
      const voiceId = event.voiceId ?? "pip";
      let entry = buses.get(key);
      if (!entry || entry.voiceId !== voiceId) {
        if (entry) {
          entry.bus.stop();
          try {
            entry.bus.output.disconnect();
          } catch {
            // already disconnected
          }
        }
        const bus = createVoiceBus(ctx, getVoice(voiceId));
        bus.output.connect(voiceGroup);
        entry = { voiceId, bus };
        buses.set(key, entry);
      }
      return entry.bus.input;
    },
    reset() {
      stopped = true;
      for (const { bus } of buses.values()) {
        bus.stop();
        try {
          bus.output.disconnect();
        } catch {
          // already disconnected
        }
      }
      buses.clear();
      try {
        voiceGroup.disconnect();
        backingGroup.disconnect();
      } catch {
        // already disconnected
      }
    },
  };
}
