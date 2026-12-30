import { DoomParticleVFX } from './doom_vfx.js';

/**
 * EffekseerForWebGL integration bridge for Three.js attacks.
 *
 * To activate real .efkefc particle effects:
 *  1. Download EffekseerForWebGL from https://github.com/effekseer/EffekseerForWebGL/releases
 *  2. Place `effekseer.min.js` and `effekseer.wasm` in `public/effekseer/`
 *  3. Place your `.efkefc` attack files in `public/effects/` matching the filenames below.
 *
 * For Doctor Doom attacks without a `.efkefc` file loaded, this manager
 * automatically fires custom GLSL GPU particle emitters (`DoomParticleVFX`)
 * built on Effekseer-style layered emitter architecture.
 */
export const EFFEKSEER_ATTACK_MAP = {
  doom_primary:    '/effects/doom_plasma.efkefc',
  doom_heavy:      '/effects/doom_blast.efkefc',
  doom_multi:      '/effects/doom_volley.efkefc',
  doom_ult:        '/effects/doom_cataclysm.efkefc',
  doom_void:       '/effects/doom_void.efkefc',
  doom_shield:     '/effects/doom_shield.efkefc',
  doom_swap:       '/effects/doom_swap.efkefc',

  empress_primary: '/effects/empress_shard.efkefc',
  empress_heavy:   '/effects/empress_nova.efkefc',
  empress_multi:   '/effects/empress_barrage.efkefc',
  empress_ult:     '/effects/empress_dominion.efkefc',
  empress_dim:     '/effects/empress_dimension.efkefc',
  empress_golem:   '/effects/empress_golem.efkefc',
  empress_revive:  '/effects/empress_revive.efkefc',

  hit_flash:       '/effects/hit_impact.efkefc',
  dash:            '/effects/dash_burst.efkefc'
};

export class EffekseerManager {
  constructor(renderer, scene = null) {
    this.renderer = renderer;
    this.scene = scene;
    this.ready = false;
    this.context = null;
    this.effects = new Map();
    this.activeHandles = 0;
    this.doomVfx = scene ? new DoomParticleVFX(scene) : null;
  }

  async init() {
    if (this.ready) return true;

    // Check if the Effekseer WebGL runtime script was placed in public/effekseer/
    try {
      const probe = await fetch('/effekseer/effekseer.min.js', { method: 'HEAD' });
      if (!probe.ok) {
        return false; // Gracefully use built-in GPU-instanced VFX
      }
      await this._loadScript('/effekseer/effekseer.min.js');
    } catch {
      return false;
    }

    const efk = window.effekseer;
    if (!efk || typeof efk.initRuntime !== 'function') return false;

    return new Promise(resolve => {
      efk.initRuntime('/effekseer/effekseer.wasm', () => {
        try {
          const ctx = efk.createContext();
          ctx.setRestorationOfStatesFlag(true);
          ctx.initializeWithWebGLContext(this.renderer.getContext());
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
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  async _preloadEffects() {
    if (!this.ready || !this.context) return;
    const entries = Object.entries(EFFEKSEER_ATTACK_MAP);
    for (const [key, url] of entries) {
      try {
        const res = await fetch(url, { method: 'HEAD' });
        if (!res.ok) continue;
        const eff = this.context.loadEffect(url, 1.0);
        this.effects.set(key, eff);
      } catch {
        // Missing individual effect falls back silently to built-in VFX
      }
    }
  }

  /**
   * Plays an Effekseer attack effect if loaded. For Doctor Doom attacks without
   * a binary `.efkefc` file, automatically plays the layered GLSL GPU particle
   * emitter from DoomParticleVFX.
   */
  play(key, x, y, z, scale = 1.0) {
    if (this.ready && this.context) {
      const eff = this.effects.get(key);
      if (eff) {
        const handle = this.context.play(eff, x, y, z);
        if (handle && scale !== 1.0 && typeof handle.setScale === 'function') {
          handle.setScale(scale, scale, scale);
        }
        this.activeHandles++;
        return true;
      }
    }
    if (this.doomVfx && this.doomVfx.play(key, x, y, z, scale)) {
      return true;
    }
    return false;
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
    this.context.setCameraMatrix(camera.matrixWorldInverse.elements);
    this.context.setProjectionMatrix(camera.projectionMatrix.elements);
    this.context.update(dt * 60.0);
    this.context.draw();
    // Crucial: restore WebGL state so Three.js PBR materials render cleanly next frame
    this.renderer.resetState();
  }
}
