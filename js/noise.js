// Shared noise buffer, cached per AudioContext (live and offline contexts
// cannot share buffers, so each context gets its own). Used by the blip
// engine's consonant bursts, the sing engine's breath, and drum hits.

const cache = new WeakMap();

export function getNoiseBuffer(ctx) {
  let buffer = cache.get(ctx);
  if (!buffer) {
    const seconds = 1;
    buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    cache.set(ctx, buffer);
  }
  return buffer;
}

/** Short filtered noise burst. Always schedules a stop time. */
export function noiseBurst(ctx, destination, startSec, durSec, { freq = 1800, type = "bandpass", peak = 0.15 } = {}) {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  src.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(freq, startSec);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0.001, peak), startSec);
  gain.gain.exponentialRampToValueAtTime(0.001, startSec + Math.max(0.01, durSec));

  src.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  src.start(startSec, Math.random() * 0.5);
  src.stop(startSec + durSec + 0.05);
}
