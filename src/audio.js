// Procedural Web Audio API sound effects (no external audio files needed)
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.28;
      this.master.connect(this.ctx.destination);
      // Pre-bake 1 shared 1s noise buffer once (zero main-thread allocation on blasts!)
      const len = Math.floor(this.ctx.sampleRate * 1.0);
      this._noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this._noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this._lastExplosionAt = 0;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _tone({ type = 'sawtooth', startFreq = 440, endFreq = 120, dur = 0.15, gain = 0.25, delay = 0 }) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, t);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    }
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  _noise({ dur = 0.2, gain = 0.22, filterFreq = 900, delay = 0 }) {
    if (!this.enabled || !this.ctx || !this._noiseBuffer) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  shootDoom() {
    this._tone({ type: 'sawtooth', startFreq: 680, endFreq: 160, dur: 0.13, gain: 0.2 });
    this._tone({ type: 'square', startFreq: 220, endFreq: 90, dur: 0.09, gain: 0.12 });
  }

  shootEmpress() {
    this._tone({ type: 'triangle', startFreq: 960, endFreq: 340, dur: 0.16, gain: 0.22 });
    this._tone({ type: 'sine', startFreq: 1420, endFreq: 680, dur: 0.12, gain: 0.12 });
  }

  heavy(isDoom) {
    if (isDoom) {
      this._tone({ type: 'sawtooth', startFreq: 300, endFreq: 55, dur: 0.42, gain: 0.34 });
      this._noise({ dur: 0.28, gain: 0.25, filterFreq: 520 });
    } else {
      this._tone({ type: 'sine', startFreq: 620, endFreq: 140, dur: 0.45, gain: 0.32 });
      this._tone({ type: 'triangle', startFreq: 1100, endFreq: 380, dur: 0.3, gain: 0.2 });
    }
  }

  dash() {
    this._noise({ dur: 0.22, gain: 0.22, filterFreq: 1800 });
    this._tone({ type: 'sine', startFreq: 320, endFreq: 880, dur: 0.16, gain: 0.16 });
  }

  shield() {
    this._tone({ type: 'sine', startFreq: 320, endFreq: 640, dur: 0.25, gain: 0.22 });
    this._tone({ type: 'triangle', startFreq: 480, endFreq: 960, dur: 0.3, gain: 0.16, delay: 0.05 });
  }

  ult(isDoom) {
    if (isDoom) {
      this._tone({ type: 'sawtooth', startFreq: 180, endFreq: 42, dur: 0.85, gain: 0.4 });
      this._noise({ dur: 0.7, gain: 0.34, filterFreq: 380 });
      this._tone({ type: 'square', startFreq: 440, endFreq: 110, dur: 0.45, gain: 0.16, delay: 0.08 });
    } else {
      this._tone({ type: 'sine', startFreq: 880, endFreq: 220, dur: 0.9, gain: 0.36 });
      this._tone({ type: 'triangle', startFreq: 1320, endFreq: 440, dur: 0.7, gain: 0.22, delay: 0.06 });
      this._noise({ dur: 0.55, gain: 0.2, filterFreq: 1400, delay: 0.05 });
    }
  }

  hit(crit = false) {
    this._tone({ type: 'triangle', startFreq: crit ? 1200 : 800, endFreq: crit ? 520 : 280, dur: 0.08, gain: crit ? 0.24 : 0.16 });
  }

  explosion() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - (this._lastExplosionAt || 0) < 0.07) return;
    this._lastExplosionAt = now;
    this._noise({ dur: 0.32, gain: 0.28, filterFreq: 420 });
    this._tone({ type: 'sine', startFreq: 140, endFreq: 38, dur: 0.28, gain: 0.3 });
  }

  pickup() {
    this._tone({ type: 'sine', startFreq: 523, endFreq: 784, dur: 0.11, gain: 0.18 });
    this._tone({ type: 'sine', startFreq: 784, endFreq: 1046, dur: 0.16, gain: 0.18, delay: 0.08 });
  }

  elimination() {
    this._tone({ type: 'triangle', startFreq: 440, endFreq: 880, dur: 0.14, gain: 0.24 });
    this._tone({ type: 'triangle', startFreq: 660, endFreq: 1320, dur: 0.22, gain: 0.24, delay: 0.09 });
  }

  victory() {
    [523, 659, 784, 1046].forEach((f, i) => {
      this._tone({ type: 'triangle', startFreq: f, endFreq: f, dur: 0.4, gain: 0.22, delay: i * 0.12 });
    });
  }

  defeat() {
    [330, 294, 247, 196].forEach((f, i) => {
      this._tone({ type: 'sawtooth', startFreq: f, endFreq: f * 0.92, dur: 0.35, gain: 0.16, delay: i * 0.14 });
    });
  }

  footstep(heavy = false) {
    if (!this.enabled || !this.ctx || !this._noiseBuffer) return;
    const jitter = 0.88 + Math.random() * 0.24;
    this._noise({ dur: heavy ? 0.075 : 0.055, gain: heavy ? 0.085 : 0.05, filterFreq: (heavy ? 240 : 410) * jitter });
    if (heavy) {
      this._tone({ type: 'sine', startFreq: 92 * jitter, endFreq: 42, dur: 0.06, gain: 0.05 });
    }
  }

  land() {
    if (!this.enabled || !this.ctx || !this._noiseBuffer) return;
    this._noise({ dur: 0.14, gain: 0.14, filterFreq: 310 });
    this._tone({ type: 'sine', startFreq: 110, endFreq: 38, dur: 0.12, gain: 0.11 });
  }

  startCharge(isDoom) {
    if (!this.enabled || !this.ctx) return;
    this.stopCharge();
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = isDoom ? 'sawtooth' : 'sine';
    const base = isDoom ? 110 : 220;
    osc.frequency.setValueAtTime(base, this.ctx.currentTime);
    g.gain.setValueAtTime(0.001, this.ctx.currentTime);
    g.gain.linearRampToValueAtTime(0.11, this.ctx.currentTime + 0.08);
    osc.connect(g);
    g.connect(this.master);
    osc.start();
    this._chargeOsc = osc;
    this._chargeGain = g;
    this._chargeBase = base;
  }

  updateCharge(level) {
    if (!this._chargeOsc || !this.ctx) return;
    const targetFreq = this._chargeBase * (1 + level * 2.4);
    this._chargeOsc.frequency.setTargetAtTime(targetFreq, this.ctx.currentTime, 0.04);
    if (this._chargeGain) {
      this._chargeGain.gain.setTargetAtTime(0.06 + level * 0.11, this.ctx.currentTime, 0.04);
    }
  }

  chargeMaxChime() {
    this._tone({ type: 'triangle', startFreq: 880, endFreq: 1320, dur: 0.14, gain: 0.22 });
    this._tone({ type: 'sine', startFreq: 1320, endFreq: 1760, dur: 0.18, gain: 0.16, delay: 0.06 });
  }

  stopCharge() {
    if (this._chargeOsc) {
      try {
        const now = this.ctx.currentTime;
        this._chargeGain?.gain.cancelScheduledValues(now);
        this._chargeGain?.gain.setTargetAtTime(0.0001, now, 0.02);
        this._chargeOsc.stop(now + 0.08);
      } catch {}
      this._chargeOsc = null;
      this._chargeGain = null;
    }
  }

  releaseCharged(isDoom, charge) {
    this.stopCharge();
    if (isDoom) {
      this._tone({ type: 'sawtooth', startFreq: 260 + charge * 420, endFreq: 52, dur: 0.26 + charge * 0.25, gain: 0.26 + charge * 0.16 });
      this._noise({ dur: 0.18 + charge * 0.18, gain: 0.18 + charge * 0.15, filterFreq: 480 + charge * 600 });
    } else {
      this._tone({ type: 'triangle', startFreq: 520 + charge * 680, endFreq: 140, dur: 0.28 + charge * 0.25, gain: 0.26 + charge * 0.14 });
      this._tone({ type: 'sine', startFreq: 1040 + charge * 620, endFreq: 320, dur: 0.22 + charge * 0.2, gain: 0.16 + charge * 0.1 });
    }
  }
}

export const sound = new SoundEngine();
