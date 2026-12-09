// Live lookahead scheduler (DESIGN §4): a 25 ms timer schedules events
// ~120 ms ahead against the AudioContext clock — the clock is the single
// source of truth, never the timer. Each play session gets its own gain
// nodes (voices and backing separately); stop() disconnects them, which
// silences everything already scheduled (rapid Play/Stop safety, §13).
//
// The timeline loops until stopped. At each loop boundary the player asks
// getNextTimeline() (if provided) for a fresh compile of current state, so
// lyric edits, tempo, and granularity changes apply at the next loop
// without stopping playback. Cues are queued as they are scheduled and
// drained via pollCues() by the visual loop. Phase 3 adds one-pass mode
// for recording/export.

import { scheduleEvent as scheduleTimelineEvent } from "./schedule.js";

const TICK_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.12;

export class Player {
  constructor(ctx) {
    this.ctx = ctx;
    this.playing = false;
    this.voiceSession = null;
    this.backingSession = null;
    this.timer = null;
    this.timeline = null;
    this.getNextTimeline = null;
    this.loopStartTime = 0; // ctx time of beat 0 of the current loop
    this.eventIndex = 0;
    this.generation = 0;
    this.cueQueue = []; // { event, time } queued by the scheduler, drained by pollCues()
    this.loop = true;
    this.onEnded = null;
    this.volumes = { voiceVol: 0.9, backingVol: 0.6, backingOn: true };

    // Persistent master chain: sessions -> compressor -> out.
    this.master = ctx.createGain();
    this.master.gain.value = 1;
    this.compressor = ctx.createDynamicsCompressor();
    // Limiter-ish: catches stacked voices at max volume without pumping.
    this.compressor.threshold.value = -18;
    this.compressor.knee.value = 6;
    this.compressor.ratio.value = 14;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.22;
    this.master.connect(this.compressor);
    this.compressor.connect(ctx.destination);
  }

  beatToTime(beatInLoop) {
    const secPerBeat = 60 / (this.timeline?.bpm ?? 100);
    return this.loopStartTime + beatInLoop * secPerBeat;
  }

  applyVolumes() {
    if (this.voiceSession) this.voiceSession.gain.value = this.volumes.voiceVol;
    if (this.backingSession) {
      this.backingSession.gain.value = this.volumes.backingOn ? this.volumes.backingVol : 0;
    }
  }

  /** Live volume/mute updates (no recompile needed). */
  setVolumes(patch) {
    Object.assign(this.volumes, patch ?? {});
    this.applyVolumes();
  }

  scheduleEvent(event, atSec, durSec) {
    scheduleTimelineEvent(this.ctx, event, atSec, durSec, {
      voiceDest: this.voiceSession,
      backingDest: this.backingSession,
    });
  }

  tick() {
    if (!this.playing || !this.timeline) return;
    const generation = this.generation;

    while (this.playing && generation === this.generation) {
      const timeline = this.timeline;
      if (!timeline || !(timeline.totalBeats > 0)) return;
      const secPerBeat = 60 / timeline.bpm;
      const horizon = this.ctx.currentTime + SCHEDULE_AHEAD_SEC;
      const event = timeline.events[this.eventIndex];

      if (!event) {
        if (timeline.events.length === 0) return;
        if (!this.loop) {
          const cb = this.onEnded;
          this.stop();
          cb?.();
          return;
        }
        // Loop boundary: advance the anchor by the finished loop's length,
        // swap in a fresh compile if the caller provides one, and restart.
        this.loopStartTime += timeline.totalBeats * secPerBeat;
        if (this.getNextTimeline) {
          const next = this.getNextTimeline();
          if (next && next !== timeline) this.timeline = next;
        }
        this.eventIndex = 0;
        continue;
      }

      const atSec = this.beatToTime(event.beat);
      if (atSec > horizon) return;
      const durSec = (event.durBeats ?? 0.5) * secPerBeat;
      if (event.type === "cue") {
        this.cueQueue.push({ event, time: atSec });
      } else {
        this.scheduleEvent(event, atSec, durSec);
      }
      this.eventIndex += 1;
    }
  }

  /**
   * Visual cues whose audio time has arrived. Called from the rAF loop —
   * never from the scheduler timer — so mouths/highlights fire on the
   * audio clock (§4). Returns [{ event, time }] in time order.
   */
  pollCues() {
    if (!this.ctx) return [];
    const now = this.ctx.currentTime;
    const due = [];
    while (this.cueQueue.length > 0 && this.cueQueue[0].time <= now) {
      due.push(this.cueQueue.shift());
    }
    return due;
  }

  async play(timeline, { voiceVol = 0.9, backingVol = 0.6, backingOn = true, getNextTimeline = null, loop = true, onEnded = null } = {}) {
    if (this.ctx.state === "suspended") await this.ctx.resume();
    this.stop();
    this.generation += 1;
    const generation = this.generation;

    this.volumes = { voiceVol, backingVol, backingOn };
    this.voiceSession = this.ctx.createGain();
    this.backingSession = this.ctx.createGain();
    this.voiceSession.connect(this.master);
    this.backingSession.connect(this.master);
    this.applyVolumes();

    this.timeline = timeline;
    this.getNextTimeline = getNextTimeline;
    this.loop = loop;
    this.onEnded = onEnded;
    this.eventIndex = 0;
    this.loopStartTime = this.ctx.currentTime + 0.06;
    this.playing = true;
    this.tick();
    this.timer = setInterval(() => {
      if (generation === this.generation) this.tick();
    }, TICK_MS);
  }

  stop() {
    this.generation += 1;
    this.playing = false;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    for (const key of ["voiceSession", "backingSession"]) {
      if (this[key]) {
        try {
          this[key].disconnect();
        } catch {
          // already disconnected — fine
        }
        this[key] = null;
      }
    }
    this.timeline = null;
    this.getNextTimeline = null;
    this.onEnded = null;
    this.eventIndex = 0;
    this.cueQueue.length = 0;
  }
}
