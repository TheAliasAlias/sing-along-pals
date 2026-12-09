// Minimal fake AudioContext: enough surface for Player, engines, backing.
// Oscillators and noise sources are recorded for assertions.
export function fakeParam() {
  return {
    value: 0,
    _value: undefined,
    ramps: [],
    setValueAtTime(v) {
      this._value = v;
      this.value = v;
    },
    linearRampToValueAtTime(v, t) {
      this.ramps.push({ method: "linear", value: v, time: t });
    },
    exponentialRampToValueAtTime(v, t) {
      this.ramps.push({ method: "exponential", value: v, time: t });
    },
    setTargetAtTime() {},
    cancelScheduledValues() {},
  };
}

export function makeFakeCtx() {
  const oscillators = [];
  const noiseSources = [];
  const filters = [];
  const ctx = {
    currentTime: 0,
    sampleRate: 44100,
    state: "running",
    destination: { name: "destination" },
    resume: async () => {},
    suspend: async () => {},
    createGain() {
      return {
        gain: fakeParam(),
        connect() {},
        disconnect() {
          this.disconnected = true;
        },
      };
    },
    createDynamicsCompressor() {
      return {
        threshold: fakeParam(),
        knee: fakeParam(),
        ratio: fakeParam(),
        attack: fakeParam(),
        release: fakeParam(),
        connect() {},
      };
    },
    createOscillator() {
      const osc = {
        type: "",
        frequency: fakeParam(),
        detune: fakeParam(),
        startAt: null,
        stopAt: null,
        periodicWave: null,
        connect() {},
        setPeriodicWave(wave) {
          this.periodicWave = wave;
        },
        start(when) {
          this.startAt = when;
        },
        stop(when) {
          this.stopAt = when;
        },
      };
      oscillators.push(osc);
      return osc;
    },
    createPeriodicWave(real, imag) {
      return { __periodicWave: true, harmonics: real.length - 1 };
    },
    createDelay(maxDelay = 1) {
      const delay = {
        maxDelay,
        delayTime: fakeParam(),
        connect() {},
        disconnect() {
          this.disconnected = true;
        },
      };
      return delay;
    },
    createWaveShaper() {
      return {
        curve: null,
        oversample: "none",
        connect() {},
      };
    },
    createBuffer(channels, length, sampleRate) {
      const data = new Float32Array(length);
      return {
        length,
        sampleRate,
        numberOfChannels: channels,
        getChannelData: () => data,
        copyToChannel(source) {
          data.set(source.subarray(0, data.length));
        },
        duration: length / sampleRate,
      };
    },
    createBufferSource() {
      const src = {
        buffer: null,
        loop: false,
        startAt: null,
        stopAt: null,
        connect() {},
        start(when) {
          this.startAt = when;
        },
        stop(when) {
          this.stopAt = when;
        },
      };
      noiseSources.push(src);
      return src;
    },
    createBiquadFilter() {
      const filter = {
        type: "",
        frequency: fakeParam(),
        Q: fakeParam(),
        gain: fakeParam(),
        detune: fakeParam(),
        connect() {},
      };
      filters.push(filter);
      return filter;
    },
  };
  return { ctx, oscillators, noiseSources, filters };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
