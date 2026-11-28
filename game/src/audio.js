// Every sound is synthesised, no files: a short noise burst for a pickaxe, a wooden knock for a
// placed block, a two-tone chime for an ember, a falling sweep for a collapse. The audio context is
// created on the Play gesture because browsers refuse to start it before a user interaction.

export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.muted = false;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
    } catch {
      // Audio is a garnish: a browser that refuses a context still gets a playable game.
      this.ctx = null;
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.22;
    // A gentle ceiling keeps a collapse plus a place plus three embers from clipping.
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 8;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.18;
    this.master.connect(limiter).connect(this.ctx.destination);

    // One second of white noise, reused by every impact, so no sound allocates a buffer.
    const length = Math.floor(this.ctx.sampleRate);
    this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.22;
    return this.muted;
  }

  /** A filtered noise burst: the pickaxe bite and the debris scatter. */
  noise(duration = 0.09, freq = 1400, gain = 0.5, type = 'bandpass') {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = 1.1;
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, ctx.currentTime);
    env.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    src.connect(filter).connect(env).connect(this.master);
    src.start(ctx.currentTime, Math.random() * 0.5, duration + 0.02);
  }

  /** A pitched blip with an optional slide, used for chimes and the void fall. */
  tone(freq, duration = 0.18, gain = 0.4, slide = 0, type = 'sine', delay = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const at = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (slide !== 0) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), at + duration);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(gain, at + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(env).connect(this.master);
    osc.start(at);
    osc.stop(at + duration + 0.02);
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

  /** Gold rings: a bright strike that is heavier and higher than the stone knock. */
  gold() {
    this.noise(0.1, 2100, 0.3, 'bandpass');
    this.tone(880, 0.24, 0.2, 120, 'triangle');
    this.tone(1320, 0.3, 0.13, 0, 'sine', 0.07);
  }

  warn() {
    this.tone(240, 0.16, 0.12, -40, 'sawtooth');
  }

  collapse() {
    this.noise(0.5, 260, 0.4, 'lowpass');
    this.tone(120, 0.45, 0.16, -70, 'triangle');
  }

  win() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.5, 0.22, 0, 'sine', i * 0.13));
  }

  lose() {
    this.tone(220, 1.1, 0.2, -170, 'triangle');
    this.noise(0.6, 180, 0.3, 'lowpass');
  }
}
