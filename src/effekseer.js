import { DoomParticleVFX } from './doom_vfx.js';

/**
 * EffekseerForWebGL 1.80.8 integration bridge for Three.js attacks.
 *
 * Uses the real Effekseer WASM runtime (`public/effekseer/effekseer.min.js` +
 * `effekseer.wasm`) and bundled official `.efk` effect packs in `public/effects/`,
 * layered together with character-specific directional GLSL GPU emitters
 * (`DoomParticleVFX`) for Doctor Doom, Empress Reign, Iron Man, and Hybrids.
 */
export const EFFEKSEER_ATTACK_MAP = {
  // Doctor Doom
  doom_primary:      '/effects/Simple_Ribbon_Sword.efk',
  doom_heavy:        '/effects/Laser01.efk',
  doom_multi:        '/effects/Simple_Ring_Shape2.efk',
  doom_ult:          '/effects/Simple_Ring_Shape1.efk',
  doom_void:         '/effects/Simple_Ring_Shape1.efk',
  doom_shield:       '/effects/Simple_Ring_Shape2.efk',
  doom_swap:         '/effects/Simple_Sprite_FixedYAxis.efk',

  // Iron Man (Mark LXXXV)
  iron_primary:      '/effects/Simple_Ribbon_Sword.efk',
  iron_heavy:        '/effects/Laser02.efk',
  iron_unibeam:      '/effects/Laser02.efk',
  iron_multi:        '/effects/Simple_Ring_Shape2.efk',
  iron_missiles:     '/effects/Simple_Ring_Shape2.efk',
  iron_ult:          '/effects/Laser01.efk',
  iron_overdrive:    '/effects/Simple_Ring_Shape1.efk',
  iron_shield:       '/effects/Simple_Ring_Shape2.efk',
  iron_flight:       '/effects/Simple_Track1.efk',

  // Empress Reign
  empress_primary:   '/effects/Simple_Ribbon_Sword.efk',
  empress_heavy:     '/effects/Laser01.efk',
  empress_multi:     '/effects/Simple_Ring_Shape2.efk',
  empress_ult:       '/effects/Simple_Ring_Shape1.efk',
  empress_shield:    '/effects/Simple_Ring_Shape2.efk',
  empress_dim:       '/effects/Simple_Sprite_FixedYAxis.efk',
  empress_dim_break: '/effects/Simple_Ring_Shape1.efk',
  empress_golem:     '/effects/Simple_Ring_Shape1.efk',
  empress_revive:    '/effects/Simple_Sprite_FixedYAxis.efk',

  // Universal combat feedback & hybrid reactions
  hit_flash:         '/effects/Simple_Ring_Shape2.efk',
  hit_heavy:         '/effects/Simple_Ring_Shape1.efk',
  hit_block:         '/effects/Simple_Ring_Shape2.efk',
  slam_burst:        '/effects/Simple_Ring_Shape1.efk',
  slash_arc:         '/effects/Simple_Ribbon_Sword.efk',
  beam_lance:        '/effects/Laser01.efk',
  ko_burst:          '/effects/Simple_Ring_Shape1.efk',
  dash:              '/effects/Simple_Track1.efk',

  // 5-Stage Character-Diverse Plasma Lifecycle Effects
  plasma_charge_ring:   '/effects/Simple_Ring_Shape2.efk',
  plasma_charge_spark:  '/effects/Simple_Sprite_FixedYAxis.efk',
  plasma_shoot_beam:    '/effects/Laser02.efk',
  plasma_shoot_spatial: '/effects/Laser01.efk',
  plasma_shoot_bolt:    '/effects/Simple_Ribbon_Sword.efk',
  plasma_trail_ribbon:  '/effects/Simple_Ribbon_Parent.efk',
  plasma_trail_track:   '/effects/Simple_Track1.efk',
  plasma_affect_pulse:  '/effects/Simple_Ring_Shape2.efk',
  plasma_blast_ring:    '/effects/Simple_Ring_Shape1.efk'
};

