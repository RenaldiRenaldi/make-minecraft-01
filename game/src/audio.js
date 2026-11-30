// Every sound is synthesised live in WebAudio; the hand-in ships no audio files. Filtered noise bursts
// cover the pickaxe and debris, short pitched blips cover chimes and refusals, and falling sweeps
// carry a collapse and the void. The context is created on the Play gesture, because browsers keep
// audio suspended until the player interacts.

const MASTER_GAIN = 0.22;
const SILENT_GAIN = 0;

export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.muted = false;
  }

  /** Create or resume the context. Safe to call on every Play; after the first it does nothing. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }

    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    try {
      this.ctx = new AudioCtor();
    } catch {
      // No audio is a garnish lost, not a game lost.
      this.ctx = null;
      return;
    }

    this.master = this.ctx.createGain();
    this.master.gain.value = MASTER_GAIN;

    // The limiter is the ceiling that stops a collapse, a placement and an ember chime from stacking
    // into a clip.
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 8;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.18;
    this.master.connect(limiter).connect(this.ctx.destination);

    // A second of noise, built once and reused by every impact, so no sound allocates a buffer.
    const frames = Math.floor(this.ctx.sampleRate);
    this.noiseBuffer = this.ctx.createBuffer(1, frames, this.ctx.sampleRate);
    const samples = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) samples[i] = Math.random() * 2 - 1;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) {
      this.master.gain.value = this.muted ? SILENT_GAIN : MASTER_GAIN;
    }
    return this.muted;
  }

  /** A filtered burst of noise: the pickaxe bite, a landing knock, the debris scatter. */
  noise(duration = 0.09, frequency = 1400, gain = 0.5, filterType = 'bandpass') {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = frequency;
    filter.Q.value = 1.1;

    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(gain, now);
    envelope.gain.exponentialRampToValueAtTime(0.001, now + duration);

    source.connect(filter).connect(envelope).connect(this.master);
    source.start(now, Math.random() * 0.5, duration + 0.02);
  }

  /** A pitched blip, optionally sliding: every chime and sweep in the game is one of these. */
  tone(frequency, duration = 0.18, gain = 0.4, slide = 0, wave = 'sine', delay = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + delay;

    const osc = ctx.createOscillator();
    const envelope = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(frequency, start);
    if (slide !== 0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, frequency + slide), start + duration);
    }
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(gain, start + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(envelope).connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  mine(stage = 0) {
    this.noise(0.07, 900 + stage * 420, 0.35);
  }

  place() {
    this.tone(190, 0.08, 0.3, -40, 'triangle');
    this.noise(0.05, 500, 0.22, 'lowpass');
  }

  deny() {
    this.tone(155, 0.12, 0.22, -30, 'square');
  }

  jump() {
    this.tone(330, 0.12, 0.16, 150, 'sine');
  }

  doubleJump() {
    this.tone(470, 0.16, 0.18, 220, 'triangle');
  }

  ember() {
    this.tone(660, 0.22, 0.26, 0, 'sine');
    this.tone(990, 0.3, 0.18, 0, 'sine', 0.09);
  }

  /** Gold rings brighter and heavier than turf: a high strike, with two chimes laid over it. */
  gold() {
    this.noise(0.1, 2100, 0.3, 'bandpass');
    this.tone(880, 0.24, 0.2, 120, 'triangle');
    this.tone(1320, 0.3, 0.13, 0, 'sine', 0.07);
  }

  /** A short bright chord for spending ore on a keep upgrade. */
  upgrade() {
    this.tone(523, 0.2, 0.2, 170, 'triangle');
    this.tone(784, 0.24, 0.16, 0, 'sine', 0.08);
  }

  wave() {
    this.tone(180, 0.35, 0.18, 90, 'triangle');
    this.tone(270, 0.45, 0.16, 90, 'triangle', 0.22);
  }

  warn() {
    this.tone(240, 0.16, 0.12, -40, 'sawtooth');
  }

  collapse() {
    this.noise(0.5, 260, 0.4, 'lowpass');
    this.tone(120, 0.45, 0.16, -70, 'triangle');
  }

  win() {
    [523, 659, 784, 1046].forEach((frequency, step) => {
      this.tone(frequency, 0.5, 0.22, 0, 'sine', step * 0.13);
    });
  }

  lose() {
    this.tone(220, 1.1, 0.2, -170, 'triangle');
    this.noise(0.6, 180, 0.3, 'lowpass');
  }
}
