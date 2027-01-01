// Procedural Web Audio API sound effects (no external audio files needed)
// Includes strict 10-Voice Limiter (MAX_VOICES = 10) with priority + age voice stealing.
const MAX_VOICES = 10;
const MAX_FOOTSTEP_VOICES = 2;

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.enabled = true;
    this.maxVoices = MAX_VOICES;
    this._voices = [];
    this._currentVoice = null;
    this._lastPlayAt = Object.create(null);
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -10;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 12;
      this.compressor.attack.value = 0.002;
      this.compressor.release.value = 0.12;

      this.master = this.ctx.createGain();
      this.master.gain.value = 0.28;
      this.master.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);

      // Pre-bake 1 shared 1s noise buffer once (zero main-thread allocation on blasts!)
      const len = Math.floor(this.ctx.sampleRate * 1.0);
      this._noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this._noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  getActiveVoiceCount() {
    if (!this.ctx) return 0;
    this._pruneVoices(this.ctx.currentTime);
    return this._voices.length + (this._chargeOsc ? 1 : 0);
  }

  _pruneVoices(now) {
    for (let i = this._voices.length - 1; i >= 0; i--) {
      if (now >= this._voices[i].endTime) {
        this._voices.splice(i, 1);
      }
    }
  }

  _stopVoice(voice) {
    if (!voice || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (const entry of voice.nodes) {
      try {
        if (entry.gainNode) {
          entry.gainNode.gain.cancelScheduledValues(now);
          entry.gainNode.gain.setTargetAtTime(0.0001, now, 0.006);
        }
        if (entry.sourceNode) {
          entry.sourceNode.stop(now + 0.02);
        }
      } catch {}
    }
    voice.nodes.length = 0;
  }

  _withVoice(name, priority, durSec, minGapSec, buildFn) {
    if (!this.enabled || !this.ctx) return false;
    const now = this.ctx.currentTime;
    this._pruneVoices(now);

    if (minGapSec > 0 && now - (this._lastPlayAt[name] || -999) < minGapSec) {
      return false;
    }

    // Sub-limit ambient footsteps to at most 2 concurrent voices
    if (name === 'footstep') {
      const steps = this._voices.filter((v) => v.name === 'footstep');
      if (steps.length >= MAX_FOOTSTEP_VOICES) {
        steps.sort((a, b) => a.startTime - b.startTime);
        const oldestStep = steps[0];
        this._stopVoice(oldestStep);
        const idx = this._voices.indexOf(oldestStep);
        if (idx >= 0) this._voices.splice(idx, 1);
      }
    }

    const cap = Math.max(1, this.maxVoices - (this._chargeOsc ? 1 : 0));
    if (this._voices.length >= cap) {
      // 1. Prefer stealing oldest duplicate of the exact same sound if >= 2 are active
      const dupes = this._voices.filter((v) => v.name === name);
      if (dupes.length >= 2) {
        dupes.sort((a, b) => a.startTime - b.startTime);
        const victim = dupes[0];
        this._stopVoice(victim);
        this._voices.splice(this._voices.indexOf(victim), 1);
      } else {
        // 2. Steal lowest-priority (and oldest on tie) active voice
        let victimIdx = -1;
        let lowestPrio = Infinity;
        let oldestStart = Infinity;
        for (let i = 0; i < this._voices.length; i++) {
          const v = this._voices[i];
          if (v.priority < lowestPrio || (v.priority === lowestPrio && v.startTime < oldestStart)) {
            lowestPrio = v.priority;
            oldestStart = v.startTime;
            victimIdx = i;
          }
        }
        if (victimIdx < 0 || priority < lowestPrio) {
          return false;
        }
        const [victim] = this._voices.splice(victimIdx, 1);
        this._stopVoice(victim);
      }
    }

    this._lastPlayAt[name] = now;
    const voiceGain = this.ctx.createGain();
    const activeAfter = Math.min(this.maxVoices, this._voices.length + (this._chargeOsc ? 1 : 0) + 1);
    voiceGain.gain.value = activeAfter > 3 ? Math.max(0.62, 1 - (activeAfter - 3) * 0.05) : 1.0;
    voiceGain.connect(this.master);

    const voice = {
      name,
      priority,
      startTime: now,
      endTime: now + durSec + 0.03,
      voiceGain,
      nodes: [],
    };
    this._voices.push(voice);

    const prev = this._currentVoice;
    this._currentVoice = voice;
    try {
      buildFn();
    } finally {
      this._currentVoice = prev;
    }
    return true;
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
    const dest = this._currentVoice ? this._currentVoice.voiceGain : this.master;
    g.connect(dest);
    if (this._currentVoice) {
      this._currentVoice.nodes.push({ sourceNode: osc, gainNode: g });
      this._currentVoice.endTime = Math.max(this._currentVoice.endTime, t + dur + 0.03);
    }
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
    const dest = this._currentVoice ? this._currentVoice.voiceGain : this.master;
    g.connect(dest);
    if (this._currentVoice) {
      this._currentVoice.nodes.push({ sourceNode: src, gainNode: g });
      this._currentVoice.endTime = Math.max(this._currentVoice.endTime, t + dur + 0.03);
    }
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  shootDoom() {
    this._withVoice('shoot_doom', 52, 0.14, 0.018, () => {
      this._tone({ type: 'sawtooth', startFreq: 680, endFreq: 160, dur: 0.13, gain: 0.2 });
      this._tone({ type: 'square', startFreq: 220, endFreq: 90, dur: 0.09, gain: 0.12 });
    });
  }

  shootEmpress() {
    this._withVoice('shoot_empress', 52, 0.17, 0.018, () => {
      this._tone({ type: 'triangle', startFreq: 960, endFreq: 340, dur: 0.16, gain: 0.22 });
      this._tone({ type: 'sine', startFreq: 1420, endFreq: 680, dur: 0.12, gain: 0.12 });
    });
  }

  heavy(isDoom) {
    this._withVoice(isDoom ? 'heavy_doom' : 'heavy_empress', 75, 0.46, 0.02, () => {
      if (isDoom) {
        this._tone({ type: 'sawtooth', startFreq: 300, endFreq: 55, dur: 0.42, gain: 0.34 });
        this._noise({ dur: 0.28, gain: 0.25, filterFreq: 520 });
      } else {
        this._tone({ type: 'sine', startFreq: 620, endFreq: 140, dur: 0.45, gain: 0.32 });
        this._tone({ type: 'triangle', startFreq: 1100, endFreq: 380, dur: 0.3, gain: 0.2 });
      }
    });
  }

  dash() {
    this._withVoice('dash', 50, 0.23, 0.02, () => {
      this._noise({ dur: 0.22, gain: 0.22, filterFreq: 1800 });
      this._tone({ type: 'sine', startFreq: 320, endFreq: 880, dur: 0.16, gain: 0.16 });
    });
  }

  shield() {
    this._withVoice('shield', 68, 0.36, 0.02, () => {
      this._tone({ type: 'sine', startFreq: 320, endFreq: 640, dur: 0.25, gain: 0.22 });
      this._tone({ type: 'triangle', startFreq: 480, endFreq: 960, dur: 0.3, gain: 0.16, delay: 0.05 });
    });
  }

  ult(isDoom) {
    this._withVoice(isDoom ? 'ult_doom' : 'ult_empress', 90, 0.92, 0.02, () => {
      if (isDoom) {
        this._tone({ type: 'sawtooth', startFreq: 180, endFreq: 42, dur: 0.85, gain: 0.4 });
        this._noise({ dur: 0.7, gain: 0.34, filterFreq: 380 });
        this._tone({ type: 'square', startFreq: 440, endFreq: 110, dur: 0.45, gain: 0.16, delay: 0.08 });
      } else {
        this._tone({ type: 'sine', startFreq: 880, endFreq: 220, dur: 0.9, gain: 0.36 });
        this._tone({ type: 'triangle', startFreq: 1320, endFreq: 440, dur: 0.7, gain: 0.22, delay: 0.06 });
        this._noise({ dur: 0.55, gain: 0.2, filterFreq: 1400, delay: 0.05 });
      }
    });
  }

  hit(crit = false) {
    this._withVoice(crit ? 'crit' : 'hit', crit ? 66 : 48, 0.09, 0.035, () => {
      this._tone({ type: 'triangle', startFreq: crit ? 1200 : 800, endFreq: crit ? 520 : 280, dur: 0.08, gain: crit ? 0.24 : 0.16 });
    });
  }

  explosion() {
    this._withVoice('explosion', 58, 0.33, 0.075, () => {
      this._noise({ dur: 0.32, gain: 0.28, filterFreq: 420 });
      this._tone({ type: 'sine', startFreq: 140, endFreq: 38, dur: 0.28, gain: 0.3 });
    });
  }

  pickup() {
    this._withVoice('pickup', 65, 0.25, 0.02, () => {
      this._tone({ type: 'sine', startFreq: 523, endFreq: 784, dur: 0.11, gain: 0.18 });
      this._tone({ type: 'sine', startFreq: 784, endFreq: 1046, dur: 0.16, gain: 0.18, delay: 0.08 });
    });
  }

  elimination() {
    this._withVoice('elimination', 95, 0.32, 0.02, () => {
      this._tone({ type: 'triangle', startFreq: 440, endFreq: 880, dur: 0.14, gain: 0.24 });
      this._tone({ type: 'triangle', startFreq: 660, endFreq: 1320, dur: 0.22, gain: 0.24, delay: 0.09 });
    });
  }

  victory() {
    this._withVoice('victory', 100, 0.80, 0.05, () => {
      [523, 659, 784, 1046].forEach((f, i) => {
        this._tone({ type: 'triangle', startFreq: f, endFreq: f, dur: 0.4, gain: 0.22, delay: i * 0.12 });
      });
    });
  }

  defeat() {
    this._withVoice('defeat', 100, 0.82, 0.05, () => {
      [330, 294, 247, 196].forEach((f, i) => {
        this._tone({ type: 'sawtooth', startFreq: f, endFreq: f * 0.92, dur: 0.35, gain: 0.16, delay: i * 0.14 });
      });
    });
  }

  footstep(heavy = false) {
    if (!this.enabled || !this.ctx || !this._noiseBuffer) return;
    this._withVoice('footstep', heavy ? 20 : 18, heavy ? 0.08 : 0.06, 0.05, () => {
      const jitter = 0.88 + Math.random() * 0.24;
      this._noise({ dur: heavy ? 0.075 : 0.055, gain: heavy ? 0.085 : 0.05, filterFreq: (heavy ? 240 : 410) * jitter });
      if (heavy) {
        this._tone({ type: 'sine', startFreq: 92 * jitter, endFreq: 42, dur: 0.06, gain: 0.05 });
      }
    });
  }

  land() {
    if (!this.enabled || !this.ctx || !this._noiseBuffer) return;
    this._withVoice('land', 35, 0.15, 0.03, () => {
      this._noise({ dur: 0.14, gain: 0.14, filterFreq: 310 });
      this._tone({ type: 'sine', startFreq: 110, endFreq: 38, dur: 0.12, gain: 0.11 });
    });
  }

  startCharge(isDoom) {
    if (!this.enabled || !this.ctx) return;
    this.stopCharge();
    const now = this.ctx.currentTime;
    this._pruneVoices(now);
    // Reserve 1 of the 10 voices for the sustained charge hum (evict lowest-priority if all 10 busy)
    if (this._voices.length >= this.maxVoices) {
      let victimIdx = 0;
      for (let i = 1; i < this._voices.length; i++) {
        if (this._voices[i].priority < this._voices[victimIdx].priority) victimIdx = i;
      }
      const [victim] = this._voices.splice(victimIdx, 1);
      this._stopVoice(victim);
    }
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = isDoom ? 'sawtooth' : 'sine';
    const base = isDoom ? 110 : 220;
    osc.frequency.setValueAtTime(base, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.08);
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
    this._withVoice('charge_max', 70, 0.25, 0.04, () => {
      this._tone({ type: 'triangle', startFreq: 880, endFreq: 1320, dur: 0.14, gain: 0.22 });
      this._tone({ type: 'sine', startFreq: 1320, endFreq: 1760, dur: 0.18, gain: 0.16, delay: 0.06 });
    });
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
    this._withVoice(isDoom ? 'heavy_doom' : 'heavy_empress', 75, 0.55, 0.01, () => {
      if (isDoom) {
        this._tone({ type: 'sawtooth', startFreq: 260 + charge * 420, endFreq: 52, dur: 0.26 + charge * 0.25, gain: 0.26 + charge * 0.16 });
        this._noise({ dur: 0.18 + charge * 0.18, gain: 0.18 + charge * 0.15, filterFreq: 480 + charge * 600 });
      } else {
        this._tone({ type: 'triangle', startFreq: 520 + charge * 680, endFreq: 140, dur: 0.28 + charge * 0.25, gain: 0.26 + charge * 0.14 });
        this._tone({ type: 'sine', startFreq: 1040 + charge * 620, endFreq: 320, dur: 0.22 + charge * 0.2, gain: 0.16 + charge * 0.1 });
      }
    });
  }
}

export const sound = new SoundEngine();