export const PLASMA_PROFILES = {
  empress: {
    archetype: 'lightning',
    label: 'LIGHTNING PLASMA',
    color: 0xc77dff,
    coreColor: 0xfff08a,
    boltScale: [0.68, 0.68, 2.35],
    ringScale: 1.2,
    isBeam: false,
    speed: 72,
    chargeEfk: 'plasma_charge_spark',
    shootEfk: 'empress_primary',
    heavyEfk: 'empress_heavy',
    trailEfk: 'plasma_trail_ribbon',
    affectEfk: 'plasma_affect_pulse',
    blastEfk: 'empress_ult',
    affectDur: 1.9
  },
  doom: {
    archetype: 'spatial',
    label: 'SPATIAL RIFT PLASMA',
    color: 0x27f584,
    coreColor: 0x103324,
    boltScale: [1.16, 1.16, 1.4],
    ringScale: 1.58,
    isBeam: false,
    speed: 66,
    chargeEfk: 'plasma_charge_ring',
    shootEfk: 'doom_primary',
    heavyEfk: 'doom_heavy',
    trailEfk: 'plasma_trail_track',
    affectEfk: 'plasma_affect_pulse',
    blastEfk: 'doom_void',
    affectDur: 2.0
  },
  iron_man: {
    archetype: 'plasma_beam',
    label: 'STARK PLASMA BEAM',
    color: 0x38e8ff,
    coreColor: 0xffffff,
    boltScale: [0.56, 0.56, 3.2],
    ringScale: 0.96,
    isBeam: true,
    speed: 86,
    chargeEfk: 'plasma_charge_ring',
    shootEfk: 'iron_unibeam',
    heavyEfk: 'iron_unibeam',
    trailEfk: 'plasma_trail_track',
    affectEfk: 'plasma_affect_pulse',
    blastEfk: 'iron_overdrive',
    affectDur: 2.1
  },
  void_serpent: {
    archetype: 'venom',
    label: 'VENOM BIO-PLASMA',
    color: 0x00f5d4,
    coreColor: 0xadff6e,
    boltScale: [0.76, 0.76, 2.1],
    ringScale: 1.15,
    isBeam: false,
    speed: 68,
    chargeEfk: 'plasma_charge_spark',
    shootEfk: 'plasma_shoot_spatial',
    heavyEfk: 'beam_lance',
    trailEfk: 'plasma_trail_ribbon',
    affectEfk: 'plasma_affect_pulse',
    blastEfk: 'plasma_blast_ring',
    affectDur: 2.4
  },
  iron_gorgon: {
    archetype: 'siege',
    label: 'SIEGE REACTOR PLASMA',
    color: 0xffb703,
    coreColor: 0xfff3bd,
    boltScale: [1.22, 1.22, 1.9],
    ringScale: 1.42,
    isBeam: true,
    speed: 64,
    chargeEfk: 'plasma_charge_ring',
    shootEfk: 'beam_lance',
    heavyEfk: 'doom_heavy',
    trailEfk: 'plasma_trail_track',
    affectEfk: 'plasma_affect_pulse',
    blastEfk: 'slam_burst',
    affectDur: 1.6
  },
  astral_stalker: {
    archetype: 'phase',
    label: 'ASTRAL PHASE PLASMA',
    color: 0xd946ef,
    coreColor: 0xffd6ff,
    boltScale: [0.6, 0.6, 2.45],
    ringScale: 1.08,
    isBeam: false,
    speed: 76,
    chargeEfk: 'plasma_charge_spark',
    shootEfk: 'slash_arc',
    heavyEfk: 'empress_heavy',
    trailEfk: 'plasma_trail_ribbon',
    affectEfk: 'plasma_affect_pulse',
    blastEfk: 'plasma_blast_ring',
    affectDur: 2.5
  },
  magma_titan: {
    archetype: 'magma',
    label: 'SOLAR MAGMA PLASMA',
    color: 0xff5400,
    coreColor: 0xffe66d,
    boltScale: [1.32, 1.32, 1.45],
    ringScale: 1.38,
    isBeam: false,
    speed: 58,
    chargeEfk: 'plasma_charge_ring',
    shootEfk: 'doom_heavy',
    heavyEfk: 'slam_burst',
    trailEfk: 'plasma_trail_track',
    affectEfk: 'plasma_affect_pulse',
    blastEfk: 'slam_burst',
    affectDur: 2.4
  },
  frost_mantis: {
    archetype: 'cryo',
    label: 'CRYO-PRISM PLASMA',
    color: 0x38bdf8,
    coreColor: 0xe6f9ff,
    boltScale: [0.7, 0.7, 2.25],
    ringScale: 1.15,
    isBeam: false,
    speed: 70,
    chargeEfk: 'plasma_charge_spark',
    shootEfk: 'slash_arc',
    heavyEfk: 'beam_lance',
    trailEfk: 'plasma_trail_ribbon',
    affectEfk: 'plasma_affect_pulse',
    blastEfk: 'plasma_blast_ring',
    affectDur: 2.2
  },
  rune_chimera: {
    archetype: 'rune',
    label: 'RUNE CHAOS PLASMA',
    color: 0xf43f5e,
    coreColor: 0xffd166,
    boltScale: [1.06, 1.06, 1.95],
    ringScale: 1.35,
    isBeam: false,
    speed: 66,
    chargeEfk: 'plasma_charge_ring',
    shootEfk: 'plasma_shoot_spatial',
    heavyEfk: 'beam_lance',
    trailEfk: 'plasma_trail_ribbon',
    affectEfk: 'plasma_affect_pulse',
    blastEfk: 'slam_burst',
    affectDur: 2.1
  }
};

