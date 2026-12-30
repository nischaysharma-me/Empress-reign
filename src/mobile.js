import { sound } from './audio.js';

/**
 * Rock-solid multi-touch mobile controller using Pointer Events + pointer capture.
 * Every thumb/button tracks its own independent pointerId so moving, aiming,
 * holding FIRE/JUMP, and tapping DASH/MULTI/ULT/1-5 simultaneously never drop or stick.
 */
export class MobileControls {
  constructor(game) {
    this.game = game;
    this.moveX = 0; // -1 (left) .. +1 (right)
    this.moveY = 0; // -1 (back) .. +1 (forward)
    this.flyDown = false;
    this.jumpHeld = false;

    this.joyPointerId = null;
    this.joyOrigin = { x: 0, y: 0 };
    this.joyMaxRadius = 46;

    this.lookPointerId = null;
    this.lookLast = { x: 0, y: 0 };

    this.buttonCleanup = [];
    this.joyZone = document.getElementById('mobile-joy-zone');
    this.joyBase = document.getElementById('mobile-joy-base');
    this.joyKnob = document.getElementById('mobile-joy-knob');
    this.lookZone = document.getElementById('mobile-look-zone');
    this.flyDownBtn = document.getElementById('mob-down-btn');

    this.isTouchDevice = Boolean(
      window.matchMedia?.('(pointer: coarse)').matches ||
      ('ontouchstart' in window) ||
      (navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent))
    );
    this._bindJoystick();
    this._bindLookZone();
    this._bindButtons();
  }

  _haptic(ms = 10) {
    try { navigator.vibrate?.(ms); } catch {}
  }

  _bindJoystick() {
    if (!this.joyZone || !this.joyBase || !this.joyKnob) return;

    const updateStick = (clientX, clientY) => {
      const dx = clientX - this.joyOrigin.x;
      const dy = clientY - this.joyOrigin.y;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, this.joyMaxRadius);
      const angle = dist > 0.001 ? Math.atan2(dy, dx) : 0;
      const kx = Math.cos(angle) * clamped;
      const ky = Math.sin(angle) * clamped;

      this.joyKnob.style.transform = `translate3d(${kx}px, ${ky}px, 0)`;
      this.moveX = kx / this.joyMaxRadius;
      this.moveY = -ky / this.joyMaxRadius; // screen up = forward (+1)
    };

    const resetStick = () => {
      this.joyPointerId = null;
      this.moveX = 0;
      this.moveY = 0;
      this.joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
      this.joyBase.classList.remove('active');
    };

    this.joyZone.addEventListener('pointerdown', e => {
      if (this.game.state !== 'playing') return;
      if (this.joyPointerId !== null) return;
      e.preventDefault();
      e.stopPropagation();
      sound.unlock();
      this.joyPointerId = e.pointerId;
      try { this.joyZone.setPointerCapture(e.pointerId); } catch {}
      const rect = this.joyBase.getBoundingClientRect();
      this.joyOrigin.x = rect.left + rect.width * 0.5;
      this.joyOrigin.y = rect.top + rect.height * 0.5;
      this.joyBase.classList.add('active');
      updateStick(e.clientX, e.clientY);
    });

    this.joyZone.addEventListener('pointermove', e => {
      if (e.pointerId !== this.joyPointerId) return;
      e.preventDefault();
      updateStick(e.clientX, e.clientY);
    });

    const endStick = e => {
      if (e.pointerId !== this.joyPointerId) return;
      try { this.joyZone.releasePointerCapture(e.pointerId); } catch {}
      resetStick();
    };
    this.joyZone.addEventListener('pointerup', endStick);
    this.joyZone.addEventListener('pointercancel', endStick);
    this.joyZone.addEventListener('lostpointercapture', endStick);
  }

  _bindLookZone() {
    if (!this.lookZone) return;

    this.lookZone.addEventListener('pointerdown', e => {
      if (this.game.state !== 'playing') return;
      if (e.pointerType === 'mouse') return; // desktop mouse handled separately
      if (this.lookPointerId !== null) return;
      e.preventDefault();
      sound.unlock();
      this.lookPointerId = e.pointerId;
      try { this.lookZone.setPointerCapture(e.pointerId); } catch {}
      this.lookLast.x = e.clientX;
      this.lookLast.y = e.clientY;
    });

    this.lookZone.addEventListener('pointermove', e => {
      if (e.pointerId !== this.lookPointerId || this.game.state !== 'playing') return;
      e.preventDefault();
      const dx = e.clientX - this.lookLast.x;
      const dy = e.clientY - this.lookLast.y;
      this.lookLast.x = e.clientX;
      this.lookLast.y = e.clientY;
      this.game.camYaw -= dx * 0.0058;
      this.game.camPitch = Math.max(-0.22, Math.min(0.82, this.game.camPitch + dy * 0.0044));
    });

    const endLook = e => {
      if (e.pointerId !== this.lookPointerId) return;
      try { this.lookZone.releasePointerCapture(e.pointerId); } catch {}
      this.lookPointerId = null;
    };
    this.lookZone.addEventListener('pointerup', endLook);
    this.lookZone.addEventListener('pointercancel', endLook);
    this.lookZone.addEventListener('lostpointercapture', endLook);
  }

  _bindAction(id, { onDown, onUp }) {
    const el = document.getElementById(id);
    if (!el) return;
    let activePointerId = null;

    const down = e => {
      e.preventDefault();
      e.stopPropagation();
      if (activePointerId !== null) return;
      activePointerId = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch {}
      sound.unlock();
      el.classList.add('pressed');
      this._haptic(10);
      if (onDown) onDown();
    };

    const up = e => {
      if (e.pointerId !== activePointerId) return;
      e.preventDefault();
      e.stopPropagation();
      try { el.releasePointerCapture(e.pointerId); } catch {}
      activePointerId = null;
      el.classList.remove('pressed');
      if (onUp) onUp();
    };

    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);

    // Prevent phantom click/contextmenu on long-press mobile buttons
    el.addEventListener('click', e => e.stopPropagation());
    el.addEventListener('contextmenu', e => e.preventDefault());

    this.buttonCleanup.push(() => {
      activePointerId = null;
      el.classList.remove('pressed');
    });
  }

  _bindButtons() {
    this._bindAction('mob-fire-btn', {
      onDown: () => {
        if (this.game.state === 'playing' && this.game.player?.alive) {
          this.game._beginCharge('primary');
        }
      },
      onUp: () => {
        if (this.game.state === 'playing' && this.game.chargeState.active && this.game.chargeState.type === 'primary') {
          this.game._releaseCharge();
        }
      }
    });

    this._bindAction('mob-blast-btn', {
      onDown: () => {
        const g = this.game;
        if (g.state !== 'playing' || !g.player?.alive) return;
        // Multi-button friendly: if FIRE is already charging, launch instant BLAST without breaking FIRE charge!
        if (g.chargeState.active && g.chargeState.type === 'primary') {
          g._tryHeavy(g.player, null, 0);
        } else {
          g._beginCharge('heavy');
        }
      },
      onUp: () => {
        const g = this.game;
        if (g.state === 'playing' && g.chargeState.active && g.chargeState.type === 'heavy') {
          g._releaseCharge();
        }
      }
    });

    this._bindAction('mob-volley-btn', {
      onDown: () => {
        if (this.game.state === 'playing' && this.game.player?.alive) {
          this.game._tryMultifire(this.game.player);
        }
      }
    });

    this._bindAction('mob-dash-btn', {
      onDown: () => {
        if (this.game.state === 'playing' && this.game.player?.alive) {
          this.game._tryDash(this.game.player);
        }
      }
    });

    this._bindAction('mob-shield-btn', {
      onDown: () => {
        if (this.game.state === 'playing' && this.game.player?.alive) {
          this.game._tryShield(this.game.player);
        }
      }
    });

    this._bindAction('mob-jump-btn', {
      onDown: () => {
        this.jumpHeld = true;
        if (this.game.state === 'playing' && this.game.player?.alive) {
          this.game._tryJump(this.game.player);
        }
      },
      onUp: () => { this.jumpHeld = false; }
    });

    this._bindAction('mob-down-btn', {
      onDown: () => { this.flyDown = true; },
      onUp: () => { this.flyDown = false; }
    });

    this._bindAction('mob-ult-btn', {
      onDown: () => {
        if (this.game.state === 'playing' && this.game.player?.alive) {
          this.game._tryUlt(this.game.player);
        }
      }
    });
  }

  updateFlightVisibility(isFlying) {
    if (this.flyDownBtn) {
      this.flyDownBtn.classList.toggle('hidden', !isFlying);
    }
  }

  reset() {
    this.moveX = 0;
    this.moveY = 0;
    this.flyDown = false;
    this.jumpHeld = false;
    this.joyPointerId = null;
    this.lookPointerId = null;
    if (this.joyKnob) this.joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
    this.joyBase?.classList.remove('active');
    for (let i = 0; i < this.buttonCleanup.length; i++) this.buttonCleanup[i]();
  }
}
