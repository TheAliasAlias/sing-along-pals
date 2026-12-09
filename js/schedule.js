// Shared event -> audio dispatch, used identically by the live player and
// the offline renderer (DESIGN §4: engines accept any BaseAudioContext and
// never know whether they are live or offline). This single switch is the
// guarantee that an exported WAV/video matches live playback note-for-note.

import { playBlip } from "./engine-blip.js";
import { playSing } from "./engine-sing.js";
import { playBass, playChord, playHat, playKick, playSnare } from "./backing.js";
import { getVoice } from "./voices.js";
import { voiceForEvent } from "./tuning.js";
import { playSpeak, playSpeech } from "./engine-speak.js";
import { lookupSample, lookupSpeechSample, speakPitchFor } from "./espeak-engine.js";

export function scheduleEvent(ctx, event, atSec, durSec, { voiceDest, voiceDestFor, backingDest, speakBank }) {
  switch (event.type) {
    case "vocal": {
      const voice = voiceForEvent(event, getVoice);
      const dest = voiceDestFor ? voiceDestFor(event) : voiceDest;
      if (voice.engine === "speak") {
        const sample = lookupSample(
          speakBank,
          event.voiceId,
          speakPitchFor(event, voice),
          event.unit?.text,
        );
        if (playSpeak(ctx, dest, atSec, durSec, event, voice, sample)) break;
        // Bank not ready (or synthesis failed): fall back to the formant voice.
        playSing(ctx, dest, atSec, durSec, event, voice);
        break;
      }
      if (voice.engine === "sing") playSing(ctx, dest, atSec, durSec, event, voice);
      else playBlip(ctx, dest, atSec, durSec, event, voice);
      break;
    }
    case "kick":
      playKick(ctx, backingDest, atSec, event.velocity);
      break;
    case "hat":
      playHat(ctx, backingDest, atSec, event.velocity);
      break;
    case "snare":
      playSnare(ctx, backingDest, atSec, event.velocity);
      break;
    case "bass":
      playBass(ctx, backingDest, atSec, durSec, event.midi, event.velocity);
      break;
    case "chord":
      playChord(ctx, backingDest, atSec, durSec, event.midis, event.velocity, event.waveform);
      break;
    case "speak": {
      const voice = voiceForEvent(event, getVoice);
      const dest = voiceDestFor ? voiceDestFor(event) : voiceDest;
      const sample = lookupSpeechSample(speakBank, event.voiceId, event.lineIndex);
      playSpeech(ctx, dest, atSec, durSec, event, voice, sample);
      break;
    }
    default:
      break; // cues are visual only
  }
}