export function getPlasmaProfile(charId) {
  return PLASMA_PROFILES[charId] || PLASMA_PROFILES.doom;
}

export class EffekseerManager {
  constructor(renderer, scene = null) {
    this.renderer = renderer;
    this.scene = scene;
    this.ready = false;
    this.context = null;
    this.effects = new Map();
    this._effectByUrl = new Map();
    this.activeHandles = 0;
    this.doomVfx = scene ? new DoomParticleVFX(scene) : null;
  }

  async init() {
    if (this.ready) return true;

    try {
      const probe = await fetch('/effekseer/effekseer.min.js', { method: 'HEAD' });
      if (!probe.ok) {
        return false;
      }
      await this._loadScript('/effekseer/effekseer.min.js');
    } catch {
      return false;
    }

    const efk = window.effekseer;
    if (!efk || typeof efk.initRuntime !== 'function') return false;

    return new Promise(resolve => {
      if (typeof efk.setSetLogEnabled === 'function') {
        try { efk.setSetLogEnabled(false); } catch {}
      }
      efk.initRuntime('/effekseer/effekseer.wasm', () => {
        try {
          const ctx = efk.createContext();
          const gl = this.renderer.getContext();
          // EffekseerForWebGL 1.80.8 uses ctx.init(gl)
          if (typeof ctx.init === 'function') {
            ctx.init(gl, { instanceMaxCount: 2048, squareMaxCount: 8192 });
          } else if (typeof ctx.initializeWithWebGLContext === 'function') {
            ctx.initializeWithWebGLContext(gl);
          } else {
            resolve(false);
            return;
          }
          if (typeof ctx.setRestorationOfStatesFlag === 'function') {
            ctx.setRestorationOfStatesFlag(true);
          }
          this.context = ctx;
          this.ready = true;
          this._preloadEffects();
          resolve(true);
        } catch (err) {
          console.warn('Effekseer context failed to initialize:', err);
          resolve(false);
        }
      }, () => {
        resolve(false);
      });
    });
  }

  _loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[data-effekseer="${src}"]`)) {
        resolve();
        return;
      }
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.dataset.effekseer = src;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  async _preloadEffects() {
    if (!this.ready || !this.context) return;
    const uniqueUrls = Array.from(new Set(Object.values(EFFEKSEER_ATTACK_MAP)));
    for (const url of uniqueUrls) {
      try {
        const res = await fetch(url, { method: 'HEAD' });
        if (!res.ok) continue;
        // Scale Laser effects cleanly for arena proportions
        const baseScale = url.includes('Laser') ? 0.55 : (url.includes('Track') ? 0.65 : 0.48);
        const eff = this.context.loadEffect(url, baseScale, () => {}, () => {});
        this._effectByUrl.set(url, eff);
      } catch {
        // Missing individual effect falls back silently
      }
    }
    for (const [key, url] of Object.entries(EFFEKSEER_ATTACK_MAP)) {
      const eff = this._effectByUrl.get(url);
      if (eff) this.effects.set(key, eff);
    }
  }

  /**
   * Plays BOTH the real Effekseer WASM `.efk` effect (when loaded) AND our
   * directional hero-specific GLSL GPU emitter (`DoomParticleVFX`).
   *
   * @param {string} key
   * @param {number} x
   * @param {number} y
   * @param {number} z
   * @param {number} scale
   * @param {{ dir?: {x:number,y:number,z:number}, yaw?: number, pitch?: number, color?: number, speed?: number }|null} opts
   */
  play(key, x, y, z, scale = 1.0, opts = null) {
    let played = false;

    if (this.ready && this.context) {
      const eff = this.effects.get(key);
      if (eff) {
        try {
          const handle = this.context.play(eff, x, y, z);
          if (handle) {
            const efkScale = key.includes('primary') ? scale * 0.45 : (key === 'hit_flash' ? scale * 0.42 : scale * 0.72);
            if (typeof handle.setScale === 'function') {
              handle.setScale(efkScale, efkScale, efkScale);
            }
            if (opts?.dir && typeof handle.setRotation === 'function') {
              const d = opts.dir;
              const yaw = Math.atan2(d.x, d.z);
              const horiz = Math.hypot(d.x, d.z) || 0.001;
              const pitch = -Math.atan2(d.y, horiz);
              handle.setRotation(pitch, yaw, 0);
            } else if ((opts?.yaw !== undefined || opts?.pitch !== undefined) && typeof handle.setRotation === 'function') {
              handle.setRotation(opts.pitch || 0, opts.yaw || 0, 0);
            }
            if (opts?.color !== undefined && typeof handle.setAllColor === 'function') {
              const c = opts.color;
              const r = (c >> 16) & 255;
              const g = (c >> 8) & 255;
              const b = c & 255;
              handle.setAllColor(r, g, b, 255);
            }
            if (opts?.speed !== undefined && typeof handle.setSpeed === 'function') {
              handle.setSpeed(opts.speed);
            }
            this.activeHandles++;
            played = true;
          }
        } catch {
          // Non-fatal; layered GLSL emitter still renders
        }
      }
    }

    if (this.doomVfx && this.doomVfx.play(key, x, y, z, scale, opts)) {
      played = true;
    }
    return played;
  }

  prewarmStart() {
    if (this.doomVfx) this.doomVfx.prewarm();
  }

  prewarmEnd() {
    if (this.doomVfx) this.doomVfx.finishPrewarm();
  }

  updateAndDraw(dt, camera) {
    if (this.doomVfx) {
      this.doomVfx.update(dt);
    }
    if (!this.ready || !this.context) return;
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    this.context.setCameraMatrix(camera.matrixWorldInverse.elements);
    this.context.setProjectionMatrix(camera.projectionMatrix.elements);
    this.context.update(safeDt * 60.0);
    this.context.draw();
    // Crucial: restore WebGL state so Three.js PBR materials render cleanly next frame
    this.renderer.resetState();
  }
}
